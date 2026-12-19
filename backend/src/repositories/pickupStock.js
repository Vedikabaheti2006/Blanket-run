// FLOW: Check the linked offer or request → prepare its counters and stock changes together
import { calculateDistanceKm } from "../../functions/allocateResources/allocation.js";
import { tables } from "./dynamodb.js";
import { getDonationById } from "./donations.js";
import { getOrganizationById } from "./organizations.js";
import { getRequestById } from "./requests.js";
import { getInventoryById, getInventoryItem, inventoryWrite } from "./inventory.js";
import { conflict, insert, replace } from "./transactions.js";

async function verifiedSite(id, roles) {
  const site = await getOrganizationById(id);
  if (site?.verificationStatus !== "VERIFIED" || !roles.every(role => site.capabilities.includes(role))) {
    throw conflict("Organization is not eligible for this assignment.");
  }
  const check = { ConditionCheck: {
    TableName: tables.organizations, Key: { id },
    ConditionExpression: "#version = :version AND verificationStatus = :verified",
    ExpressionAttributeNames: { "#version": "version" },
    ExpressionAttributeValues: { ":version": site.version, ":verified": "VERIFIED" },
  } };
  return { site, check };
}

async function collectionCheck(match, offer, dropoff) {
  const { site, check } = await verifiedSite(match.organizationId, ["DONATION_DISTRIBUTION"]);
  const mode = dropoff ? "DROPOFF" : "PICKUP";
  const expired = [offer.expiryAt, offer.consumeBefore].some(t => t !== undefined && !(Date.parse(t) > Date.now()));
  if (offer.status !== "AVAILABLE" || expired || ![mode, "BOTH"].includes(offer.pickupMode) ||
      !site.isAcceptingDonations || !site.acceptedCategories.includes(offer.category)) {
    throw conflict("Donation or collection point is unavailable.");
  }
  if (!dropoff && !(calculateDistanceKm(offer.location, site.location) <= site.serviceRadiusKm)) {
    throw conflict("Pickup is outside the collection radius.");
  }
  return check;
}

export async function collectionWrites(match, event, now) {
  if (event === "PICKUP") return []; // Items are not NGO stock until receipt.
  const offer = await getDonationById(match.donationId);
  if (!offer || offer.unit !== match.unit) throw conflict("Donation does not match.");
  const q = match.allocatedQuantity;
  const actions = [];
  let { quantityAllocated, quantityDelivered, status } = offer;
  if (event === "CLAIM" || event === "DROPOFF") {
    actions.push(await collectionCheck(match, offer, event === "DROPOFF"));
    quantityAllocated += q;
  }
  if (event === "CANCEL" || event === "RETURN") quantityAllocated -= q;
  if (event === "RECEIVE" || event === "DROPOFF") {
    quantityDelivered += q;
    const item = { ...offer, organizationId: match.organizationId };
    if (offer.category === "FOOD") item.batchId ??= offer.id;
    actions.push(inventoryWrite(await getInventoryItem(item), item, "RECEIVE", q));
  }
  if (!(quantityDelivered <= quantityAllocated && quantityAllocated <= offer.quantity)) {
    throw conflict("Insufficient donation quantity.");
  }
  if (!["CANCELLED", "EXPIRED"].includes(status)) {
    status = quantityAllocated === offer.quantity ? "MATCHED" : "AVAILABLE";
    if (quantityDelivered === offer.quantity) status = "COMPLETED";
  }
  actions.push(replace(tables.donations, offer, { quantityAllocated, quantityDelivered, status }, now));
  return actions;
}

async function deliverySites(source, destination) {
  if (source === destination) {
    return [(await verifiedSite(source, ["DONATION_DISTRIBUTION", "RECIPIENT"])).check];
  }
  const [from, to] = await Promise.all([
    verifiedSite(source, ["DONATION_DISTRIBUTION"]), verifiedSite(destination, ["RECIPIENT"]),
  ]);
  return [from.check, to.check];
}

function requestWrite(request, event, q, now) {
  let { quantityReserved, quantityInTransit, quantityFulfilled, status } = request;
  if (!["APPROVED", "PARTIALLY_FULFILLED"].includes(status)) throw conflict("Request is closed.");
  if (event === "CLAIM") quantityReserved += q;
  if (event === "CANCEL" || event === "PICKUP") quantityReserved -= q;
  if (event === "PICKUP") quantityInTransit += q;
  if (event === "RETURN" || event === "RECEIVE") quantityInTransit -= q;
  if (event === "RECEIVE") quantityFulfilled += q;
  const total = quantityReserved + quantityInTransit + quantityFulfilled;
  if (quantityReserved < 0 || quantityInTransit < 0 || !Number.isSafeInteger(total) || total > request.quantityRequired) {
    throw conflict("Request cannot cover this quantity.");
  }
  if (quantityFulfilled > 0) status = "PARTIALLY_FULFILLED";
  if (quantityFulfilled === request.quantityRequired) status = "FULFILLED";
  const changes = { status, quantityReserved, quantityInTransit, quantityFulfilled };
  if (request.quantityAllocated !== undefined) changes.quantityAllocated = total;
  return replace(tables.requests, request, changes, now);
}

export async function deliveryWrites(match, event, now, actorId, proof) {
  const [stock, request] = await Promise.all([getInventoryById(match.inventoryId), getRequestById(match.requestId)]);
  if (!stock || !request || stock.organizationId !== match.sourceOrganizationId ||
      request.organizationId !== match.organizationId || stock.unit !== match.unit || request.unit !== match.unit ||
      stock.category !== request.category || stock.subcategory !== request.subcategory) {
    throw conflict("Stock and request do not match.");
  }
  const q = match.allocatedQuantity;
  const actions = [requestWrite(request, event, q, now)];
  if (event === "CLAIM") actions.push(...await deliverySites(stock.organizationId, request.organizationId));
  if (event === "RECEIVE") {
    const record = {
      id: match.id, pickupTaskId: match.id, matchId: match.id, requestId: request.id,
      organizationId: stock.organizationId, recipientOrganizationId: request.organizationId,
      recipientType: "SHELTER", quantityDistributed: q, unit: match.unit, confirmedBy: actorId,
      distributionDate: now, createdAt: now,
    };
    if (proof) record.proofUrl = proof;
    actions.push(insert(tables.distributionRecords, record));
  } else {
    const operation = { CLAIM: "RESERVE", CANCEL: "RELEASE", PICKUP: "PICKUP", RETURN: "RETURN" };
    actions.push(inventoryWrite(stock, stock, operation[event], q));
  }
  return actions;
}
