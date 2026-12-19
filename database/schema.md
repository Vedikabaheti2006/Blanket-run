# Blanket Run — DynamoDB schema

## Shared fields

| Field | Type | Notes |
|---|---|---|
| id | String | Partition key on all tables; no sort key. UUID unless specified below |
| createdAt | String | When the record was created |
| updatedAt | String | Except Inventory and DistributionRecords |
| version | Number | Starts at 1. Update only if the stored version matches the one you read, then add 1. DistributionRecords are read-only after creation and have no version |

`?` means optional unless the notes say otherwise. Use ISO 8601 UTC for all timestamps and whole numbers ≥ 0 for quantities.

| Shared type | Fields / allowed values |
|---|---|
| Location (Map) | latitude: Number [-90, 90], longitude: Number [-180, 180] |
| Address (Map) | street, city, state, pincode, country: String |

| Item: category | subcategory | unit |
|---|---|---|
| BLANKETS | WINTER_BLANKET | PIECES |
| CLOTHES | JACKET, SWEATER, COAT, THERMAL, SHAWL, SOCKS, OTHER | PIECES |
| FOOD | Food item name | KG, PACKETS, SERVINGS, PIECES |
| BOOKS | Book type | PIECES |
| ESSENTIALS, OTHER | Item type | PIECES, PACKETS, KG |

## Users

| Field | Type | Notes |
|---|---|---|
| id | String | Cognito user ID (`sub`) |
| fullName, email | String | |
| phone?, profileImageUrl? | String | |
| roles | List of strings | DONOR, VOLUNTEER, ORG_MEMBER, ADMIN |
| accountType | String | INDIVIDUAL, BUSINESS |
| organizationId? | String | Organizations.id; required for members and affiliated volunteers |
| status | String | PENDING, ACTIVE, BLOCKED |

## Organizations

A collector is an organization whose `capabilities` include DONATION_DISTRIBUTION.

| Field | Type | Notes |
|---|---|---|
| name, displayName | String | |
| organizationTypes | List of strings | NGO, CHARITY, SHELTER |
| capabilities | List of strings | DONATION_DISTRIBUTION, RECIPIENT |
| acceptedCategories | List of strings | FOOD, CLOTHES, BLANKETS, BOOKS, ESSENTIALS, OTHER |
| registrationNumber? | String | |
| panNumber?, authorizedPerson? | String | Private registration details; authorized reviewers only |
| registrationType? | String | TRUST, SOCIETY, SECTION_8, OTHER |
| verificationDocuments? | List of strings | Private S3 object keys only |
| location | Location | |
| address? | Address | |
| email?, phone? | String | |
| serviceRadiusKm? | Number | Required for collectors; > 0, default 25 |
| isAcceptingDonations? | Boolean | Required for collectors |
| verificationStatus | String | PENDING, UNDER_REVIEW, MORE_INFO_REQUIRED, VERIFIED, REJECTED, SUSPENDED |
| createdBy, verifiedBy? | String | Users.id |
| verifiedAt?, verificationNotes? | String | |

## BlanketRun (donations)

| Field | Type | Notes |
|---|---|---|
| donorId | String | Users.id |
| donorType | String | INDIVIDUAL, BUSINESS |
| donorDisplayName? | String | |
| isAnonymous | Boolean | |
| category, subcategory, unit | String | Item |
| title, description? | String | |
| condition | String | NEW, GOOD, USABLE, NOT_APPLICABLE |
| images? | List of strings | Donation image keys or URLs |
| quantity | Number | > 0; cannot change after the first allocation |
| quantityAllocated, quantityDelivered | Number | Default 0; quantityDelivered ≤ quantityAllocated ≤ quantity |
| pickupMode | String | PICKUP, DROPOFF, BOTH |
| location | Location | |
| pickupAddress? | Address | |
| expiryAt? | String | |
| status | String | AVAILABLE, MATCHED, COMPLETED, CANCELLED, EXPIRED |

### Extra donation fields

