// FLOW: Donation form → check item and optional fields → clean donation details
const UNITS = {
  BLANKETS: ["PIECES"],
  CLOTHES: ["PIECES"],
  FOOD: ["KG", "PACKETS", "SERVINGS", "PIECES"],
  BOOKS: ["PIECES"],
  ESSENTIALS: ["PIECES", "PACKETS", "KG"],
  OTHER: ["PIECES", "PACKETS", "KG"],
};
const CLOTHING = ["JACKET", "SWEATER", "COAT", "THERMAL", "SHAWL", "SOCKS", "OTHER"];

export function text(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`Invalid ${field}.`);
  return value.trim();
}

export function timestamp(value, field) {
  const time = text(value, field);
  const date = new Date(time);
  const normalized = time.replace(/(T\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/,
    (_, clock, fraction = "") => clock + "." + fraction.padEnd(3, "0") + "Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== normalized) {
    throw new TypeError(`${field} must be a UTC timestamp ending in Z.`);
  }
  return date.toISOString();
}

export function validateItemType({ category, subcategory, unit }) {
  if (typeof category !== "string" || !Object.hasOwn(UNITS, category) || !UNITS[category].includes(unit)) {
    throw new TypeError("Invalid category or unit.");
  }
  if (category === "BLANKETS" && subcategory !== "WINTER_BLANKET") throw new TypeError("Invalid blanket type.");
  if (category === "CLOTHES" && !CLOTHING.includes(subcategory)) throw new TypeError("Invalid clothing type.");
}

export function validateItem(item, quantity) {
  validateItemType(item);
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new TypeError("Expected a positive whole quantity.");
}

function validateOffer({ condition, pickupMode }) {
  if (!["NEW", "GOOD", "USABLE", "NOT_APPLICABLE"].includes(condition)) throw new TypeError("Invalid condition.");
  if (!["PICKUP", "DROPOFF", "BOTH"].includes(pickupMode)) throw new TypeError("Invalid pickup mode.");
}

function foodDetails(form, id, now) {
  const food = { batchId: form.batchId === undefined ? id : text(form.batchId, "batchId") };
  const options = { foodType: ["COOKED", "PACKAGED", "RAW_GROCERY"], dietType: ["VEG", "NON_VEG", "MIXED"] };
  for (const [field, allowed] of Object.entries(options)) {
    if (form[field] === undefined) continue;
    if (!allowed.includes(form[field])) throw new TypeError(`Invalid ${field}.`);
    food[field] = form[field];
  }
  if (form.foodSafetyDeclaration !== undefined) {
    if (typeof form.foodSafetyDeclaration !== "boolean") throw new TypeError("Invalid food declaration.");
    food.foodSafetyDeclaration = form.foodSafetyDeclaration;
  }
  if (form.preparedAt !== undefined) food.preparedAt = timestamp(form.preparedAt, "preparedAt");
  if (form.consumeBefore !== undefined) {
    food.consumeBefore = timestamp(form.consumeBefore, "consumeBefore");
    if (food.consumeBefore <= now || (food.preparedAt && food.consumeBefore <= food.preparedAt)) {
      throw new TypeError("Food deadline must be in the future and after preparation.");
    }
  }
  return food;
}

function extraDetails(form, id, now) {
  const food = form.category === "FOOD";
  const details = food ? foodDetails(form, id, now) : {};
  const fields = ["description"];
  if (food) fields.push("storageCondition", "packagingDetails");
  if (form.category === "CLOTHES") fields.push("size", "genderCategory", "season", "clothingType");
  for (const field of fields) {
    if (form[field] !== undefined) details[field] = text(form[field], field);
  }
  for (const field of food ? ["images", "allergens"] : ["images"]) {
    if (form[field] === undefined) continue;
    if (!Array.isArray(form[field])) throw new TypeError(`Invalid ${field} list.`);
    details[field] = form[field].map(value => text(value, field));
  }
  if (form.pickupAddress !== undefined) {
    details.pickupAddress = {};
    for (const field of ["street", "city", "state", "pincode", "country"]) {
      details.pickupAddress[field] = text(form.pickupAddress?.[field], field);
    }
  }
  if (form.expiryAt !== undefined) {
    details.expiryAt = timestamp(form.expiryAt, "expiryAt");
    if (details.expiryAt <= now) throw new TypeError("Donation already expired.");
  }
  return details;
}

export function donationFields(form, id, now) {
  if (!form || typeof form !== "object") throw new TypeError("Missing donation details.");
  validateItem(form, form.quantity);
  validateOffer(form);
  const { category, unit, quantity, condition, pickupMode, isAnonymous = false } = form;
  const { latitude, longitude } = form.location ?? {};
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new TypeError("Invalid donation location.");
  }
  if (typeof isAnonymous !== "boolean") throw new TypeError("Invalid anonymity setting.");
  return {
    isAnonymous, category, subcategory: text(form.subcategory, "subcategory"),
    title: text(form.title, "title"), unit, quantity, condition, pickupMode,
    location: { latitude, longitude },
    ...extraDetails(form, id, now),
  };
}
