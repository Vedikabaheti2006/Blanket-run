// FLOW: Claim, pickup, receipt or cancellation → transaction → updated match, task and quantities
import { GetCommand, TransactGetCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables, listFilter, queryPage } from "./dynamodb.js";
import { text } from "./donationFields.js";
import { respondToMatch } from "./matches.js";
import { actorCheck, commitPickup, conflict, insert, matchDetails, newMatchWrites, replace } from "./transactions.js";
import { collectionWrites, deliveryWrites } from "./pickupStock.js";

// Internal reads: handlers must authorize access to addresses and proof before returning them.
export async function getPickupById(id) {
  const result = await db.send(new GetCommand({
    TableName: tables.pickupTasks, Key: { id: text(id, "pickup ID") }, ConsistentRead: true,
  }));
  return result.Item ?? null;
}

export async function getPickups(filters) {
  const indexes = { status: "TaskStatusIndex", volunteerId: "VolunteerTaskIndex", organizationId: "OrganizationTaskIndex" };
  const { field, value } = listFilter(filters, Object.keys(indexes));
  const index = indexes[field];
  if (field === "status" && value !== "OPEN") throw new TypeError("Only OPEN tasks can be listed by status.");
  const query = {
    IndexName: index, KeyConditionExpression: "#field = :value",
    ExpressionAttributeNames: { "#field": field }, ExpressionAttributeValues: { ":value": value },
  };
  if (index === "TaskStatusIndex") {
    query.ProjectionExpression = "id, matchId, taskType, organizationId, sourceOrganizationId, donationId, requestId, #qty, #unit, createdAt, #field";
    Object.assign(query.ExpressionAttributeNames, { "#qty": "quantity", "#unit": "unit" });
  }
  return queryPage(tables.pickupTasks, query, filters.nextKey);
}

// actorId always comes from the verified session. Use the same assignment ID on retries.
async function advance(actorId, id, event, proof, direct) {
  const actor = text(actorId, "authenticated user ID");
  const key = text(id, "assignment ID");
  const url = proof === undefined ? undefined : text(proof, "proof URL");
  return commitPickup(() => pickupPlan(actor, key, event, url, direct));
}

// Use { allocatedQuantity } for a smaller claim, or full match details for a direct claim.
export async function claimPickup(actorId, assignmentId, details) {
  if (details && Object.keys(details).length === 1 && Object.hasOwn(details, "allocatedQuantity")) {
    if (!Number.isSafeInteger(details.allocatedQuantity) || details.allocatedQuantity < 1) {
      throw new TypeError("Invalid claim quantity.");
    }
    return advance(actorId, assignmentId, "CLAIM", undefined, { allocatedQuantity: details.allocatedQuantity });
  }
  const direct = details === undefined ? undefined : matchDetails(details);
  return advance(actorId, assignmentId, "CLAIM", undefined, direct);
}

export function markPickedUp(actorId, id, pickupProofUrl) {
  return advance(actorId, id, "PICKUP", pickupProofUrl);
}

export function confirmDelivery(actorId, id, deliveryProofUrl) {
  return advance(actorId, id, "RECEIVE", deliveryProofUrl);
}

export async function cancelPickup(actorId, id) {
  const { match, task } = await readPair(text(id, "assignment ID"));
  if (match && (task?.status === "OPEN" || (task?.status === "CANCELLED" && match.respondedBy))) {
    await respondToMatch(actorId, match.id, "CANCELLED", match.version);
    return getPickupById(match.id);
  }
  return advance(actorId, id, "CANCEL");
}

export function confirmReturn(coordinatorId, id) {
  return advance(coordinatorId, id, "RETURN");
}

// A donor drop-off has a stable receipt ID and a completed match, but no volunteer task.
export async function confirmDropoff(actorId, receiptId, form) {
  const actor = text(actorId, "authenticated user ID");
  const id = text(receiptId, "receipt ID");
  const details = matchDetails({ ...form, allocationSource: "DONATION" });
  return commitPickup(async () => {
    const { match, task } = await readPair(id);
    if (task) throw conflict("Receipt ID already belongs to a pickup.");
    if (match) {
      if (match.status === "COMPLETED" && match.confirmedBy === actor &&
          Object.entries(details).every(([key, value]) => match[key] === value)) return { result: match };
      throw conflict("Receipt ID already used.");
    }
    const now = new Date().toISOString();
    const receipt = { ...details, id, status: "COMPLETED", confirmedBy: actor, confirmedAt: now,
      matchedAt: now, createdAt: now, updatedAt: now, version: 1 };
    const actions = [
      actorCheck(actor, details.organizationId), insert(tables.matches, receipt),
      { ConditionCheck: { TableName: tables.pickupTasks, Key: { id }, ConditionExpression: "attribute_not_exists(id)" } },
      ...await collectionWrites(receipt, "DROPOFF", now),
    ];
    return { actions, result: receipt };
  });
}