| Field | Type | Notes |
|---|---|---|
| foodType? | String | COOKED, PACKAGED, RAW_GROCERY |
| dietType? | String | VEG, NON_VEG, MIXED |
| batchId? | String | FOOD only; use donation ID if omitted. One batch per food donation |
| preparedAt?, consumeBefore? | String | Food preparation time and consumption deadline |
| storageCondition?, packagingDetails? | String | |
| allergens? | List of strings | |
| foodSafetyDeclaration? | Boolean | Donor declaration |
| size?, genderCategory?, season?, clothingType? | String | CLOTHES only |

## Requests

| Field | Type | Notes |
|---|---|---|
| organizationId | String | Organizations.id (shelter) |
| category, subcategory, unit | String | Item |
| title, description?, neededBy? | String | |
| quantityRequired | Number | > 0 |
| quantityReserved, quantityInTransit, quantityFulfilled | Number | Start at 0. Their total cannot exceed quantityRequired |
| quantityAllocated? | Number | Calculated total: quantityReserved + quantityInTransit + quantityFulfilled |
| urgency | String | LOW, MEDIUM, HIGH, CRITICAL |
| approvedBy? | String | Users.id of the approving ADMIN |
| approvedAt? | String | Set with approvedBy on approval |
| rejectionReason? | String | Required when REJECTED |
| location | Location | |
| status | String | PENDING, APPROVED, PARTIALLY_FULFILLED, FULFILLED, REJECTED, CANCELLED |

## Matches

| Field | Type | Notes |
|---|---|---|
| allocationSource | String | DONATION, INVENTORY |
| organizationId | String | Organizations.id (destination) |
| donationId? | String | BlanketRun.id; required for DONATION, absent for INVENTORY |
| inventoryId? | String | Inventory.id; required for INVENTORY, absent for DONATION |
| sourceOrganizationId? | String | Organizations.id; required for INVENTORY, absent for DONATION |
| requestId? | String | Requests.id; required for INVENTORY, absent for DONATION |
| allocatedQuantity | Number | > 0 |
| unit | String | Same as the donation or inventory item |
| matchScore? | Number | |
| matchedAt, respondedAt? | String | |
| respondedBy? | String | Users.id of the person who rejected or withdrew the suggestion |
| confirmedBy? | String | Users.id of receiving NGO member; required for drop-off |
| confirmedAt? | String | Required for drop-off |
| status | String | SUGGESTED, ACCEPTED, REJECTED, CANCELLED, COMPLETED |

| allocationSource | organizationId | PickupTasks.taskType |
|---|---|---|
| DONATION | Collection NGO | COLLECTION for pickup; no task for drop-off |
| INVENTORY | Requesting shelter (Requests.organizationId) | DELIVERY |

## PickupTasks

Read category and subcategory from the linked donation for COLLECTION or request for DELIVERY.

| Field | Type | Notes |
|---|---|---|
| id, matchId | String | id = matchId = Matches.id |
| taskType | String | COLLECTION, DELIVERY |
| organizationId | String | Organizations.id (destination) |
| donationId? | String | BlanketRun.id; required for COLLECTION |
| sourceOrganizationId? | String | Organizations.id; required for DELIVERY |
| requestId? | String | Requests.id; required for DELIVERY |
| volunteerId? | String | Users.id; required once claimed |
| quantity | Number | > 0; fixed after claim |
| unit | String | Same as the match |
| pickupAddress?, deliveryAddress? | Address | |
| pickupProofUrl?, deliveryProofUrl? | String | Private pickup and delivery proof |
| scheduledAt?, claimedAt?, pickedUpAt?, completedAt?, cancelledAt? | String | |
| cancelledBy?, returnedBy? | String | Users.id of the person cancelling or confirming a return |
| confirmedBy? | String | Users.id of authorized destination member; required when DELIVERED |
| confirmedAt? | String | Required when DELIVERED |
| status | String | OPEN, CLAIMED, PICKED_UP, DELIVERED, CANCELLED |

## Inventory

