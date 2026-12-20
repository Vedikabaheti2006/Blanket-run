# Blanket Run — Member 3 repository functions

**DynamoDB tables:** `Users`, `Organizations`, `BlanketRun`, `Requests`, `Inventory`, `Matches`, `PickupTasks`, `DistributionRecords`.

## `users.js` → `Users`

| Function | Parameters | Returns |
|---|---|---|
| `createUser` | `id, { fullName, email, accountType?, phone?, profileImageUrl? }` | `User` |
| `getUserById` | `id` | `User \| null` |
| `updateUser` | `id, { fullName?, phone?, profileImageUrl? }, expectedVersion` | `User` |

## `organizations.js` → `Organizations`

| Function | Parameters | Returns |
|---|---|---|
| `createOrganization` | `createdBy, { name, displayName, location, organizationTypes, capabilities, acceptedCategories, serviceRadiusKm?, isAcceptingDonations?, address?, email?, phone?, registrationType?, registrationNumber?, panNumber?, authorizedPerson?, verificationDocuments? }` | `{ id, displayName, verificationStatus }` |
| `getOrganizationById` | `id` | `OrganizationSummary \| null` |
| `getVerifiedOrganizations` | `nextKey?` | `{ items: OrganizationSummary[], nextKey: object \| null }` |
| `verifyOrganization` | `adminId, organizationId, decision: "VERIFIED" \| "REJECTED", expectedVersion, notes?` | `{ id, verificationStatus, version }` |

## `donations.js` → `BlanketRun`

| Function | Parameters | Returns |
|---|---|---|
| `createDonation` | `donorId, { title, category, subcategory, unit, quantity, condition, pickupMode, location, pickupAddress?, description?, images?, isAnonymous?, expiryAt?, foodType?, dietType?, batchId?, preparedAt?, consumeBefore?, storageCondition?, packagingDetails?, allergens?, foodSafetyDeclaration?, size?, genderCategory?, season?, clothingType? }` | `{ id, status, version }` |
| `getDonationById` | `id` | `Donation \| null` |
| `getDonations` | `{ category?, nextKey? }? \| { donorId, nextKey? }` | `{ items: DonationSummary[] \| Donation[], nextKey: object \| null }` |
| `updateDonation` | `donorId, id, { title?, description?, images?, quantity?, condition?, pickupMode?, pickupAddress?, location?, expiryAt? }, expectedVersion` | `{ id, status, version }` |
| `cancelDonation` | `donorId, id, expectedVersion` | `{ id, status, version }` |

## `requests.js` → `Requests`

| Function | Parameters | Returns |
|---|---|---|
| `createRequest` | `actorId, { organizationId, category, subcategory, unit, title, quantityRequired, urgency, description?, neededBy? }` | `Request` |
| `getRequestById` | `id` | `Request \| null` |
| `getRequests` | `{ organizationId, nextKey? } \| { status: RequestStatus \| "OPEN", nextKey? }` | `{ items: Request[], nextKey: object \| null }` |
| `reviewRequest` | `adminId, id, decision: "APPROVED" \| "REJECTED", expectedVersion, reason?` | `Request` |
| `updateRequest` | `actorId, id, { title?, description?, urgency?, neededBy?, quantityRequired? }, expectedVersion` | `Request` |
| `cancelRequest` | `actorId, id, expectedVersion` | `Request` |

## `inventory.js` → `Inventory`

| Function | Parameters | Returns |
|---|---|---|
| `getInventoryById` | `id` | `Inventory \| null` |
| `getInventoryItem` | `{ organizationId, category, subcategory, unit, batchId? }` | `Inventory \| null` |
| `getInventoryByOrganization` | `organizationId, { category?, nextKey? }?` | `{ items: Inventory[], nextKey: object \| null }` |
| `setInventoryStock` | `actorId, { organizationId, category, subcategory, unit, batchId?, preparedAt?, consumeBefore?, storageCondition? }, quantityOnHand, expectedVersion` | `Inventory` |

## `matches.js` → `Matches` and `PickupTasks`

| Function | Parameters | Returns |
|---|---|---|
| `createMatch` | `{ id?, allocationSource: "DONATION", donationId, organizationId, allocatedQuantity, unit, matchScore? } \| { id?, allocationSource: "INVENTORY", inventoryId, sourceOrganizationId, requestId, organizationId, allocatedQuantity, unit, matchScore? }` | `Match` |
| `getMatchById` | `id` | `Match \| null` |
| `getMatches` | `{ donationId, nextKey? } \| { organizationId, nextKey? }` | `{ items: Match[], nextKey: object \| null }` |
| `respondToMatch` | `actorId, id, decision: "REJECTED" \| "CANCELLED", expectedVersion` | `Match` |

## `pickups.js` → `PickupTasks`, `Matches`, `BlanketRun`, `Inventory`, `Requests`, `DistributionRecords`

| Function | Parameters | Returns |
|---|---|---|
| `getPickupById` | `id` | `PickupTask \| null` |
| `getPickups` | `{ status: "OPEN", nextKey? } \| { volunteerId, nextKey? } \| { organizationId, nextKey? }` | `{ items: PickupTaskSummary[] \| PickupTask[], nextKey: object \| null }` |
| `claimPickup` | `actorId, assignmentId, details?: { allocatedQuantity } \| { allocationSource: "DONATION", donationId, organizationId, allocatedQuantity, unit, matchScore? } \| { allocationSource: "INVENTORY", inventoryId, sourceOrganizationId, requestId, organizationId, allocatedQuantity, unit, matchScore? }` | `PickupTask` |
| `markPickedUp` | `actorId, id, pickupProofUrl?` | `PickupTask` |
| `confirmDelivery` | `actorId, id, deliveryProofUrl?` | `PickupTask` |
| `cancelPickup` | `actorId, id` | `PickupTask` |
| `confirmReturn` | `coordinatorId, id` | `PickupTask` |
| `confirmDropoff` | `actorId, receiptId, { donationId, organizationId, allocatedQuantity, unit, matchScore? }` | `Match` |

## `distribution.js` → `DistributionRecords`

| Function | Parameters | Returns |
|---|---|---|
| `getDistributionById` | `id` | `DistributionRecord \| null` |
| `getDistributions` | `{ organizationId, nextKey? } \| { recipientOrganizationId, nextKey? }` | `{ items: DistributionSummary[], nextKey: object \| null }` |
| `getDistributionSummary` | `organizationId` | `{ deliveries: number, sheltersServed: number, totalsByUnit: Record<string, number> }` |
