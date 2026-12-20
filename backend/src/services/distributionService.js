import {
    getDistributionById,
    getDistributions,
    getDistributionSummary
} from "../repositories/distribution.js";

function fail(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    throw error;
}

export async function getDistribution(id) {
    if (!id) fail("Distribution ID is required");

    const distribution = await getDistributionById(id);

    if (!distribution) fail("Distribution record not found", 404);

    return distribution;
}

export async function listDistributions(filters) {
    if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
        fail("Invalid distribution filters");
    }

    if (!filters.organizationId && !filters.recipientOrganizationId) {
        fail("Provide organizationId or recipientOrganizationId");
    }

    return await getDistributions(filters);
}

export async function getOrganizationDistributionSummary(organizationId) {
    if (!organizationId) fail("Organization ID is required");

    return await getDistributionSummary(organizationId);
}