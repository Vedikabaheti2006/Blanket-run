// FLOW: Delivery ID or organization → confirmed handovers → history or totals by unit
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables, listFilter, queryPage } from "./dynamodb.js";
import { text } from "./donationFields.js";

// Internal lookup. Authorize access before sharing proof or recipient details.
export async function getDistributionById(id) {
  const result = await db.send(new GetCommand({
    TableName: tables.distributionRecords,
    Key: { id: text(id, "distribution ID") },
    ConsistentRead: true,
  }));
  return result.Item ?? null;
}

export async function getDistributions(filters) {
  const { field, value } = listFilter(filters, ["organizationId", "recipientOrganizationId"]);
  return queryPage(tables.distributionRecords, {
    IndexName: field === "organizationId" ? "OrganizationDistributionIndex" : "RecipientDistributionIndex",
    KeyConditionExpression: "#org = :id",
    ExpressionAttributeNames: { "#org": field, "#unit": "unit" },
    ExpressionAttributeValues: { ":id": value },
    ProjectionExpression: "id, pickupTaskId, matchId, requestId, donationId, organizationId, " +
      "recipientOrganizationId, recipientType, quantityDistributed, #unit, distributionDate",
  }, filters.nextKey);
}

export async function getDistributionSummary(organizationId) {
  const totals = new Map();
  const shelters = new Set();
  let deliveries = 0;
  let nextKey;
  do {
    const page = await getDistributions({ organizationId, nextKey });
    for (const record of page.items) {
      const { unit, quantityDistributed, recipientType, recipientOrganizationId } = record;
      totals.set(unit, (totals.get(unit) ?? 0) + quantityDistributed);
      if (recipientType === "SHELTER" && recipientOrganizationId) shelters.add(recipientOrganizationId);
      deliveries++;
    }
    nextKey = page.nextKey;
  } while (nextKey);
  return { deliveries, sheltersServed: shelters.size, totalsByUnit: Object.fromEntries(totals) };
}
