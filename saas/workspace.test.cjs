"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
const C = require("./core.js");

test("restaurant onboarding excludes rooms and hotel-only excludes food setup", () => {
  const restaurant = C.stepsFor("restaurant").map(item => item.id), hotel = C.stepsFor("hotel").map(item => item.id), combined = C.stepsFor("hotel_restaurant").map(item => item.id);
  assert(!restaurant.includes("rooms")); assert(restaurant.includes("menu")); assert(!hotel.includes("menu")); assert(!hotel.includes("outlets")); assert(hotel.includes("rooms")); assert.equal(combined.length, 15); assert.deepEqual(C.stepsFor("unsupported"), []);
});
test("conditional progress reaches completion without requiring inapplicable steps", () => {
  for (const type of ["hotel", "restaurant", "hotel_restaurant"]) {
    const saved = C.stepsFor(type).filter(item => !["owner", "readiness", "activation"].includes(item.id)).map(item => ({ step: item.id }));
    const result = C.progressFor(type, [...saved, { step: "unsupported" }, ...saved], { ownerAssigned: true, configurationReady: true }, "approved_for_test");
    assert.equal(result.done, result.total); assert.equal(result.total, C.stepsFor(type).length);
    assert.equal(C.progressFor(type, saved, { ownerAssigned: true, configurationReady: false }).done, result.total - 2);
  }
});
test("property and owner BIGINT identities retain exact decimal precision", () => {
  assert.equal(C.identity("9223372036854775807"), "9223372036854775807");
  for (const value of ["-1", "0", "1.5", "1e3", "1;select", ""]) assert.throws(() => C.identity(value));
});
test("hostname form rejects paths, schemes, control characters and malformed labels", () => {
  assert.equal(C.normalizedHost(" HOTEL.Example.COM "), "hotel.example.com");
  for (const value of ["https://hotel.example.com", "hotel.example.com/path", "a..example.com", "-a.example.com", "hotel.example.com\n.evil/path", "x", "<img.example.com>"]) assert.throws(() => C.normalizedHost(value));
});
test("money and quota form rejects fractional, negative, exponent and unsafe amounts", () => {
  assert.equal(C.integer("1000000000000", "Price", 0, 1000000000000), 1000000000000);
  for (const value of ["1.01", "-2", "1e2", "Infinity", "9007199254740992"]) assert.throws(() => C.integer(value, "Limit"));
  assert.throws(() => C.integer("2", "Outlets", 0, 1));
});
test("room setup derives counts only from explicit records and preserves exact minor prices", () => {
  const value = C.resourceValues("rooms", [{ roomNumber: "201", title: "Garden room", roomTypeName: "Standard", capacity: "2", basePriceMinor: "150025" }, { roomNumber: "202", title: "Family room", roomTypeName: "Family", capacity: "4", basePriceMinor: "220099" }]);
  assert.equal(value.roomCount, 2); assert.equal(value.capacity, 4); assert.equal(value.rooms[0].basePriceMinor, 150025); assert.equal(value.rooms[1].roomNumber, "202");
  assert.throws(() => C.resourceValues("rooms", []));
  assert.throws(() => C.resourceValues("rooms", [{ roomNumber: "201", title: "Room", capacity: 2, basePriceMinor: 100 }, { roomNumber: "201", title: "Duplicate", capacity: 2, basePriceMinor: 100 }]));
});
test("menu setup rejects duplicate identifiers and accepts only explicit reviewed records", () => {
  const values = C.resourceValues("menu", [{ itemId: "tea", name: "Masala tea", category: "beverages", priceMinor: "2500" }]);
  assert.equal(values.itemCount, 1); assert.equal(values.reviewed, true); assert.equal(values.items[0].priceMinor, 2500);
  assert.throws(() => C.resourceValues("menu", [{ itemId: "<script>", name: "Tea", category: "drinks", priceMinor: 1 }]));
  assert.throws(() => C.resourceValues("menu", [{ itemId: "tea", name: "Tea", category: "drinks", priceMinor: "1.50" }]));
});
test("search and state filters use safe public projections", () => {
  const tenant = { displayName: "River House", tenantKey: "river", propertySlug: "river-stay", state: "draft" };
  assert(C.matches(tenant, "RIVER", "draft")); assert(!C.matches(tenant, "river", "suspended")); assert(!C.matches(tenant, "different", ""));
});
test("error presentation never echoes backend diagnostics or sensitive error bodies", () => {
  const diagnostic = "password=secret; SQLSTATE 42P01 raw session";
  for (const status of [400, 401, 403, 409, 422, 500, 503]) assert(!C.safeError({ status, message: diagnostic, code: "internal" }).includes("secret"));
  assert.match(C.safeError({ status: 503 }), /disabled/); assert.match(C.safeError({ status: 409 }), /Refresh/);
});
test("security confirmation covers the supported sensitive mutations", () => {
  for (const operation of ["owner.assign", "lifecycle.transition", "plans.create", "plans.retire", "subscriptions.assign", "subscriptions.change", "subscriptions.cancel", "trials.extend", "invoices.credit", "domains.verify", "support.grant", "support.revoke"]) assert(C.SENSITIVE.has(operation), operation);
  assert(!C.SENSITIVE.has("tenants.list"));
});
test("transport unwrap accepts direct and API-enveloped projections without inventing records", () => {
  assert.deepEqual(C.rows({ result: { tenants: [{ tenantId: "a" }] } }, "tenants"), [{ tenantId: "a" }]);
  assert.deepEqual(C.rows({ tenants: "unexpected" }, "tenants"), []);
  assert.deepEqual(C.unwrap({ data: { configurationReady: false } }), { configurationReady: false });
});