| Field | Type | Notes |
|---|---|---|
| id | String | `JSON.stringify([organizationId, category, subcategory, unit])`; for FOOD append batchId inside the array before encoding |
| organizationId | String | Organizations.id (collection point) |
| category, subcategory, unit | String | Item |
| quantityOnHand | Number | Stock physically at the NGO; starts at 0 |
| quantityReserved | Number | Default 0; ≤ quantityOnHand |
| quantityAvailable? | Number | Calculated stock: quantityOnHand − quantityReserved |
| batchId? | String | Required for FOOD; keep batches separate |
| preparedAt?, consumeBefore?, storageCondition? | String | Copy from the food batch at receipt |
| lastUpdatedAt | String | |

## DistributionRecords

| Field | Type | Notes |
|---|---|---|
| id, pickupTaskId | String | id = pickupTaskId = PickupTasks.id (delivered DELIVERY task) |
| matchId | String | Matches.id = pickupTaskId |
| requestId | String | Requests.id |
| organizationId | String | Organizations.id of the supplier |
| recipientOrganizationId? | String | Organizations.id of receiving shelter; required for SHELTER |
| donationId? | String | BlanketRun.id, only when the source donation is known |
| recipientType | String | SHELTER, COMMUNITY, INDIVIDUAL |
| recipientName? | String | Private; omit from public reports |
| proofUrl? | String | Private distribution proof |
| quantityDistributed | Number | > 0 |
| unit | String | Same as the delivery task |
| distributionDate | String | |
| confirmedBy | String | Users.id |

## Global secondary indexes

| Table | Index | Partition key (String) | Sort key (String) |
|---|---|---|---|
| Users | EmailIndex | email | — |
| Organizations | VerificationIndex | verificationStatus | createdAt |
| BlanketRun | DonorIndex | donorId | createdAt |
| BlanketRun | DonationStatusIndex | status | createdAt |
| BlanketRun | CategoryStatusIndex | category | status |
| Requests | OrganizationIndex | organizationId | createdAt |
| Requests | RequestStatusIndex | status | createdAt |
| Matches | DonationMatchIndex | donationId | matchedAt |
| Matches | OrganizationMatchIndex | organizationId | matchedAt |
| PickupTasks | VolunteerTaskIndex | volunteerId | createdAt |
| PickupTasks | OrganizationTaskIndex | organizationId | createdAt |
| PickupTasks | TaskStatusIndex | status | createdAt |
| Inventory | OrganizationInventoryIndex | organizationId | category |
| DistributionRecords | OrganizationDistributionIndex | organizationId | distributionDate |
| DistributionRecords | RecipientDistributionIndex | recipientOrganizationId | distributionDate |

## Claim and receipt rules

| Who or what | Requirement |
|---|---|
| Volunteer | ACTIVE user with the VOLUNTEER role |
| All participating organizations | VERIFIED |
| NGO receiving a donation | Collector with isAcceptingDonations = true and the donation category in acceptedCategories |
| Volunteer collection | Straight-line distance from NGO to pickup ≤ serviceRadiusKm. No radius check for drop-offs |
| Donation | AVAILABLE, not expired. Pickup: PICKUP or BOTH. Drop-off: DROPOFF or BOTH |
| NGO sending stock | DONATION_DISTRIBUTION |
| Shelter receiving stock | RECIPIENT with an APPROVED or PARTIALLY_FULFILLED request |
| Receipt confirmation | Only an authorized member of the receiving organization |

### Preventing double claims

- A suggestion or OPEN task reserves nothing. A claim changes the match from SUGGESTED to ACCEPTED and the task from OPEN to CLAIMED.
- For a direct claim, create missing records with the same ID only if they don't exist. Never overwrite a match or task.
- Check linked IDs. For collection, compare donation and NGO stock; for delivery, compare stock and request. Category, subcategory and unit must match.
- For FOOD, keep the same batch ID on receipt and return. Do not allocate a donation or batch past its consumeBefore deadline.
- Check eligibility and quantities in the claim transaction. Return 409 Conflict if another claim won or too few items remain.
- Save all changes for each claim, pickup, receipt or cancellation in one DynamoDB transaction, including the match and task when present.
- Check the current status before each change: OPEN → CLAIMED → PICKED_UP → DELIVERED.
- On a version conflict, reread and recheck before retrying. Limit retries.
- If the same step already succeeded for the same ID, actor and details, return success without writing again. Conflicting reuse returns 409. Insert DistributionRecords only if `attribute_not_exists(id)`.

