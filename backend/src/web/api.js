// FLOW: Same-origin loopback request → session → database action or dashboard.
import { authenticate,currentUser,fail,logout } from "./accounts.js";
import { change } from "./actions.js";
import { dashboard } from "./dashboard.js";
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { db,tables } from "../repositories/dynamodb.js";

export async function api(req,res) {
  res.setHeader("Content-Type","application/json");
  res.setHeader("Cache-Control","no-store");
  try {
    const host=req.headers.host;
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
        !["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress) ||
        req.headers.origin!=="http://"+host || req.method!=="POST" ||
        req.headers["content-type"]!=="application/json") fail(403,"Use the local BlanketRun app.");
    let body="";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body+=chunk;
      if (body.length>100000) fail(413,"Request too large.");
    }
    const data=JSON.parse(body);
    const action=req.url.slice(1);
    if (action==="connection") {
      await db.send(new GetCommand({TableName:tables.users,Key:{id:"blanketrun-readonly-probe"},ProjectionExpression:"id"}));
      const custom=process.env.AWS_ENDPOINT_URL_DYNAMODB || process.env.AWS_ENDPOINT_URL;
      return res.end(JSON.stringify({database:custom ? "Custom DynamoDB endpoint" : "AWS DynamoDB · "+await db.config.region()}));
    }
    let token=req.headers.cookie?.match(/(?:^|; *)brSession=([a-f0-9]+)/)?.[1];
    if (action==="logout") {
      logout(token,res);
      return res.end('{"session":null}');
    }
    if (action==="register" || action==="login") token=await authenticate(action,data,res);
    const user=await currentUser(token);
    if (["state","register","login"].includes(action)) {
      return res.end(JSON.stringify(await dashboard(user)));
    }
    if (!user) fail(401,"Sign in again.");
    await change(user,action,data);
    res.end('{"ok":true}');
  } catch (error) {
    const conflict=["ConditionalCheckFailedException","TransactionCanceledException"].includes(error.name);
    res.statusCode=conflict ? 409 : error.statusCode || (error instanceof TypeError || error instanceof SyntaxError ? 400 : 500);
    if (res.statusCode>=500) console.error("BlanketRun API:",error.name,error.message);
    const message=conflict ? "Record changed or unavailable. Refresh and try again." :
      res.statusCode>=500 ? "Backend unavailable. Check the server console and AWS login." : error.message;
    res.end(JSON.stringify({message}));
  }
}
