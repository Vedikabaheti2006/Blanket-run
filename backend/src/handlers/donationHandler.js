
import * as donationService from "../services/donationService.js";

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

function getActorId(event) {
    const id = event.requestContext?.authorizer?.jwt?.claims?.sub;
    if (!id) {
        throw Object.assign(new Error("Unauthorized"), { statusCode: 401 });
    }
    return id;
}

function getBody(event) {
    return JSON.parse(event.body || "{}");
}

export async function donationHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const parts = path.split("/").filter(Boolean);
        const donationIndex = parts.indexOf("donations");
        const id = event.pathParameters?.id ||
            (donationIndex >= 0 ? parts[donationIndex + 1] : undefined);

        if (method === "OPTIONS") {
            return response(200, { success: true });
        }

        // CREATE DONATION
        if (method === "POST" && path.endsWith("/donations")) {
            const input = getBody(event);

            const result = await donationService.createDonation(
                getActorId(event),
                input
            );

            return response(201, {
                success: true,
                data: result
            });
        }

        // GET ONE DONATION
        if (method === "GET" && id && donationIndex >= 0) {
            const result = await donationService.getDonation(id);

            return response(200, {
                success: true,
                data: result
            });
        }

        // LIST DONATIONS
        if (method === "GET" && path.endsWith("/donations")) {
            const params = event.queryStringParameters || {};
            const filters = {};

            if (params.category) filters.category = params.category;

            if (params.donorId) {
                const actor = getActorId(event);
                if (params.donorId !== actor) {
                    throw Object.assign(
                        new Error("You can only view your own donation history."),
                        { statusCode: 403 }
                    );
                }
                filters.donorId = actor;
            }

            if (params.nextKey) {
                filters.nextKey = JSON.parse(params.nextKey);
            }

            const result = await donationService.listDonations(filters);

            return response(200, {
                success: true,
                data: result
            });
        }

        // UPDATE OR CANCEL DONATION
        if (method === "PATCH" && id && donationIndex >= 0) {
            const input = getBody(event);
            const actor = getActorId(event);

            if (input.action === "CANCEL") {
                const result = await donationService.cancelDonation(
                    actor,
                    id,
                    Number(input.expectedVersion)
                );

                return response(200, {
                    success: true,
                    data: result
                });
            }

            const { expectedVersion, ...changes } = input;

            const result = await donationService.updateDonation(
                actor,
                id,
                changes,
                Number(expectedVersion)
            );

            return response(200, {
                success: true,
                data: result
            });
        }

        return response(404, {
            success: false,
            message: "Route not found"
        });

    } catch (error) {
        console.error("Donation handler error:", error);

        return response(error.statusCode || 500, {
            success: false,
            message: error.message || "Internal server error"
        });
    }
}
