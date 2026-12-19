// FLOW: Shelter request → validate demand → check permissions and save → review or track progress
import { randomUUID } from "node:crypto";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables, listFilter, queryPage } from "./dynamodb.js";
import { text, timestamp, validateItem } from "./donationFields.js";
import { getOrganizationById } from "./organizations.js";

const OPEN = ["APPROVED", "PARTIALLY_FULFILLED"];
const EDITABLE = ["PENDING", ...OPEN];
const STATUSES = [...EDITABLE, "FULFILLED", "REJECTED", "CANCELLED"];

function committed(item) {
  return item.quantityReserved + item.quantityInTransit + item.quantityFulfilled;
}

function details(form) {
  validateItem(form, form.quantityRequired);
  if (!["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(form.urgency)) {
    throw new TypeError("Invalid request urgency.");
  }
  const fields = {
    title: text(form.title, "title"), urgency: form.urgency, quantityRequired: form.quantityRequired,
  };
  if (form.description !== undefined) fields.description = text(form.description, "description");
  if (form.neededBy !== undefined) fields.neededBy = timestamp(form.neededBy, "neededBy");
  return fields;
}

// actorId comes from the verified session. The shelter supplies the delivery location.
export async function createRequest(actorId, form) {
  const organizationId = text(form?.organizationId, "organization ID");
  const fields = details(form);
  const subcategory = text(form.subcategory, "subcategory");
  const shelter = await getOrganizationById(organizationId);
  if (!shelter) throw new Error("Shelter not found.");
  const { latitude, longitude } = shelter.location ?? {};
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180 || !Number.isSafeInteger(shelter.version)) {
    throw new Error("Invalid shelter location or version.");
  }
  const now = new Date().toISOString();
  const item = {
    id: randomUUID(), organizationId, location: { latitude, longitude },
    category: form.category, subcategory, unit: form.unit, ...fields,
    quantityReserved: 0, quantityInTransit: 0, quantityFulfilled: 0,
    status: "PENDING", version: 1, createdAt: now, updatedAt: now,
  };
  return saveRequest(actorId, item, null, "create", shelter.version);
}

// Internal reads: handlers must authorize access to request and review details.
export async function getRequestById(id) {
  const result = await db.send(new GetCommand({
    TableName: tables.requests, Key: { id: text(id, "request ID") }, ConsistentRead: true,
  }));
  return result.Item ?? null;
}

export async function getRequests(filters) {
  const { field, value } = listFilter(filters, ["organizationId", "status"]);
  const open = field === "status" && value === "OPEN";
  const cursor = filters.nextKey;
  // OPEN spans two partitions. Even an empty filtered page can have a next key.
  const status = open ? cursor?.status ?? OPEN[0] : value;
  if (field === "status" && !(open ? OPEN : STATUSES).includes(status)) {
    throw new TypeError("Invalid request status.");
  }
  const page = await queryPage(tables.requests, {
    IndexName: field === "status" ? "RequestStatusIndex" : "OrganizationIndex",
    KeyConditionExpression: "#field = :value", ExpressionAttributeNames: { "#field": field },
    ExpressionAttributeValues: { ":value": status },
  }, open ? cursor?.key : cursor);
  if (!open) return page;
  const items = page.items.filter(item => committed(item) < item.quantityRequired);
  if (page.nextKey) return { items, nextKey: { status, key: page.nextKey } };
  return { items, nextKey: status === OPEN[0] ? { status: OPEN[1] } : null };
}

async function currentRequest(id, expectedVersion, allowed) {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new TypeError("Invalid version.");
  const item = await getRequestById(id);
  if (!item) throw Object.assign(new Error("Request not found."), { statusCode: 404 });
  if (item.version !== expectedVersion || !allowed.includes(item.status)) {
    throw Object.assign(new Error("Request changed or is closed."), { statusCode: 409 });
  }
  return item;
}

function revised(item, changes) {
  return { ...item, ...changes, version: item.version + 1, updatedAt: new Date().toISOString() };
}

