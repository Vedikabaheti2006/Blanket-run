// FLOW: Seed Jaipur → test the Member 2 contract, permissions, simultaneous claims and delivery.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { seed } from "./seed.js";
import { jaipurDemo } from "./jaipurDemo.js";
import { db, tables } from "../src/repositories/dynamodb.js";
import * as users from "../src/repositories/users.js";
import * as orgs from "../src/repositories/organizations.js";
import * as donations from "../src/repositories/donations.js";
import * as requests from "../src/repositories/requests.js";
import * as stock from "../src/repositories/inventory.js";
import * as matches from "../src/repositories/matches.js";
import * as pickups from "../src/repositories/pickups.js";
import * as history from "../src/repositories/distribution.js";

if (import.meta.main || process.env.AWS_ENDPOINT_URL_DYNAMODB !== "http://127.0.0.1:18573") {
  throw new Error("Run via checkLocal.js only.");
}
const demo = jaipurDemo();
const [admin, donor, first, second, coordinator,, receiver] = demo[tables.users];
const [ngo,, shelter] = demo[tables.organizations];
const [blankets, jackets, food] = demo[tables.donations];
const [need] = demo[tables.requests];
const [inventory] = demo[tables.inventory];
const [, , collection, delivery] = demo[tables.pickupTasks];

const handoff = readFileSync(new URL("../../database/member-2-api-handoff.md", import.meta.url), "utf8");
const documented = new Set();
for (const section of handoff.split("## ").slice(1)) {
  const module = await import("../src/repositories/" + section.split("`")[1]);
  for (const row of section.split("\n").filter(line => line.startsWith("| `"))) {
    const name = row.split("`")[1];
    assert.equal(typeof module[name], "function", name);
    documented.add(name);
  }
}
assert.equal(documented.size, 37);
assert.equal(await seed(db, demo), 30);
const email = await db.send(new QueryCommand({
  TableName: tables.users, IndexName: "EmailIndex", KeyConditionExpression: "email = :email",
  ExpressionAttributeValues: { ":email": donor.email },
}));
assert.equal(email.Items[0].id, donor.id);
await assert.rejects(seed(db, demo), { name: "TransactionCanceledException" });
console.log("30 rows verified. Duplicate seed rejected.");

const profile = await users.createUser(randomUUID(), donor);
assert.equal((await users.updateUser(profile.id, { fullName: "Demo donor" }, 1)).version, 2);
assert.equal((await users.getUserById(profile.id)).fullName, "Demo donor");
await assert.rejects(users.updateUser(profile.id, { roles: ["ADMIN"] }, 2), TypeError);
const org = await orgs.createOrganization(donor.id, ngo);
await assert.rejects(orgs.verifyOrganization(donor.id, org.id, "VERIFIED", 1), { name: "TransactionCanceledException" });
await orgs.verifyOrganization(admin.id, org.id, "VERIFIED", 1);
assert.equal((await orgs.getOrganizationById(org.id)).verificationStatus, "VERIFIED");
assert.equal((await orgs.getVerifiedOrganizations()).items.length, 5);
console.log("Users, organization review and authorization passed.");

const offer = await donations.createDonation(donor.id, jackets);
await donations.updateDonation(donor.id, offer.id, { quantity: 8 }, 1);
assert.equal((await donations.getDonationById(offer.id)).quantity, 8);
await donations.cancelDonation(donor.id, offer.id, 2);
assert.equal((await donations.getDonations({ donorId: donor.id })).items.length, 7);
assert.equal((await donations.getDonations({ category: "FOOD" })).items.length, 1);
assert.equal((await donations.getDonations()).items.length, 6);
const request = await requests.createRequest(receiver.id, need);
await requests.updateRequest(receiver.id, request.id, { quantityRequired: 7 }, 1);
await requests.reviewRequest(admin.id, request.id, "APPROVED", 2);
assert.equal((await requests.getRequests({ status: "OPEN" })).items.length, 1);
await requests.cancelRequest(receiver.id, request.id, 3);
assert.equal((await requests.getRequests({ organizationId: shelter.id })).items.length, 2);
console.log("Donation and request lifecycles passed.");

