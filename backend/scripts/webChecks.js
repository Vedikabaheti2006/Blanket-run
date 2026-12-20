// FLOW: Exercise the browser API against the disposable local database only.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { db,tables } from "../src/repositories/dynamodb.js";

if (import.meta.main || process.env.AWS_ENDPOINT_URL_DYNAMODB!=="http://127.0.0.1:18573")
  throw Error("Run via checkLocal.js only.");
process.env.BR_LOGIN_FILE=":memory:";
const {api}=await import("../src/web/api.js");
const server=createServer(api).listen(0,"127.0.0.1");
await once(server,"listening");
const origin="http://127.0.0.1:"+server.address().port;

function browser(){
  let cookie="";
  return async (action,data={},expected=200)=>{
    const response=await fetch(origin+"/"+action,{
      method:"POST",headers:{origin,cookie,"Content-Type":"application/json"},body:JSON.stringify(data),
    });
    if(response.headers.has("set-cookie")) cookie=response.headers.get("set-cookie").split(";")[0];
    const result=await response.json();
    assert.equal(response.status,expected,action+": "+result.message);
    return result;
  };
}
const password="only-a-test";
function signup(name,roles,organization){
  return {password,user:{email:name+"@example.test",fullName:name,roles},organization};
}

try{
  const donor=browser(),driver=browser(),hub=browser(),admin=browser(),shelter=browser();
  await donor("donate",{},401);
  const profile=await donor("register",signup("giver",["DONOR","ADMIN"]));
  assert.deepEqual(profile.session.roles,["DONOR"]);
  await donor("logout");
  await donor("login",{email:"giver@example.test",password:"incorrect"},401);
  await donor("login",{email:"giver@example.test",password});
  const location={latitude:26.91,longitude:75.81};
  const item={category:"BLANKETS",subcategory:"WINTER_BLANKET",unit:"PIECES",title:"Test blankets"};
  await donor("donate",{...item,condition:"GOOD",quantity:5,pickupMode:"PICKUP",location,donorId:"fake"});
  const donation=(await donor("state")).donations[0];
  assert.equal(donation.donorId,profile.session.id);
  const coordinator=await admin("register",signup("reviewer",["DONOR"]));
  // Only the local test fixture can promote an account.
  await db.send(new UpdateCommand({TableName:tables.users,Key:{id:coordinator.session.id},
    UpdateExpression:"SET #r=:r",ExpressionAttributeNames:{"#r":"roles"},ExpressionAttributeValues:{":r":["ADMIN"]}}));
  const org={name:"Test NGO",displayName:"Test NGO",location,organizationTypes:["NGO"],
    acceptedCategories:["BLANKETS"],capabilities:["DONATION_DISTRIBUTION"],isAcceptingDonations:true};
  const source=(await hub("register",signup("hub",[],org))).session.organizationId;
  const destination=(await shelter("register",signup("shelter",[],{...org,organizationTypes:["SHELTER"],capabilities:["RECIPIENT"]}))).session.organizationId;
  for(const id of [source,destination])await admin("verify",{id,version:1,decision:"VERIFIED"});
  await driver("register",signup("driver",["VOLUNTEER"]));
  const match={id:"web-collection",allocationSource:"DONATION",organizationId:source,
    donationId:donation.id,allocatedQuantity:5,unit:item.unit};
  await hub("match",match);
  async function deliver(id,recipient){
    await driver("claim",{id});
    await driver("pickup",{id});
    await recipient("receive",{id});
  }
  await deliver(match.id,hub);
  const stock=(await hub("state")).inventory[0];
  assert.equal(stock.quantityOnHand,5);
  await shelter("request",{...item,urgency:"HIGH",quantityRequired:5});
  const request=(await shelter("state")).requests[0];
  await admin("review",{id:request.id,version:1,decision:"APPROVED"});
  await hub("match",{id:"web-delivery",allocationSource:"INVENTORY",organizationId:destination,
    sourceOrganizationId:source,inventoryId:stock.id,requestId:request.id,allocatedQuantity:5,unit:item.unit});
  await deliver("web-delivery",shelter);
  assert.equal((await shelter("state")).requests[0].quantityFulfilled,5);
  assert.equal((await hub("state")).inventory[0].quantityOnHand,0);
  console.log("Web API: login, roles, donation, collection, inventory, request, delivery passed.");
} finally {
  server.close();
}