### Cancellations and returns

- Cancel OPEN or CLAIMED tasks before pickup. Only CLAIMED tasks release reservations. Close the matching suggestion or accepted match too.
- Cancel a request only when quantityReserved and quantityInTransit are both 0.
- Cancel a donation only when quantityAllocated = quantityDelivered. Expiry blocks new claims and drop-offs, not existing trips.
- After pickup, keep the task PICKED_UP until receipt or confirmed return. Never cancel a delivered task.
- On a coordinator-confirmed return, close the task and match as CANCELLED in one transaction. For DELIVERY, move q from request quantityInTransit back to NGO quantityOnHand. For COLLECTION returned to the donor, subtract q from quantityAllocated. Do not release reservations again.

## Available quantities

`q` is the quantity claimed or dropped off and must be greater than 0.
Calculate Requests.quantityAllocated and Inventory.quantityAvailable from the counters. If stored for compatibility, refresh them in the same transaction as the counters. Never edit them separately.

| Quantity | Formula | Must be at least |
|---|---|---|
| Donation available | quantity − quantityAllocated | q for collection or drop-off |
| Inventory available | quantityOnHand − quantityReserved | q for delivery |
| Request unallocated | quantityRequired − quantityReserved − quantityInTransit − quantityFulfilled | q for delivery |

## Status changes

Use the first matching row for each table.

| Table | Condition or event | Status |
|---|---|---|
| BlanketRun | Already CANCELLED or EXPIRED | Unchanged |
| BlanketRun | quantityDelivered = quantity | COMPLETED |
| BlanketRun | quantityAllocated = quantity | MATCHED |
| BlanketRun | quantityAllocated < quantity | AVAILABLE |
| Requests | Already REJECTED or CANCELLED | Unchanged |
| Requests | New request awaiting ADMIN review | PENDING |
| Requests | ADMIN rejects with a reason | REJECTED |
| Requests | quantityFulfilled = quantityRequired | FULFILLED |
| Requests | 0 < quantityFulfilled < quantityRequired | PARTIALLY_FULFILLED |
| Requests | ADMIN sets approvedBy and approvedAt; quantityFulfilled = 0 | APPROVED |
| Matches | Suggested / claimed / receipt confirmed | SUGGESTED / ACCEPTED / COMPLETED |
| Matches | Rejected / cancelled | REJECTED / CANCELLED |

## Quantity changes

### Collection: donor → NGO

`quantityDelivered` counts items the NGO has received, not items delivered to a shelter.

| Event | BlanketRun.quantityAllocated | BlanketRun.quantityDelivered | Inventory.quantityOnHand |
|---|---|---|---|
| Claim | +q | 0 | 0 |
| Pickup | 0 | 0 | 0 |
| NGO receipt | 0 | +q | +q |
| Cancel claimed task | −q | 0 | 0 |

### Donor drop-off

No volunteer or task. Check the donation and receiving NGO rules above, then save both changes in one transaction:

- Create a COMPLETED DONATION match using the receipt ID as its id. Require `attribute_not_exists(id)` and set allocatedQuantity = q, confirmedBy and confirmedAt.
- Add q to the donation's quantityAllocated and quantityDelivered and the NGO's quantityOnHand.

### Delivery: NGO → shelter

| Event | Inventory.quantityOnHand | Inventory.quantityReserved | Requests.quantityReserved | Requests.quantityInTransit | Requests.quantityFulfilled |
|---|---|---|---|---|---|
| Claim | 0 | +q | +q | 0 | 0 |
| Pickup | −q | −q | −q | +q | 0 |
| Shelter receipt | 0 | 0 | 0 | −q | +q |
| Cancel claimed task | 0 | −q | −q | 0 | 0 |
