import {
    createDonation as createDonationRepo,
    getDonationById,
    getDonations as getDonationsRepo,
    updateDonation as updateDonationRepo,
    cancelDonation as cancelDonationRepo
} from "../repositories/donations.js";

const CATEGORIES = [
    "FOOD",
    "CLOTHES",
    "BLANKETS",
    "BOOKS",
    "ESSENTIALS",
    "OTHER"
];

const PICKUP_MODES = ["PICKUP", "DROPOFF", "BOTH"];

const ALLOWED_UPDATE_FIELDS = [
    "subcategory",
    "title",
    "description",
    "quantity",
    "unit",
    "condition",
    "images",
    "pickupAddress",
    "location",
    "pickupMode",
    "expiryAt",
    "foodType",
    "dietType",
    "preparedAt",
    "consumeBefore",
    "storageCondition",
    "packagingDetails",
    "allergens",
    "foodSafetyDeclaration",
    "size",
    "genderCategory",
    "season",
    "clothingType"
];

function fail(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    throw error;
}

function requireActor(actorId) {
    if (!actorId) fail("Authentication required", 401);
}

function requireVersion(expectedVersion) {
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        fail("A valid expectedVersion is required");
    }
}

function validateDonation(form) {
    if (!form || typeof form !== "object" || Array.isArray(form)) {
        fail("A valid donation form is required");
    }

    const required = [
        "category",
        "subcategory",
        "unit",
        "quantity",
        "pickupMode",
        "location"
    ];

    for (const field of required) {
        if (form[field] === undefined || form[field] === null || form[field] === "") {
            fail(`${field} is required`);
        }
    }

    if (!CATEGORIES.includes(form.category)) {
        fail("Invalid donation category");
    }

    if (!PICKUP_MODES.includes(form.pickupMode)) {
        fail("Invalid pickup mode");
    }

    if (typeof form.quantity !== "number" || !Number.isFinite(form.quantity) || form.quantity <= 0) {
        fail("Quantity must be a positive number");
    }

    if (typeof form.unit !== "string" || !form.unit.trim()) {
        fail("Unit must be a non-empty string");
    }

    if (form.category === "FOOD") {
        if (!form.foodType || !form.dietType || !form.consumeBefore) {
            fail("Food donations require foodType, dietType and consumeBefore");
        }
    }

    return form;
}

export async function createDonation(actorId, form) {
    requireActor(actorId);
    validateDonation(form);

    return await createDonationRepo(actorId, form);
}

export async function getDonation(id) {
    if (!id) fail("Donation ID is required");

    const donation = await getDonationById(id);

    if (!donation) {
        fail("Donation not found", 404);
    }

    return donation;
}

export async function listDonations(filters = {}) {
    if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
        fail("Invalid donation filters");
    }

    const allowedFilters = ["category", "donorId", "nextKey"];

    for (const key of Object.keys(filters)) {
        if (!allowedFilters.includes(key)) {
            fail(`Unsupported filter: ${key}`);
        }
    }

    if (filters.category && !CATEGORIES.includes(filters.category)) {
        fail("Invalid donation category");
    }

    if (filters.donorId && filters.category) {
        fail("Use either donorId or category for listing donations");
    }

    return await getDonationsRepo(filters);
}

export async function updateDonation(actorId, id, changes, expectedVersion) {
    requireActor(actorId);

    if (!id) fail("Donation ID is required");
    requireVersion(expectedVersion);

    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
        fail("Invalid update data");
    }

    const cleanChanges = {};

    for (const [key, value] of Object.entries(changes)) {
        if (!ALLOWED_UPDATE_FIELDS.includes(key)) {
            fail(`Field cannot be updated: ${key}`);
        }

        cleanChanges[key] = value;
    }

    if (Object.keys(cleanChanges).length === 0) {
        fail("At least one field must be updated");
    }

    if (cleanChanges.quantity !== undefined &&
        (typeof cleanChanges.quantity !== "number" ||
         !Number.isFinite(cleanChanges.quantity) ||
         cleanChanges.quantity <= 0)) {
        fail("Quantity must be a positive number");
    }

    if (cleanChanges.category !== undefined) {
        fail("Donation category cannot be changed");
    }

    if (cleanChanges.pickupMode &&
        !PICKUP_MODES.includes(cleanChanges.pickupMode)) {
        fail("Invalid pickup mode");
    }

    return await updateDonationRepo(
        actorId,
        id,
        cleanChanges,
        expectedVersion
    );
}

export async function cancelDonation(actorId, id, expectedVersion) {
    requireActor(actorId);

    if (!id) fail("Donation ID is required");
    requireVersion(expectedVersion);

    return await cancelDonationRepo(actorId, id, expectedVersion);
}