class Element {
  constructor(tag = "div") { this.tagName = tag; this.children = []; this.attributes = {}; this.listeners = {}; this.dataset = {}; this.style = {}; this._text = ""; this.isConnected = true; }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(item => item.textContent || "").join(""); }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = items; this._text = ""; }
  replaceWith(...items) { this.replacement = items; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  focus() {}
}
async function runWorkspace(respond) {
  const ids = Object.fromEntries(["content", "notice", "action-dialog", "dialog-close", "dialog-title", "dialog-body", "page-title", "page-description", "page-eyebrow", "refresh", "navigation", "main"].map(id => [id, new Element()]));
  ids.notice.textContent = "Loading platform workspace…";
  const requests = [], writes = [], document = { getElementById: id => ids[id], createElement: name => new Element(name), createTextNode: value => ({ textContent: String(value) }), querySelectorAll: selector => selector === ".nav-item" ? ids.navigation.children : [] };
  const sandbox = { window: { ServeSaas: C, APP_RUNTIME_CONFIG: { API_BASE_URL: "https://api.example.invalid/api" }, location: {} }, document, localStorage: { getItem: () => "existing-admin-token", setItem: (key, value) => writes.push([key, value]) }, crypto, TextEncoder, Node: Element, fetch: async (url, options) => { requests.push({ url, options }); const answer = respond(url, options, requests.length); return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body }; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "workspace.js"), "utf8"), sandbox, { filename: "workspace.js" });
  for (let round = 0; round < 30 && ids.content.attributes["aria-busy"] !== "false"; round++) await new Promise(resolve => setImmediate(resolve));
  return { ids, requests, writes };
}
test("default-off UI fails closed after one read and exposes no credential or payment form", async () => {
  const result = await runWorkspace(() => ({ status: 503, body: { code: "TASK8_DISABLED", message: "private database diagnostics" } }));
  assert.equal(result.requests.length, 1); assert.match(result.requests[0].url, /\/overview$/); assert.equal(result.requests[0].options.method, "GET");
  assert.equal(result.requests[0].options.headers.Authorization, "Bearer existing-admin-token"); assert.match(result.ids.content.textContent, /safely disabled/);
  assert(!result.ids.notice.textContent.includes("database diagnostics")); assert.equal(result.writes.length, 0); assert.equal(result.ids.content.attributes["aria-busy"], "false");
});
test("revoked administrator session uses existing refresh contract once then presents sign-in handoff", async () => {
  const result = await runWorkspace(url => ({ status: url.endsWith("/auth/refresh") ? 401 : 401, body: {} }));
  assert.equal(result.requests.length, 2); assert.match(result.requests[1].url, /\/api\/auth\/refresh$/); assert.equal(result.requests[1].options.headers["X-Auth-Intent"], "session-refresh"); assert.match(result.ids.notice.textContent, /existing admin workspace/); assert.equal(result.writes.length, 0);
});
test("renewed session stays in the existing token store and overview needs no mutation", async () => {
  const result = await runWorkspace((url, options, count) => count === 1 ? { status: 401, body: {} } : url.endsWith("/auth/refresh") ? { status: 200, body: { token: "renewed-token" } } : { status: 200, body: { result: { tenants: [] } } });
  assert.equal(result.requests.length, 3); assert.deepEqual(result.writes, [["hotel_platform_admin_token", "renewed-token"]]); assert.equal(result.requests[2].options.method, "GET"); assert.match(result.ids.content.textContent, /Your businesses/);
});

