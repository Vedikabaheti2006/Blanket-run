// FLOW: Fictional Jaipur sites and users → linked offers, requests and pickup history → local demo only
import { donationFields } from "../src/repositories/donationFields.js";
import { inventoryId } from "../src/repositories/inventory.js";
import { newMatchWrites } from "../src/repositories/transactions.js";
import { tables } from "../src/repositories/dynamodb.js";

const blankets = { category: "BLANKETS", subcategory: "WINTER_BLANKET", unit: "PIECES" };
const jackets = { category: "CLOTHES", subcategory: "JACKET", unit: "PIECES" };

function id(number) {
  return "de000000-0000-4000-8000-" + String(number).padStart(12, "0");
}

export function jaipurDemo(now = Date.now()) {
  const time = hours => new Date(now + hours * 3600000).toISOString();
  const base = number => ({ id: id(number), createdAt: time(-24), updatedAt: time(-24), version: 1 });
  const users = ["ADMIN", "DONOR", "VOLUNTEER", "VOLUNTEER"].map((role, index) => ({
    ...base(index + 1), roles: [role], fullName: "Demo " + role + " " + (index + 1),
    email: "demo" + (index + 1) + "@example.invalid", accountType: "INDIVIDUAL", status: "ACTIVE",
  }));

  function site(number, area, type, latitude, longitude) {
    const name = "Demo " + area + " " + type;
    const member = { ...base(number + 10), roles: ["ORG_MEMBER"], organizationId: id(number),
      fullName: name + " coordinator", email: "site" + number + "@example.invalid",
      accountType: "INDIVIDUAL", status: "ACTIVE" };
    users.push(member);
    const collector = type !== "SHELTER";
    return { ...base(number), name, displayName: name, organizationTypes: [type], location: { latitude, longitude },
      capabilities: [collector ? "DONATION_DISTRIBUTION" : "RECIPIENT"],
      acceptedCategories: ["BLANKETS", "CLOTHES", "FOOD", "BOOKS", "ESSENTIALS", "OTHER"],
      ...(collector && { serviceRadiusKm: 25, isAcceptingDonations: true }),
      createdBy: member.id, verificationStatus: "VERIFIED", verifiedBy: id(1), verifiedAt: time(-23),
      updatedAt: time(-23), version: 2 };
  }
  const sites = [
    site(10, "Mansarovar", "NGO", 26.855, 75.764),
    site(11, "Malviya Nagar", "CHARITY", 26.854, 75.81),
    site(12, "Sodala", "SHELTER", 26.904, 75.769),
    site(13, "Raja Park", "SHELTER", 26.894, 75.828),
  ];

  function offer(number, item, quantity, title, latitude, longitude) {
    const form = { condition: "GOOD", pickupMode: "BOTH", ...item, title: "Demo: " + title,
      quantity, location: { latitude, longitude } };
    return { ...base(number), ...donationFields(form, id(number), time(0)), donorId: id(2),
      donorType: "INDIVIDUAL", status: "AVAILABLE", quantityAllocated: 0, quantityDelivered: 0 };
  }
  const donations = [
    { ...offer(30, blankets, 100, "Winter blankets", 26.883, 75.787),
      quantityAllocated: 60, quantityDelivered: 60, version: 3, updatedAt: time(-15) },
    offer(31, { ...jackets, size: "M", season: "WINTER" }, 12, "Jackets", 26.86, 75.802),
    offer(32, { category: "FOOD", subcategory: "Rice", unit: "PACKETS", condition: "NOT_APPLICABLE",
      foodType: "PACKAGED", dietType: "VEG", consumeBefore: time(72), foodSafetyDeclaration: true },
      20, "Rice packets", 26.91, 75.79),
    offer(33, { category: "BOOKS", subcategory: "TEXTBOOK", unit: "PIECES" }, 15, "Books", 26.9, 75.81),
    offer(34, { category: "ESSENTIALS", subcategory: "SOAP", unit: "PIECES" }, 25, "Soap", 26.89, 75.78),
    offer(35, { category: "OTHER", subcategory: "BAG", unit: "PIECES" }, 8, "Bags", 26.87, 75.79),
  ];
  const demand = { quantityReserved: 0, quantityInTransit: 0, quantityFulfilled: 0, neededBy: time(48) };
  const requests = [
    { ...base(40), ...blankets, ...demand, organizationId: id(12), location: sites[2].location,
      title: "Demo: bedding", quantityRequired: 50, urgency: "HIGH", status: "PARTIALLY_FULFILLED",
      approvedBy: id(1), approvedAt: time(-20), quantityFulfilled: 20, updatedAt: time(-6), version: 5 },
    { ...base(41), ...jackets, ...demand, organizationId: id(13), location: sites[3].location,
      title: "Demo: jackets", quantityRequired: 12, urgency: "MEDIUM", status: "PENDING" },
  ];

  const stock = { ...blankets, organizationId: id(10), createdAt: time(-15), lastUpdatedAt: time(-7),
    quantityOnHand: 40, quantityReserved: 0, version: 3 };
  stock.id = inventoryId(stock);
  const collection = { allocationSource: "DONATION", donationId: id(30), organizationId: id(10) };
  const delivery = { allocationSource: "INVENTORY", inventoryId: stock.id, sourceOrganizationId: id(10),
    requestId: id(40), organizationId: id(12) };
  const matches = [], tasks = [];
  function assignment(number, source, quantity, hour, receiver) {
    const createdAt = time(hour);
    const match = { ...base(number), ...source, allocatedQuantity: quantity, unit: "PIECES",
      matchedAt: createdAt, createdAt, updatedAt: createdAt, status: "SUGGESTED" };
    const task = newMatchWrites(match)[1].Put.Item;
    if (receiver) {
      const updatedAt = time(hour + 3);
      Object.assign(match, { status: "COMPLETED", respondedAt: time(hour + 1), version: 4, updatedAt });
      Object.assign(task, { status: "DELIVERED", volunteerId: id(3), claimedAt: time(hour + 1),
        pickedUpAt: time(hour + 2), confirmedBy: receiver, confirmedAt: updatedAt, completedAt: updatedAt,
        updatedAt, version: 4 });
    }
    matches.push(match);
    tasks.push(task);
  }
  assignment(50, collection, 60, -18, id(20));
  assignment(51, delivery, 20, -9, id(22));
  assignment(52, collection, 40, -2);
  assignment(53, delivery, 30, -1);
  const record = { id: id(51), pickupTaskId: id(51), matchId: id(51), requestId: id(40),
    organizationId: id(10), recipientOrganizationId: id(12), recipientType: "SHELTER",
    quantityDistributed: 20, unit: "PIECES", confirmedBy: id(22), distributionDate: time(-6), createdAt: time(-6) };
  return {
    [tables.users]: users, [tables.organizations]: sites, [tables.donations]: donations,
    [tables.requests]: requests, [tables.inventory]: [stock], [tables.matches]: matches,
    [tables.pickupTasks]: tasks, [tables.distributionRecords]: [record],
  };
}

if (import.meta.main) console.log(JSON.stringify(jaipurDemo(), null, 2));
