// FLOW: Run Lambda events against an isolated local authentication table.
import assert from "node:assert/strict";
import { CreateTableCommand } from "@aws-sdk/client-dynamodb";
import { local } from "./localTables.js";

if (process.env.AWS_ENDPOINT_URL_DYNAMODB!=="http://127.0.0.1:18573") throw Error("Local only");
process.env.BR_AUTH_TABLE="BlanketRunAuth";
process.env.BR_ORIGIN="https://blanketrun-eyb0ql.amplify.app";
await local.send(new CreateTableCommand({
  TableName:process.env.BR_AUTH_TABLE,BillingMode:"PAY_PER_REQUEST",
  KeySchema:[{AttributeName:"id",KeyType:"HASH"}],
  AttributeDefinitions:[{AttributeName:"id",AttributeType:"S"}]
}));
const {handler}=await import("../functions/api/index.js");
async function call(action,data={},token="",expected=200,origin=process.env.BR_ORIGIN){
  const result=await handler({rawPath:"/api/"+action,requestContext:{http:{method:"POST"}},
    headers:{origin,authorization:"Bearer "+token},body:JSON.stringify(data)});
  assert.equal(result.statusCode,expected,action+": "+result.body.slice(0,80));
  return JSON.parse(result.body);
}
const email="cloud@example.test", password="local-only-test";
const input={user:{fullName:"Cloud test",email,roles:["DONOR","ADMIN"]},password};
await call("connection",{},"",403,"https://invalid.example");
await call("connection");
const first=await call("register",input);
assert.deepEqual(first.session.roles,["DONOR"]);
await call("register",input,"",409);
await call("login",{email,password:"incorrect"},"",401);
const second=await call("login",{email,password});
await call("verify",{},first.token,403);
await call("donate",{title:"Cloud blankets",category:"BLANKETS",subcategory:"WINTER_BLANKET",
  unit:"PIECES",condition:"GOOD",quantity:3,pickupMode:"PICKUP",location:{latitude:26.91,longitude:75.81}},first.token);
assert.equal((await call("state",{},second.token)).donations[0].quantity,3);
await call("logout",{},first.token);
assert.equal((await call("state",{},first.token)).session,null);
assert.equal((await call("state",{},second.token)).session.id,first.session.id);
console.log("Lambda local: registration, login, authorization, cross-session donation and logout passed.");