async function readPair(id) {
  const result = await db.send(new TransactGetCommand({
    TransactItems: [tables.matches, tables.pickupTasks].map(TableName => ({ Get: { TableName, Key: { id } } })),
  }));
  return { match: result.Responses[0]?.Item, task: result.Responses[1]?.Item };
}

function validatePair(match, task) {
  if (!match || !task) throw Object.assign(new Error("Pickup or match not found."), { statusCode: 404 });
  const details = matchDetails(match);
  const type = details.allocationSource === "DONATION" ? "COLLECTION" : "DELIVERY";
  if (task.matchId !== match.id || task.id !== match.id || task.taskType !== type ||
      task.organizationId !== match.organizationId || task.quantity !== match.allocatedQuantity ||
      task.unit !== match.unit || task.donationId !== match.donationId ||
      task.requestId !== match.requestId || task.sourceOrganizationId !== match.sourceOrganizationId) {
    throw conflict("Task does not match the assignment.");
  }
}

function wasApplied(task, event, actorId, proof) {
  if (event === "CLAIM") return task.claimedAt && task.volunteerId === actorId;
  if (event === "PICKUP") return task.pickedUpAt && task.volunteerId === actorId && task.pickupProofUrl === proof;
  if (event === "RECEIVE") return task.confirmedBy === actorId && task.deliveryProofUrl === proof;
  if (event === "CANCEL") return task.cancelledBy === actorId && !task.returnedBy;
  if (event === "RETURN") return task.returnedBy === actorId;
}

function transition(task, event, actorId, proof, now) {
  if (event === "CLAIM") {
    return { status: "CLAIMED", volunteerId: actorId, claimedAt: now };
  }
  if (event === "PICKUP") {
    const changes = { status: "PICKED_UP", pickedUpAt: now };
    if (proof) changes.pickupProofUrl = proof;
    return changes;
  }
  if (event === "RECEIVE") {
    const changes = { status: "DELIVERED", confirmedBy: actorId, confirmedAt: now, completedAt: now };
    if (proof) changes.deliveryProofUrl = proof;
    return changes;
  }
  const changes = { status: "CANCELLED", cancelledAt: now, cancelledBy: actorId };
  if (event === "RETURN") changes.returnedBy = actorId;
  return changes;
}

function permission(task, event, actorId) {
  if (event === "RECEIVE") return actorCheck(actorId, task.organizationId);
  if (event === "RETURN" || (event === "CANCEL" && actorId !== task.volunteerId)) {
    return actorCheck(actorId, task.sourceOrganizationId ?? task.organizationId);
  }
  if (event === "PICKUP" && actorId !== task.volunteerId) {
    throw Object.assign(new Error("Only the assigned volunteer can collect."), { statusCode: 403 });
  }
  return actorCheck(actorId);
}

function directPair(id, details, now) {
  const match = { ...details, id, matchedAt: now, createdAt: now, updatedAt: now, status: "SUGGESTED", version: 1 };
  return { match, task: newMatchWrites(match)[1].Put.Item };
}

async function pickupPlan(actorId, id, event, proof, direct) {
  const now = new Date().toISOString();
  let { match, task } = await readPair(id);
  const fresh = !match && !task && direct?.allocationSource;
  if (fresh) ({ match, task } = directPair(id, direct, now));
  validatePair(match, task);
  if (direct && task.status === "OPEN" && direct.allocatedQuantity <= task.quantity) {
    match = { ...match, allocatedQuantity: direct.allocatedQuantity };
    task = { ...task, quantity: direct.allocatedQuantity };
  }
  if (direct && Object.entries(direct).some(([key, value]) => match[key] !== value)) {
    throw conflict("Assignment ID already used for different details.");
  }
  if (wasApplied(task, event, actorId, proof)) return { result: task };
  const before = { CLAIM: "OPEN", PICKUP: "CLAIMED", CANCEL: "CLAIMED", RECEIVE: "PICKED_UP", RETURN: "PICKED_UP" };
  if (task.status !== before[event] || match.status !== (event === "CLAIM" ? "SUGGESTED" : "ACCEPTED")) {
    throw conflict("This pickup has already changed or cannot take that step.");
  }
  const actions = [permission(task, event, actorId)];
  const changes = transition(task, event, actorId, proof, now);
  const next = { CLAIM: "ACCEPTED", PICKUP: "ACCEPTED", RECEIVE: "COMPLETED", CANCEL: "CANCELLED", RETURN: "CANCELLED" };
  const response = { status: next[event] };
  if (event === "CLAIM") response.respondedAt = now;
  const taskWrite = fresh ? insert(tables.pickupTasks, { ...task, ...changes }) : replace(tables.pickupTasks, task, changes, now);
  const matchWrite = fresh ? insert(tables.matches, { ...match, ...response }) : replace(tables.matches, match, response, now);
  actions.push(taskWrite, matchWrite);
  const stock = task.taskType === "COLLECTION"
    ? await collectionWrites(match, event, now)
    : await deliveryWrites(match, event, now, actorId, proof);
  return { actions: actions.concat(stock), result: taskWrite.Put.Item };
}
