// FLOW: Trusted recommendation → suggested match and open task → reject or withdraw before claim
import { randomUUID } from "node:crypto";
import { GetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables, listFilter, queryPage } from "./dynamodb.js";
import { text } from "./donationFields.js";
import { conflict, matchDetails, sourceChecks, newMatchWrites, responseChecks } from "./transactions.js";

export async function getMatchById(id) {
  const result = await db.send(new GetCommand({
    TableName: tables.matches, Key: { id: text(id, "match ID") }, ConsistentRead: true,
  }));
  return result.Item ?? null;
}

export async function getMatches(filters) {
  const { field, value } = listFilter(filters, ["donationId", "organizationId"]);
  return queryPage(tables.matches, {
    IndexName: field === "donationId" ? "DonationMatchIndex" : "OrganizationMatchIndex",
    KeyConditionExpression: "#field = :id", ExpressionAttributeNames: { "#field": field },
    ExpressionAttributeValues: { ":id": value },
  }, filters.nextKey);
}

// Return false only for a conditional conflict; don't hide outages or throttling.
async function commit(actions, permissionChecks = 0) {
  try {
    await db.send(new TransactWriteCommand({ TransactItems: actions }));
    return true;
  } catch (error) {
    if (error.name !== "TransactionCanceledException") throw error;
    const reasons = error.CancellationReasons ?? [];
    if (reasons.slice(0, permissionChecks).some(reason => reason.Code === "ConditionalCheckFailed")) {
      throw Object.assign(new Error("Not authorized to close this match."), { statusCode: 403 });
    }
    if (reasons.some(reason => ["ConditionalCheckFailed", "TransactionConflict"].includes(reason.Code))) return false;
    throw error;
  }
}

function sameSuggestion(existing, details) {
  if (existing.matchScore !== details.matchScore ||
      Object.entries(details).some(([key, value]) => existing[key] !== value)) {
    throw conflict("Match ID already used for a different suggestion.");
  }
  return existing;
}

// Internal matching service only. Supply a stable id when retrying a recommendation.
export async function createMatch(form) {
  if (!form || typeof form !== "object") throw new TypeError("Missing match details.");
  const details = matchDetails(form);
  const id = form.id === undefined ? randomUUID() : text(form.id, "match ID");
  if (form.id !== undefined) {
    const existing = await getMatchById(id);
    if (existing) return sameSuggestion(existing, details);
  }
  const now = new Date().toISOString();
  const match = { id, ...details, status: "SUGGESTED", version: 1, matchedAt: now, createdAt: now, updatedAt: now };
  const checks = await sourceChecks(match);
  if (await commit([...checks, ...newMatchWrites(match)])) return match;
  const existing = await getMatchById(id);
  if (existing) return sameSuggestion(existing, details);
  throw conflict("Source or destination changed. Refresh the suggestion.");
}

async function closeTask(match, now) {
  const { Item: task } = await db.send(new GetCommand({
    TableName: tables.pickupTasks, Key: { id: match.id }, ConsistentRead: true,
    ProjectionExpression: "#version", ExpressionAttributeNames: { "#version": "version" },
  }));
  if (!task) throw conflict("Missing linked pickup task.");
  return { Update: {
    TableName: tables.pickupTasks, Key: { id: match.id },
    ConditionExpression: "#status = :open AND matchId = :match AND organizationId = :org AND #version = :expected",
    UpdateExpression: "SET #status = :cancelled, cancelledAt = :now, updatedAt = :now, #version = #version + :one",
    ExpressionAttributeNames: { "#status": "status", "#version": "version" },
    ExpressionAttributeValues: {
      ":open": "OPEN", ":match": match.id, ":org": match.organizationId,
      ":cancelled": "CANCELLED", ":now": now, ":one": 1, ":expected": task.version,
    },
  } };
}

export async function respondToMatch(actorId, id, decision, expectedVersion) {
  if (!["REJECTED", "CANCELLED"].includes(decision)) throw new TypeError("Invalid match decision.");
  const actor = text(actorId, "authenticated user ID");
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) throw new TypeError("Invalid match version.");
  const match = await getMatchById(id);
  if (!match) throw Object.assign(new Error("Match not found."), { statusCode: 404 });
  if (match.status === decision && match.respondedBy === actor) return match;
  if (match.status !== "SUGGESTED" || match.version !== expectedVersion) {
    throw conflict("Only a current suggestion can be closed here.");
  }
  const now = new Date().toISOString();
  const closed = { ...match, status: decision, respondedBy: actor, respondedAt: now,
    updatedAt: now, version: expectedVersion + 1 };
  const checks = responseChecks(actor, match, decision);
  const save = { Put: {
    TableName: tables.matches, Item: closed,
    ConditionExpression: "#status = :suggested AND #version = :expected",
    ExpressionAttributeNames: { "#status": "status", "#version": "version" },
    ExpressionAttributeValues: { ":suggested": "SUGGESTED", ":expected": expectedVersion },
  } };
  if (await commit([...checks, save, await closeTask(match, now)], checks.length)) return closed;
  const latest = await getMatchById(match.id);
  if (latest?.status === decision && latest.respondedBy === actor) return latest;
  throw conflict("The match or task changed. Refresh before retrying.");
}
