// FLOW: Seed fake tables → exercise pickup transactions → check quantities and retries
import test from "node:test";
import assert from "node:assert/strict";
import { db, tables } from "../src/repositories/dynamodb.js";
import { inventoryId } from "../src/repositories/inventory.js";
import { createMatch } from "../src/repositories/matches.js";
import * as pickups from "../src/repositories/pickups.js";
import { jaipurDemo } from "../scripts/jaipurDemo.js";

const goods = { category: "BLANKETS", subcategory: "WINTER_BLANKET", unit: "PIECES" };
const location = { latitude: 26.9, longitude: 75.8 };
const stockId = organizationId => inventoryId({ ...goods, organizationId });
const delivery = (org = "ngo", q = 8) => ({
  allocationSource: "INVENTORY", inventoryId: stockId(org), sourceOrganizationId: org,
  requestId: "need", organizationId: "shelter", allocatedQuantity: q, unit: "PIECES",
});
const collection = { allocationSource: "DONATION", donationId: "gift", organizationId: "ngo",
  allocatedQuantity: 4, unit: "PIECES" };

// Simulate only the version, status, identity and insert checks used by these transactions.
function accepts(action, row) {
  const values = action.ExpressionAttributeValues ?? {};
  if (action.ConditionExpression === "attribute_not_exists(id)") return !row;
  if (!row) return false;
  if (values[":role"] && (row.status !== "ACTIVE" || !row.roles.includes(values[":role"]))) return false;
  if (values[":org"] && row.organizationId !== values[":org"]) return false;
  if (values[":status"] && row.status !== values[":status"]) return false;
  const version = values[":version"] ?? values[":expected"];
  return version === undefined || version === row.version;
}

function setup(t) {
  const data = Object.fromEntries(Object.values(tables).map(name => [name, {}]));
  for (const id of ["ngo", "ngo2", "shelter"]) {
    data[tables.organizations][id] = { id, version: 1, verificationStatus: "VERIFIED",
      capabilities: ["DONATION_DISTRIBUTION", "RECIPIENT"], location, serviceRadiusKm: 25,
      isAcceptingDonations: true, acceptedCategories: ["BLANKETS"] };
    data[tables.users][id] = { organizationId: id, roles: ["ORG_MEMBER"], status: "ACTIVE" };
    data[tables.inventory][stockId(id)] = { ...goods, id: stockId(id), organizationId: id,
      quantityReserved: 0, quantityOnHand: 10, version: 1 };
  }
  for (const id of ["v1", "v2"]) data[tables.users][id] = { status: "ACTIVE", roles: ["VOLUNTEER"] };
  data[tables.requests].need = { ...goods, id: "need", organizationId: "shelter", status: "APPROVED",
    quantityRequired: 10, quantityReserved: 0, quantityInTransit: 0, quantityFulfilled: 0, version: 1 };
  data[tables.donations].gift = { ...goods, id: "gift", status: "AVAILABLE", location, pickupMode: "BOTH",
    quantity: 10, quantityAllocated: 0, quantityDelivered: 0, version: 1 };
  const read = input => ({ Item: structuredClone(data[input.TableName][input.Key.id]) });
  t.mock.method(db, "send", async ({ input }) => {
    if (input.Key) return read(input);
    const actions = input.TransactItems;
    if (actions[0].Get) return { Responses: actions.map(({ Get }) => read(Get)) };
    const seen = new Set();
    const reasons = actions.map(({ Put, ConditionCheck }) => {
      const action = Put ?? ConditionCheck;
      const id = (action.Item ?? action.Key).id;
      const key = action.TableName + ":" + id;
      assert(!seen.has(key), "Duplicate transaction target");
      seen.add(key);
      return { Code: accepts(action, data[action.TableName][id]) ? "None" : "ConditionalCheckFailed" };
    });
    if (reasons.some(reason => reason.Code !== "None")) {
      throw Object.assign(new Error("Conflict"), { name: "TransactionCanceledException", CancellationReasons: reasons });
    }
    for (const { Put } of actions) if (Put) data[Put.TableName][Put.Item.id] = structuredClone(Put.Item);
    return {};
  });
  return data;
}

test("Jaipur demo: collect the remaining blankets and finish the shelter request", async t => {
  const data = setup(t);
  const demo = jaipurDemo();
  for (const table of Object.values(tables)) {
    data[table] = Object.fromEntries(demo[table].map(row => [row.id, row]));
    assert.equal(Object.keys(data[table]).length, demo[table].length);
  }
  const volunteer = demo[tables.users].find(user => user.roles.includes("VOLUNTEER"));
  const stock = demo[tables.inventory][0];
  const open = demo[tables.pickupTasks].filter(task => task.status === "OPEN");
  assert.equal(open.length, 2);
  for (const task of open) {
    const receiver = demo[tables.users].find(user => user.organizationId === task.organizationId);
    await pickups.claimPickup(volunteer.id, task.id);
    await pickups.markPickedUp(volunteer.id, task.id);
    await pickups.confirmDelivery(receiver.id, task.id);
    await pickups.confirmDelivery(receiver.id, task.id);
  }
  assert.equal(data[tables.donations][demo[tables.donations][0].id].quantityDelivered, 100);
  assert.equal(data[tables.inventory][stock.id].quantityOnHand, 50);
  assert.equal(data[tables.requests][demo[tables.requests][0].id].status, "FULFILLED");
  assert.equal(Object.keys(data[tables.distributionRecords]).length, 2);
});

