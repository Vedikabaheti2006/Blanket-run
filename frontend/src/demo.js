// FLOW: Use the shared React screens with the original browser-only demo records.
import {KEYS,read,write,saveBundle,seed,stamp,updateVersioned,hashDemoPassword,
  expireFoodDonations,claimTask,pickupTask,cancelTask,confirmCollection,
  confirmShelterDelivery,inventoryId,donationStatus,availableDonation} from './demoStore';
export * from './demoStore';

const credentials='br_demo_auth_credentials';
export const loginNote='Local demo only. Use a test password. Accounts and records stay in this browser.';
export const checkConnection=async()=>({database:'Local demo · This browser only'});
const find=(key,id)=>read(key).find(row=>row.id===id);
const prepend=(key,item)=>[key,[item,...read(key)]];

export async function refresh(action='state',data={}){
  if(action==='logout'){
    localStorage.removeItem(KEYS.session);
    window.dispatchEvent(new Event('br:update'));
    return null;
  }
  if(action==='state'){
    seed();
    expireFoodDonations();
    return read(KEYS.session,null);
  }
  const email=(data.email||data.user.email).trim().toLowerCase();
  let user=read(KEYS.users).find(u=>u.email.toLowerCase()===email);
  if(action==='register'){
    if(user)throw Error('This email is already registered in this browser.');
    user=data.user;
    const salt=crypto.randomUUID();
    const hash=await hashDemoPassword(data.password,salt);
    const rows=[prepend(KEYS.users,user),prepend(credentials,{email,salt,hash})];
    if(data.organization)rows.push(prepend(KEYS.orgs,data.organization));
    saveBundle(rows);
  }else{
    const entry=read(credentials).find(c=>c.email===email);
    if(!user||!entry||await hashDemoPassword(data.password,entry.salt)!==entry.hash)
      throw Error('Incorrect email or password. Use an account created in this browser.');
  }
  if(user.status!=='ACTIVE')throw Error('Account unavailable.');
  let role=user.roles.includes('DONOR')?'DONOR':'VOLUNTEER';
  if(user.roles.includes('ORG_MEMBER')){
    const org=find(KEYS.orgs,user.organizationId);
    role=org?.capabilities.includes('DONATION_DISTRIBUTION')?'NGO':'SHELTER';
  }
  if(user.roles.includes('ADMIN'))role='ADMIN';
  return {...user,name:user.fullName,role};
}

function dropoff(data,organizationId,actor){
  const donation=find(KEYS.donations,data.donationId);
  const q=data.allocatedQuantity;
  if(!Number.isInteger(q)||q<1||q>availableDonation(donation))throw Error('Invalid quantity.');
  const {category,subcategory,unit,preparedAt,consumeBefore,storageCondition}=donation;
  if(consumeBefore&&Date.parse(consumeBefore)<=Date.now())throw Error('This batch has expired.');
  const batchId=category==='FOOD'?donation.batchId||donation.id:undefined;
  const id=inventoryId(organizationId,category,subcategory,unit,batchId);
  const old=find(KEYS.inventory,id);
  const now=stamp();
  const stock={id,organizationId,category,subcategory,unit,batchId,preparedAt,consumeBefore,
    storageCondition,quantityReserved:0,...old,quantityOnHand:(old?.quantityOnHand||0)+q,lastUpdatedAt:now};
  stock.quantityAvailable=stock.quantityOnHand-stock.quantityReserved;
  const updated={quantityAllocated:donation.quantityAllocated+q,quantityDelivered:donation.quantityDelivered+q};
  updated.status=donationStatus({...donation,...updated});
  const match={...data,organizationId,allocationSource:'DONATION',confirmedBy:actor,confirmedAt:now,
    matchedAt:now,createdAt:now,updatedAt:now,status:'COMPLETED',version:1};
  saveBundle([prepend(KEYS.matches,match),[KEYS.inventory,[stock,...read(KEYS.inventory).filter(i=>i.id!==id)]],
    [KEYS.donations,updateVersioned(read(KEYS.donations),donation.id,updated)]]);
}

function applyAction(action,data){
  const {id,decision,notes}=data;
  const {id:actor,organizationId}=read(KEYS.session,null);
  const patch=(key,fields)=>write(key,updateVersioned(read(key),id,fields));
  switch(action){
    case 'donate':return saveBundle([prepend(KEYS.donations,data)]);
    case 'request':return saveBundle([prepend(KEYS.requests,data)]);
    case 'editDonation':return patch(KEYS.donations,data.changes);
    case 'cancelDonation':return patch(KEYS.donations,{status:'CANCELLED'});
    case 'cancelRequest':return patch(KEYS.requests,{status:'CANCELLED'});
    case 'profile':{
      const session=read(KEYS.session);
      saveBundle([[KEYS.users,updateVersioned(read(KEYS.users),actor,{fullName:data.fullName})],
        [KEYS.session,{...session,name:data.fullName,fullName:data.fullName,version:session.version+1}]]);
      return;
    }
    case 'account':return patch(KEYS.users,{status:decision});
    case 'editOrg':return patch(KEYS.orgs,data);
    case 'verify':return patch(KEYS.orgs,{verificationStatus:decision,verificationNotes:notes,
      verifiedBy:actor,verifiedAt:decision==='VERIFIED'?stamp():undefined});
    case 'review':return patch(KEYS.requests,decision==='APPROVED'?
      {status:decision,approvedAt:stamp(),approvedBy:actor}:{status:decision,rejectionReason:notes});
    case 'dropoff':return dropoff(data,organizationId,actor);
    case 'match':{
      const task={...data,matchId:id,taskType:'DELIVERY',quantity:data.allocatedQuantity,status:'OPEN',
        pickupAddress:find(KEYS.orgs,organizationId)?.address,deliveryAddress:find(KEYS.orgs,data.organizationId)?.address};
      return saveBundle([prepend(KEYS.matches,data),prepend(KEYS.tasks,task)]);
    }
    case 'claim':return claimTask(id,find(KEYS.users,actor));
    case 'pickup':return pickupTask(id,actor);
    case 'cancelTask':return cancelTask(id,organizationId);
    case 'receive':return find(KEYS.tasks,id).taskType==='COLLECTION'?
      confirmCollection(id,actor,organizationId):confirmShelterDelivery(id,actor,organizationId);
    default:throw Error('Unknown demo operation.');
  }
}

export async function saveAction(action,data){
  try{applyAction(action,data);return true}
  catch(error){alert(error.message);return false}
}
