import {
    createOrganization as createOrganizationRepo,
    getOrganizationById,
    getVerifiedOrganizations,
    verifyOrganization as verifyOrganizationRepo
} from "../repositories/organizations.js";

function fail(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    throw error;
}

function requireActor(actorId) {
    if (!actorId) fail("Authentication required", 401);
}

export async function registerOrganization(actorId, form) {
    requireActor(actorId);

    if (!form || typeof form !== "object" || Array.isArray(form)) {
        fail("Invalid organization form");
    }

    const required = [
        "name",
        "displayName",
        "organizationTypes",
        "capabilities",
        "acceptedCategories",
        "location"
    ];

    for (const field of required) {
        if (form[field] === undefined || form[field] === null || form[field] === "") {
            fail(`${field} is required`);
        }
    }

    if (!Array.isArray(form.organizationTypes) ||
        !Array.isArray(form.capabilities) ||
        !Array.isArray(form.acceptedCategories)) {
        fail("Organization types, capabilities and accepted categories must be arrays");
    }

    return await createOrganizationRepo(actorId, form);
}

export async function getOrganization(id) {
    if (!id) fail("Organization ID is required");

    const organization = await getOrganizationById(id);

    if (!organization) {
        fail("Organization not found", 404);
    }

    return organization;
}

export async function listVerifiedOrganizations(nextKey) {
    return await getVerifiedOrganizations(nextKey);
}

export async function verifyOrganizationAccount(
    adminId,
    organizationId,
    decision,
    expectedVersion,
    notes
) {
    requireActor(adminId);

    if (!organizationId) fail("Organization ID is required");

    if (!["VERIFIED", "REJECTED", "MORE_INFO_REQUIRED"].includes(decision)) {
        fail("Invalid verification decision");
    }

    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        fail("Valid expectedVersion is required");
    }

    return await verifyOrganizationRepo(
        adminId,
        organizationId,
        decision,
        expectedVersion,
        notes
    );
}