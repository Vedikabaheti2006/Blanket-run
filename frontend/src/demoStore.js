// Browser-only demo: same keys and workflow rules as the original app.
export { hashDemoPassword };
export const KEYS={users:'br_users',session:'br_session',orgs:'br_organizations',donations:'blanketrun_donations',requests:'br_requests',matches:'br_matches',tasks:'br_pickup_tasks',inventory:'br_inventory',distributions:'br_distribution_records',notifications:'blanketrun_notifications'};
export const read=(key,fallback=[])=>{try{const v=JSON.parse(localStorage.getItem(key));return v??fallback}catch{return fallback}};
export const write=(key,value)=>{localStorage.setItem(key,JSON.stringify(value));window.dispatchEvent(new Event('br:update'));};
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
export const donationStatus=d=>d.status==='CANCELLED'||d.status==='EXPIRED'?d.status:Number(d.quantityDelivered||0)>=Number(d.quantity||0)?'COMPLETED':Number(d.quantityAllocated||0)>=Number(d.quantity||0)?'MATCHED':'AVAILABLE';
export const requestStatus=r=>r.status==='REJECTED'||r.status==='CANCELLED'?r.status:Number(r.quantityFulfilled||0)>=Number(r.quantityRequired||0)?'FULFILLED':Number(r.quantityFulfilled||0)>0?'PARTIALLY_FULFILLED':r.status;
export function seed(){
  // No invented records: initialise only the tables used by the frontend.
  Object.entries(KEYS).filter(([name])=>name!=='session').forEach(([,key])=>{if(localStorage.getItem(key)===null)write(key,[])});
}
export function updateVersioned(list,id,patch){return list.map(x=>x.id===id?{...x,...patch,updatedAt:stamp(),version:Number(x.version||1)+1}:x)}
export function saveBundle(entries){
  // Best-effort local demo transaction with rollback on storage failure. Real concurrency/atomicity is implemented with DynamoDB TransactWriteItems.
  const before=entries.map(([key])=>[key,localStorage.getItem(key)]);
  try{entries.forEach(([key,value])=>localStorage.setItem(key,JSON.stringify(value)));window.dispatchEvent(new Event('br:update'))}
  catch(error){before.forEach(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value));throw error}
}

