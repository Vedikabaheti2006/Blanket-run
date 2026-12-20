// FLOW: Organization details or ID → register, look up or review an organization
import { randomUUID } from "node:crypto";
import { GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables } from "./dynamodb.js";

// Matching needs location and eligibility, not private registration details.
const ORGANIZATION_FIELDS = {
  ProjectionExpression: [
    "id", "displayName", "organizationTypes", "capabilities", "acceptedCategories",
    "#location", "serviceRadiusKm", "isAcceptingDonations", "verificationStatus", "#version",
  ].join(", "),
  ExpressionAttributeNames: { "#location": "location", "#version": "version" },
};

// The handler supplies createdBy from the signed-in user, not the registration form.
export function organizationFields(createdBy, form) {
  const { name, displayName, location, serviceRadiusKm = 25, isAcceptingDonations = false } = form;
  for (const [field, value] of Object.entries({ createdBy, name, displayName })) {
    if (typeof value !== "string" || !value.trim()) throw new TypeError(`Missing ${field}.`);
  }
  const { latitude, longitude } = location ?? {};
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new TypeError("Invalid organization location.");
  }

  const now = new Date().toISOString();
  const org = {
    id: randomUUID(), createdBy, name: name.trim(), displayName: displayName.trim(),
    location: { latitude, longitude }, verificationStatus: "PENDING",
    version: 1, createdAt: now, updatedAt: now,
  };
  const choices = {
    organizationTypes: ["NGO", "CHARITY", "SHELTER"],
    capabilities: ["DONATION_DISTRIBUTION", "RECIPIENT"],
    acceptedCategories: ["FOOD", "CLOTHES", "BLANKETS", "BOOKS", "ESSENTIALS", "OTHER"],
  };
  for (const [field, allowed] of Object.entries(choices)) {
    const list = form[field];
    if (!Array.isArray(list) || !list.length || list.some(value => !allowed.includes(value))) {
      throw new TypeError(`Invalid ${field}.`);
    }
    org[field] = list;
  }

  if (org.capabilities.includes("DONATION_DISTRIBUTION")) {
    if (!Number.isFinite(serviceRadiusKm) || serviceRadiusKm <= 0 ||
        typeof isAcceptingDonations !== "boolean") {
      throw new TypeError("Invalid collection settings.");
    }
    org.serviceRadiusKm = serviceRadiusKm;
    org.isAcceptingDonations = isAcceptingDonations;
  }

  for (const field of ["registrationNumber", "panNumber", "authorizedPerson", "registrationType", "email", "phone"]) {
    if (form[field] === undefined) continue;
    if (typeof form[field] !== "string") throw new TypeError(`Invalid ${field}.`);
    if (form[field].trim()) org[field] = form[field].trim();
  }
  if (org.registrationType && !["TRUST", "SOCIETY", "SECTION_8", "OTHER"].includes(org.registrationType)) {
    throw new TypeError("Invalid registration type.");
  }
  if (form.address !== undefined) {
    org.address = {};
    for (const field of ["street", "city", "state", "pincode", "country"]) {
      const value = form.address?.[field];
      if (typeof value !== "string" || !value.trim()) throw new TypeError(`Invalid address ${field}.`);
      org.address[field] = value.trim();
    }
  }
  if (form.verificationDocuments !== undefined) {
    const keys = form.verificationDocuments;
    if (!Array.isArray(keys) || keys.some(key => typeof key !== "string" || !key.trim() || key.includes("://"))) {
      throw new TypeError("Expected private S3 object keys.");
    }
    org.verificationDocuments = keys;
  }

  return org;
}

export async function createOrganization(createdBy, form) {
  const org = organizationFields(createdBy, form);
  await db.send(new PutCommand({
    TableName: tables.organizations,
    Item: org,
    ConditionExpression: "attribute_not_exists(id)",
  }));
  return { id: org.id, displayName: org.displayName, verificationStatus: org.verificationStatus };
}

export async function getOrganizationById(id) {
  if (typeof id !== "string" || !id.trim()) {
    throw new TypeError("Organization ID must be a non-empty string.");
  }

  const result = await db.send(new GetCommand({
    TableName: tables.organizations,
    Key: { id },
    ConsistentRead: true,
    ...ORGANIZATION_FIELDS,
  }));
  return result.Item ?? null;
}

// Pass the returned nextKey back to read the next page.
export async function getVerifiedOrganizations(nextKey) {
  const result = await db.send(new QueryCommand({
    TableName: tables.organizations,
    IndexName: "VerificationIndex",
    KeyConditionExpression: "verificationStatus = :verified",
    ExpressionAttributeValues: { ":verified": "VERIFIED" },
    ExclusiveStartKey: nextKey ?? undefined,
    Limit: 50,
    ...ORGANIZATION_FIELDS,
  }));

  return { items: result.Items ?? [], nextKey: result.LastEvaluatedKey ?? null };
}

// The handler must supply adminId from the authenticated session, not the form.
export async function verifyOrganization(adminId, organizationId, decision, expectedVersion, notes = "") {
  if ([adminId, organizationId].some(id => typeof id !== "string" || !id.trim())) {
    throw new TypeError("Admin and organization IDs are required.");
  }
  if (!["VERIFIED", "REJECTED"].includes(decision) || typeof notes !== "string") {
    throw new TypeError("Expected VERIFIED or REJECTED and optional text notes.");
  }
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new TypeError("Expected a positive organization version.");
  }

  const now = new Date().toISOString();
  const adminCheck = {
    TableName: tables.users,
    Key: { id: adminId },
    ConditionExpression: "#status = :active AND contains(#roles, :admin)",
    ExpressionAttributeNames: { "#status": "status", "#roles": "roles" },
    ExpressionAttributeValues: { ":active": "ACTIVE", ":admin": "ADMIN" },
  };
  const review = {
    TableName: tables.organizations,
    Key: { id: organizationId },
    ConditionExpression: "#version = :expected AND verificationStatus IN (:pending, :review)",
    UpdateExpression: "SET verificationStatus = :decision, verificationNotes = :notes, " +
      "updatedAt = :now, #version = #version + :one",
    ExpressionAttributeNames: { "#version": "version" },
    ExpressionAttributeValues: {
      ":expected": expectedVersion, ":pending": "PENDING", ":review": "UNDER_REVIEW",
      ":decision": decision, ":notes": notes.trim(), ":now": now, ":one": 1,
    },
  };
  if (decision === "VERIFIED") {
    review.UpdateExpression += ", verifiedBy = :adminId, verifiedAt = :now";
    review.ExpressionAttributeValues[":adminId"] = adminId;
  } else {
    review.UpdateExpression += " REMOVE verifiedBy, verifiedAt";
  }

  await db.send(new TransactWriteCommand({
    TransactItems: [{ ConditionCheck: adminCheck }, { Update: review }],
  }));
  return { id: organizationId, verificationStatus: decision, version: expectedVersion + 1 };
}
