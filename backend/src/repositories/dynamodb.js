// FLOW: AWS configuration → DynamoDB client → shared document client
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";

export const tables = {
  users: process.env.USERS_TABLE || "Users",
  organizations: process.env.ORGANIZATIONS_TABLE || "Organizations",
  donations: process.env.DONATIONS_TABLE || "BlanketRun",
  requests: process.env.REQUESTS_TABLE || "Requests",
  matches: process.env.MATCHES_TABLE || "Matches",
  pickupTasks: process.env.PICKUP_TASKS_TABLE || "PickupTasks",
  inventory: process.env.INVENTORY_TABLE || "Inventory",
  distributionRecords: process.env.DISTRIBUTION_RECORDS_TABLE || "DistributionRecords",
};

// The SDK reads the region and credentials from local AWS settings or Lambda.
const client = new DynamoDBClient({});
export const db = DynamoDBDocumentClient.from(client);

export function listFilter(filters, allowed, fallback) {
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) throw new TypeError("Invalid filters.");
  const keys = Object.keys(filters).filter(key => key !== "nextKey");
  if (!keys.length && fallback) return fallback;
  if (keys.length !== 1 || !allowed.includes(keys[0])) {
    throw new TypeError("Choose one filter: " + allowed.join(", "));
  }
  const field = keys[0];
  const value = filters[field];
  if (typeof value !== "string" || !value.trim()) throw new TypeError("Invalid " + field);
  return { field, value: value.trim() };
}

export async function queryPage(table, query, nextKey) {
  const result = await db.send(new QueryCommand({
    TableName: table, ScanIndexForward: false, Limit: 50, ...query,
    ExclusiveStartKey: nextKey ?? undefined,
  }));
  return { items: result.Items ?? [], nextKey: result.LastEvaluatedKey ?? null };
}
