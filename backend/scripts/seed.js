// FLOW: Generate fresh Jaipur records → insert all or none → verify every record by ID.
import { DynamoDBDocumentClient, TransactGetCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { isDeepStrictEqual } from "node:util";
import { jaipurDemo } from "./jaipurDemo.js";
import { local, createLocalTables } from "./localTables.js";

export async function seed(client, demo) {
  const rows = [];
  for (const [TableName, items] of Object.entries(demo)) {
    for (const Item of items) rows.push({ TableName, Item });
  }
  // Never replace existing demo or real data, even on a partial ID collision.
  await client.send(new TransactWriteCommand({
    TransactItems: rows.map(row => ({ Put: { ...row, ConditionExpression: "attribute_not_exists(id)" } })),
  }));
  const result = await client.send(new TransactGetCommand({
    TransactItems: rows.map(({ TableName, Item }) => ({ Get: { TableName, Key: { id: Item.id } } })),
  }));
  for (const [index, row] of rows.entries()) {
    if (!isDeepStrictEqual(result.Responses[index]?.Item, row.Item)) {
      throw new Error("Read-back mismatch in " + row.TableName + " for " + row.Item.id);
    }
  }
  return rows.length;
}

if (import.meta.main) {
  const demo = jaipurDemo();
  for (const [name, rows] of Object.entries(demo)) console.log(name, rows.length);
  const mode = process.argv[2];
  if (!mode) console.log("Preview only. Use --local for an empty DynamoDB Local instance on port 18573.");
  else if (mode === "--local") {
    await createLocalTables();
    console.log("Inserted and verified:", await seed(DynamoDBDocumentClient.from(local), demo));
  } else throw new Error("Expected --local or no arguments.");
}
