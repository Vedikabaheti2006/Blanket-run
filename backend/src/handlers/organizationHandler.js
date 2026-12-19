import {
    registerOrganization,
    getOrganization,
    listVerifiedOrganizations,
    verifyOrganizationAccount
} from "../services/organizationService.js";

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
    return event.requestContext?.authorizer?.jwt?.claims?.sub
        || event.requestContext?.authorizer?.claims?.sub
        || null;
}

function body(event) {
    try {
        return JSON.parse(event.body || "{}");
    } catch {
        const error = new Error("Invalid JSON body");
        error.statusCode = 400;
        throw error;
    }
}

export const organizationHandler = async (event) => {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const id = event.pathParameters?.id;

        if (method === "OPTIONS") return response(200, { success: true });

        if (method === "POST") {
            const result = await registerOrganization(actorId(event), body(event));
            return response(201, { success: true, data: result });
        }

        if (method === "GET" && id) {
            const result = await getOrganization(id);
            return response(200, { success: true, data: result });
        }

        if (method === "GET") {
            const result = await listVerifiedOrganizations(
                event.queryStringParameters?.nextKey
            );
            return response(200, { success: true, data: result });
        }

        if (method === "PATCH" && id) {
            const data = body(event);

            const result = await verifyOrganizationAccount(
                actorId(event),
                id,
                data.decision,
                Number(data.expectedVersion),
                data.notes
            );

            return response(200, { success: true, data: result });
        }

        return response(404, {
            success: false,
            message: "Organization route not found"
        });
    } catch (error) {
        console.error("Organization API error:", error);
        return response(error.statusCode || 500, {
            success: false,
            message: error.statusCode ? error.message : "Internal server error"
        });
    }
};