
import * as matchService from "../services/matchService.js";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS"
};

function response(statusCode, data) {
    return {
        statusCode,
        headers,
        body: JSON.stringify(data)
    };
}

function getBody(event) {
    return JSON.parse(event.body || "{}");
}

function getActorId(event) {
    const id = event.requestContext?.authorizer?.jwt?.claims?.sub;
    if (!id) {
        throw Object.assign(new Error("Unauthorized"), { statusCode: 401 });
    }
    return id;
}

export async function matchHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const parts = path.split("/").filter(Boolean);
        const matchIndex = parts.indexOf("matches");
        const id = event.pathParameters?.id ||
            (matchIndex >= 0 ? parts[matchIndex + 1] : undefined);

        if (method === "OPTIONS") {
            return response(200, { success: true });
        }

        // CREATE MATCH
        if (method === "POST" && path.endsWith("/matches")) {
            getActorId(event);
            const result = await matchService.createMatch(getBody(event));
            return response(201, { success: true, data: result });
        }

        // GET SINGLE MATCH
        if (method === "GET" && id && matchIndex >= 0) {
            const result = await matchService.getMatch(id);
            return response(200, { success: true, data: result });
        }

        // LIST MATCHES
        if (method === "GET" && path.endsWith("/matches")) {
            const params = event.queryStringParameters || {};
            const filters = {};

            if (params.donationId) filters.donationId = params.donationId;
            if (params.organizationId) filters.organizationId = params.organizationId;

            const result = await matchService.listMatches(filters);
            return response(200, { success: true, data: result });
        }

        // REJECT OR CANCEL MATCH
        if (method === "PATCH" && id && matchIndex >= 0) {
            const input = getBody(event);
            const result = await matchService.respondToMatch(
                getActorId(event),
                id,
                input.decision,
                Number(input.expectedVersion)
            );
            return response(200, { success: true, data: result });
        }

        return response(404, {
            success: false,
            message: "Route not found"
        });

    } catch (error) {
        console.error("Match handler error:", error);
        return response(error.statusCode || 500, {
            success: false,
            message: error.message || "Internal server error"
        });
    }
}
