// FLOW: Read an NGO's stock → check the coordinator and version → save the new count
import { GetCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables } from "./dynamodb.js";
import { text, timestamp, validateItemType } from "./donationFields.js";

function itemFields(item) {
  const fields = {
    organizationId: text(item?.organizationId, "organization ID"),
    category: item.category, subcategory: text(item.subcategory, "subcategory"), unit: item.unit,
  };
  validateItemType(fields);
  if (fields.category === "FOOD") fields.batchId = text(item.batchId, "food batch ID");
  return fields;
}

export function inventoryId(item) {
  const { organizationId, category, subcategory, unit, batchId } = itemFields(item);
  const key = [organizationId, category, subcategory, unit];
  if (category === "FOOD") key.push(batchId);
  return JSON.stringify(key);
}

function withAvailable(stock) {
  const { quantityOnHand, quantityReserved } = stock;
  if (!Number.isSafeInteger(quantityOnHand) || !Number.isSafeInteger(quantityReserved) ||
      quantityReserved < 0 || quantityOnHand < quantityReserved) {
    throw Object.assign(new Error("Stock must cover all reservations."), { statusCode: 409 });
  }
  return { ...stock, quantityAvailable: quantityOnHand - quantityReserved };
}

function checkBatch(stock, item, current, action, now) {
  for (const field of ["preparedAt", "consumeBefore", "storageCondition"]) {
    if (item[field] === undefined) continue;
    const value = field === "storageCondition" ? text(item[field], field) : timestamp(item[field], field);
    if (current && current[field] !== value) {
      throw Object.assign(new Error("Conflicting details for the same food batch."), { statusCode: 409 });
    }
    stock[field] = value;
  }
  if (!stock.consumeBefore) return;
  const deadline = Date.parse(stock.consumeBefore);
  if (!Number.isFinite(deadline) || (stock.preparedAt && Date.parse(stock.preparedAt) >= deadline)) {
    throw new TypeError("Invalid food batch deadline.");
  }
  if (action === "RESERVE" && deadline <= Date.parse(now)) {
    throw Object.assign(new Error("Cannot reserve expired food."), { statusCode: 409 });
  }
}

function changeCounts(stock, action, quantity) {
  if (!Number.isSafeInteger(quantity) || quantity < 0 || (action !== "COUNT" && quantity === 0)) {
    throw new TypeError("Expected a whole stock count or a positive movement quantity.");
  }
  switch (action) {
    case "COUNT": stock.quantityOnHand = quantity; break;
    case "RECEIVE":
    case "RETURN": stock.quantityOnHand += quantity; break;
    case "RESERVE": stock.quantityReserved += quantity; break;
    case "RELEASE": stock.quantityReserved -= quantity; break;
    case "PICKUP":
      stock.quantityOnHand -= quantity;
      stock.quantityReserved -= quantity;
      break;
    default: throw new TypeError("Unknown inventory action.");
  }
  return withAvailable(stock);
}

// Never send a reservation alone. Include this action with the request, match and task.
export function inventoryWrite(current, item, action, quantity) {
  const id = inventoryId(item);
  if (!current && !["COUNT", "RECEIVE"].includes(action)) {
    throw Object.assign(new Error("Inventory not found."), { statusCode: 404 });
  }
  if (current && (current.id !== id || inventoryId(current) !== id ||
      !Number.isSafeInteger(current.version) || current.version < 1)) {
    throw new TypeError("Inventory identity or version mismatch.");
  }
  const now = new Date().toISOString();
  const stock = current ? withAvailable(current) : {
    ...itemFields(item), id, createdAt: now, version: 0, quantityOnHand: 0, quantityReserved: 0,
  };
  if (stock.category === "FOOD") checkBatch(stock, item, current, action, now);
  stock.version += 1;
  stock.lastUpdatedAt = now;
  const put = {
    TableName: tables.inventory, Item: changeCounts(stock, action, quantity),
    ConditionExpression: "attribute_not_exists(id)",
  };
  if (current) {
    put.ConditionExpression = "#version = :expected";
    put.ExpressionAttributeNames = { "#version": "version" };
    put.ExpressionAttributeValues = { ":expected": current.version };
  }
  return { Put: put };
}

export async function getInventoryById(id) {
  const result = await db.send(new GetCommand({
    TableName: tables.inventory, Key: { id: text(id, "inventory ID") }, ConsistentRead: true,
  }));
  return result.Item ? withAvailable(result.Item) : null;
}

export function getInventoryItem(item) {
  return getInventoryById(inventoryId(item));
}

// Internal stock view: includes expired batches for stocktaking, not allocation.
export async function getInventoryByOrganization(organizationId, { category, nextKey } = {}) {
  const query = {
    TableName: tables.inventory, IndexName: "OrganizationInventoryIndex",
    KeyConditionExpression: "organizationId = :org",
    ExpressionAttributeValues: { ":org": text(organizationId, "organization ID") },
    Limit: 50, ExclusiveStartKey: nextKey ?? undefined,
  };
  if (category !== undefined) {
    query.KeyConditionExpression += " AND #category = :category";
    query.ExpressionAttributeNames = { "#category": "category" };
    query.ExpressionAttributeValues[":category"] = text(category, "category");
  }
  const result = await db.send(new QueryCommand(query));
  return { items: (result.Items ?? []).map(withAvailable), nextKey: result.LastEvaluatedKey ?? null };
}

function coordinatorCheck(actorId, organizationId) {
  return { ConditionCheck: {
    TableName: tables.users, Key: { id: text(actorId, "authenticated user ID") },
    ConditionExpression: "#status = :active AND contains(#roles, :member) AND organizationId = :org",
    ExpressionAttributeNames: { "#status": "status", "#roles": "roles" },
    ExpressionAttributeValues: { ":active": "ACTIVE", ":member": "ORG_MEMBER", ":org": organizationId },
  } };
}

function collectorCheck(organizationId) {
  return { ConditionCheck: {
    TableName: tables.organizations, Key: { id: organizationId },
    ConditionExpression: "verificationStatus = :verified AND contains(capabilities, :collector)",
    ExpressionAttributeValues: { ":verified": "VERIFIED", ":collector": "DONATION_DISTRIBUTION" },
  } };
}

// Pass the physical count, not a delta. Version 0 means create only.
export async function setInventoryStock(actorId, item, quantityOnHand, expectedVersion) {
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
    throw new TypeError("Provide a nonnegative inventory version.");
  }
  const current = await getInventoryItem(item);
  if ((current?.version ?? 0) !== expectedVersion) {
    throw Object.assign(new Error("Stock changed. Refresh before editing."), { statusCode: 409 });
  }
  const write = inventoryWrite(current, item, "COUNT", quantityOnHand);
  const stock = write.Put.Item;
  const actions = [
    coordinatorCheck(actorId, stock.organizationId),
    collectorCheck(stock.organizationId),
    write,
  ];
  try {
    await db.send(new TransactWriteCommand({ TransactItems: actions }));
  } catch (error) {
    if (error.name !== "TransactionCanceledException") throw error;
    const reasons = error.CancellationReasons ?? [];
    if (reasons.slice(0, 2).some(reason => reason.Code === "ConditionalCheckFailed")) {
      throw Object.assign(new Error("Only coordinators of a verified collector can edit stock."), { statusCode: 403 });
    }
    if (reasons[2]?.Code === "ConditionalCheckFailed" || reasons.some(reason => reason.Code === "TransactionConflict")) {
      throw Object.assign(new Error("Stock changed. Refresh before editing."), { statusCode: 409 });
    }
    throw error;
  }
  return stock;
}