const sameItem=(a,b)=>a.category===b.category&&a.subcategory===b.subcategory&&a.unit===b.unit;
const orgEligibleCollector=(o,d)=>!!o&&o.verificationStatus==='VERIFIED'&&(o.capabilities||[]).includes('DONATION_DISTRIBUTION')&&o.isAcceptingDonations===true&&(o.acceptedCategories||[]).includes(d.category);
const foodUsable=d=>d.category!=='FOOD'||(!d.consumeBefore||new Date(d.consumeBefore).getTime()>Date.now());
export function createDonationMatch(donation,org,quantity){
 if(!orgEligibleCollector(org,donation))throw Error('The organisation must be verified, accepting donations and approved for this category.');
 if(!['PICKUP','DROPOFF','BOTH'].includes(donation.pickupMode))throw Error('Invalid pickup mode.');
 if(donation.status!=='AVAILABLE'||!foodUsable(donation))throw Error('This donation is no longer available.');
 const q=Number(quantity);if(!Number.isInteger(q)||q<=0||q>availableDonation(donation))throw Error('Quantity exceeds the available donation amount.');
 const id=uid(),now=stamp();
 const match={id,allocationSource:'DONATION',organizationId:org.id,donationId:donation.id,allocatedQuantity:q,unit:donation.unit,matchedAt:now,status:'SUGGESTED',createdAt:now,updatedAt:now,version:1};
 const task=donation.pickupMode==='DROPOFF'?null:{id,matchId:id,taskType:'COLLECTION',organizationId:org.id,donationId:donation.id,quantity:q,unit:donation.unit,pickupAddress:donation.pickupAddress,deliveryAddress:org.address,status:'OPEN',createdAt:now,updatedAt:now,version:1};
 saveBundle([[KEYS.matches,[match,...read(KEYS.matches)]],[KEYS.tasks,task?[task,...read(KEYS.tasks)]:read(KEYS.tasks)]]);
 return match;
}
export function claimTask(taskId,volunteer){
 if(!volunteer||volunteer.status!=='ACTIVE'||!(volunteer.roles||[]).includes('VOLUNTEER'))throw Error('An active volunteer account is required.');
 const tasks=read(KEYS.tasks),matches=read(KEYS.matches),donations=read(KEYS.donations),inventory=read(KEYS.inventory),requests=read(KEYS.requests);
 const t=tasks.find(x=>x.id===taskId),m=matches.find(x=>x.id===taskId);if(!t||!m||t.status!=='OPEN'||m.status!=='SUGGESTED')throw Error('This task has already been claimed or is unavailable.');
 const q=Number(t.quantity),now=stamp();
 if(t.taskType==='COLLECTION'){
  const d=donations.find(x=>x.id===t.donationId),o=read(KEYS.orgs).find(x=>x.id===t.organizationId);
  if(!d||!orgEligibleCollector(o,d)||d.status!=='AVAILABLE'||!foodUsable(d)||q>availableDonation(d))throw Error('Donation or receiving organisation is no longer eligible.');
  if(!['PICKUP','BOTH'].includes(d.pickupMode))throw Error('This donation is not available for pickup.');
  const distance=distanceKm(o.location,d.location);if(distance!==null&&distance>Number(o.serviceRadiusKm||25))throw Error('Pickup is outside the organisation service radius.');
  const next={...d,quantityAllocated:Number(d.quantityAllocated||0)+q,status:donationStatus({...d,quantityAllocated:Number(d.quantityAllocated||0)+q}),updatedAt:now,version:Number(d.version||1)+1};
  saveBundle([[KEYS.donations,donations.map(x=>x.id===d.id?next:x)],[KEYS.matches,matches.map(x=>x.id===m.id?{...x,status:'ACCEPTED',respondedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)],[KEYS.tasks,tasks.map(x=>x.id===t.id?{...x,status:'CLAIMED',volunteerId:volunteer.id,claimedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)]]);
 }else{
  const i=inventory.find(x=>x.id===m.inventoryId),r=requests.find(x=>x.id===m.requestId),source=read(KEYS.orgs).find(x=>x.id===m.sourceOrganizationId),dest=read(KEYS.orgs).find(x=>x.id===m.organizationId);
  if(!i||!r||!source||!dest||source.verificationStatus!=='VERIFIED'||!(source.capabilities||[]).includes('DONATION_DISTRIBUTION')||dest.verificationStatus!=='VERIFIED'||!(dest.capabilities||[]).includes('RECIPIENT')||!['APPROVED','PARTIALLY_FULFILLED'].includes(r.status)||!sameItem(i,r)||q>availableInventory(i)||q>Number(r.quantityRequired)-requestAllocated(r))throw Error('Inventory or recipient request is no longer eligible.');
  const ni={...i,quantityReserved:i.quantityReserved+q,quantityAvailable:i.quantityOnHand-(i.quantityReserved+q),lastUpdatedAt:now};
  const nr={...r,quantityReserved:r.quantityReserved+q,quantityAllocated:requestAllocated(r)+q,updatedAt:now,version:Number(r.version||1)+1};
  saveBundle([[KEYS.inventory,inventory.map(x=>x.id===i.id?ni:x)],[KEYS.requests,requests.map(x=>x.id===r.id?nr:x)],[KEYS.matches,matches.map(x=>x.id===m.id?{...x,status:'ACCEPTED',respondedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)],[KEYS.tasks,tasks.map(x=>x.id===t.id?{...x,status:'CLAIMED',volunteerId:volunteer.id,claimedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)]]);
 }
}
export function pickupTask(taskId,volunteerId){
 const tasks=read(KEYS.tasks),t=tasks.find(x=>x.id===taskId);if(!t||t.status!=='CLAIMED'||t.volunteerId!==volunteerId)throw Error('Only the assigned volunteer can confirm this pickup.');const now=stamp();
 if(t.taskType==='DELIVERY'){
  const inventory=read(KEYS.inventory),requests=read(KEYS.requests),m=read(KEYS.matches).find(x=>x.id===taskId),i=inventory.find(x=>x.id===m?.inventoryId),r=requests.find(x=>x.id===t.requestId);if(!i||!r||i.quantityReserved<t.quantity||i.quantityOnHand<t.quantity||r.quantityReserved<t.quantity)throw Error('Reserved stock or request quantity is inconsistent.');
  const ni={...i,quantityOnHand:i.quantityOnHand-t.quantity,quantityReserved:i.quantityReserved-t.quantity,quantityAvailable:i.quantityOnHand-t.quantity-(i.quantityReserved-t.quantity),lastUpdatedAt:now};
  const nr={...r,quantityReserved:r.quantityReserved-t.quantity,quantityInTransit:r.quantityInTransit+t.quantity,quantityAllocated:requestAllocated({...r,quantityReserved:r.quantityReserved-t.quantity,quantityInTransit:r.quantityInTransit+t.quantity}),updatedAt:now,version:r.version+1};
  saveBundle([[KEYS.inventory,inventory.map(x=>x.id===i.id?ni:x)],[KEYS.requests,requests.map(x=>x.id===r.id?nr:x)],[KEYS.tasks,tasks.map(x=>x.id===taskId?{...x,status:'PICKED_UP',pickedUpAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)]]);
 }else saveBundle([[KEYS.tasks,tasks.map(x=>x.id===taskId?{...x,status:'PICKED_UP',pickedUpAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)]]);
}
export function distanceKm(a,b){if(!a||!b||a.latitude==null||a.longitude==null||b.latitude==null||b.longitude==null)return null;const rad=x=>x*Math.PI/180,dl=rad(b.latitude-a.latitude),dn=rad(b.longitude-a.longitude),v=Math.sin(dl/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(dn/2)**2;return 6371*2*Math.atan2(Math.sqrt(v),Math.sqrt(1-v))}
export function confirmCollection(taskId,actorId,organizationId){
 const tasks=read(KEYS.tasks),t=tasks.find(x=>x.id===taskId),d=read(KEYS.donations).find(x=>x.id===t?.donationId);if(!t||t.taskType!=='COLLECTION'||t.status!=='PICKED_UP'||!d||t.organizationId!==organizationId||read(KEYS.users).find(u=>u.id===actorId)?.organizationId!==organizationId)throw Error('Collection is not awaiting receipt.');
 const now=stamp(),inv=read(KEYS.inventory),id=inventoryId(t.organizationId,d.category,d.subcategory,d.unit,d.category==='FOOD'?(d.batchId||d.id):undefined),old=inv.find(x=>x.id===id);const nextItem=old?{...old,quantityOnHand:old.quantityOnHand+t.quantity,quantityAvailable:old.quantityOnHand+t.quantity-old.quantityReserved,...(d.category==='FOOD'?{batchId:d.batchId||d.id,preparedAt:d.preparedAt,consumeBefore:d.consumeBefore,storageCondition:d.storageCondition}:{}),lastUpdatedAt:now}:{id,organizationId:t.organizationId,category:d.category,subcategory:d.subcategory,unit:d.unit,quantityOnHand:t.quantity,quantityReserved:0,quantityAvailable:t.quantity,...(d.category==='FOOD'?{batchId:d.batchId||d.id,preparedAt:d.preparedAt,consumeBefore:d.consumeBefore,storageCondition:d.storageCondition}:{}),lastUpdatedAt:now};
 const updatedDonation={...d,quantityDelivered:d.quantityDelivered+t.quantity,status:donationStatus({...d,quantityDelivered:d.quantityDelivered+t.quantity}),updatedAt:now,version:d.version+1};
 saveBundle([[KEYS.inventory,old?inv.map(x=>x.id===id?nextItem:x):[nextItem,...inv]],[KEYS.donations,read(KEYS.donations).map(x=>x.id===d.id?updatedDonation:x)],[KEYS.tasks,tasks.map(x=>x.id===taskId?{...x,status:'DELIVERED',confirmedBy:actorId,confirmedAt:now,completedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)],[KEYS.matches,read(KEYS.matches).map(x=>x.id===taskId?{...x,status:'COMPLETED',confirmedBy:actorId,confirmedAt:now,respondedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)]]);
}
export function confirmShelterDelivery(taskId,actorId,organizationId){
 const tasks=read(KEYS.tasks),t=tasks.find(x=>x.id===taskId),r=read(KEYS.requests).find(x=>x.id===t?.requestId);if(!t||t.taskType!=='DELIVERY'||t.status!=='PICKED_UP'||!r||r.organizationId!==t.organizationId||t.organizationId!==organizationId||read(KEYS.users).find(u=>u.id===actorId)?.organizationId!==organizationId||r.quantityInTransit<t.quantity)throw Error('Delivery is not awaiting receipt.');const now=stamp(),nr={...r,quantityInTransit:r.quantityInTransit-t.quantity,quantityFulfilled:r.quantityFulfilled+t.quantity,updatedAt:now,version:r.version+1};nr.quantityAllocated=requestAllocated(nr);nr.status=requestStatus(nr);
 const record={id:t.id,pickupTaskId:t.id,matchId:t.matchId,requestId:t.requestId,organizationId:t.sourceOrganizationId,recipientOrganizationId:t.organizationId,recipientType:'SHELTER',quantityDistributed:t.quantity,unit:t.unit,distributionDate:now,confirmedBy:actorId};
 if(read(KEYS.distributions).some(x=>x.id===record.id))throw Error('Distribution receipt already exists.');
 saveBundle([[KEYS.requests,read(KEYS.requests).map(x=>x.id===r.id?nr:x)],[KEYS.tasks,tasks.map(x=>x.id===taskId?{...x,status:'DELIVERED',confirmedBy:actorId,confirmedAt:now,completedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)],[KEYS.matches,read(KEYS.matches).map(x=>x.id===taskId?{...x,status:'COMPLETED',confirmedBy:actorId,confirmedAt:now,updatedAt:now,version:Number(x.version||1)+1}:x)],[KEYS.distributions,[record,...read(KEYS.distributions)]]]);
}
export function cancelTask(taskId,organizationId){
 const tasks=read(KEYS.tasks),t=tasks.find(x=>x.id===taskId),matches=read(KEYS.matches),m=matches.find(x=>x.id===taskId);if(!t||!m||t.organizationId!==organizationId||!['OPEN','CLAIMED'].includes(t.status)||!['SUGGESTED','ACCEPTED'].includes(m.status))throw Error('Only an open or claimed task can be cancelled before pickup.');const now=stamp();
 if(t.status==='CLAIMED'&&t.taskType==='COLLECTION'){
  const donations=read(KEYS.donations),d=donations.find(x=>x.id===t.donationId);if(!d||d.quantityAllocated<t.quantity)throw Error('Donation allocation is inconsistent; cancellation stopped.');const nd={...d,quantityAllocated:d.quantityAllocated-t.quantity,updatedAt:now,version:d.version+1};nd.status=donationStatus(nd);saveBundle([[KEYS.donations,donations.map(x=>x.id===d.id?nd:x)],[KEYS.tasks,tasks.map(x=>x.id===taskId?{...x,status:'CANCELLED',cancelledAt:now,updatedAt:now,version:x.version+1}:x)],[KEYS.matches,matches.map(x=>x.id===taskId?{...x,status:'CANCELLED',updatedAt:now,version:x.version+1}:x)]]);return;
 }
 if(t.status==='CLAIMED'&&t.taskType==='DELIVERY'){
  const inventory=read(KEYS.inventory),requests=read(KEYS.requests),mm=m,i=inventory.find(x=>x.id===mm.inventoryId),r=requests.find(x=>x.id===t.requestId);if(!i||!r||i.quantityReserved<t.quantity||r.quantityReserved<t.quantity)throw Error('Reserved inventory or request quantity is inconsistent; cancellation stopped.');const ni={...i,quantityReserved:i.quantityReserved-t.quantity,quantityAvailable:i.quantityOnHand-(i.quantityReserved-t.quantity),lastUpdatedAt:now};const nr={...r,quantityReserved:r.quantityReserved-t.quantity,quantityAllocated:requestAllocated({...r,quantityReserved:r.quantityReserved-t.quantity}),updatedAt:now,version:r.version+1};saveBundle([[KEYS.inventory,inventory.map(x=>x.id===i.id?ni:x)],[KEYS.requests,requests.map(x=>x.id===r.id?nr:x)],[KEYS.tasks,tasks.map(x=>x.id===taskId?{...x,status:'CANCELLED',cancelledAt:now,updatedAt:now,version:x.version+1}:x)],[KEYS.matches,matches.map(x=>x.id===taskId?{...x,status:'CANCELLED',updatedAt:now,version:x.version+1}:x)]]);return;
 }
 saveBundle([[KEYS.tasks,tasks.map(x=>x.id===taskId?{...x,status:'CANCELLED',cancelledAt:now,updatedAt:now,version:x.version+1}:x)],[KEYS.matches,matches.map(x=>x.id===taskId?{...x,status:'CANCELLED',updatedAt:now,version:x.version+1}:x)]]);
}

export function expireFoodDonations(){
 const now=Date.now(),items=read(KEYS.donations);let changed=false;const next=items.map(d=>{const deadline=d.category==='FOOD'?(d.consumeBefore||d.expiryAt):d.expiryAt;if(deadline&&new Date(deadline).getTime()<=now&&!['CANCELLED','COMPLETED','EXPIRED'].includes(d.status)){changed=true;return {...d,status:'EXPIRED',updatedAt:stamp(),version:Number(d.version||1)+1}}return d});if(changed)write(KEYS.donations,next);
}

async function hashDemoPassword(password,salt){const enc=new TextEncoder();const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:120000,hash:'SHA-256'},key,256);return [...new Uint8Array(bits)].map(x=>x.toString(16).padStart(2,'0')).join('')}
