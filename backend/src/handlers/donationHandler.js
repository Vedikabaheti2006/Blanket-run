
import {
    successResponse,
    errorResponse
} from "../utils/response.js";

import {
    validateRequiredFields,
    validatePositiveNumber,
    validateEnum
} from "../utils/validation.js";

export const createDonationHandler = async (event) => {
    try {
        const body = JSON.parse(event.body || "{}");

        const required = validateRequiredFields(body, [
            "donorId",
            "donorType",
            "category",
            "subcategory",
            "unit",
            "quantity",
            "pickupMode",
            "location"
        ]);

        if (!required.isValid) {
            return errorResponse(
                400,
                `Missing fields: ${required.missingFields.join(", ")}`
            );
        }

        if (!validatePositiveNumber(body.quantity)) {
            return errorResponse(400, "Quantity must be greater than zero");
        }

        if (!validateEnum(body.donorType, ["INDIVIDUAL", "BUSINESS"])) {
            return errorResponse(400, "Invalid donor type");
        }

        if (!validateEnum(body.category, [
            "BLANKETS",
            "CLOTHES",
            "FOOD",
            "BOOKS",
            "ESSENTIALS",
            "OTHER"
        ])) {
            return errorResponse(400, "Invalid donation category");
        }

        if (!validateEnum(body.pickupMode, [
            "PICKUP",
            "DROPOFF",
            "BOTH"
        ])) {
            return errorResponse(400, "Invalid pickup mode");
        }

        // Database and business service integration will be added later.

        return successResponse(
            201,
            "Donation request validated successfully",
            body
        );

    } catch (error) {
        console.error("Create donation error:", error);

        return errorResponse(
            400,
            "Invalid request body"
        );
    }
};
