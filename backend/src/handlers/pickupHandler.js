
import * as pickupService from "../services/pickupService.js";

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

export async function pickupHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const parts = path.split("/").filter(Boolean);
        const pickupIndex = parts.indexOf("pickups");
        const id = event.pathParameters?.id ||
            (pickupIndex >= 0 ? parts[pickupIndex + 1] : undefined);

        if (method === "OPTIONS") {
            return response(200, { success: true });
        }

        // LIST PICKUPS
        if (method === "GET" && path.endsWith("/pickups")) {
            const params = event.queryStringParameters || {};
            const filters = {};

            if (params.status) filters.status = params.status;
            if (params.volunteerId) filters.volunteerId = params.volunteerId;
            if (params.organizationId) filters.organizationId = params.organizationId;

            const result = await pickupService.listPickups(filters);
            return response(200, { success: true, data: result });
        }

        // GET SINGLE PICKUP
        if (method === "GET" && id && pickupIndex >= 0) {
            const result = await pickupService.getPickup(id);
            return response(200, { success: true, data: result });
        }

        // CLAIM PICKUP
        if (method === "POST" && path.endsWith("/claim")) {
            const input = getBody(event);

            const result = await pickupService.claimPickup(
                getActorId(event),
                input.assignmentId,
                { allocatedQuantity: Number(input.allocatedQuantity) }
            );

            return response(200, { success: true, data: result });
        }

        // DONOR DROP-OFF
        if (method === "POST" && path.endsWith("/dropoff")) {
            const input = getBody(event);

            const result = await pickupService.confirmDropoff(
                getActorId(event),
                input.receiptId,
                input
            );

            return response(201, { success: true, data: result });
        }

        // PICKUP STATUS UPDATES
        if (method === "PATCH" && id && pickupIndex >= 0) {
            const input = getBody(event);
            const actor = getActorId(event);
            let result;

            switch (input.action) {
                case "PICKED_UP":
                    result = await pickupService.markPickedUp(
                        actor, id, input.pickupProofUrl
                    );
                    break;

                case "DELIVERED":
                    result = await pickupService.confirmDelivery(
                        actor, id, input.deliveryProofUrl
                    );
                    break;

                case "CANCEL":
                    result = await pickupService.cancelPickup(actor, id);
                    break;

                case "RETURN":
                    result = await pickupService.confirmReturn(actor, id);
                    break;

                default:
                    throw Object.assign(
                        new Error("Invalid pickup action."),
                        { statusCode: 400 }
                    );
            }

            return response(200, { success: true, data: result });
        }

        return response(404, {
            success: false,
            message: "Route not found"
        });

    } catch (error) {
        console.error("Pickup handler error:", error);

        return response(error.statusCode || 500, {
            success: false,
            message: error.message || "Internal server error"
        });
    }
}
