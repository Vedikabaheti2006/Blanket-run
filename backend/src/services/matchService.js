import {
    createMatch as saveMatch,
    getMatchById,
    getMatches,
    respondToMatch as saveResponse
} from "../repositories/matches.js";

export async function createMatch(form) {
    return saveMatch(form);
}

export async function getMatch(id) {
    const match = await getMatchById(id);

    if (!match) {
        throw Object.assign(new Error("Match not found"), {
            statusCode: 404
        });
    }

    return match;
}

export async function listMatches(filters = {}) {
    return getMatches(filters);
}

export async function respondToMatch(actorId, id, decision, expectedVersion) {
    if (!["REJECTED", "CANCELLED"].includes(decision)) {
        throw new Error("Decision must be REJECTED or CANCELLED");
    }

    return saveResponse(actorId, id, decision, expectedVersion);
}