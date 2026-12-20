
import {
    getPickupById,
    getPickups,
    claimPickup as claimPickupRepo,
    markPickedUp as markPickedUpRepo,
    confirmDelivery as confirmDeliveryRepo,
    cancelPickup as cancelPickupRepo,
    confirmReturn as confirmReturnRepo,
    confirmDropoff as confirmDropoffRepo
} from "../repositories/pickups.js";

function fail(message, statusCode = 400) {
    throw Object.assign(new Error(message), { statusCode });
}

function requireActor(actorId) {
    if (!actorId) fail("Authentication required", 401);
}

export async function getPickup(id) {
    if (!id) fail("Pickup ID is required");
    const pickup = await getPickupById(id);
    if (!pickup) fail("Pickup not found", 404);
    return pickup;
}

export async function listPickups(filters = {}) {
    if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
        fail("Invalid pickup filters");
    }

    if (!filters.status && !filters.volunteerId && !filters.organizationId) {
        fail("Provide status, volunteerId or organizationId");
    }

    if (filters.status && filters.status !== "OPEN") {
        fail("Only OPEN status filtering is supported");
    }

    return getPickups(filters);
}

export async function claimPickup(actorId, assignmentId, details = {}) {
    requireActor(actorId);
    if (!assignmentId) fail("Pickup assignment ID is required");
    return claimPickupRepo(actorId, assignmentId, details);
}

export async function markPickedUp(actorId, id, pickupProofUrl) {
    requireActor(actorId);
    if (!id) fail("Pickup ID is required");
    return markPickedUpRepo(actorId, id, pickupProofUrl);
}

export async function confirmDelivery(actorId, id, deliveryProofUrl) {
    requireActor(actorId);
    if (!id) fail("Pickup ID is required");
    return confirmDeliveryRepo(actorId, id, deliveryProofUrl);
}

export async function cancelPickup(actorId, id) {
    requireActor(actorId);
    if (!id) fail("Pickup ID is required");
    return cancelPickupRepo(actorId, id);
}

export async function confirmReturn(actorId, id) {
    requireActor(actorId);
    if (!id) fail("Pickup ID is required");
    return confirmReturnRepo(actorId, id);
}

export async function confirmDropoff(actorId, receiptId, form) {
    requireActor(actorId);
    if (!receiptId) fail("Receipt ID is required");

    if (!form || typeof form !== "object" || Array.isArray(form)) {
        fail("Invalid drop-off details");
    }

    return confirmDropoffRepo(actorId, receiptId, form);
}
