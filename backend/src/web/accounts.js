// FLOW: Local demo login → server session → active DynamoDB profile.
import { randomUUID, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables } from "../repositories/dynamodb.js";
import { organizationFields } from "../repositories/organizations.js";
import { getUserById } from "../repositories/users.js";

const vault = new DatabaseSync(process.env.BR_LOGIN_FILE || join(homedir(), ".blanketrun-login.sqlite"));
vault.exec("CREATE TABLE IF NOT EXISTS logins(email TEXT PRIMARY KEY, id TEXT UNIQUE, salt TEXT, digest BLOB)");
const sessions = new Map();
const derive = promisify(scrypt);

export function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

async function register({ user, organization }, email, password) {
  const id = randomUUID();
  const org = organization ? organizationFields(id, organization) : null;
  const roles = org ? ["ORG_MEMBER"] : ["DONOR","VOLUNTEER"].filter(role => user.roles?.includes(role));
  if (!roles.length || !user.fullName?.trim()) fail(400, "Name and role required.");
  const now = new Date().toISOString();
  const profile = {
    id, email, fullName:user.fullName.trim(), roles, status:"ACTIVE", version:1,
    accountType:user.accountType === "BUSINESS" ? "BUSINESS" : "INDIVIDUAL",
    createdAt:now, updatedAt:now,
  };
  if (org) profile.organizationId = org.id;
  if (typeof user.phone === "string") profile.phone = user.phone;
  const salt = randomUUID();
  const digest = await derive(password, salt, 64);
  const result = vault.prepare("INSERT OR IGNORE INTO logins VALUES(?,?,?,?)").run(email,id,salt,digest);
  if (!result.changes) fail(409, "Email already registered on this server.");
  const rows = [[tables.users,profile]];
  if (org) rows.push([tables.organizations,org]);
  try {
    await db.send(new TransactWriteCommand({
      TransactItems:rows.map(([TableName,Item]) => ({Put:{TableName, Item, ConditionExpression:"attribute_not_exists(id)"}})),
    }));
  } catch (error) {
    vault.prepare("DELETE FROM logins WHERE id=?").run(id);
    throw error;
  }
  return id;
}

export async function authenticate(action, input, response) {
  const email = String(input.user?.email || input.email || "").trim().toLowerCase();
  const password = input.password;
  if (!/^\S+@\S+\.\S+$/.test(email) || typeof password !== "string" || password.length < 8)
    fail(400, "Enter a valid email and a password of at least eight characters.");
  let id;
  if (action === "register") id = await register(input,email,password);
  else {
    const row = vault.prepare("SELECT * FROM logins WHERE email=?").get(email);
    if (!row || !timingSafeEqual(row.digest,await derive(password,row.salt,64))) fail(401,"Invalid login.");
    id = row.id;
  }
  const token = randomBytes(32).toString("hex");
  sessions.set(token,{id,until:Date.now()+8*3600000});
  response.setHeader("Set-Cookie","brSession="+token+"; HttpOnly; SameSite=Strict; Path=/api; Max-Age=28800");
  return token;
}

export function logout(token,response) {
  sessions.delete(token);
  response.setHeader("Set-Cookie","brSession=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0");
}

export async function currentUser(token) {
  const session = sessions.get(token);
  if (!session || session.until < Date.now()) return null;
  const user = await getUserById(session.id);
  if (user?.status !== "ACTIVE") fail(403,"Account unavailable.");
  return user;
}
