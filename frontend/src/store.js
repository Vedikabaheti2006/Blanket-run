// FLOW: React reads a snapshot; only the authenticated server changes DynamoDB.
export const KEYS=Object.fromEntries("users session orgs donations requests matches tasks inventory distributions notifications".split(" ").map(key=>[key,key]));
let state={};
let generation=0;
export const checkConnection=()=>post("connection");
export const read=(key,fallback=[])=>state[key]??fallback;
export function write(key,value){
  if(key!=="session" && key!=="notifications")throw Error("Server action required");
  state[key]=value;
  window.dispatchEvent(new Event("br:update"));
}

const apiOrigin=import.meta.env.VITE_API_ORIGIN || (window.location.hostname === "blanketrun-eyb0ql.amplify.app" ? "https://9yfigyik5l.execute-api.ap-south-1.amazonaws.com" : "");
async function post(action,data={}){
  const token=apiOrigin && sessionStorage.getItem("brToken");
  const response=await fetch(apiOrigin+"/api/"+action,{
    method:"POST",headers:{...(token ? {Authorization:"Bearer "+token} : {}),"Content-Type":"application/json","X-BR-User":state.session?.id||""},body:JSON.stringify(data)
  });
  if(!response.headers.get("content-type")?.includes("application/json"))throw Error("Could not connect to BlanketRun. Please try again later.");
  const result=await response.json();
  if(!response.ok)throw Error(result.message||"Request failed.");
  if(apiOrigin && result.token){
    sessionStorage.setItem("brToken",result.token);
    delete result.token;
  }
  if(apiOrigin && (action==="logout" || result.session===null))sessionStorage.removeItem("brToken");
  return result;
}

export async function refresh(action="state",data){
  const ticket=++generation;
  const next=await post(action,data);
  if(ticket!==generation)return state.session;
  if(next.session && next.session.id===state.session?.id){
    next.notifications=state.notifications;
    if(next.session.roles.includes(state.session.role) ||
      (state.session.role==="SHELTER" && next.orgs.some(o=>o.id===next.session.organizationId && o.capabilities.includes("RECIPIENT"))))
      next.session.role=state.session.role;
  }
  state=next;
  window.dispatchEvent(new Event("br:update"));
  return state.session;
}

let saving=false;
export async function saveAction(action,data){
  if(saving)return false;
  saving=true;
  try{
    await post(action,data);
    try{await refresh()}catch{alert("Saved. Reload to refresh the dashboard.")}
    return true;
  }catch(error){
    alert(error.message);
    await refresh().catch(()=>{});
    return false;
  }finally{saving=false}
}

export function createDonationMatch(d,org,qty){
  return saveAction("match",{id:uid(),allocationSource:"DONATION",donationId:d.id,
    organizationId:org.id,allocatedQuantity:qty,unit:d.unit});
}
export const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(16).slice(2)}`;
export const stamp=()=>new Date().toISOString();
export const label=s=>(s||'').toLowerCase().replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
export function notify(userId,title,message,type='UPDATE'){const a=read(KEYS.notifications);a.unshift({id:uid(),userId,title,message,type,isRead:false,createdAt:stamp()});write(KEYS.notifications,a)}
export const location=(latitude,longitude)=>({latitude:Number(latitude),longitude:Number(longitude)});
export const address=(street='',city='',state='',pincode='',country='India')=>({street,city,state,pincode,country});
export const inventoryId=(organizationId,category,subcategory,unit,batchId)=>JSON.stringify(category==='FOOD'?[organizationId,category,subcategory,unit,batchId]:[organizationId,category,subcategory,unit]);
export const availableDonation=d=>Math.max(0,Number(d.quantity||0)-Number(d.quantityAllocated||0));
export const availableInventory=i=>Math.max(0,Number(i.quantityOnHand||0)-Number(i.quantityReserved||0));
export const requestAllocated=r=>Number(r.quantityReserved||0)+Number(r.quantityInTransit||0)+Number(r.quantityFulfilled||0);
export function distanceKm(a,b){if(!a||!b||a.latitude==null||a.longitude==null||b.latitude==null||b.longitude==null)return null;const rad=x=>x*Math.PI/180,dl=rad(b.latitude-a.latitude),dn=rad(b.longitude-a.longitude),v=Math.sin(dl/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dn/2)**2;return 6371*2*Math.atan2(Math.sqrt(v),Math.sqrt(1-v))}
