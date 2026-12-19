
import { donationHandler } from "../../src/handlers/donationHandler.js";
import { organizationHandler } from "../../src/handlers/organizationHandler.js";
import { requestHandler } from "../../src/handlers/requestHandler.js";
import { matchHandler } from "../../src/handlers/matchHandler.js";
import { pickupHandler } from "../../src/handlers/pickupHandler.js";
import { distributionHandler } from "../../src/handlers/distributionHandler.js";

const corsHeaders = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS"
};

const response = (statusCode, body) => ({
    statusCode,
    headers: corsHeaders,
    body: JSON.stringify(body)
});

export const handler = async (event) => {
    try {
        const method =
            event.requestContext?.http?.method ||
            event.httpMethod ||
            "GET";

        const path = (
            event.rawPath ||
            event.path ||
            "/"
        ).replace(/\/+$/, "") || "/";

        if (method === "OPTIONS") {
            return {
                statusCode: 204,
                headers: corsHeaders,
                body: ""
            };
        }

        if (path === "/health" && method === "GET") {
            return response(200, {
                success: true,
                message: "BlanketRun API is running"
            });
        }

        if (path === "/donations" || path.startsWith("/donations/")) {
            return await donationHandler(event);
        }

        if (path === "/organizations" || path.startsWith("/organizations/")) {
            return await organizationHandler(event);
        }

        if (path === "/requests" || path.startsWith("/requests/")) {
            return await requestHandler(event);
        }

        if (path === "/matches" || path.startsWith("/matches/")) {
            return await matchHandler(event);
        }

        if (path === "/pickups" || path.startsWith("/pickups/")) {
            return await pickupHandler(event);
        }

        if (path === "/distributions" || path.startsWith("/distributions/")) {
            return await distributionHandler(event);
        }

        return response(404, {
            success: false,
            message: "Route not found",
            path
        });

    } catch (error) {
        console.error("API Router Error:", error);

        return response(500, {
            success: false,
            message: "Internal server error"
        });
    }
};
