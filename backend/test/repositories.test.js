// FLOW: Simulate DynamoDB responses → verify the consolidated calls and their queries
import test from "node:test";
import assert from "node:assert/strict";
import { db, tables } from "../src/repositories/dynamodb.js";
import { getDonations } from "../src/repositories/donations.js";
import { getRequests, reviewRequest } from "../src/repositories/requests.js";
import { getMatches, respondToMatch } from "../src/repositories/matches.js";
import { getPickups } from "../src/repositories/pickups.js";
import { getDistributions } from "../src/repositories/distribution.js";

test("each list filter keeps its index, pagination and public projection", async t => {
  const key = { id: "next" };
  let query;
  t.mock.method(db, "send", async command => {
    query = command.input;
    return { Items: [], LastEvaluatedKey: key };
  });
  for (const [list, filters, index, projected] of [
    [getDonations, {}, "DonationStatusIndex", true],
    [getDonations, { category: "FOOD" }, "CategoryStatusIndex", true],
    [getDonations, { donorId: "d" }, "DonorIndex", false],
    [getRequests, { organizationId: "o" }, "OrganizationIndex", false],
    [getRequests, { status: "PENDING" }, "RequestStatusIndex", false],
    [getMatches, { organizationId: "o" }, "OrganizationMatchIndex", false],
    [getMatches, { donationId: "d" }, "DonationMatchIndex", false],
    [getPickups, { status: "OPEN" }, "TaskStatusIndex", true],
    [getPickups, { volunteerId: "v" }, "VolunteerTaskIndex", false],
    [getPickups, { organizationId: "o" }, "OrganizationTaskIndex", false],
    [getDistributions, { organizationId: "o" }, "OrganizationDistributionIndex", true],
    [getDistributions, { recipientOrganizationId: "r" }, "RecipientDistributionIndex", true],
  ]) {
    const page = await list({ ...filters, nextKey: key });
    assert.equal(query.IndexName, index);
    assert.equal(Boolean(query.ProjectionExpression), projected);
    assert.deepEqual(query.ExclusiveStartKey, key);
    assert.deepEqual(page, { items: [], nextKey: key });
  }
});

test("open requests continue after a full reservation and switch partitions", async t => {
  const row = { quantityRequired: 2, quantityReserved: 1, quantityInTransit: 0, quantityFulfilled: 1 };
  t.mock.method(db, "send", async ({ input }) => {
    const status = input.ExpressionAttributeValues[":value"];
    if (status === "APPROVED") return { Items: [row] };
    assert.equal(status, "PARTIALLY_FULFILLED");
    return { Items: [{ ...row, quantityReserved: 0 }] };
  });
  const first = await getRequests({ status: "OPEN" });
  assert.deepEqual(first, { items: [], nextKey: { status: "PARTIALLY_FULFILLED" } });
  const last = await getRequests({ status: "OPEN", nextKey: first.nextKey });
  assert.equal(last.items.length, 1);
  assert.equal(last.nextKey, null);
});

test("ambiguous filters and unsupported decisions fail before database access", async t => {
  t.mock.method(db, "send", () => assert.fail("Unexpected DynamoDB call"));
  await assert.rejects(getDonations({ donorId: "d", category: "FOOD" }), TypeError);
  await assert.rejects(getMatches({}), TypeError);
  await assert.rejects(getPickups({ status: "CLAIMED" }), TypeError);
  await assert.rejects(reviewRequest("a", "r", "REJECTED", 1), TypeError);
  await assert.rejects(reviewRequest("a", "r", "FULFILLED", 1), TypeError);
  await assert.rejects(respondToMatch("a", "m", "ACCEPTED", 1), TypeError);
});

test("request reviews and match responses keep their guarded writes", async t => {
  let writes;
  t.mock.method(db, "send", async ({ input }) => {
    if (input.TransactItems) {
      writes = input.TransactItems;
      return {};
    }
    const status = input.TableName === tables.requests ? "PENDING" : "SUGGESTED";
    return { Item: { id: input.Key.id, organizationId: "o", version: 1, status,
      allocationSource: "DONATION", donationId: "d" } };
  });
  const approved = await reviewRequest("admin", "r", "APPROVED", 1);
  assert.equal(approved.approvedBy, "admin");
  assert.equal(approved.approvedAt, approved.updatedAt);
  assert.equal(writes.at(-1).Put.ExpressionAttributeValues[":expected"], 1);
  const rejected = await reviewRequest("admin", "r", "REJECTED", 1, "Duplicate");
  assert.equal(rejected.rejectionReason, "Duplicate");
  for (const decision of ["CANCELLED", "REJECTED"]) {
    const match = await respondToMatch("actor", "m", decision, 1);
    assert.equal(match.status, decision);
    assert.equal(writes.at(-2).Put.Item.status, decision);
    assert.equal(writes.at(-1).Update.TableName, tables.pickupTasks);
  }
});
