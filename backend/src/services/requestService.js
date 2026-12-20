import {
    createRequest as createRequestRepo,
    getRequestById,
    getRequests as getRequestsRepo,
    reviewRequest as reviewRequestRepo,
    updateRequest as updateRequestRepo,
    cancelRequest as cancelRequestRepo
} from "../repositories/requests.js";

const URGENCIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

function fail(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    throw error;
}

function requireActor(actorId) {
    if (!actorId) fail("Authentication required", 401);
}

export async function createRequest(actorId, form) {
    requireActor(actorId);

    if (!form || typeof form !== "object" || Array.isArray(form)) {
        fail("Invalid request form");
    }

    const required = [
        "organizationId",
        "category",
        "unit",
        "title",
        "quantityRequired",
        "urgency"
    ];

    for (const field of required) {
        if (form[field] === undefined || form[field] === null || form[field] === "") {
            fail(`${field} is required`);
        }
    }

    if (typeof form.quantityRequired !== "number" ||
        !Number.isFinite(form.quantityRequired) ||
        form.quantityRequired <= 0) {
        fail("Required quantity must be positive");
    }

    if (!URGENCIES.includes(form.urgency)) {
        fail("Invalid urgency");
    }

    return await createRequestRepo(actorId, form);
}

export async function getRequest(id) {
    if (!id) fail("Request ID is required");

    const request = await getRequestById(id);

    if (!request) fail("Request not found", 404);

    return request;
}

export async function listRequests(filters) {
    if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
        fail("Request filters are required");
    }

    if (!filters.organizationId && !filters.status) {
        fail("Provide organizationId or status to list requests");
    }

    return await getRequestsRepo(filters);
}

export async function reviewRequest(
    adminId,
    id,
    decision,
    expectedVersion,
    reason
) {
    requireActor(adminId);

    if (!["APPROVED", "REJECTED"].includes(decision)) {
        fail("Invalid review decision");
    }

    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        fail("Valid expectedVersion is required");
    }

    return await reviewRequestRepo(
        adminId,
        id,
        decision,
        expectedVersion,
        reason
    );
}

export async function updateRequest(actorId, id, changes, expectedVersion) {
    requireActor(actorId);

    if (!id) fail("Request ID is required");

    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        fail("Valid expectedVersion is required");
    }

    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
        fail("Invalid update data");
    }

    const allowed = [
        "title",
        "description",
        "urgency",
        "neededBy",
        "quantityRequired"
    ];

    const cleanChanges = {};

    for (const [key, value] of Object.entries(changes)) {
        if (!allowed.includes(key)) fail(`Cannot update ${key}`);
        cleanChanges[key] = value;
    }

    if (Object.keys(cleanChanges).length === 0) {
        fail("No update fields provided");
    }

    if (cleanChanges.urgency &&
        !URGENCIES.includes(cleanChanges.urgency)) {
        fail("Invalid urgency");
    }

    if (cleanChanges.quantityRequired !== undefined &&
        (typeof cleanChanges.quantityRequired !== "number" ||
         !Number.isFinite(cleanChanges.quantityRequired) ||
         cleanChanges.quantityRequired <= 0)) {
        fail("Required quantity must be positive");
    }

    return await updateRequestRepo(
        actorId,
        id,
        cleanChanges,
        expectedVersion
    );
}

export async function cancelRequest(actorId, id, expectedVersion) {
    requireActor(actorId);

    if (!id) fail("Request ID is required");

    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        fail("Valid expectedVersion is required");
    }

    return await cancelRequestRepo(actorId, id, expectedVersion);
}