// FLOW: Check the actor and current versions → commit all changes or retry a race
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { tables, db } from "./dynamodb.js";
import { text } from "./donationFields.js";
import { getDonationById } from "./donations.js";
import { getInventoryById } from "./inventory.js";
import { getRequestById } from "./requests.js";

export function matchDetails(form) {
  const { allocationSource, allocatedQuantity, matchScore } = form;
  if (!Number.isSafeInteger(allocatedQuantity) || allocatedQuantity < 1) throw new TypeError("Invalid match quantity.");
  const details = {
    allocationSource, allocatedQuantity, organizationId: text(form.organizationId, "destination ID"),
    unit: text(form.unit, "unit"),
  };
  if (matchScore !== undefined) {
    if (!Number.isFinite(matchScore)) throw new TypeError("Invalid match score.");
    details.matchScore = matchScore;
  }
  if (allocationSource === "DONATION") {
    if (form.inventoryId !== undefined || form.requestId !== undefined || form.sourceOrganizationId !== undefined) {
      throw new TypeError("A collection cannot reference inventory or a request.");
    }
    return { ...details, donationId: text(form.donationId, "donation ID") };
  }
  if (allocationSource !== "INVENTORY" || form.donationId !== undefined) throw new TypeError("Invalid match source.");
  return { ...details, inventoryId: text(form.inventoryId, "inventory ID"),
    sourceOrganizationId: text(form.sourceOrganizationId, "source ID"), requestId: text(form.requestId, "request ID") };
}

function unchanged(table, item) {
  return { ConditionCheck: {
    TableName: table, Key: { id: item.id }, ConditionExpression: "#version = :expected",
    ExpressionAttributeNames: { "#version": "version" }, ExpressionAttributeValues: { ":expected": item.version },
  } };
}

function organization(id, capability, category) {
  const check = {
    TableName: tables.organizations, Key: { id },
    ConditionExpression: "verificationStatus = :verified AND contains(capabilities, :capability)",
    ExpressionAttributeValues: { ":verified": "VERIFIED", ":capability": capability },
  };
  if (category) {
    check.ConditionExpression += " AND isAcceptingDonations = :yes AND contains(acceptedCategories, :category)";
    Object.assign(check.ExpressionAttributeValues, { ":yes": true, ":category": category });
  }
  return { ConditionCheck: check };
}

function expired(item) {
  return [item.expiryAt, item.consumeBefore].some(value => value !== undefined && !(Date.parse(value) > Date.now()));
}

export async function sourceChecks(match) {
  const conflict = Object.assign(new Error("Offer, stock or request no longer matches."), { statusCode: 409 });
  if (match.allocationSource === "DONATION") {
    const offer = await getDonationById(match.donationId);
    if (!offer || offer.status !== "AVAILABLE" || expired(offer) || offer.unit !== match.unit ||
        !["PICKUP", "BOTH"].includes(offer.pickupMode) ||
        !(offer.quantity - offer.quantityAllocated >= match.allocatedQuantity)) throw conflict;
    return [unchanged(tables.donations, offer),
      organization(match.organizationId, "DONATION_DISTRIBUTION", offer.category)];
  }

  const [stock, request] = await Promise.all([getInventoryById(match.inventoryId), getRequestById(match.requestId)]);
  if (!stock || !request || expired(stock) || stock.organizationId !== match.sourceOrganizationId ||
      request.organizationId !== match.organizationId || stock.category !== request.category ||
      stock.subcategory !== request.subcategory || stock.unit !== request.unit || stock.unit !== match.unit ||
      !["APPROVED", "PARTIALLY_FULFILLED"].includes(request.status)) throw conflict;
  const remaining = request.quantityRequired - request.quantityReserved - request.quantityInTransit - request.quantityFulfilled;
  if (!(Math.min(stock.quantityAvailable, remaining) >= match.allocatedQuantity)) throw conflict;
  const checks = [unchanged(tables.inventory, stock), unchanged(tables.requests, request),
    organization(stock.organizationId, "DONATION_DISTRIBUTION")];
  // DynamoDB allows only one action per record, even at a dual-purpose site.
  if (stock.organizationId === request.organizationId) {
    checks[2].ConditionCheck.ConditionExpression += " AND contains(capabilities, :recipient)";
    checks[2].ConditionCheck.ExpressionAttributeValues[":recipient"] = "RECIPIENT";
  } else {
    checks.push(organization(request.organizationId, "RECIPIENT"));
  }
  return checks;
}

