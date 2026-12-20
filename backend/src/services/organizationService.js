import {
    createOrganization,
    getOrganizationById,
    getVerifiedOrganizations,
    verifyOrganization
} from "../repositories/organizations.js";

export async function registerOrganization(actorId, form) {
    return createOrganization(actorId, form);
}

export async function getOrganization(id) {
    return getOrganizationById(id);
}

export async function listVerifiedOrganizations(nextKey) {
    return getVerifiedOrganizations(nextKey);
}

export async function verifyOrganizationRequest(
    adminId,
    id,
    decision,
    expectedVersion,
    notes = ""
) {
    if (!["VERIFIED", "REJECTED"].includes(decision)) {
        throw new Error("Decision must be VERIFIED or REJECTED");
    }

    return verifyOrganization(adminId, id, decision, expectedVersion, notes);
}