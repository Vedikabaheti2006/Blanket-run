// FLOW: User ID and profile details → validate → read or save a user
import { GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables } from "./dynamodb.js";

export async function getUserById(id) {
  if (typeof id !== "string" || !id.trim()) {
    throw new TypeError("User ID must be a non-empty string.");
  }

  const result = await db.send(new GetCommand({
    TableName: tables.users,
    Key: { id },
    ConsistentRead: true,
  }));

  return result.Item ?? null;
}

// Pass the verified Cognito sub separately from the signup form.
export async function createUser(id, { fullName, email, accountType = "INDIVIDUAL", phone, profileImageUrl }) {
  for (const [field, value] of Object.entries({ id, fullName, email })) {
    if (typeof value !== "string" || !value.trim()) {
      throw new TypeError(`${field} must be a non-empty string.`);
    }
  }
  if (!["INDIVIDUAL", "BUSINESS"].includes(accountType)) {
    throw new TypeError("Invalid account type.");
  }

  const now = new Date().toISOString();
  const user = {
    id, fullName: fullName.trim(), email: email.trim(), accountType,
    roles: ["DONOR"], status: "PENDING", version: 1,
    createdAt: now, updatedAt: now,
  };
  for (const [field, value] of Object.entries({ phone, profileImageUrl })) {
    if (value === undefined) continue;
    if (typeof value !== "string") throw new TypeError(`${field} must be a string.`);
    if (value.trim()) user[field] = value.trim();
  }

  await db.send(new PutCommand({
    TableName: tables.users,
    Item: user,
    ConditionExpression: "attribute_not_exists(id)",
  }));
  return user;
}

// Use the caller's verified ID, never an ID from the profile form.
export async function updateUser(id, changes, expectedVersion) {
  if (typeof id !== "string" || !id.trim()) throw new TypeError("Invalid user ID.");
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new TypeError("Expected a positive profile version.");
  }
  if (!changes || typeof changes !== "object" || Array.isArray(changes) || !Object.keys(changes).length) {
    throw new TypeError("Provide at least one profile change.");
  }

  const updates = ["updatedAt = :now", "#version = #version + :one"];
  const names = { "#version": "version" };
  const values = { ":now": new Date().toISOString(), ":one": 1, ":expected": expectedVersion };
  for (const [field, value] of Object.entries(changes)) {
    if (!["fullName", "phone", "profileImageUrl"].includes(field)) {
      throw new TypeError(`Cannot edit ${field} through profile updates.`);
    }
    if (typeof value !== "string" || !value.trim()) {
      throw new TypeError(`${field} must be a non-empty string.`);
    }
    updates.push(`#${field} = :${field}`);
    names[`#${field}`] = field;
    values[`:${field}`] = value.trim();
  }

  const result = await db.send(new UpdateCommand({
    TableName: tables.users,
    Key: { id },
    UpdateExpression: "SET " + updates.join(", "),
    ConditionExpression: "attribute_exists(id) AND #version = :expected",
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
    ReturnValues: "ALL_NEW",
  }));
  return result.Attributes;
}
