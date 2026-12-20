// FLOW: Check the signed-in user's permissions → run a guarded repository operation.
import { PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { db,tables } from "../repositories/dynamodb.js";
import { updateUser } from "../repositories/users.js";
import { updateDonation,cancelDonation } from "../repositories/donations.js";
import { organizationFields,verifyOrganization } from "../repositories/organizations.js";
import { reviewRequest,cancelRequest } from "../repositories/requests.js";
import { confirmDropoff } from "../repositories/pickups.js";
import { createMatch } from "../repositories/matches.js";
import { claimPickup,markPickedUp,confirmDelivery,cancelPickup } from "../repositories/pickups.js";
import { handler } from "../../functions/api/index.js";
import { organization } from "./dashboard.js";
import { fail } from "./accounts.js";

async function create(user,path,form) {
  const result = await handler({
    rawPath:path,body:JSON.stringify(form),
    requestContext:{http:{method:"POST"},authorizer:{jwt:{claims:{sub:user.id}}}},
  });
  if (result.statusCode>=400) {
    const {message}=JSON.parse(result.body);
    fail(result.statusCode,message || "Submission failed.");
  }
}

async function editOrganization(user,form) {
  const old = await organization(user.organizationId);
  if (!old || old.createdBy!==user.id) fail(403,"Only the registering member can edit.");
  const next = organizationFields(user.id,{...form,capabilities:old.capabilities,organizationTypes:old.organizationTypes});
  await db.send(new PutCommand({
    TableName:tables.organizations,
    Item:{...next,id:old.id,createdAt:old.createdAt,version:old.version+1,verificationStatus:"UNDER_REVIEW"},
    ConditionExpression:"#v = :v",ExpressionAttributeNames:{"#v":"version"},ExpressionAttributeValues:{":v":form.version},
  }));
}

export async function change(user,action,data) {
  const {id,version,decision,notes}=data;
  const actor=user.id;
  const has=role=>user.roles.includes(role);
  if (action==="profile") return updateUser(actor,{fullName:data.fullName},version);
  if (has("DONOR")) {
    if (action==="donate") return create(user,"/donations",data);
    if (action==="editDonation") return updateDonation(actor,id,data.changes,version);
    if (action==="cancelDonation") return cancelDonation(actor,id,version);
  }
  if (has("VOLUNTEER")) {
    if (action==="claim") return claimPickup(actor,id);
    if (action==="pickup") return markPickedUp(actor,id);
  }
  if (has("ORG_MEMBER") && user.organizationId) {
    if (action==="editOrg") return editOrganization(user,data);
    if (action==="cancelRequest") return cancelRequest(actor,id,version);
    if (action==="dropoff") return confirmDropoff(actor,id,{...data,organizationId:user.organizationId});
    if (action==="request") return create(user,"/requests",{...data,organizationId:user.organizationId});
    if (action==="receive") return confirmDelivery(actor,id);
    if (action==="cancelTask") return cancelPickup(actor,id);
    if (action==="match") {
      const org=await organization(user.organizationId);
      const source=data.allocationSource==="DONATION" ? data.organizationId : data.sourceOrganizationId;
      if (source!==org?.id || org.verificationStatus!=="VERIFIED" ||
          !org.capabilities.includes("DONATION_DISTRIBUTION")) fail(403,"Verified collection hub required.");
      return createMatch(data);
    }
  }
  if (has("ADMIN")) {
    if (action==="account" && actor!==id && ["BLOCKED","ACTIVE"].includes(decision)) {
      return db.send(new UpdateCommand({
        TableName:tables.users,Key:{id},
        UpdateExpression:"SET #s=:s, updatedAt=:now, #v=#v+:one",
        ConditionExpression:"#v=:v",
        ExpressionAttributeNames:{"#v":"version","#s":"status"},
        ExpressionAttributeValues:{":s":decision,":now":new Date().toISOString(),":one":1,":v":version},
      }));
    }
    if (action==="review") return reviewRequest(actor,id,decision,version,notes);
    if (action==="verify" && decision==="MORE_INFO_REQUIRED" && notes?.trim()) {
      return db.send(new UpdateCommand({
        TableName:tables.organizations,Key:{id},
        UpdateExpression:"SET verificationStatus=:s, verificationNotes=:n, updatedAt=:now, #v=#v+:one",
        ConditionExpression:"#v=:v AND verificationStatus IN (:p,:r)",
        ExpressionAttributeNames:{"#v":"version"},
        ExpressionAttributeValues:{":s":decision,":n":notes,":now":new Date().toISOString(),":one":1,
          ":v":version,":p":"PENDING",":r":"UNDER_REVIEW"},
      }));
    }
    if (action==="verify") return verifyOrganization(actor,id,decision,version,notes);
  }
  fail(403,"This action is not allowed for your account.");
}