export async function reviewRequest(adminId, id, decision, expectedVersion, reason) {
  if (!["APPROVED", "REJECTED"].includes(decision)) throw new TypeError("Invalid request decision.");
  const changes = decision === "APPROVED"
    ? { status: decision, approvedBy: text(adminId, "admin ID") }
    : { status: decision, rejectionReason: text(reason, "rejection reason") };
  const item = await currentRequest(id, expectedVersion, ["PENDING"]);
  const updated = revised(item, changes);
  if (decision === "APPROVED") updated.approvedAt = updated.updatedAt;
  return saveRequest(adminId, updated, item, decision === "APPROVED" ? "approve" : "reject");
}

export async function updateRequest(actorId, id, changes, expectedVersion) {
  const allowed = ["title", "description", "quantityRequired", "urgency", "neededBy"];
  const keys = Object.keys(changes ?? {});
  if (!keys.length || keys.some(key => !allowed.includes(key) || changes[key] === undefined)) {
    throw new TypeError("Provide only editable request fields.");
  }
  const item = await currentRequest(id, expectedVersion, EDITABLE);
  const updated = revised(item, details({ ...item, ...changes }));
  if (updated.quantityRequired < committed(item)) {
    throw Object.assign(new Error("Cancel unpicked tasks first. In-transit and received goods still count."),
      { statusCode: 409 });
  }
  if (updated.quantityRequired === item.quantityFulfilled) updated.status = "FULFILLED";
  return saveRequest(actorId, updated, item, "edit");
}

export async function cancelRequest(actorId, id, expectedVersion) {
  const item = await currentRequest(id, expectedVersion, EDITABLE);
  if (item.quantityReserved !== 0 || item.quantityInTransit !== 0) {
    throw Object.assign(new Error("Resolve reserved and in-transit deliveries before cancelling."), { statusCode: 409 });
  }
  return saveRequest(actorId, revised(item, { status: "CANCELLED" }), item, "cancel");
}

function actorCheck(actorId, organizationId, review) {
  const check = {
    TableName: tables.users,
    Key: { id: text(actorId, "authenticated user ID") },
    ConditionExpression: "#status = :active AND contains(#roles, :role)",
    ExpressionAttributeNames: { "#status": "status", "#roles": "roles" },
    ExpressionAttributeValues: { ":active": "ACTIVE", ":role": review ? "ADMIN" : "ORG_MEMBER" },
  };
  if (!review) {
    check.ConditionExpression += " AND organizationId = :org";
    check.ExpressionAttributeValues[":org"] = organizationId;
  }
  return { ConditionCheck: check };
}

function shelterCheck(id, version) {
  const check = {
    TableName: tables.organizations, Key: { id },
    ConditionExpression: "verificationStatus = :verified AND contains(capabilities, :recipient)",
    ExpressionAttributeValues: { ":verified": "VERIFIED", ":recipient": "RECIPIENT" },
  };
  if (version !== undefined) {
    check.ConditionExpression += " AND #version = :version";
    check.ExpressionAttributeNames = { "#version": "version" };
    check.ExpressionAttributeValues[":version"] = version;
  }
  return { ConditionCheck: check };
}

// Existing items come from a consistent read, never directly from a form.
async function saveRequest(actorId, item, previous, action, shelterVersion) {
  const review = action === "approve" || action === "reject";
  const writes = [actorCheck(actorId, item.organizationId, review)];
  if (action !== "reject" && action !== "cancel") {
    writes.push(shelterCheck(item.organizationId, shelterVersion));
  }
  const put = { TableName: tables.requests, Item: item, ConditionExpression: "attribute_not_exists(id)" };
  if (previous) {
    put.ConditionExpression = "#version = :expected AND #status = :before AND organizationId = :org";
    put.ExpressionAttributeNames = { "#version": "version", "#status": "status" };
    put.ExpressionAttributeValues = {
      ":expected": previous.version, ":before": previous.status, ":org": previous.organizationId,
    };
  }
  writes.push({ Put: put });
  try {
    await db.send(new TransactWriteCommand({ TransactItems: writes }));
  } catch (error) {
    if (error.name !== "TransactionCanceledException") throw error;
    const reasons = error.CancellationReasons ?? [];
    if (reasons[0]?.Code === "ConditionalCheckFailed") {
      throw Object.assign(new Error("User cannot perform this action."), { statusCode: 403 });
    }
    if (reasons.some(reason => ["ConditionalCheckFailed", "TransactionConflict"].includes(reason.Code))) {
      throw Object.assign(new Error("Request or shelter changed. Refresh and retry."), { statusCode: 409 });
    }
    throw error;
  }
  return item;
}
