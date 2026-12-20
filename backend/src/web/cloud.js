// FLOW: API Gateway → validate browser session → run the same role checks as the local demo.
import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { GetCommand, PutCommand, DeleteCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables } from "../repositories/dynamodb.js";
import { getUserById } from "../repositories/users.js";
import { registration, fail } from "./accounts.js";
import { dashboard } from "./dashboard.js";
import { change } from "./actions.js";

const derive = promisify(scrypt);
const TableName = process.env.BR_AUTH_TABLE;
const hash = value => createHash("sha256").update(value).digest("hex");
const now = () => Math.floor(Date.now()/1000);

async function read(id) {
  return (await db.send(new GetCommand({TableName,Key:{id},ConsistentRead:true}))).Item;
}

async function signIn(action,input) {
  const email=String(input.user?.email || input.email || "").trim().toLowerCase();
  const password=input.password;
  if (email.length>254 || !/^\S+@\S+\.\S+$/.test(email) || typeof password!=="string" || password.length<8)
    fail(400,"Enter a valid email and a password of at least eight characters.");
  const key="login#"+hash(email);
  if (action==="login") {
    const row=await read(key);
    const digest=await derive(password,row?.salt || randomUUID(),64);
    if (!row || !timingSafeEqual(row.digest,digest)) fail(401,"Invalid login.");
    return row.userId;
  }
  const {id,profile,org}=registration(input,email);
  const salt=randomUUID();
  const digest=await derive(password,salt,64);
  const rows=[[TableName,{id:key,userId:id,salt,digest}],[tables.users,profile]];
  if (org) rows.push([tables.organizations,org]);
  await db.send(new TransactWriteCommand({
    TransactItems:rows.map(([TableName,Item])=>({Put:{TableName,Item,ConditionExpression:"attribute_not_exists(id)"}}))
  }));
  return id;
}

async function run(action,data,headers) {
  if (action==="connection") {
    await read("probe");
    return {database:"AWS DynamoDB · "+await db.config.region()};
  }
  const bearer=headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  const key=bearer && "session#"+hash(bearer);
  if (action==="logout") {
    if (key) await db.send(new DeleteCommand({TableName,Key:{id:key}}));
    return {session:null};
  }
  const signingIn=action==="login" || action==="register";
  const session=!signingIn && key && await read(key);
  const id=signingIn ? await signIn(action,data) : session?.expiresAt>now() ? session.userId : null;
  // Shared time buckets also catch edits made outside this Lambda.
  const revision=Math.floor(now()/30);
  if (action==="revision") return {id,revision};
  if (!id && action==="state") return {session:null};
  if (!id) fail(401,"Sign in again.");
  const user=await getUserById(id);
  if (user?.status!=="ACTIVE") fail(403,"Account unavailable.");
  if (signingIn) {
    const snapshot=await dashboard(user);
    const token=randomBytes(32).toString("hex");
    await db.send(new PutCommand({TableName,Item:{id:"session#"+hash(token),userId:id,expiresAt:now()+28800}}));
    return {...snapshot,revision,token};
  }
  if (action==="state") return {...await dashboard(user),revision};
  if (headers["x-br-user"] && headers["x-br-user"]!==id) fail(409,"Account changed.");
  await change(user,action,data);
  return {ok:true};
}

export async function handler(event) {
  const headers={"Content-Type":"application/json","Cache-Control":"no-store"};
  const reply=(statusCode,data)=>({statusCode,headers,body:JSON.stringify(data)});
  if (event.rawPath==="/health") return reply(200,{success:true,message:"BlanketRun API is running"});
  const origin=event.headers?.origin;
  if (!origin || origin!==process.env.BR_ORIGIN) return reply(403,{message:"Origin not allowed."});
  headers["Access-Control-Allow-Origin"]=origin;
  headers["Access-Control-Allow-Headers"]="Authorization,Content-Type,X-BR-User";
  headers["Access-Control-Allow-Methods"]="POST,OPTIONS";
  const method=event.requestContext?.http?.method;
  if (method==="OPTIONS") return reply(200,{});
  const action=event.rawPath?.match(/^\/api\/([a-zA-Z]+)$/)?.[1];
  if (!action || method!=="POST") return reply(404,{message:"API route not found"});
  if (!TableName || Object.values(tables).includes(TableName)) return reply(503,{message:"Authentication storage unavailable."});
  if (event.body?.length>100000) return reply(413,{message:"Request too large."});
  try {
    return reply(200,await run(action,JSON.parse(event.body || "{}"),event.headers));
  } catch (error) {
    if (["ConditionalCheckFailedException","TransactionCanceledException"].includes(error.name))
      return reply(409,{message:"Record already exists or changed. Please refresh."});
    if (error.statusCode>=400 && error.statusCode<500) return reply(error.statusCode,{message:error.message});
    if (error instanceof SyntaxError || error instanceof TypeError) return reply(400,{message:"Invalid request."});
    console.error("BlanketRun request failed",error.name);
    return reply(500,{message:"Backend unavailable."});
  }
}
