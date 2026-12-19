// FLOW: Read the schema's index rows → create the eight tables only on DynamoDB Local.
import { readFileSync } from "node:fs";
import { CreateTableCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";

export const endpoint = "http://127.0.0.1:18573";
export const local = new DynamoDBClient({
  endpoint, region: "ap-south-1", maxAttempts: 1,
  credentials: { accessKeyId: "local", secretAccessKey: "local" },
});

const schema = readFileSync(new URL("../../database/schema.md", import.meta.url), "utf8");
const indexes = new Map();
for (const row of schema.split("\n")) {
  const [, table, name, partition, sort] = row.split("|").map(cell => cell.trim());
  if (!name?.endsWith("Index") || name === "Index") continue;
  if (!indexes.has(table)) indexes.set(table, []);
  const keys = [{ AttributeName: partition, KeyType: "HASH" }];
  if (sort !== "—") keys.push({ AttributeName: sort, KeyType: "RANGE" });
  indexes.get(table).push({ IndexName: name, KeySchema: keys, Projection: { ProjectionType: "ALL" } });
}

export async function createLocalTables() {
  if (indexes.size !== 8 || [...indexes.values()].flat().length !== 15) {
    throw new Error("Expected eight tables and fifteen indexes in schema.md.");
  }
  for (const [TableName, GlobalSecondaryIndexes] of indexes) {
    const fields = new Set(["id"]);
    for (const index of GlobalSecondaryIndexes) {
      for (const key of index.KeySchema) fields.add(key.AttributeName);
    }
    await local.send(new CreateTableCommand({
      TableName, BillingMode: "PAY_PER_REQUEST", GlobalSecondaryIndexes,
      KeySchema: [{ AttributeName: "id", KeyType: "HASH" }],
      AttributeDefinitions: [...fields].map(AttributeName => ({ AttributeName, AttributeType: "S" })),
    }));
  }
}
