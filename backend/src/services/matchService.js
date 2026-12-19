import {
    createMatch as createMatchRepo,
    getMatchById,
    getMatches as getMatchesRepo,
    respondToMatch as respondToMatchRepo
} from "../repositories/matches.js";

function fail(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    throw error;
}

export async function createMatch(form) {
    if (!form || typeof form !== "object" || Array.isArray(form)) {
        fail("Invalid match form");
    }

    const required = [
        "donationId",
        "organizationId",
        "allocatedQuantity",
        "unit"
    ];

    for (const field of required) {
        if (form[field] === undefined || form[field] === null || form[field] === "") {
            fail(`${field} is required`);
        }
    }

    if (typeof form.allocatedQuantity !== "number" ||
        !Number.isFinite(form.allocatedQuantity) ||
        form.allocatedQuantity <= 0) {
        fail("Allocated quantity must be positive");
    }

    return await createMatchRepo(form);
}

export async function getMatch(id) {
    if (!id) fail("Match ID is required");

    const match = await getMatchById(id);

    if (!match) fail("Match not found", 404);

    return match;
}

export async function listMatches(filters) {
    if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
        fail("Invalid match filters");
    }

    if (!filters.donationId && !filters.organizationId) {
        fail("Provide donationId or organizationId");
    }

    return await getMatchesRepo(filters);
}

export async function respondToMatch(actorId, id, decision, expectedVersion) {
    if (!actorId) fail("Authentication required", 401);
    if (!id) fail("Match ID is required");

    if (!["REJECTED", "CANCELLED"].includes(decision)) {
        fail("Only REJECTED and CANCELLED are currently supported");
    }

    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        fail("Valid expectedVersion is required");
    }

    return await respondToMatchRepo(
        actorId,
        id,
        decision,
        expectedVersion
    );
}