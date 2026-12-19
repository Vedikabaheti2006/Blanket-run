import {
    getPickup,
    listPickups,
    claimPickup,
    markPickedUp,
    confirmDelivery,
    cancelPickup,
    confirmReturn,
    confirmDropoff
} from "../services/pickupService.js";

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

export const pickupHandler = async (event) => {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const id = event.pathParameters?.id;

        if (method === "OPTIONS") return response(200, { success: true });

        if (method === "GET" && id) {
            const result = await getPickup(id);
            return response(200, { success: true, data: result });
        }

        if (method === "GET") {
            const query = event.queryStringParameters || {};

            const filters = query.volunteerId
                ? { volunteerId: query.volunteerId, nextKey: query.nextKey }
                : query.organizationId
                    ? { organizationId: query.organizationId, nextKey: query.nextKey }
                    : { status: query.status || "OPEN", nextKey: query.nextKey };

            const result = await listPickups(filters);
            return response(200, { success: true, data: result });
        }

        if (method === "POST" && id && event.rawPath?.endsWith("/claim")) {
            const result = await claimPickup(actorId(event), id, body(event));
            return response(200, { success: true, data: result });
        }

        if (method === "POST" && id && event.rawPath?.endsWith("/dropoff")) {
            const data = body(event);

            const result = await confirmDropoff(
                actorId(event),
                id,
                data
            );

            return response(200, { success: true, data: result });
        }

        if (method === "PATCH" && id) {
            const data = body(event);
            let result;

            switch (data.action) {
                case "PICKED_UP":
                    result = await markPickedUp(
                        actorId(event), id, data.pickupProofUrl
                    );
                    break;

                case "DELIVERED":
                    result = await confirmDelivery(
                        actorId(event), id, data.deliveryProofUrl
                    );
                    break;

                case "CANCEL":
                    result = await cancelPickup(actorId(event), id);
                    break;

                case "RETURN":
                    result = await confirmReturn(actorId(event), id);
                    break;

                default:
                    return response(400, {
                        success: false,
                        message: "Invalid pickup action"
                    });
            }

            return response(200, { success: true, data: result });
        }

        return response(404, {
            success: false,
            message: "Pickup route not found"
        });
    } catch (error) {
        console.error("Pickup API error:", error);

        return response(error.statusCode || 500, {
            success: false,
            message: error.statusCode ? error.message : "Internal server error"
        });
    }
};