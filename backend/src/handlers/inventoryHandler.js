
import * as inventoryService from "../services/inventoryService.js";

const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS"
};

function response(statusCode, data) {
    return { statusCode, headers, body: JSON.stringify(data) };
}

function getActorId(event) {
    const id = event.requestContext?.authorizer?.jwt?.claims?.sub;

    if (!id) {
        throw Object.assign(new Error("Unauthorized"), {
            statusCode: 401
        });
    }

    return id;
}

function getBody(event) {
    return JSON.parse(event.body || "{}");
}

export async function inventoryHandler(event) {
    try {
        const method = event.requestContext?.http?.method || event.httpMethod;
        const path = event.rawPath || event.path || "";
        const params = event.queryStringParameters || {};

        if (method === "OPTIONS") {
            return response(200, { success: true });
        }

        // CREATE INVENTORY
        if (method === "POST" && path.endsWith("/inventory")) {
            const input = getBody(event);

            const result = await inventoryService.createInventoryItem(
                getActorId(event),
                input
            );

            return response(201, { success: true, data: result });
        }

        // FIND INVENTORY ITEM
        if (method === "GET" && path.endsWith("/inventory/item")) {
            const filters = {
                organizationId: params.organizationId,
                category: params.category,
                subcategory: params.subcategory,
                unit: params.unit
            };

            if (params.batchId) {
                filters.batchId = params.batchId;
            }

            if (Object.values(filters).some(value => !value)) {
                return response(400, {
                    success: false,
                    message: "organizationId, category, subcategory and unit are required"
                });
            }

            const result = await inventoryService.findInventoryItem(filters);
            return response(200, { success: true, data: result });
        }

        // LIST INVENTORY
        if (method === "GET" && path.endsWith("/inventory")) {
            if (!params.organizationId) {
                return response(400, {
                    success: false,
                    message: "organizationId is required"
                });
            }

            const filters = {};

            if (params.category) filters.category = params.category;
            if (params.nextKey) filters.nextKey = JSON.parse(params.nextKey);

            const result = await inventoryService.listOrganizationInventory(
                params.organizationId,
                filters
            );

            return response(200, { success: true, data: result });
        }

        // GET INVENTORY BY ID
        if (method === "GET" && path.includes("/inventory/")) {
            const id = event.pathParameters?.id || path.split("/").filter(Boolean).at(-1);

            const result = await inventoryService.getInventoryItemById(id);
            return response(200, { success: true, data: result });
        }

        // UPDATE INVENTORY STOCK
        if (method === "PATCH" && path.endsWith("/inventory/stock")) {
            const input = getBody(event);

            if (
                !input.item ||
                input.quantityOnHand === undefined ||
                input.expectedVersion === undefined
            ) {
                return response(400, {
                    success: false,
                    message: "item, quantityOnHand and expectedVersion are required"
                });
            }

            const result = await inventoryService.updateInventoryStock(
                getActorId(event),
                input.item,
                input.quantityOnHand,
                input.expectedVersion
            );

            return response(200, { success: true, data: result });
        }

        return response(404, {
            success: false,
            message: "Inventory route not found"
        });

    } catch (error) {
        console.error("Inventory handler error:", error);

        return response(error.statusCode || 500, {
            success: false,
            message: error.message || "Internal server error"
        });
    }
}
