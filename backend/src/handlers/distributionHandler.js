import {
    getDistribution,
    listDistributions,
    getOrganizationDistributionSummary
} from "../services/distributionService.js";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,OPTIONS"
};

function response(statusCode, data) {
    return { statusCode, headers, body: JSON.stringify(data) };
}

export const distributionHandler = async (event) => {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const id = event.pathParameters?.id;
        const query = event.queryStringParameters || {};

        if (method === "OPTIONS") {
            return response(200, { success: true });
        }

        if (method !== "GET") {
            return response(405, {
                success: false,
                message: "Only GET is supported for distribution records"
            });
        }

        if (event.rawPath?.endsWith("/summary")) {
            if (!query.organizationId) {
                return response(400, {
                    success: false,
                    message: "organizationId is required"
                });
            }

            const result = await getOrganizationDistributionSummary(
                query.organizationId
            );

            return response(200, { success: true, data: result });
        }

        if (id) {
            const result = await getDistribution(id);
            return response(200, { success: true, data: result });
        }

        const filters = query.recipientOrganizationId
            ? { recipientOrganizationId: query.recipientOrganizationId, nextKey: query.nextKey }
            : { organizationId: query.organizationId, nextKey: query.nextKey };

        const result = await listDistributions(filters);

        return response(200, { success: true, data: result });

    } catch (error) {
        console.error("Distribution API error:", error);

        return response(error.statusCode || 500, {
            success: false,
            message: error.statusCode ? error.message : "Internal server error"
        });
    }
};