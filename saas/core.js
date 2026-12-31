(function exposeCore(root) {
  "use strict";
  const NAV = Object.freeze([
    ["overview", "Overview", "◈"], ["tenants", "Businesses", "▦"], ["onboarding", "Onboarding", "↗"],
    ["permissions", "Business permissions", "⊞"], ["goLive", "Business Go Live", "◉"], ["website", "Website & promotions", "◫"],
    ["plans", "Plans & pricing", "▤"], ["subscriptions", "Subscriptions", "◷"], ["billing", "Billing & GST", "▤"], ["domains", "Domains", "◎"],
    ["revenue", "Revenue", "↗"], ["usage", "Usage", "▥"], ["support", "Support access", "◇"], ["audit", "Audit history", "≡"], ["security", "Account security", "◇"]
  ]);
  const SENSITIVE = new Set(["lifecycle.transition", "owner.assign", "plans.create", "plans.retire", "subscriptions.assign", "subscriptions.change", "subscriptions.cancel", "trials.extend", "invoices.credit", "payments.record", "domains.verify", "support.grant", "support.revoke"]);
  const STEPS = Object.freeze([
    { id: "owner", name: "Owner identity" }, { id: "business", name: "Business details" },
    { id: "plan", name: "Plan or trial" }, { id: "property", name: "Property details" },
    { id: "outlets", name: "Food operations", food: true }, { id: "rooms", name: "Rooms & capacity", rooms: true },
    { id: "menu", name: "Menu setup", food: true }, { id: "tax", name: "Tax & billing" },
    { id: "staff", name: "Staff & roles" }, { id: "payments", name: "Payment readiness" },
    { id: "notifications", name: "Notifications" }, { id: "domain", name: "Website & domain" },
    { id: "preview", name: "Review configuration" }, { id: "readiness", name: "Readiness checks" },
    { id: "activation", name: "Authorized private test" }
  ]);
  function stepsFor(type) {
    if (!["hotel", "restaurant", "hotel_restaurant"].includes(type)) return [];
    return STEPS.filter(step => !(step.food && type === "hotel") && !(step.rooms && type === "restaurant"));
  }
  function progressFor(type, saved = [], readiness = {}, lifecycle = "draft") {
    const applicable = stepsFor(type), completed = new Set(saved.map(item => item.step));
    if (readiness.ownerAssigned === true) completed.add("owner");
    if (readiness.configurationReady === true) completed.add("readiness");
    if (lifecycle === "approved_for_test") completed.add("activation");
    const completedIds = applicable.filter(step => completed.has(step.id)).map(step => step.id);
    return { total: applicable.length, done: completedIds.length, completedIds };
  }
  function unwrap(response) {
    if (response && typeof response === "object" && !Array.isArray(response)) {
      if (response.result && typeof response.result === "object") return response.result;
      if (response.data && typeof response.data === "object") return response.data;
    }
    return response || {};
  }
  function rows(response, key) {
    const value = unwrap(response);
    return Array.isArray(value[key]) ? value[key] : [];
  }
  function statusTone(value) {
    const state = String(value || "").toLowerCase();
    if (["ready", "active", "verified", "approved_for_test", "pass", "complimentary"].includes(state)) return "green";
    if (["blocked", "suspended", "failed", "expired", "revoked", "fail"].includes(state)) return "red";
    return "amber";
  }
  function label(value) {
    return String(value ?? "—").replace(/[_-]/g, " ").replace(/\b\w/g, character => character.toUpperCase());
  }
  function staffLoginUrl(slug) {
    if (typeof slug !== "string" || !/^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/.test(slug)) return null;
    return "https://www.servehotels.xyz/staff-orders?hotel=" + encodeURIComponent(slug);
  }
  function matches(tenant, search, state) {
    const text = [tenant.displayName, tenant.tenantKey, tenant.propertyName, tenant.propertySlug].join(" ").toLocaleLowerCase();
    return (!search || text.includes(search.toLocaleLowerCase())) && (!state || tenant.state === state);
  }
  function privateDefaults(op) {
    const rooms = op.rooms === true, food = op.food === true, reports = op.reporting === true;
    const combined = op.combined === true && rooms && food;
    return {roomBooking:rooms && (!op.combined || combined),staffOrdering:food,
      roomService:combined,combinedBilling:combined,foodReports:reports && food,
      roomReports:reports && rooms,combinedReports:reports && combined};
  }
  function safeError(error) {
    const billing={
      TASK8_GST_REHEARSAL:"Use an expired, suspended private QA trial with empty billing profiles, no issued invoices and commercial access off.",
      TASK8_GST_NUMBER:"Check the GSTIN, including its state and final check character.",
      TASK8_GST_CONFLICT:"Someone changed this profile. Close the form, refresh and review it again.",
      TASK8_GST_SUPPLIER:"Set up the registered supplier in Billing & GST before recording a taxed subscription.",
      TASK8_GST_RECIPIENT:"Review the client's billing details and place of supply in Billing & GST.",
      TASK8_GST_RATE:"Choose a priced, tax-reviewed plan matching the supplier rate. Review Billing & GST.",
      TASK8_GST_SERIES:"The invoice series is full. Stop billing and contact the platform administrator."
    };
    if(Object.hasOwn(billing,error?.code))return billing[error.code];
    if (error?.code === "TASK8_WEBSITE_MENU_EMPTY") return "Guests cannot see any dishes. In Business permissions, allow Categories. The owner can then select Website for an active category with an available dish under Menu & gallery → Categories. Or turn off website orders in Release settings.";
    if (error?.code === "TASK8_PLATFORM_NAME") return "Choose a different subdomain. This name is reserved or invalid.";
    if (error?.code === "TASK8_DOMAIN_CONFLICT") return "This address is reserved or belongs to another property. Choose another subdomain.";
    if (error?.code === "TASK8_PLATFORM_PENDING") return "DNS, HTTPS or the website build could not be verified. No address was saved. Please retry shortly.";
    if (error?.code === "TASK8_PLATFORM_SCOPE") return "Refresh the business and check its private approval, plan and website status.";
    if (error?.code === "TASK8_REAUTHENTICATION_FAILED") return "Administrator password could not be verified. Check it and try again.";
    if (error?.code === "TASK8_ENROLLMENT_CONFLICT") return "This property or owner changed. Refresh and review the current enrollment details.";
    if (error?.code === "TASK8_RELEASE_PENDING") return "Check the current plan, verified hostname, DNS, TLS and website build before publishing.";
    if (error?.code === "TASK8_RECEIPT_CONFLICT") return "Receipt already recorded. Check this business’s invoice history.";
    if (["TASK8_DNS_MISSING","TASK8_DNS_REQUIRED"].includes(error?.code)) return "The claimed hostname needs its unique _saas-verify TXT record. Check DNS and retry.";
    if (error?.code === "TASK8_OPEN_STAYS_CONFLICT") return "Complete or cancel open bookings before turning off Room Booking.";
    const code = String(error?.code || "");
    if (error?.status === 429) return "Too many requests. Wait up to 15 minutes before retrying. Your saved steps are preserved.";
    if (error?.status === 503) return "The SaaS control plane is disabled or its local database is not ready. Existing hotel operations are unaffected.";
    if (error?.status === 401) return "Your administrator session needs renewal. Sign in again to continue.";
    if (error?.status === 403) return "Your session is not authorized for this action. Review administrator access and any required security confirmation.";
    if (error?.status === 409 || /revision|conflict|stale/i.test(code)) return "This record changed or the request conflicts with an existing action. Refresh the record before trying again.";
    if (error?.status === 400 || error?.status === 422) return "The configuration could not be accepted. Check the required fields and the saved business scope.";
    return "The request could not be completed. Refresh to review the latest saved state before retrying.";
  }
  function normalizedHost(value) {
    const host = String(value || "").trim().toLowerCase();
    if (!host || host.length > 253 || !/^[a-z0-9.-]+$/.test(host) || !host.includes(".") || host.split(".").some(part => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) throw new Error("Enter a hostname such as hotel.example.com, without a path or protocol.");
    return host;
  }
  function integer(value, name, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
    const raw = String(value ?? "");
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < minimum || Number(raw) > maximum) throw new Error(`${name} must be a whole number between ${minimum} and ${maximum}.`);
    return Number(raw);
  }
  function identity(value) {
    const id = String(value || "").trim();
    if (!/^[1-9]\d*$/.test(id)) throw new Error("Choose an existing property or owner identity.");
    return id; // BIGINT stays a string; never round large database identities.
  }
  // Only the form uses decimal text. Persist the same exact integers as before.
  function decimalText(value) {
    if (value == null || value === "") return "";
    const digits = String(value);
    if (!/^\d+$/.test(digits) || !Number.isSafeInteger(Number(digits))) throw Error("Refresh to check the saved value.");
    const padded = digits.padStart(3, "0");
    return padded.slice(0, -2) + "." + padded.slice(-2);
  }
  function hundredths(value, {label, unit, min = 0, max}) {
    let text = String(value ?? "").trim();
    if (unit === "₹") text = text.replace(/^₹\s*/, "");
    if (unit === "%") text = text.replace(/\s*%$/, "");
    // Permit pasted Indian and international thousands separators, never a decimal comma.
    if (unit === "₹" && /^(?:\d{1,2}(?:,\d{2})+|\d{1,3}(?:,\d{3})*),\d{3}(?:\.\d{1,2})?$/.test(text))
      text = text.replace(/,/g, "");
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text))
      throw Error(label + " requires a non-negative number with up to two decimal places.");
    const [whole, fraction = ""] = text.split(".");
    const result = Number(whole + fraction.padEnd(2, "0"));
    if (!Number.isSafeInteger(result) || result < min || result > max)
      throw Error(label + " must be between " + decimalText(min) + " and " + decimalText(max) + ".");
    return result;
  }
  function resourceValues(kind, entered) {
    if (!["rooms", "menu"].includes(kind) || !Array.isArray(entered) || entered.length < 1 || entered.length > 100) throw new Error("Enter between one and one hundred resource records.");
    const keys = new Set(), entries = entered.map(row => {
      const key = String(kind === "rooms" ? row.roomNumber : row.itemId).trim();
      if (!key || keys.has(key.toLowerCase())) throw new Error("Every resource needs a unique room number or menu item identifier.");
      keys.add(key.toLowerCase());
      if (kind === "rooms") return { roomNumber: key, title: String(row.title || "").trim(), roomTypeName: String(row.roomTypeName || "").trim(), capacity: integer(row.capacity, "Capacity", 1, 100), basePriceMinor: integer(row.basePriceMinor, "Room price", 0, 9999999999) };
      if (!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(key) || !/^[a-z0-9][a-z0-9_-]{0,59}$/.test(String(row.category || ""))) throw new Error("Menu identifiers and categories use lowercase letters, numbers, hyphens and underscores.");
      return { itemId: key, name: String(row.name || "").trim(), category: String(row.category).trim(), priceMinor: integer(row.priceMinor, "Menu price", 0, 9999999999) };
    });
    if (entries.some(row => kind === "rooms" ? row.roomNumber.length > 40 || row.title.length < 2 || row.title.length > 120 || row.roomTypeName.length < 2 || row.roomTypeName.length > 80 : row.name.length < 2 || row.name.length > 120)) throw new Error("Use descriptive resource names (2–120 characters) and a room type (2–80 characters).");
    return kind === "rooms" ? { roomCount: entries.length, capacity: Math.max(...entries.map(row => row.capacity)), rooms: entries } : { itemCount: entries.length, reviewed: true, items: entries };
  }
  function currency(amountMinor, currencyCode = "INR") {
    if (!Number.isSafeInteger(Number(amountMinor))) return "Amount unavailable";
    try { return new Intl.NumberFormat("en-IN", { style: "currency", currency: currencyCode }).format(Number(amountMinor) / 100); } catch { return "Amount unavailable"; }
  }
  function releaseNotice(tenant, result, title, action) {
    const saved = action === "website" ? "Website saved" : action === "restore" ? "Previous website restored" : title + " saved";
    const status = result.isPubliclyActive ? "Public website live." :
      result.commercialActivation ? "Commercial approval is on. Guest access is paused." :
      tenant.legacyEnrolled ? "Commercial access is off. The existing website remains available." : "Public access is off.";
    return saved + " for " + tenant.displayName + ". " + status;
  }
  const api = Object.freeze({ NAV, SENSITIVE, STEPS, privateDefaults, stepsFor, progressFor, unwrap, rows, statusTone, label, matches, staffLoginUrl, safeError, normalizedHost, integer, identity, decimalText, hundredths, currency, resourceValues, releaseNotice });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ServeSaas = api;
}(typeof window !== "undefined" ? window : globalThis));
