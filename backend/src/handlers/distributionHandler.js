
import * as distributionService from "../services/distributionService.js";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,OPTIONS"
};

function response(statusCode, data) {
    return { statusCode, headers, body: JSON.stringify(data) };
}

function handleError(error) {
    return response(error.statusCode || 500, {
        success: false,
        message: error.message || "Internal server error"
    });
}

export async function distributionHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const id = event.pathParameters?.id || path.split("/").filter(Boolean).at(-1);

        if (method === "OPTIONS") return response(200, { success: true });

        if (method === "GET" && path.endsWith("/distributions/summary")) {
            const organizationId = event.queryStringParameters?.organizationId;
            if (!organizationId) {
                return response(400, {
                    success: false,
                    message: "organizationId is required"
                });
            }

            const result = await distributionService.getOrganizationDistributionSummary(
                organizationId
            );
            return response(200, { success: true, data: result });
        }

        if (method === "GET" && id && path.includes("/distributions/")) {
            const result = await distributionService.getDistribution(id);
            return response(200, { success: true, data: result });
        }

        if (method === "GET" && path.endsWith("/distributions")) {
            const params = event.queryStringParameters || {};
            const filters = {};
            if (params.organizationId) filters.organizationId = params.organizationId;
            if (params.recipientOrganizationId) {
                filters.recipientOrganizationId = params.recipientOrganizationId;
            }
            if (params.nextKey) filters.nextKey = JSON.parse(params.nextKey);

            const result = await distributionService.listDistributions(filters);
            return response(200, { success: true, data: result });
        }

        return response(404, { success: false, message: "Route not found" });
    } catch (error) {
        return handleError(error);
    }
}