export function newMatchWrites(match) {
  const { id, organizationId, unit, createdAt, updatedAt } = match;
  const task = {
    id, matchId: id, organizationId, unit, quantity: match.allocatedQuantity,
    createdAt, updatedAt, version: 1, status: "OPEN",
  };
  if (match.allocationSource === "DONATION") {
    task.taskType = "COLLECTION";
    task.donationId = match.donationId;
  } else {
    task.taskType = "DELIVERY";
    task.requestId = match.requestId;
    task.sourceOrganizationId = match.sourceOrganizationId;
  }
  const condition = "attribute_not_exists(id)";
  return [
    { Put: { TableName: tables.matches, Item: match, ConditionExpression: condition } },
    { Put: { TableName: tables.pickupTasks, Item: task, ConditionExpression: condition } },
  ];
}

export function responseChecks(actorId, match, decision) {
  const user = {
    TableName: tables.users, Key: { id: actorId }, ConditionExpression: "#status = :active",
    ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":active": "ACTIVE" },
  };
  if (decision === "CANCELLED" && match.allocationSource === "DONATION") {
    return [{ ConditionCheck: user }, { ConditionCheck: {
      TableName: tables.donations, Key: { id: match.donationId },
      ConditionExpression: "donorId = :actor", ExpressionAttributeValues: { ":actor": actorId },
    } }];
  }
  user.ConditionExpression += " AND contains(#roles, :member) AND organizationId = :org";
  user.ExpressionAttributeNames["#roles"] = "roles";
  user.ExpressionAttributeValues[":member"] = "ORG_MEMBER";
  user.ExpressionAttributeValues[":org"] = decision === "REJECTED" ? match.organizationId : match.sourceOrganizationId;
  return [{ ConditionCheck: user }];
}

export function conflict(message) {
  return Object.assign(new Error(message), { statusCode: 409 });
}

export function actorCheck(actorId, organizationId) {
  const check = {
    TableName: tables.users, Key: { id: text(actorId, "authenticated user ID") },
    ConditionExpression: "#status = :active AND contains(#roles, :role)",
    ExpressionAttributeNames: { "#status": "status", "#roles": "roles" },
    ExpressionAttributeValues: { ":active": "ACTIVE", ":role": organizationId ? "ORG_MEMBER" : "VOLUNTEER" },
  };
  if (organizationId) {
    check.ConditionExpression += " AND organizationId = :org";
    check.ExpressionAttributeValues[":org"] = organizationId;
  }
  return { ConditionCheck: check };
}

export function insert(table, item) {
  return { Put: { TableName: table, Item: item, ConditionExpression: "attribute_not_exists(id)" } };
}

export function replace(table, current, changes, now) {
  if (!Number.isSafeInteger(current.version) || current.version < 1) throw conflict("Invalid record version.");
  return { Put: {
    TableName: table, Item: { ...current, ...changes, updatedAt: now, version: current.version + 1 },
    ConditionExpression: "#version = :version AND #status = :status",
    ExpressionAttributeNames: { "#version": "version", "#status": "status" },
    ExpressionAttributeValues: { ":version": current.version, ":status": current.status },
  } };
}

// Every plan starts with the actor check. Rebuild from fresh records after a conflict.
export async function commitPickup(buildPlan) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { actions, result } = await buildPlan();
    if (!actions) return result; // Already applied by this actor.
    try {
      await db.send(new TransactWriteCommand({ TransactItems: actions }));
      return result;
    } catch (error) {
      const reasons = error.CancellationReasons ?? [];
      if (error.name !== "TransactionCanceledException") throw error;
      if (reasons[0]?.Code === "ConditionalCheckFailed") {
        throw Object.assign(new Error("Not authorized for this pickup."), { statusCode: 403 });
      }
      if (!reasons.some(r => ["ConditionalCheckFailed", "TransactionConflict"].includes(r.Code))) throw error;
    }
  }
  throw conflict("Pickup records changed. Refresh and retry with the same ID.");
}
