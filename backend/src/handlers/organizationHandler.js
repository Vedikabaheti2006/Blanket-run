
import * as organizationService from "../services/organizationService.js";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS"
};

function response(statusCode, data) {
    return { statusCode, headers, body: JSON.stringify(data) };
}

function actorId(event) {
    const id = event.requestContext?.authorizer?.jwt?.claims?.sub;
    if (!id) throw Object.assign(new Error("Unauthorized"), { statusCode: 401 });
    return id;
}

function body(event) {
    return JSON.parse(event.body || "{}");
}

function handleError(error) {
    return response(error.statusCode || 500, {
        success: false,
        message: error.message || "Internal server error"
    });
}

export async function organizationHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const id = event.pathParameters?.id || path.split("/").filter(Boolean).at(-1);

        if (method === "OPTIONS") return response(200, { success: true });

        if (method === "POST" && path.endsWith("/organizations")) {
            const result = await organizationService.registerOrganization(actorId(event), body(event));
            return response(201, { success: true, data: result });
        }

        if (method === "GET" && path.endsWith("/organizations/verified")) {
            const params = event.queryStringParameters || {};
            const result = await organizationService.listVerifiedOrganizations(
                params.nextKey ? JSON.parse(params.nextKey) : undefined
            );
            return response(200, { success: true, data: result });
        }

        if (method === "GET" && id && path.includes("/organizations/")) {
            const result = await organizationService.getOrganization(id);
            return response(200, { success: true, data: result });
        }

        if (method === "PATCH" && id && path.includes("/organizations/")) {
            const input = body(event);
            const result = await organizationService.verifyOrganizationRequest(
                actorId(event),
                id,
                input.decision,
                input.expectedVersion,
                input.notes || ""
            );
            return response(200, { success: true, data: result });
        }

        return response(404, { success: false, message: "Route not found" });
    } catch (error) {
        return handleError(error);
    }
}
