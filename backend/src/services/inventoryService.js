
import {
    getInventoryById,
    getInventoryItem,
    getInventoryByOrganization,
    setInventoryStock
} from "../repositories/inventory.js";

export async function getInventoryItemById(id) {
    const item = await getInventoryById(id);

    if (!item) {
        throw Object.assign(new Error("Inventory item not found"), {
            statusCode: 404
        });
    }

    return item;
}

export async function findInventoryItem(filters) {
    return getInventoryItem(filters);
}

export async function listOrganizationInventory(organizationId, filters = {}) {
    return getInventoryByOrganization(organizationId, filters);
}

// CREATE INVENTORY ITEM
export async function createInventoryItem(actorId, input) {
    const item = input.item || input;

    const quantityOnHand = input.quantityOnHand ?? input.quantity;

    if (!Number.isSafeInteger(quantityOnHand) || quantityOnHand < 0) {
        throw new TypeError("quantity or quantityOnHand must be a nonnegative whole number.");
    }

    return setInventoryStock(
        actorId,
        item,
        quantityOnHand,
        0
    );
}

// UPDATE INVENTORY STOCK
export async function updateInventoryStock(
    actorId,
    item,
    quantityOnHand,
    expectedVersion
) {
    return setInventoryStock(
        actorId,
        item,
        quantityOnHand,
        expectedVersion
    );
}
