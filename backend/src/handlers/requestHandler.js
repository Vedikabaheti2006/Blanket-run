
import * as requestService from "../services/requestService.js";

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

export async function requestHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const id = event.pathParameters?.id || path.split("/").filter(Boolean).at(-1);

        if (method === "OPTIONS") return response(200, { success: true });

        if (method === "POST" && path.endsWith("/requests")) {
            const result = await requestService.createRequest(actorId(event), body(event));
            return response(201, { success: true, data: result });
        }

        if (method === "GET" && id && path.includes("/requests/")) {
            const result = await requestService.getRequest(id);
            return response(200, { success: true, data: result });
        }

        if (method === "GET" && path.endsWith("/requests")) {
            const params = event.queryStringParameters || {};
            const filters = {};
            if (params.organizationId) filters.organizationId = params.organizationId;
            if (params.status) filters.status = params.status;
            if (params.nextKey) filters.nextKey = JSON.parse(params.nextKey);

            const result = await requestService.listRequests(filters);
            return response(200, { success: true, data: result });
        }

        if (method === "PATCH" && id) {
            const input = body(event);
            let result;

            if (input.action === "REVIEW") {
                result = await requestService.reviewRequest(
                    actorId(event), id, input.decision,
                    input.expectedVersion, input.reason
                );
            } else if (input.action === "CANCEL") {
                result = await requestService.cancelRequest(
                    actorId(event), id, input.expectedVersion
                );
            } else {
                result = await requestService.updateRequest(
                    actorId(event), id, input.changes || input, input.expectedVersion
                );
            }

            return response(200, { success: true, data: result });
        }

        return response(404, { success: false, message: "Route not found" });
    } catch (error) {
        return handleError(error);
    }
}