const suggestion = { donationId: jackets.id, allocationSource: "DONATION", organizationId: ngo.id,
  unit: jackets.unit, allocatedQuantity: 4 };
const match = await matches.createMatch(suggestion);
assert.equal((await matches.getMatches({ donationId: jackets.id })).items.length, 1);
await matches.respondToMatch(coordinator.id, match.id, "REJECTED", 1);
assert.equal((await matches.getMatchById(match.id)).status, "REJECTED");
assert.equal((await matches.getMatches({ organizationId: ngo.id })).items.length, 3);
assert.equal((await pickups.getPickups({ status: "OPEN" })).items.length, 2);
const race = await Promise.allSettled([first, second].map(v => pickups.claimPickup(v.id, collection.id)));
assert.equal(race.filter(r => r.status === "fulfilled").length, 1);
assert.equal(race.find(r => r.status === "rejected").reason.statusCode, 409);
const winner = (await pickups.getPickupById(collection.id)).volunteerId;
await pickups.markPickedUp(winner, collection.id);
await assert.rejects(pickups.confirmDelivery(receiver.id, collection.id), { statusCode: 403 });
await pickups.confirmDelivery(coordinator.id, collection.id);
await pickups.confirmDelivery(coordinator.id, collection.id);
assert.equal((await donations.getDonationById(blankets.id)).quantityDelivered, 100);
assert.equal((await stock.getInventoryById(inventory.id)).quantityOnHand, 80);
console.log("Match rejection, concurrent claim, wrong recipient and receipt retry passed.");

await pickups.claimPickup(first.id, delivery.id);
await pickups.cancelPickup(first.id, delivery.id);
assert.equal((await stock.getInventoryItem(inventory)).quantityReserved, 0);
const shipment = { allocationSource: "INVENTORY", sourceOrganizationId: ngo.id, organizationId: shelter.id,
  inventoryId: inventory.id, requestId: need.id, allocatedQuantity: 30, unit: inventory.unit };
for (const returned of [true, false]) {
  const id = randomUUID();
  await pickups.claimPickup(first.id, id, shipment);
  await pickups.markPickedUp(first.id, id);
  if (returned) await pickups.confirmReturn(coordinator.id, id);
  else {
    await pickups.confirmDelivery(receiver.id, id);
    await pickups.confirmDelivery(receiver.id, id);
    assert.equal((await history.getDistributionById(id)).quantityDistributed, 30);
  }
}
assert.equal((await requests.getRequestById(need.id)).status, "FULFILLED");
assert.equal((await history.getDistributions({ recipientOrganizationId: shelter.id })).items.length, 2);
assert.equal((await history.getDistributionSummary(ngo.id)).totalsByUnit.PIECES, 50);
assert.ok((await pickups.getPickups({ volunteerId: first.id })).items.length);
assert.ok((await pickups.getPickups({ organizationId: shelter.id })).items.length);
const receipt = randomUUID();
const batch = { ...suggestion, donationId: food.id, unit: food.unit };
await pickups.confirmDropoff(coordinator.id, receipt, batch);
await pickups.confirmDropoff(coordinator.id, receipt, batch);
const foodList = await stock.getInventoryByOrganization(ngo.id, { category: "FOOD" });
assert.equal(foodList.items[0].quantityOnHand, 4);
const final = await stock.getInventoryById(inventory.id);
assert.equal(final.quantityOnHand, 50);
await stock.setInventoryStock(coordinator.id, inventory, 51, final.version);
assert.equal((await stock.getInventoryItem(inventory)).quantityOnHand, 51);
console.log("Cancellation, return, delivery, distribution, food drop-off and stock count passed.");
