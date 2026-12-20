// FLOW: Read demo tables → filter by authenticated membership → expose only dashboard fields.
import { ScanCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { db, tables } from "../repositories/dynamodb.js";

export async function organization(id) {
  if (!id) return null;
  return (await db.send(new GetCommand({TableName:tables.organizations,Key:{id},ConsistentRead:true}))).Item;
}

// Small hackathon dataset. Paginate even when a table exceeds 1 MB.
async function rows(TableName) {
  let ExclusiveStartKey;
  const result = [];
  do {
    const page = await db.send(new ScanCommand({TableName,ExclusiveStartKey,ConsistentRead:true}));
    result.push(...page.Items);
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return result.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
}

function publicOrg({id,name,displayName,location,organizationTypes,capabilities,acceptedCategories,
  verificationStatus,isAcceptingDonations,serviceRadiusKm}) {
  return {id,name,displayName,location,organizationTypes,capabilities,acceptedCategories,
    verificationStatus,isAcceptingDonations,serviceRadiusKm};
}

export async function dashboard(user) {
  if (!user) return {session:null};
  const admin = user.roles.includes("ADMIN");
  const volunteer = user.roles.includes("VOLUNTEER");
  const orgId = user.roles.includes("ORG_MEMBER") && user.organizationId;
  const orgs = await rows(tables.organizations);
  const own = orgs.find(o=>o.id===orgId);
  const collector = own?.verificationStatus==="VERIFIED" && own.capabilities.includes("DONATION_DISTRIBUTION");
  let role = user.roles.includes("DONOR") ? "DONOR" : "VOLUNTEER";
  if (own) role = own.capabilities.includes("DONATION_DISTRIBUTION") ? "NGO" : "SHELTER";
  if (admin) role = "ADMIN";
  const [users,donations,requests,tasks,matches,inventory,distributions] = await Promise.all([
    admin ? rows(tables.users) : [user], rows(tables.donations),
    orgId || admin ? rows(tables.requests) : [],
    orgId || admin || volunteer ? rows(tables.pickupTasks) : [],
    orgId || admin ? rows(tables.matches) : [],
    collector || admin ? rows(tables.inventory) : [],
    orgId || admin ? rows(tables.distributionRecords) : [],
  ]);
  const involved = row=>admin || !!orgId && (row.organizationId===orgId || row.sourceOrganizationId===orgId);
  for (const d of donations) {
    if (d.status==="AVAILABLE" && [d.expiryAt,d.consumeBefore].some(t=>t && Date.parse(t)<=Date.now()))
      d.status="EXPIRED";
  }
  const visible = donations.filter(d=>admin || d.donorId===user.id ||
    collector && d.status==="AVAILABLE" && own.acceptedCategories.includes(d.category));
  return {
    session:{...user,name:user.fullName,role}, users,
    orgs:orgs.filter(o=>admin || o.id===orgId || o.verificationStatus==="VERIFIED")
      .map(o=>admin || o.id===orgId ? o : publicOrg(o)),
    donations:visible.map(d=>{
      if (admin || d.donorId===user.id) return d;
      const {donorId,donorDisplayName,pickupAddress,location,...item}=d;
      return {...item,donorDisplayName:d.isAnonymous ? undefined : donorDisplayName,
        location:location && {latitude:+location.latitude.toFixed(2),longitude:+location.longitude.toFixed(2)}};
    }),
    requests:requests.filter(r=>involved(r) || collector && ["APPROVED","PARTIALLY_FULFILLED"].includes(r.status)),
    tasks:tasks.filter(t=>involved(t) || volunteer && (t.status==="OPEN" || t.volunteerId===user.id))
      .map(t=>t.status==="OPEN" ? {id:t.id,matchId:t.matchId,taskType:t.taskType,organizationId:t.organizationId,
        sourceOrganizationId:t.sourceOrganizationId,status:t.status,quantity:t.quantity,unit:t.unit,createdAt:t.createdAt} : t),
    matches:matches.filter(involved), inventory:inventory.filter(involved),
    distributions:distributions.filter(d=>involved(d) || !!orgId && d.recipientOrganizationId===orgId),
  };
}
