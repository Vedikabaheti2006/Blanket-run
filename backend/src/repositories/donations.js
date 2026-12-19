// FLOW: Validate donation details → read offers or save changes for the signed-in donor
import { randomUUID } from "node:crypto";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables, listFilter, queryPage } from "./dynamodb.js";
import { getUserById } from "./users.js";
import { donationFields, text } from "./donationFields.js";

// Check the donor in the same transaction as the write.
async function saveDonation(donorId, action, donorVersion) {
  const check = {
    TableName: tables.users, Key: { id: donorId },
    ConditionExpression: "#status = :active",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":active": "ACTIVE" },
  };
  if (donorVersion !== undefined) {
    check.ConditionExpression += " AND #version = :expected";
    check.ExpressionAttributeNames["#version"] = "version";
    check.ExpressionAttributeValues[":expected"] = donorVersion;
  }
  await db.send(new TransactWriteCommand({
    TransactItems: [{ ConditionCheck: check }, action],
  }));
}

// Always pass donorId from the authenticated session, not the form.
export async function createDonation(donorId, form) {
  const id = randomUUID();
  const now = new Date().toISOString();
  const donation = {
    ...donationFields(form, id, now),
    id, donorId, quantityAllocated: 0, quantityDelivered: 0,
    status: "AVAILABLE", version: 1, createdAt: now, updatedAt: now,
  };
  const donor = await getUserById(donorId);
  if (donor?.status !== "ACTIVE") throw new Error("An active donor account is required.");
  donation.donorType = donor.accountType;
  if (!donation.isAnonymous) donation.donorDisplayName = donor.fullName;

  await saveDonation(donorId, { Put: {
    TableName: tables.donations, Item: donation, ConditionExpression: "attribute_not_exists(id)",
  } }, donor.version);
  return { id, status: donation.status, version: donation.version };
}

// Internal record: authorize access before exposing donor or pickup details.
export async function getDonationById(id) {
  const result = await db.send(new GetCommand({
    TableName: tables.donations,
    Key: { id: text(id, "donation ID") },
    ConsistentRead: true,
  }));
  return result.Item ?? null;
}

// A page may be empty after filtering. Continue until nextKey is null.
export async function getDonations(filters = {}) {
  const { field, value } = listFilter(filters, ["donorId", "category"], { field: "available" });
  const { nextKey } = filters;
  // Only pass a donor ID from an authorized session: history includes private pickup details.
  if (field === "donorId") {
    return queryPage(tables.donations, {
      IndexName: "DonorIndex", KeyConditionExpression: "donorId = :donor",
      ExpressionAttributeValues: { ":donor": value },
    }, nextKey);
  }
  const category = field === "category" ? value : undefined;
  const values = { ":available": "AVAILABLE" };
  if (category) values[":category"] = category;
  const page = await queryPage(tables.donations, {
    IndexName: category ? "CategoryStatusIndex" : "DonationStatusIndex",
    KeyConditionExpression: category ? "category = :category AND #status = :available" : "#status = :available",
    ExpressionAttributeNames: { "#status": "status", "#unit": "unit", "#condition": "condition" },
    ExpressionAttributeValues: values,
    ProjectionExpression: "id, title, category, subcategory, #unit, #condition, pickupMode, " +
      "quantity, quantityAllocated, expiryAt, consumeBefore, createdAt",
  }, nextKey);

  const now = Date.now();
  page.items = page.items.filter(item =>
    item.quantity > item.quantityAllocated &&
    (item.expiryAt === undefined || Date.parse(item.expiryAt) > now) &&
    (item.consumeBefore === undefined || Date.parse(item.consumeBefore) > now)
  );
  return page;
}

async function ownedDonation(donorId, id, expectedVersion) {
  text(donorId, "donor ID");
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new TypeError("Invalid version.");
  const item = await getDonationById(id);
  if (!item || item.donorId !== donorId) throw new Error("Donation not found.");
  return item;
}

// Only the owner can change an open offer. A concurrent claim changes its version.
async function writeChanges(item, expectedVersion, fields, extraCondition = "") {
  if (item.version !== expectedVersion || item.status !== "AVAILABLE") {
    throw new Error("Donation changed or is no longer available.");
  }
  const names = { "#version": "version", "#status": "status" };
  const values = { ":owner": item.donorId, ":expected": expectedVersion, ":available": "AVAILABLE", ":one": 1 };
  const updates = ["#version = #version + :one"];
  for (const [key, value] of Object.entries(fields)) {
    names["#" + key] = key;
    values[":" + key] = value;
    updates.push(`#${key} = :${key}`);
  }
  await saveDonation(item.donorId, { Update: {
    TableName: tables.donations, Key: { id: item.id },
    ConditionExpression: "donorId = :owner AND #version = :expected AND #status = :available" + extraCondition,
    UpdateExpression: "SET " + updates.join(", "),
    ExpressionAttributeNames: names, ExpressionAttributeValues: values,
  } });
  return { id: item.id, status: fields.status ?? item.status, version: expectedVersion + 1 };
}

export async function updateDonation(donorId, id, changes, expectedVersion) {
  const allowed = ["title", "description", "images", "quantity", "condition", "pickupMode",
    "pickupAddress", "location", "expiryAt"];
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new TypeError("Invalid changes.");
  const keys = Object.keys(changes);
  if (!keys.length || keys.some(key => !allowed.includes(key) || changes[key] === undefined)) {
    throw new TypeError("Provide only editable donation fields.");
  }
  const item = await ownedDonation(donorId, id, expectedVersion);
  const now = new Date().toISOString();
  if (item.expiryAt && Date.parse(item.expiryAt) <= Date.now()) throw new Error("Donation expired.");
  const affectsPickup = keys.some(key => !["title", "description", "images"].includes(key));
  if (affectsPickup && item.quantityAllocated !== 0) throw new Error("Donation already allocated.");
  const validated = donationFields({ ...item, ...changes }, item.id, now);
  const fields = { updatedAt: now };
  for (const key of keys) fields[key] = validated[key];
  return writeChanges(item, expectedVersion, fields);
}

export async function cancelDonation(donorId, id, expectedVersion) {
  const item = await ownedDonation(donorId, id, expectedVersion);
  if (item.status === "CANCELLED") return { id: item.id, status: item.status, version: item.version };
  if (item.quantityAllocated !== item.quantityDelivered) throw new Error("Finish or cancel active pickups first.");
  return writeChanges(item, expectedVersion, {
    status: "CANCELLED", updatedAt: new Date().toISOString(),
  }, " AND quantityAllocated = quantityDelivered");
}
