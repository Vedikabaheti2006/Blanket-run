import {
    createRequest,
    getRequest,
    listRequests,
    reviewRequest,
    updateRequest,
    cancelRequest
} from "../services/requestService.js";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS"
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

export const requestHandler = async (event) => {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const id = event.pathParameters?.id;

        if (method === "OPTIONS") return response(200, { success: true });

        if (method === "POST") {
            const result = await createRequest(actorId(event), body(event));
            return response(201, { success: true, data: result });
        }

        if (method === "GET" && id) {
            const result = await getRequest(id);
            return response(200, { success: true, data: result });
        }

        if (method === "GET") {
            const query = event.queryStringParameters || {};

            const filters = query.organizationId
                ? { organizationId: query.organizationId, nextKey: query.nextKey }
                : { status: query.status || "OPEN", nextKey: query.nextKey };

            const result = await listRequests(filters);
            return response(200, { success: true, data: result });
        }

        if (method === "PATCH" && id) {
            const data = body(event);

            let result;

            if (data.action === "REVIEW") {
                result = await reviewRequest(
                    actorId(event),
                    id,
                    data.decision,
                    Number(data.expectedVersion),
                    data.reason
                );
            } else if (data.action === "CANCEL") {
                result = await cancelRequest(
                    actorId(event),
                    id,
                    Number(data.expectedVersion)
                );
            } else {
                const { expectedVersion, ...changes } = data;

                result = await updateRequest(
                    actorId(event),
                    id,
                    changes,
                    Number(expectedVersion)
                );
            }

            return response(200, { success: true, data: result });
        }

        return response(404, {
            success: false,
            message: "Request route not found"
        });
    } catch (error) {
        console.error("Request API error:", error);
        return response(error.statusCode || 500, {
            success: false,
            message: error.statusCode ? error.message : "Internal server error"
        });
    }
};