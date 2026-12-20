// FLOW: Launch an empty in-memory database → exercise repositories → stop only this Java process.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { ListTablesCommand } from "@aws-sdk/client-dynamodb";
import { endpoint, local, createLocalTables } from "./localTables.js";

const dir = process.env.DYNAMODB_LOCAL_DIR || join(tmpdir(), "blanketrun-ddb-local");
if (!existsSync(join(dir, "DynamoDBLocal.jar"))) throw new Error("Set DYNAMODB_LOCAL_DIR to the extracted DynamoDB Local folder.");
Object.assign(process.env, {
  AWS_ENDPOINT_URL_DYNAMODB: endpoint, AWS_REGION: "ap-south-1",
  AWS_ACCESS_KEY_ID: "local", AWS_SECRET_ACCESS_KEY: "local",
});
delete process.env.AWS_PROFILE;
delete process.env.AWS_SESSION_TOKEN;
try {
  await local.send(new ListTablesCommand({}));
  throw new Error("Port 18573 is in use. Refusing to run checks on an existing database.");
} catch (error) {
  if (error.code !== "ECONNREFUSED") throw error;
}
const java = spawn("java", ["-Djava.library.path=./DynamoDBLocal_lib", "-jar", "DynamoDBLocal.jar",
  "-inMemory", "-sharedDb", "-port", "18573"], { cwd: dir, windowsHide: true, stdio: "inherit" });
try {
  for (let attempt = 0; ; attempt++) {
    if (java.exitCode !== null) throw new Error("DynamoDB Local failed to start.");
    try {
      await local.send(new ListTablesCommand({}));
      break;
    } catch (error) {
      if (attempt >= 40 || error.code !== "ECONNREFUSED") throw error;
      await wait(400);
    }
  }
  const { db } = await import("../src/repositories/dynamodb.js");
  // Refuse any request not addressed to the local emulator, even with SDK overrides.
  db.middlewareStack.add(next => args => {
    const { hostname, port, protocol } = args.request;
    if (protocol + "//" + hostname + ":" + port !== endpoint) throw new Error("Non-local endpoint blocked.");
    return next(args);
  }, { step: "build", name: "localOnly" });
  await createLocalTables();
  await import("./repositoryChecks.js");
  await import("./webChecks.js");
  await import("./cloudChecks.js");
} finally {
  java.kill();
  local.destroy();
}