for (const source of ["ngo", "ngo2"]) {
  test("competing claims against one request: " + source, async t => {
    const data = setup(t);
    const results = await Promise.allSettled([
      pickups.claimPickup("v1", "one", delivery()), pickups.claimPickup("v2", "two", delivery(source)),
    ]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    assert.equal(results.find(r => r.status === "rejected").reason.statusCode, 409);
    assert.equal(data[tables.requests].need.quantityReserved, 8);
    assert.equal(Object.values(data[tables.inventory]).reduce((n, row) => n + row.quantityReserved, 0), 8);
  });
}

test("only the assigned volunteer collects and only the destination confirms once", async t => {
  const data = setup(t);
  await createMatch({ ...delivery(), id: "trip" });
  await pickups.claimPickup("v1", "trip");
  await pickups.claimPickup("v1", "trip");
  await assert.rejects(pickups.claimPickup("v2", "trip"), { statusCode: 409 });
  await assert.rejects(pickups.markPickedUp("v2", "trip"), { statusCode: 403 });
  await pickups.markPickedUp("v1", "trip");
  await pickups.markPickedUp("v1", "trip");
  await assert.rejects(pickups.cancelPickup("v1", "trip"), { statusCode: 409 });
  await assert.rejects(pickups.confirmDelivery("ngo", "trip"), { statusCode: 403 });
  await pickups.confirmDelivery("shelter", "trip");
  await pickups.confirmDelivery("shelter", "trip");
  assert.equal(data[tables.inventory][stockId("ngo")].quantityOnHand, 2);
  assert.equal(data[tables.requests].need.quantityFulfilled, 8);
  assert.equal(data[tables.distributionRecords].trip.quantityDistributed, 8);
});

test("cancellation releases reservations; confirmed return restores physical stock", async t => {
  const data = setup(t);
  await pickups.claimPickup("v1", "a", delivery());
  await pickups.cancelPickup("v1", "a");
  await pickups.cancelPickup("v1", "a");
  await pickups.claimPickup("v1", "b", delivery());
  await pickups.markPickedUp("v1", "b");
  await pickups.confirmReturn("ngo", "b");
  await pickups.confirmReturn("ngo", "b");
  assert.equal(data[tables.inventory][stockId("ngo")].quantityAvailable, 10);
  assert.equal(data[tables.requests].need.quantityInTransit, 0);
});

test("NGO receipt and drop-off each credit stock once", async t => {
  const data = setup(t);
  await pickups.claimPickup("v1", "a", collection);
  await pickups.markPickedUp("v1", "a");
  assert.equal(data[tables.inventory][stockId("ngo")].quantityOnHand, 10);
  await pickups.confirmDelivery("ngo", "a");
  await pickups.confirmDelivery("ngo", "a");
  await pickups.confirmDropoff("ngo", "receipt", collection);
  await pickups.confirmDropoff("ngo", "receipt", collection);
  assert.equal(data[tables.inventory][stockId("ngo")].quantityOnHand, 18);
  assert.equal(data[tables.donations].gift.quantityDelivered, 8);
  assert.equal(data[tables.pickupTasks].receipt, undefined);
});

test("partial claim reserves only the chosen amount and rejects conflicting retries", async t => {
  const data = setup(t);
  await createMatch({ ...delivery(), id: "partial" });
  const claim = allocatedQuantity => pickups.claimPickup("v1", "partial", { allocatedQuantity });
  await assert.rejects(claim(9), { statusCode: 409 });
  await claim(3);
  await claim(3);
  await assert.rejects(claim(4), { statusCode: 409 });
  assert.equal(data[tables.requests].need.quantityReserved, 3);
  assert.equal(data[tables.matches].partial.allocatedQuantity, 3);
  assert.equal(data[tables.pickupTasks].partial.quantity, 3);
});

test("out-of-radius collections and expired offers cannot be claimed", async t => {
  const data = setup(t);
  const gift = data[tables.donations].gift;
  gift.location = { latitude: 28, longitude: 75 };
  await assert.rejects(pickups.claimPickup("v1", "far", collection), { statusCode: 409 });
  gift.location = location;
  gift.expiryAt = "2020-01-01T00:00:00Z";
  await assert.rejects(pickups.claimPickup("v1", "late", collection), { statusCode: 409 });
  assert.equal(gift.quantityAllocated, 0);
});
