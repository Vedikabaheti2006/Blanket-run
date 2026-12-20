
import { donationHandler } from "../../src/handlers/donationHandler.js";
import { organizationHandler } from "../../src/handlers/organizationHandler.js";
import { requestHandler } from "../../src/handlers/requestHandler.js";
import { matchHandler } from "../../src/handlers/matchHandler.js";
import { pickupHandler } from "../../src/handlers/pickupHandler.js";
import { distributionHandler } from "../../src/handlers/distributionHandler.js";
import { userHandler } from "../../src/handlers/userHandler.js";
import { inventoryHandler } from "../../src/handlers/inventoryHandler.js";
const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS"
};

function response(statusCode, data) {
    return {
        statusCode,
        headers,
        body: JSON.stringify(data)
    };
}

export async function handler(event) {
    try {
        const path = event.rawPath || event.path || "/";
        const method = event.requestContext?.http?.method || event.httpMethod || "GET";

        if (path.startsWith("/api/")) {
            const cloud = await import("../../src/web/cloud.js");
            return cloud.handler(event);
        }

        if (method === "OPTIONS") {
            return response(200, { success: true });
        }

        if (path === "/health") {
            return response(200, {
                success: true,
                message: "BlanketRun API is running"
            });
        }

        if (path.startsWith("/donations")) {
            return donationHandler(event);
        }

        if (path.startsWith("/organizations")) {
            return organizationHandler(event);
        }

        if (path.startsWith("/requests")) {
            return requestHandler(event);
        }

        if (path.startsWith("/matches")) {
            return matchHandler(event);
        }

        if (path.startsWith("/pickups")) {
            return pickupHandler(event);
        }

        if (path.startsWith("/distributions")) {
            return distributionHandler(event);
        }
if (path.startsWith("/users")) {
    return userHandler(event);
}

if (path.startsWith("/inventory")) {
    return inventoryHandler(event);
}
        return response(404, {
            success: false,
            message: "API route not found"
        });

    } catch (error) {
        console.error("API error:", error);

        return response(error.statusCode || 500, {
            success: false,
            message: error.message || "Internal server error"
        });
    }
}