test("release package contains the reviewed nested workspace byte-exact and rejects unknown root pages", t => {
  const os = require("node:os"), builder = require("../scripts/build-task7-release.cjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "task8-saas-release-"));
  t.after(() => { const resolved = path.resolve(root), base = path.resolve(os.tmpdir()), relative = path.relative(base, resolved); assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative)); assert.match(path.basename(resolved), /^task8-saas-release-/); fs.rmSync(resolved, { recursive: true, force: true }); });
  const write = (name, data) => { const target = path.join(root, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, data); };
  const pages = ["admin.html", "index.html", "kitchen-display.html", "menu.html", "order-tracking.html", "qr-order-status.html", "rooms.html", "staff-orders.html"];
  const markup = '<meta name="app-backend-base-url" content="" /><meta name="app-api-base-url" content="" /><meta name="app-contact-sheet-url" content="" /><meta name="app-allow-order-whatsapp-fallback-on-save-failure" content="" /><meta name="app-open-whatsapp-after-verified-online-payment" content="" /><meta name="app-room-combined-checkout-frontend-enabled" content="false" />';
  for (const page of pages) write("frontend/" + page, markup);
  write("frontend/_headers", "/*\n X-Content-Type-Options: nosniff\n");
  for (const name of ["index.html", "workspace.css", "resources.css", "bootstrap.js", "core.js", "workspace.js"]) write("frontend/saas/" + name, fs.readFileSync(path.join(__dirname, name)));
  write("frontend/saas/workspace.test.cjs", "throw new Error('Never publish tests');");
  const config = { schema: "TASK7_FRONTEND_RELEASE_CONFIG_V1", environment: "synthetic", backendBaseUrl: "https://backend.example.invalid", apiBaseUrl: "https://backend.example.invalid/api", contactSheetUrl: "", policies: { allowOrderWhatsAppFallbackOnSaveFailure: false, openWhatsAppAfterVerifiedOnlinePayment: false, roomCombinedCheckoutFrontendEnabled: false } };
  write("config.json", JSON.stringify(config));
  const outputPath = ".cache/task7e/frontend/saas", result = builder.buildRelease({ configPath: path.join(root, "config.json"), outputPath }, { projectRoot: root });
  assert.equal(result.sourceUnchanged, true);
  for (const name of ["index.html", "workspace.css", "resources.css", "bootstrap.js", "core.js", "workspace.js"]) assert(fs.readFileSync(path.join(root, outputPath, "saas", name)).equals(fs.readFileSync(path.join(__dirname, name))), name);
  assert(!fs.existsSync(path.join(root, outputPath, "saas/workspace.test.cjs")));
  write("frontend/unreviewed.html", "Unknown page"); assert.throws(() => builder.buildRelease({ configPath: path.join(root, "config.json"), outputPath: ".cache/task7e/frontend/rejected" }, { projectRoot: root }), { code: "TASK7_RELEASE_PAGE_SCOPE_CHANGED" });
});

async function runBootstrap(values) {
  const nodes = { notice: new Element(), content: new Element() }, metas = {}, scripts = [], requests = [];
  const document = { getElementById: key => nodes[key], querySelector: key => metas[key] ||= { content: "" }, createElement: () => ({}), head: { append: script => { scripts.push(script.src); script.onload(); } } };
  const sandbox = { URL, window: { location: { href: "https://frontend.example.invalid/saas/index.html" }, APP_RUNTIME_CONFIG: { RUNTIME_CONFIG_DIAGNOSTICS: { hasMissingExplicitRuntimeConfig: false } } }, document, DOMParser: class { parseFromString() { return { querySelector: selector => ({ content: selector.includes("backend") ? values.backend : values.api }) }; } }, fetch: async (url, options) => { requests.push({ url: String(url), options }); return { ok: true, text: async () => "Existing public admin page" }; } };
  await vm.runInNewContext(fs.readFileSync(path.join(__dirname, "bootstrap.js"), "utf8"), sandbox);
  return { nodes, metas, scripts, requests };
}
test("nested workspace inherits only validated public deployment metadata without sending credentials", async () => {
  const result = await runBootstrap({ backend: "https://api.example.invalid", api: "https://api.example.invalid/api" });
  assert.equal(result.requests[0].url, "https://frontend.example.invalid/admin.html"); assert.equal(result.requests[0].options.credentials, "omit"); assert.equal(result.requests[0].options.headers, undefined);
  assert.deepEqual(result.scripts, ["../js/app-config.js", "./workspace.js"]);
});
test("bootstrap rejects insecure, credential-bearing and mixed-origin deployment targets", async () => {
  for (const values of [{ backend: "http://public.example.com", api: "http://public.example.com/api" }, { backend: "https://user:password@api.example.com", api: "https://api.example.com/api" }, { backend: "https://api.example.com", api: "https://other.example.com/api" }, { backend: "https://api.example.com/path", api: "https://api.example.com/api" }]) {
    const result = await runBootstrap(values); assert.equal(result.scripts.length, 0); assert.equal(result.nodes.notice.className, "notice error"); assert(!result.nodes.notice.textContent.includes("password@"));
  }
});
