"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
const C = require("./core.js");

test("legacy website edits and restores show the correct confirmation independently of commercial access",()=>{
  const tenant={legacyEnrolled:true,displayName:"Fictional hotel"};
  const paused={isPubliclyActive:false,commercialActivation:true};
  assert.equal(C.releaseNotice(tenant,{},"Save website","website"),
    "Website saved for Fictional hotel. Commercial access is off. The existing website remains available.");
  assert.match(C.releaseNotice(tenant,{},"Restore previous website","restore"),/^Previous website restored for Fictional hotel\./);
  assert.match(C.releaseNotice(tenant,paused,"Save website","website"),/Guest access is paused/);
  assert.match(C.releaseNotice(tenant,{isPubliclyActive:true},"Save website","website"),/Public website live/);
  assert.match(C.releaseNotice({legacyEnrolled:false,displayName:"Demo"},{},"Save website","website"),/Public access is off/);
});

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


test("rupee entry round trips integer prices exactly, including Indian grouping and small amounts", () => {
  const spec = {label:"Price (₹)", unit:"₹", min:0, max:1000000000000};
  for (const [value, expected] of [["1999",199900],["₹1,999.05",199905],["25.5",2550],["0.29",29],
    ["0.01",1],[".25",25],["₹ 12,34,567.89",123456789],["1,234,567.89",123456789],["0",0]]) {
    assert.equal(C.hundredths(value, spec), expected);
  }
  for (const amount of [0,1,9,10,29,2550,199900,235882,9999999999,1000000000000]) {
    assert.equal(C.hundredths(C.decimalText(amount),spec),amount);
    assert.equal(C.hundredths(C.currency(amount),spec),amount);
  }
  assert.equal(C.decimalText(12305),"123.05");
  assert.equal(C.decimalText(undefined),"");
  for (const invalid of ["", "₹", "1e2", "-5", "5.001", "1,00", "₹12,34.50", "10%", "1 .5", "10000000000.01", "1".repeat(150)])
    assert.throws(()=>C.hundredths(invalid,spec));
  assert.throws(()=>C.hundredths("0",{...spec,min:1}));
  const tax={unit:"%",label:"GST rate (%)",max:10000};
  assert.equal(C.hundredths("18",tax),1800);
  assert.equal(C.hundredths("5.25%",tax),525);
  assert.equal(C.hundredths("0",tax),0);
  assert.throws(()=>C.hundredths("1800",tax));
  assert.throws(()=>C.hundredths("100.01",tax));
  assert.throws(()=>C.hundredths("₹10",tax));
});

test("plan copy and credit forms display rupees and pass converted amounts to administrator confirmation", async () => {
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/command") && JSON.parse(options.body).operation==="plans.list")
      return uiData({plans:[{planVersionId:UI_OTHER,name:"Test plan",code:"qa",currency:"INR",amountMinor:199905,
        interval:"month",taxBps:1800,capabilities:{pos:true},limits:{staff:5,rooms:0,outlets:1,properties:1}}]});
    return uiResponse(url,options);
  });
  async function open(view,caption){
    await uiNavigate(result,view);
    uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent===caption).listeners.click();
    const form=result.ids["dialog-body"].children[0];
    form.elements={namedItem:name=>uiWalk(form).find(n=>n.name===name)};
    return form;
  }
  const copy=await open("plans","Copy to new version");
  const price=copy.elements.namedItem("priceRupees"), rate=copy.elements.namedItem("gstPercent");
  assert.equal(price.value,"1999.05");
  assert.equal(rate.value,"18.00");
  assert.equal(price.inputMode,"decimal");
  assert.doesNotMatch(copy.textContent,/paise|basis points/i);
  price.value="100.25"; rate.value="12.50";
  const pending=copy.listeners.submit({preventDefault(){}});
  await uiFlush();
  assert.match(result.ids["dialog-body"].textContent,/₹100\.25 \+ 12\.5% GST/);
  uiWalk(result.ids["dialog-body"]).find(n=>n.textContent==="Cancel").listeners.click();
  await pending;
  const credit=await open("subscriptions","Record invoice credit");
  const field=credit.elements.namedItem("creditRupees");
  assert.equal(field.value,"");
  field.value="0.01";
  const review=credit.listeners.submit({preventDefault(){}});
  await uiFlush();
  assert.match(result.ids["dialog-body"].textContent,/Record invoice credit · ₹0\.01/);
  uiWalk(result.ids["dialog-body"]).find(n=>n.textContent==="Cancel").listeners.click();
  await review;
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
  removeEventListener(name, callback) { if(this.listeners[name]===callback) delete this.listeners[name]; }
  reportValidity() { return true; }
  showModal() { this.open = true; }
  close() { const wasOpen=this.open;this.open=false;if(wasOpen)this.listeners.close?.(); }
  querySelectorAll() { return []; }
  focus() {}
  select() { this.selected = true; }
}
async function runWorkspace(respond, options={}) {
  const ids = Object.fromEntries(["content", "notice", "action-dialog", "dialog-close", "dialog-title", "dialog-body", "page-title", "page-description", "page-eyebrow", "refresh", "navigation", "main"].map(id => [id, new Element()]));
  ids.notice.textContent = "Loading platform workspace…";
  const requests = [], writes = [], document = { body:{classList:{add(){},remove(){},contains(){return false;}}}, getElementById: id => ids[id], createElement: name => new Element(name), createTextNode: value => ({ textContent: String(value) }), querySelectorAll: selector => selector === ".nav-item" ? ids.navigation.children : [] };
  const windowEvents={};let token="existing-admin-token";
  const sandbox = { window: { ServeSaas: C, ServeSaasDomainObservation: options.module, ServeSaasProviderBilling: options.providerModule,
    APP_RUNTIME_CONFIG: { API_BASE_URL: "https://api.example.invalid/api", TASK8_DOMAIN_OBSERVATION_ENABLED:options.flag, TASK8_PROVIDER_BILLING_ENABLED:options.providerFlag === true },
    location: {},addEventListener:(type,callback)=>windowEvents[type]=callback }, document, localStorage: { getItem: () => token, setItem: (key, value) => {token=value;writes.push([key,value]);} }, crypto, TextEncoder, Node: Element, fetch: async (url, options) => { requests.push({ url, options }); const answer = await respond(url, options, requests.length); return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body }; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "workspace.js"), "utf8"), sandbox, { filename: "workspace.js" });
  for (let round = 0; round < 30 && ids.content.attributes["aria-busy"] !== "false"; round++) await new Promise(resolve => setImmediate(resolve));
  return { ids, requests, writes,emitWindow:(type,event)=>windowEvents[type]?.(event),window:sandbox.window };
}
test("default-off UI fails closed after one read and exposes no credential or payment form", async () => {
  const result = await runWorkspace(() => ({ status: 503, body: { code: "TASK8_DISABLED", message: "private database diagnostics" } }));
  assert.equal(result.requests.length, 1); assert.match(result.requests[0].url, /\/overview$/); assert.equal(result.requests[0].options.method, "GET");
  assert.equal(result.requests[0].options.headers.Authorization, "Bearer existing-admin-token"); assert.match(result.ids.content.textContent, /safely disabled/);
  assert(!result.ids.notice.textContent.includes("database diagnostics")); assert.equal(result.writes.length, 0); assert.equal(result.ids.content.attributes["aria-busy"], "false");
});
test("revoked administrator session uses existing refresh contract once then presents a direct founder login", async () => {
  const result = await runWorkspace(url => ({ status: url.endsWith("/auth/refresh") ? 401 : 401, body: {} }));
  assert.equal(result.requests.length, 2); assert.match(result.requests[1].url, /\/api\/auth\/refresh$/); assert.equal(result.requests[1].options.headers["X-Auth-Intent"], "session-refresh"); assert.match(result.ids.content.textContent, /Administrator email.*Password.*Sign in/); assert.equal(result.writes.length, 0);
});
test("renewed session stays in the existing token store and overview needs no mutation", async () => {
  const result = await runWorkspace((url, options, count) => count === 1 ? { status: 401, body: {} } : url.endsWith("/auth/refresh") ? { status: 200, body: { token: "renewed-token" } } : { status: 200, body: { result: { tenants: [] } } });
  assert.equal(result.requests.length, 3); assert.deepEqual(result.writes, [["hotel_platform_admin_token", "renewed-token"]]); assert.equal(result.requests[2].options.method, "GET"); assert.match(result.ids.content.textContent, /Your businesses/);
});

test("release package contains the reviewed nested workspace with stamped deployment metadata and rejects unknown root pages", t => {
  const os = require("node:os"), builder = require("../scripts/build-task7-release.cjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "task8-saas-release-"));
  t.after(() => { const resolved = path.resolve(root), base = path.resolve(os.tmpdir()), relative = path.relative(base, resolved); assert(relative && !relative.startsWith("..") && !path.isAbsolute(relative)); assert.match(path.basename(resolved), /^task8-saas-release-/); fs.rmSync(resolved, { recursive: true, force: true }); });
  const write = (name, data) => { const target = path.join(root, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, data); };
  const pages = ["admin.html", "index.html", "kitchen-display.html", "menu.html", "order-tracking.html", "qr-order-status.html", "rooms.html", "staff-orders.html"];
  const markup = '<meta name="app-backend-base-url" content="" /><meta name="app-api-base-url" content="" /><meta name="app-contact-sheet-url" content="" /><meta name="app-allow-order-whatsapp-fallback-on-save-failure" content="" /><meta name="app-open-whatsapp-after-verified-online-payment" content="" /><meta name="app-room-combined-checkout-frontend-enabled" content="false" />';
  for (const page of pages) write("frontend/" + page, markup);
  write("frontend/_headers", "/*\n X-Content-Type-Options: nosniff\n");
  write("frontend/js/app-config.js", fs.readFileSync(path.join(__dirname,"../js/app-config.js")));
  const assets=["index.html", "workspace.css", "resources.css", "bootstrap.js", "core.js", "workspace.js","domain-observation.js","domain-observation.css","provider-billing.js"];
  for (const name of assets) write("frontend/saas/" + name, fs.readFileSync(path.join(__dirname, name)));
  write("frontend/saas/workspace.test.cjs", "throw new Error('Never publish tests');");
  const config = { schema: "TASK7_FRONTEND_RELEASE_CONFIG_V1", environment: "synthetic", backendBaseUrl: "https://backend.example.invalid", apiBaseUrl: "https://backend.example.invalid/api", contactSheetUrl: "", policies: { allowOrderWhatsAppFallbackOnSaveFailure: false, openWhatsAppAfterVerifiedOnlinePayment: false, roomCombinedCheckoutFrontendEnabled: false } };
  write("config.json", JSON.stringify(config));
  const outputPath = ".cache/task7e/frontend/saas", result = builder.buildRelease({ configPath: path.join(root, "config.json"), outputPath }, { projectRoot: root });
  assert.equal(result.sourceUnchanged, true);
  const built = fs.readFileSync(path.join(root, outputPath, "saas/index.html"),"utf8");
  assert.ok(built.includes(fs.readFileSync(path.join(__dirname,"workspace.css"),"utf8")));
  assert.ok(built.includes(fs.readFileSync(path.join(__dirname,"workspace.js"),"utf8")));
  assert.doesNotMatch(built, /<script src=|<link rel="stylesheet"/);
  assert.ok(built.includes("if(window.workspaceConfigReady)"));
  assert.ok(built.includes(config.apiBaseUrl));
  assert.ok(!built.includes("up.railway.app"));
  for (const name of assets.filter(name=>name!=="index.html")) assert(fs.readFileSync(path.join(root, outputPath, "saas", name)).equals(fs.readFileSync(path.join(__dirname, name))), name);
  assert(!fs.existsSync(path.join(root, outputPath, "saas/workspace.test.cjs")));
  write("frontend/unreviewed.html", "Unknown page"); assert.throws(() => builder.buildRelease({ configPath: path.join(root, "config.json"), outputPath: ".cache/task7e/frontend/rejected" }, { projectRoot: root }), { code: "TASK7_RELEASE_PAGE_SCOPE_CHANGED" });
});

async function runBootstrap(values) {
  const nodes = { notice: new Element(), content: new Element() }, metas = {'meta[name="app-backend-base-url"]':{content:values.backend},'meta[name="app-api-base-url"]':{content:values.api},'meta[name="app-task8-domain-observation-enabled"]':{content:values.observation||""}}, scripts = [], requests = [];
  const document = { getElementById: key => nodes[key], querySelector: key => metas[key] ||= { content: "" }, createElement: () => ({}), head: { append: script => { scripts.push(script.src); script.onload(); } } };
  const sandbox = { URL, window: { location: { href: "https://frontend.example.invalid/saas/index.html" }, APP_RUNTIME_CONFIG: { RUNTIME_CONFIG_DIAGNOSTICS: { hasMissingExplicitRuntimeConfig: false } } }, document, DOMParser: class { parseFromString() { return { querySelector: selector => ({ content: selector.includes("backend") ? values.backend : values.api }) }; } }, fetch: async (url, options) => { requests.push({ url: String(url), options }); return { ok: true, text: async () => "Existing public admin page" }; } };
  await vm.runInNewContext(fs.readFileSync(path.join(__dirname, "bootstrap.js"), "utf8"), sandbox);
  return { nodes, metas, scripts, requests,runtime:sandbox.window.APP_RUNTIME_CONFIG };
}
test("nested workspace inherits only validated public deployment metadata without sending credentials", async () => {
  const result = await runBootstrap({ backend: "https://api.example.invalid", api: "https://api.example.invalid/api" });
  assert.equal(result.requests.length, 0);
  assert.deepEqual(result.scripts, ["../js/app-config.js", "./workspace.js"]);
});
test("bootstrap rejects insecure, credential-bearing and mixed-origin deployment targets", async () => {
  for (const values of [{ backend: "http://public.example.com", api: "http://public.example.com/api" }, { backend: "https://user:password@api.example.com", api: "https://api.example.com/api" }, { backend: "https://api.example.com", api: "https://other.example.com/api" }, { backend: "https://api.example.com/path", api: "https://api.example.com/api" }]) {
    const result = await runBootstrap(values); assert.equal(result.scripts.length, 0); assert.equal(result.nodes.notice.className, "notice error"); assert(!result.nodes.notice.textContent.includes("password@"));
  }
});

const UI_TENANT="11111111-1111-4111-8111-111111111111",UI_OTHER="22222222-2222-4222-8222-222222222222";
const UI_DOMAIN="33333333-3333-4333-8333-333333333333",UI_OTHER_DOMAIN="44444444-4444-4444-8444-444444444444";
const uiTenant=id=>({tenantId:id,displayName:id===UI_TENANT?"Garden House":"River House",tenantKey:id===UI_TENANT?"garden":"river",propertyId:"101",propertySlug:"garden",businessType:"hotel",state:"draft",managed:true});
const uiData=value=>({status:200,body:{success:true,data:value}});
function uiResponse(url,options) {
  if(url.endsWith("/overview"))return uiData({tenants:[uiTenant(UI_TENANT),uiTenant(UI_OTHER)]});
  if(url.endsWith("/command")){
    const command=JSON.parse(options.body);
    if(command.operation==="tenants.list")return uiData({tenants:[uiTenant(UI_TENANT),uiTenant(UI_OTHER)]});
    if(command.operation==="tenants.get")return uiData({tenant:uiTenant(command.payload.tenantId),domains:[{domainId:command.payload.tenantId===UI_TENANT?UI_DOMAIN:UI_OTHER_DOMAIN,hostname:command.payload.tenantId===UI_TENANT?"garden.example.invalid":"river.example.invalid",state:"pending"}],subscription:{contractId:"55555555-5555-4555-8555-555555555555",status:"active",contract:{name:"Synthetic TEST",amountMinor:10000,currency:"INR"}}});
    if(command.operation==="plans.list")return uiData({plans:[{planVersionId:"66666666-6666-4666-8666-666666666666",name:"Synthetic TEST",amountMinor:10000,currency:"INR"}]});
    if(command.operation==="usage.get")return uiData({resources:[]});
  }
  if(url.includes("/admin/saas/provider-review/"))return uiData({tenantId:UI_TENANT,kind:"intents",items:[],nextCursor:null,mode:"test",productionActivationApproved:false});
  if(url.includes("/domain-observations/"))return uiData({jobId:"55555555-5555-4555-8555-555555555555",mode:"test"});
  throw new Error("Unexpected synthetic workspace route");
}
function uiModule(){const mounts=[];return{mounts,module:{mount(input){const record={input,disposed:0};mounts.push(record);input.container.textContent="temporary public TXT proof";return{dispose(){record.disposed++;},refresh(){return input.request("/domain-observations/status?tenantId="+input.tenantId+"&domainId="+input.domainId);}};}}};}
function providerUiModule(){const mounts=[];return{mounts,module:{mount(input){const record={input,disposed:0};mounts.push(record);input.container.textContent="TEST provider view";return{dispose(){record.disposed++;input.container.replaceChildren();}};}}};}
function uiWalk(node){return[node,...(node.children||[]).flatMap(uiWalk),...(node.replacement||[]).flatMap(uiWalk)];}
async function uiFlush(){for(let round=0;round<25;round++)await new Promise(resolve=>setImmediate(resolve));}
async function uiNavigate(result,view){const item=result.ids.navigation.children.find(node=>node.dataset.view===view);assert.ok(item);item.listeners.click();await uiFlush();}
function uiOpen(result){const button=uiWalk(result.ids.content).find(node=>node.tagName==="button"&&node.textContent==="DNS checks");assert.ok(button);button.listeners.click();}
function uiBody(){return{payload:{tenantId:UI_TENANT,domainId:UI_DOMAIN,reason:"Synthetic reviewed DNS request"},idempotencyKey:"same-domain-request-123"};}

test("platform address test stays private and never submits a release command",async()=>{
  for(const mode of ["suspended","approved_for_test","legacy","published"]){
    let saved;
    const result=await runWorkspace((url,opts)=>{
      if(url.endsWith("/command") && JSON.parse(opts.body).operation==="tenants.get")
        return uiData({tenant:{...uiTenant(UI_TENANT),revision:5,state:mode==="suspended"?mode:"approved_for_test",
          privateClient:true,legacyEnrolled:mode==="legacy",commercialActivation:mode==="published"},
          domains:[],release:{website:true}});
      if(url.endsWith("/platform-site")){
        saved=JSON.parse(opts.body);
        return uiData({hostname:"garden.servehotels.xyz",preview:true,published:false,dns:true,https:true,build:true});
      }
      return uiResponse(url,opts);
    });
    await uiNavigate(result,"domains");
    const find=label=>uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent===label);
    assert.equal(!!find("Set up address"),mode==="approved_for_test");
    if(["legacy","published"].includes(mode)){assert(!find("Test setup"));continue;}
    find("Test setup").listeners.click();
    const form=result.ids["dialog-body"].children[0];
    const pwd=uiWalk(form).find(n=>n.type==="password");
    pwd.value="fixture-password";
    await form.listeners.submit({preventDefault(){}});
    assert.deepEqual(saved,{tenantId:UI_TENANT,propertyId:"101",revision:5,label:"garden",preview:true,password:"fixture-password"});
    assert.equal(pwd.value,"");
    assert.match(result.ids["dialog-title"].textContent,/test passed/);
    assert(!result.requests.some(r=>String(r.options?.body).includes("lifecycle.transition")));
  }
});

test("domain observation UI stays unavailable for absent false or nonboolean flags",async()=>{
  for(const flag of [undefined,false,"true"]){const spy=uiModule(),result=await runWorkspace(uiResponse,{flag,module:spy.module});await uiNavigate(result,"domains");
    assert.equal(uiWalk(result.ids.content).some(node=>node.textContent==="DNS checks"),false);assert.equal(spy.mounts.length,0);assert.equal(result.requests.some(r=>r.url.includes("/domain-observations/")),false);}
});

test("provider billing UI is gated by the exact TEST flag and uses the existing scoped workspace session",async()=>{
  const spy=providerUiModule(),off=await runWorkspace(uiResponse,{providerModule:spy.module});await uiNavigate(off,"subscriptions");
  assert.equal(uiWalk(off.ids.content).some(node=>node.textContent==="TEST provider billing"),false);assert.equal(spy.mounts.length,0);
  const result=await runWorkspace(uiResponse,{providerFlag:true,providerModule:spy.module});await uiNavigate(result,"subscriptions");
  const launch=uiWalk(result.ids.content).find(node=>node.tagName==="button"&&node.textContent==="TEST provider billing");assert.ok(launch);launch.listeners.click();
  const mounted=spy.mounts.at(-1);assert.equal(mounted.input.enabled,true);assert.equal(mounted.input.tenantId,UI_TENANT);assert.equal(mounted.input.contractId,"55555555-5555-4555-8555-555555555555");
  assert.equal(mounted.input.planVersions.length,1);assert.equal(typeof mounted.input.request,"function");await mounted.input.request("/provider-review/page?tenantId="+UI_TENANT);
  assert.equal(result.requests.at(-1).options.method,"GET");assert.equal(result.requests.at(-1).options.headers.Authorization,"Bearer existing-admin-token");
});

test("provider checkout controls dispose on navigation, tenant change and session invalidation",async()=>{
  for(const invalidation of["navigation","tenant","session"]){
    const spy=providerUiModule(),result=await runWorkspace(uiResponse,{providerFlag:true,providerModule:spy.module});await uiNavigate(result,"subscriptions");
    uiWalk(result.ids.content).find(node=>node.textContent==="TEST provider billing").listeners.click();const active=spy.mounts.at(-1);
    if(invalidation==="navigation")await uiNavigate(result,"usage");
    else if(invalidation==="tenant"){
      const select=uiWalk(result.ids.content).find(node=>node.tagName==="select"&&node.name==="scope");assert.ok(select);select.value=UI_OTHER;select.listeners.change();await uiFlush();
    }else result.emitWindow("storage",{key:"hotel_platform_admin_token"});
    assert.equal(active.disposed,1,invalidation);assert.equal(active.input.container.textContent,"",invalidation);
  }
});

test("domain dialog binds exact business claim and existing authenticated request transport",async()=>{
  const spy=uiModule(),result=await runWorkspace(uiResponse,{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);
  const mounted=spy.mounts[0];assert.equal(mounted.input.tenantId,UI_TENANT);assert.equal(mounted.input.domainId,UI_DOMAIN);assert.equal(mounted.input.hostname,"garden.example.invalid");assert.equal(mounted.input.enabled,true);
  assert.equal(result.requests.some(r=>r.url.includes("/domain-observations/")),false);
  await mounted.input.request("/domain-observations/requests",uiBody());const req=result.requests.at(-1);assert.equal(req.url,"https://api.example.invalid/api/admin/saas/domain-observations/requests");assert.equal(req.options.headers.Authorization,"Bearer existing-admin-token");assert.equal(req.options.cache,"no-store");assert.equal(req.options.credentials,"include");
  result.ids["dialog-close"].listeners.click();assert.equal(mounted.disposed,1);assert.equal(mounted.input.container.textContent,"");
});

test("navigation disposes TXT proof and prevents requests from the previous domain view",async()=>{
  const spy=uiModule(),result=await runWorkspace(uiResponse,{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);const old=spy.mounts[0];await uiNavigate(result,"usage");assert.equal(old.disposed,1);assert.equal(old.input.container.textContent,"");const count=result.requests.length;
  await assert.rejects(old.input.request("/domain-observations/requests",uiBody()),error=>error.code==="TASK8_DOMAIN_VIEW_CHANGED");assert.equal(result.requests.length,count);
});

test("changing business disposes the prior dialog and mounts only the new domain scope",async()=>{
  const spy=uiModule(),result=await runWorkspace(uiResponse,{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);const old=spy.mounts[0];const select=uiWalk(result.ids.content).find(node=>node.tagName==="select"&&node.name==="scope");assert.ok(select);select.value=UI_OTHER;select.listeners.change();await uiFlush();assert.equal(old.disposed,1);uiOpen(result);const current=spy.mounts[1];assert.equal(current.input.tenantId,UI_OTHER);assert.equal(current.input.domainId,UI_OTHER_DOMAIN);assert.equal(current.input.hostname,"river.example.invalid");result.ids["dialog-close"].listeners.click();
});

test("pagehide storage-clear and dialog cancellation clear proof and invalidate its transport",async()=>{
  for(const action of [r=>r.emitWindow("pagehide",{}),r=>r.emitWindow("storage",{key:null}),r=>r.ids["action-dialog"].listeners.cancel()]){
    const spy=uiModule(),result=await runWorkspace(uiResponse,{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);const active=spy.mounts[0];action(result);assert.equal(active.disposed,1);assert.equal(active.input.container.textContent,"");await assert.rejects(active.input.request("/domain-observations/requests",uiBody()),error=>error.code==="TASK8_DOMAIN_VIEW_CHANGED");
  }
});

test("normal auth refresh retries the same domain body and idempotency key exactly once",async()=>{
  let posts=0;const spy=uiModule(),result=await runWorkspace((url,options)=>{
    if(url.endsWith("/auth/refresh"))return{status:200,body:{token:"renewed-domain-token"}};
    if(url.endsWith("/domain-observations/requests")&&++posts===1)return{status:401,body:{code:"AUTH_SESSION_INVALID"}};return uiResponse(url,options);
  },{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);await spy.mounts[0].input.request("/domain-observations/requests",uiBody());const calls=result.requests.filter(r=>r.url.endsWith("/domain-observations/requests"));assert.equal(calls.length,2);assert.equal(calls[0].options.body,calls[1].options.body);assert.equal(calls[1].options.headers.Authorization,"Bearer renewed-domain-token");assert.equal(result.requests.filter(r=>r.url.endsWith("/auth/refresh")).length,1);result.ids["dialog-close"].listeners.click();
});

test("late unauthorized response after navigation cannot start refresh or replay a domain mutation",async()=>{
  let resolve;const gate=new Promise(done=>resolve=done),spy=uiModule();const result=await runWorkspace((url,options)=>url.endsWith("/domain-observations/requests")?gate:uiResponse(url,options),{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);const pending=spy.mounts[0].input.request("/domain-observations/requests",uiBody());await uiNavigate(result,"usage");resolve({status:401,body:{}});await assert.rejects(pending,error=>error.code==="TASK8_DOMAIN_VIEW_CHANGED");assert.equal(result.requests.filter(r=>r.url.endsWith("/domain-observations/requests")).length,1);assert.equal(result.requests.some(r=>r.url.endsWith("/auth/refresh")),false);
});

test("queued dialog close invalidates a late response before the close event runs",async()=>{
  let resolve;const gate=new Promise(done=>resolve=done),spy=uiModule();const result=await runWorkspace((url,options)=>url.endsWith("/domain-observations/requests")?gate:uiResponse(url,options),{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);const pending=spy.mounts[0].input.request("/domain-observations/requests",uiBody());result.ids["action-dialog"].open=false;resolve({status:401,body:{}});await assert.rejects(pending,error=>error.code==="TASK8_DOMAIN_VIEW_CHANGED");assert.equal(result.requests.some(r=>r.url.endsWith("/auth/refresh")),false);result.ids["action-dialog"].listeners.close();assert.equal(spy.mounts[0].disposed,1);
});

test("logout during refresh prevents token resurrection and a second domain POST",async()=>{
  let resolve;const gate=new Promise(done=>resolve=done),spy=uiModule();const result=await runWorkspace((url,options)=>url.endsWith("/auth/refresh")?gate:url.endsWith("/domain-observations/requests")?{status:401,body:{}}:uiResponse(url,options),{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);const pending=spy.mounts[0].input.request("/domain-observations/requests",uiBody());await uiFlush();assert.equal(result.requests.filter(r=>r.url.endsWith("/auth/refresh")).length,1);result.emitWindow("storage",{key:"hotel_platform_admin_token"});resolve({status:200,body:{token:"must-not-be-stored"}});await assert.rejects(pending,error=>error.code==="TASK8_DOMAIN_VIEW_CHANGED");assert.equal(result.writes.length,0);assert.equal(result.requests.filter(r=>r.url.endsWith("/domain-observations/requests")).length,1);assert.equal(spy.mounts[0].disposed,1);
});

test("metadata resolving after session invalidation cannot create a new domain dialog",async()=>{
  let resolve;const gate=new Promise(done=>resolve=done),spy=uiModule();const result=await runWorkspace((url,options)=>url.endsWith("/command")&&JSON.parse(options.body).operation==="tenants.get"?gate:uiResponse(url,options),{flag:true,module:spy.module});result.ids.navigation.children.find(node=>node.dataset.view==="domains").listeners.click();await uiFlush();result.emitWindow("storage",{key:null});resolve(uiData({tenant:uiTenant(UI_TENANT),domains:[{domainId:UI_DOMAIN,hostname:"garden.example.invalid"}]}));await uiFlush();assert.equal(spy.mounts.length,0);assert.equal(uiWalk(result.ids.content).some(node=>node.textContent==="DNS checks"),false);
});

test("terminal domain authentication failure clears the dialog and gives a safe sign-in notice",async()=>{
  const spy=uiModule(),result=await runWorkspace((url,options)=>url.endsWith("/auth/refresh")||url.includes("/domain-observations/")?{status:401,body:{message:"private SQL auth detail"}}:uiResponse(url,options),{flag:true,module:spy.module});await uiNavigate(result,"domains");uiOpen(result);await assert.rejects(spy.mounts[0].input.request("/domain-observations/requests",uiBody()),error=>error.status===401);assert.equal(spy.mounts[0].disposed,1);assert.match(result.ids.notice.textContent,/Sign in again/);assert.equal(result.ids.notice.textContent.includes("SQL"),false);
});

test("reviewed page metadata maps exact true to a boolean and ships observation controls OFF",async()=>{
  for(const value of [undefined,"false","TRUE","true"]){const result=await runBootstrap({backend:"https://api.example.invalid",api:"https://api.example.invalid/api",observation:value});assert.equal(result.runtime.TASK8_DOMAIN_OBSERVATION_ENABLED,value==="true");}
  const html=fs.readFileSync(path.join(__dirname,"index.html"),"utf8");assert.match(html,/name="app-task8-domain-observation-enabled" content="false"/);assert.match(html,/name="app-task8-provider-billing-enabled" content="false"/);assert.ok(html.indexOf('src="./domain-observation.js"')<html.indexOf('src="./bootstrap.js"'));assert.ok(html.indexOf('src="./provider-billing.js"')<html.indexOf('src="./bootstrap.js"'));
});

test("staff URLs carry only the canonical property slug", () => {
  assert.equal(C.staffLoginUrl("nirvaan-hotel"),"https://www.servehotels.xyz/staff-orders?hotel=nirvaan-hotel");
  for (const bad of [null,undefined,42,"","-slug","a-", "hotel&pin=123","abc#token","x/y","https://other.test","a".repeat(121)]) {
    assert.equal(C.staffLoginUrl(bad),null);
  }
});

test("overview and Businesses link and copy the property, without another API read", async () => {
  const tenants=[{...uiTenant(UI_TENANT),propertySlug:"garden-lodge"},{...uiTenant(UI_OTHER),propertySlug:"river-house",state:"suspended"}];
  const result=await runWorkspace(()=>uiData({tenants}));
  let copied,reset;
  Object.assign(result.window,{navigator:{clipboard:{writeText:async url=>{copied=url;}}},clearTimeout(){},setTimeout(fn){reset=fn;}});
  for (const view of ["overview","tenants"]) {
    if (view!=="overview") await uiNavigate(result,view);
    const nodes=uiWalk(result.ids.content);
    const anchors=nodes.filter(n=>n.tagName==="a"&&n.textContent==="Staff Login");
    assert.deepEqual(anchors.map(a=>a.href),tenants.map(t=>C.staffLoginUrl(t.propertySlug)));
    assert(anchors.every(a=>a.target==="_blank"&&a.rel.includes("noopener")));
    const buttons=nodes.filter(n=>n.textContent==="Copy Link"&&n.tagName==="button");
    assert.equal(buttons.length,2);
    for (const [i,button] of buttons.entries()) {
      await button.listeners.click();
      assert.equal(copied,anchors[i].href);
      assert.equal(button.textContent,"Copied!");
      reset();
      assert.equal(button.textContent,"Copy Link");
    }
  }
  assert.equal(result.requests.length,2);
  assert.equal(result.writes.length,0);
});

test("overview filters and pages the original directory without extra requests or activation changes", async () => {
  const tenants=Array.from({length:10},(_,i)=>({
    ...uiTenant(UI_TENANT),tenantId:String(i+1),displayName:"Lodge "+i,propertySlug:"lodge-"+i,
    commercialActivation:i===9,isPubliclyActive:i===9
  }));
  const result=await runWorkspace(()=>uiData({tenants}));
  const nodes=()=>uiWalk(result.ids.content);
  const byLabel=label=>nodes().find(n=>n.attributes?.["aria-label"]===label);
  const logins=()=>nodes().filter(n=>n.tagName==="a" && n.textContent==="Staff Login");
  assert.equal(logins().length,8);
  assert.equal(byLabel("Previous page").disabled,true);
  byLabel("Next page").listeners.click();
  assert.equal(logins().length,2);
  assert.equal(byLabel("Next page").disabled,true);
  const filter=byLabel("Filter businesses");
  filter.value="LODGE-9";
  filter.listeners.input();
  assert.deepEqual(logins().map(n=>n.href),[C.staffLoginUrl("lodge-9")]);
  assert.equal(nodes().filter(n=>n.tagName==="button" && n.textContent==="Commercial · ON").length,1);
  filter.value="not in directory";
  filter.listeners.input();
  assert.equal(logins().length,0);
  filter.value="";
  filter.listeners.input();
  assert.equal(logins().length,8);
  assert.equal(byLabel("Previous page").disabled,true);
  assert.equal(result.requests.length,1);
  assert.equal(result.writes.length,0);
});

test("legacy review stays OFF and rejects a preview for another property",async()=>{
  const row={...uiTenant(UI_TENANT),managed:false,propertySlug:null,state:"unmanaged"};
  const check={propertyId:"102",slug:"garden",eligible:true,singleOwner:true,hostname:"garden.example.org",review:"a".repeat(64)};
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/overview"))return uiData({tenants:[row]});
    if(url.endsWith("/command") && JSON.parse(options.body).operation==="tenants.get")
      return uiData({tenant:row,properties:[{propertyId:"101",slug:"garden",name:"Garden"}],enrollment:check});
    return uiResponse(url,options);
  });
  const find=label=>uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent===label);
  await uiNavigate(result,"goLive");
  assert.equal(find("OFF").disabled,true);
  assert.equal(find("Review enrollment"),undefined);
  check.propertyId="101";
  await uiNavigate(result,"goLive");
  find("Review enrollment").listeners.click();
  assert.match(result.ids["dialog-body"].textContent,/Type garden to confirm/);
  assert.equal(result.writes.length,0);
});

test("enrollment password errors and changed ownership have specific guidance",()=>{
  assert.match(C.safeError({status:401,code:"TASK8_REAUTHENTICATION_FAILED"}),/password/);
  assert.match(C.safeError({status:409,code:"TASK8_ENROLLMENT_CONFLICT"}),/owner changed/);
  assert.match(C.safeError({status:401,code:"TASK8_SESSION_REQUIRED"}),/session/);
});
test("unmanaged business resolves only its own authorized property and never guesses the key",async()=>{
  const row={...uiTenant(UI_TENANT),managed:false,propertySlug:null,state:"unmanaged"};
  let copied;
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/overview"))return uiData({tenants:[row]});
    const body=JSON.parse(options.body);
    assert.equal(body.operation,"tenants.get");
    assert.equal(body.payload.tenantId,row.tenantId);
    return uiData({tenant:row,properties:[{slug:"actual-property"}]});
  });
  Object.assign(result.window,{navigator:{clipboard:{writeText:async url=>{copied=url;}}},clearTimeout(){},setTimeout(){}});
  assert.equal(result.requests.length,1);
  const copy=uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent==="Copy Link");
  await copy.listeners.click();
  assert.equal(copied,C.staffLoginUrl("actual-property"));
  await copy.listeners.click();
  assert.equal(result.requests.length,2);
});

test("missing or mismatched properties never copy the tenant key",async()=>{
  for (const detail of [{tenant:uiTenant(UI_OTHER),properties:[{slug:"other"}]},
      {tenant:uiTenant(UI_TENANT),properties:[]},{tenant:uiTenant(UI_TENANT),properties:[{slug:"one"},{slug:"two"}]}]) {
    const result=await runWorkspace(url=>uiData(url.endsWith("/overview")?{tenants:[{...uiTenant(UI_TENANT),propertySlug:null}]}:detail));
    let copied=false;
    result.window.navigator={clipboard:{writeText:async()=>{copied=true;}}};
    const copy=uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent==="Copy Link");
    await copy.listeners.click();
    assert.equal(copied,false);
    assert.equal(result.ids["action-dialog"].open,true);
  }
});

test("blocked clipboard gives a selected read-only URL and never announces success",async()=>{
  const result=await runWorkspace(uiResponse);
  result.window.navigator={clipboard:{writeText:async()=>{throw new Error("blocked");}}};
  const copy=uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent==="Copy Link");
  await copy.listeners.click();
  assert.equal(copy.textContent,"Copy Link");
  const field=uiWalk(result.ids["dialog-body"]).find(n=>n.tagName==="input");
  assert(field.readOnly&&field.selected);
  assert.equal(field.value,C.staffLoginUrl("garden"));
});

test("saved room and menu prices reopen in rupees, then save exact integer amounts",async()=>{
  const rooms=[{roomNumber:"101",title:"Lake view",roomTypeName:"Standard",capacity:3,basePriceMinor:150025}];
  const items=[{itemId:"tea",name:"Masala tea",category:"drinks",priceMinor:2550}];
  const saved=[];
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/command")){
      const {operation,payload}=JSON.parse(options.body);
      if(operation==="tenants.get")return uiData({tenant:{...uiTenant(UI_TENANT),businessType:"hotel_restaurant",revision:2},
        steps:[{step:"rooms",values:{rooms}},{step:"menu",values:{items,reviewed:true}}]});
      if(operation==="onboarding.save"){saved.push(payload);return uiData({});}
    }
    return uiResponse(url,options);
  });
  await uiNavigate(result,"onboarding");
  for(const [step,key,initial,updated] of [["Rooms & capacity","basePriceRupees","1500.25","1,599.75"],["Menu setup","priceRupees","25.50","25.05"]]){
    uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent.endsWith(step)).listeners.click();
    const form=uiWalk(result.ids.content).find(n=>n.tagName==="form"&&n.textContent.includes("Save resources"));
    const entry=uiWalk(form).find(n=>n.name?.startsWith(key+"-"));
    assert.equal(entry.value,initial);
    assert.equal(entry.inputMode,"decimal");
    entry.value=updated;
    await form.listeners.submit({preventDefault(){}});
  }
  assert.equal(saved.length,2);
  assert.deepEqual(saved[0].values.rooms,[{...rooms[0],basePriceMinor:159975}]);
  assert.deepEqual(saved[1].values.items,[{...items[0],priceMinor:2505}]);
});

test("fresh onboarding selects the only business model and country but leaves plan selection explicit", async () => {
  const result = await runWorkspace(uiResponse);
  await uiNavigate(result, "onboarding");
  for (const [step, fieldName, expected] of [
    ["Business details", "businessType", "hotel"], ["Property details", "country", "IN"], ["Plan or trial", "planVersionId", ""]
  ]) {
    const node = uiWalk(result.ids.content).find(n => n.tagName === "button" && n.textContent.endsWith(step));
    node.listeners.click();
    const field = uiWalk(result.ids.content).find(n => n.tagName === "select" && n.name === fieldName);
    assert.equal(field.value, expected);
  }
});

async function reviewScreen(state, configurationReady=true) {
  const result=await runWorkspace((url,options)=>{
    if (url.endsWith("/command") && JSON.parse(options.body).operation==="tenants.get") {
      return uiData({tenant:{...uiTenant(UI_TENANT),state,revision:12},readiness:{configurationReady}});
    }
    return uiResponse(url,options);
  });
  await uiNavigate(result,"onboarding");
  const step=uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent.endsWith("Authorized private test"));
  assert.ok(step, result.ids.content.textContent);
  step.listeners.click();
  const nodes=uiWalk(result.ids.content);
  const select=nodes.find(n=>n.tagName==="select"&&n.name==="state");
  return {options:select?.children.map(n=>n.value)||[],text:result.ids.content.textContent};
}
test("private test review offers only permitted next states and never preselects an action",async()=>{
  for(const [state,targets] of Object.entries({
    draft:["configuring","blocked","archived"],
    configuring:["ready_for_review","blocked","suspended","archived"],
    ready_for_review:["approved_for_test","configuring","blocked","suspended","archived"],
    approved_for_test:["configuring","suspended","archived","blocked"],
    blocked:["configuring","archived"],suspended:["configuring","approved_for_test","archived"],
    archived:[],unknown:[]
  })){
    const view=await reviewScreen(state);
    assert.deepEqual(view.options,targets.length?["",...targets]:[],state);
    if(state==="configuring")assert.match(view.text,/Submit for review first/);
  }
});
test("missing readiness prevents review and approval without removing suspension controls",async()=>{
  for(const state of ["configuring","ready_for_review","suspended"]){
    const view=await reviewScreen(state,false);
    assert(!view.options.includes("ready_for_review")&&!view.options.includes("approved_for_test"));
    assert(view.options.includes("archived"));
    if(state!=="suspended")assert(view.options.includes("suspended"));
    assert.match(view.text,/Complete the missing requirements/);
  }
});

test("private setup recommends only eligible operations",()=>{
  const hotel=C.privateDefaults({rooms:true,food:false,reporting:true});
  assert.deepEqual(hotel,{roomBooking:true,staffOrdering:false,roomService:false,combinedBilling:false,
    foodReports:false,roomReports:true,combinedReports:false});
  const cafe=C.privateDefaults({food:true,rooms:false,reporting:false});
  assert.deepEqual(Object.keys(cafe).filter(k=>cafe[k]),["staffOrdering"]);
  assert(Object.values(C.privateDefaults({combined:true,food:true,rooms:true,reporting:true})).every(Boolean));
  assert(!C.privateDefaults({combined:true,rooms:true,food:false}).roomBooking);
  assert(!Object.values(C.privateDefaults({})).some(Boolean));
});

test("hotel startup streams after the platform entry and keeps the hotel assets in templates", () => {
  const {stamp}=require("../scripts/build-task7-release.cjs"), root=path.resolve(__dirname,"..");
  const files=["js/app-config.js","js/data-loader.js","css/style.css","js/review-avatar.js","js/assistant-action-bridge.js","js/main.js","js/three-scene.js"];
  const read=name=>fs.readFileSync(path.join(root,name),"utf8");
  const built=stamp(read("index.html"),"index.html",{backendBaseUrl:"https://backend.example.invalid",apiBaseUrl:"https://backend.example.invalid/api",contactSheetUrl:"",
    policies:{allowOrderWhatsAppFallbackOnSaveFailure:false,openWhatsAppAfterVerifiedOnlinePayment:false,roomCombinedCheckoutFrontendEnabled:false}},root,files);
  const template=id=>built.split('<template id="'+id+'">')[1].split('</template>')[0];
  assert(!template("hotelPreloads").includes("rel="));
  assert(built.indexOf('id="platformHome"') < built.indexOf(read("js/data-loader.js")));
  assert(built.indexOf(read("js/data-loader.js")) < built.indexOf('id="hotelResources"'));
  assert(template("hotelResources").includes('url("img/default-food.v1.webp")'));
  const scripts=template("publicHotelScripts");
  assert.equal(scripts.match(/<script src=/g).length,1);
  assert(scripts.includes('src="js/three-scene.js?v='));
  let offset=-1;
  for(const name of files.slice(3,6)) {
    const current=scripts.indexOf(read(name));
    assert(current>offset, name); offset=current;
  }
});

test("the first scoped tab starts its authorized detail read alongside both lists",async()=>{
  let release;
  const waiting=new Promise(resolve=>{release=resolve;});
  const operations=[];
  const result=await runWorkspace(async (url,options)=>{
    if(url.endsWith("/command")){
      const command=JSON.parse(options.body);
      operations.push(command.operation);
      if(command.operation==="tenants.list") await waiting;
      if(command.operation==="tenants.get")assert.equal(command.payload.tenantId,UI_TENANT);
    }
    return uiResponse(url,options);
  });
  await uiNavigate(result,"subscriptions");
  assert.deepEqual(operations.sort(),["plans.list","tenants.get","tenants.list"]);
  release();await uiFlush();
  assert.match(result.ids.content.textContent,/Subscription contract/);
});
test("a different first property in the fresh list replaces an outdated detail hint",async()=>{
  const ids=[];
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/command")){
      const command=JSON.parse(options.body);
      if(command.operation==="tenants.list")return uiData({tenants:[uiTenant(UI_OTHER)]});
      if(command.operation==="tenants.get")ids.push(command.payload.tenantId);
    }
    return uiResponse(url,options);
  });
  await uiNavigate(result,"subscriptions");
  assert.deepEqual(ids,[UI_TENANT,UI_OTHER]);
  assert.doesNotMatch(result.ids.content.textContent,/Garden House/);
});

test("current workspaces refresh a scoped tab with one authorized request and no client cache",async()=>{
  const views=[];
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/overview"))return uiData({tenants:[uiTenant(UI_TENANT)],scopedTabs:true});
    assert(url.endsWith("/scope"));
    assert.equal(options.cache,"no-store");
    const {view,tenantId}=JSON.parse(options.body);
    if(views.length)assert.equal(tenantId,UI_TENANT);
    views.push(view);
    return uiData({listing:{tenants:[uiTenant(UI_TENANT)]},detail:{tenant:uiTenant(UI_TENANT)},prices:{plans:[]},additional:{resources:[]}});
  });
  await uiNavigate(result,"subscriptions");
  await uiNavigate(result,"usage");
  assert.deepEqual(views,["subscriptions","usage"]);
  assert.match(result.ids.content.textContent,/Resource usage/);
});

test("new owner creation has no administrator-chosen PIN",async()=>{
  const result=await runWorkspace(uiResponse);
  await uiNavigate(result,"onboarding");
  const create=uiWalk(result.ids.content).find(node=>node.textContent==="Create owner identity");
  assert.ok(create);create.listeners.click();
  const inputs=uiWalk(result.ids["dialog-body"]).filter(n=>n.tagName==="input");
  assert.deepEqual(inputs.map(n=>n.name),["displayName","password"]);
  assert.match(result.ids["dialog-body"].textContent,/owner sets their own PIN/);
});
test("suspension stays visible and resumption retains private client safeguards",async()=>{
  const tenant={...uiTenant(UI_TENANT),privateClient:true,state:"suspended"};
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/command") && JSON.parse(options.body).operation==="tenants.get"){
      return uiData({tenant,operations:{privateClient:true},readiness:{configurationReady:true}});
    }
    return uiResponse(url,options);
  });
  await uiNavigate(result,"onboarding");
  assert.match(result.ids.content.textContent,/suspended/i);
  const review=uiWalk(result.ids.content).find(n=>n.tagName==="button" && /Authorized private test/i.test(n.textContent));
  assert.ok(review);review.listeners.click();
  assert.match(result.ids.content.textContent,/Resume private client access/);
  assert.doesNotMatch(result.ids.content.textContent,/Approve private test simulation/);
});

test("website readiness explains staff-only dishes without changing category visibility",async()=>{
  const tenant={...uiTenant(UI_TENANT),businessType:"restaurant",state:"approved_for_test",privateClient:true};
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/command")&&JSON.parse(options.body).operation==="tenants.get")
      return uiData({tenant,release:{website:true,food:true,orderingRequested:true}});
    if(url.endsWith("/release-check"))return uiData({checks:{websiteMenu:false}});
    return uiResponse(url,options);
  });
  await uiNavigate(result,"goLive");
  const inspect=uiWalk(result.ids.content).find(n=>n.textContent==="Check release readiness");
  await inspect.listeners.click();
  assert.match(result.ids["dialog-body"].textContent,/Dishes visible to guests/);
  assert.match(result.ids["dialog-body"].textContent,/Menu & gallery → Categories/);
  assert.match(result.ids["dialog-body"].textContent,/turn off website orders/);
  assert.equal(result.writes.length,0);
});

test("void receipt option only appears in a new, private, zero-tax QA trial",async()=>{
  for(const [slug,rate,expected] of [["qa-dining",0,true],["dining",0,false],["qa-dining",1800,false]]){
    const tenant={...uiTenant(UI_TENANT),state:"approved_for_test",privateClient:true,legacyEnrolled:false,displayName:"Dining QA",propertySlug:slug,commercialActivation:false,isPubliclyActive:false};
    const plan={planVersionId:UI_OTHER,currency:"INR",interval:"month",amountMinor:99900,taxReviewed:true,taxBps:rate,name:"Monthly",capabilities:{pms:true,pos:true}};
    const result=await runWorkspace((url,options)=>{
      if(url.endsWith("/command")){
        const c=JSON.parse(options.body);
        if(c.operation==="plans.list")return uiData({plans:[plan]});
        if(c.operation==="tenants.get")return uiData({tenant,operations:{privateClient:true},
          subscription:{recordedStatus:"trialing",contract:plan,status:"trialing",contractId:UI_OTHER_DOMAIN,
            periodEndsAt:new Date(Date.now()+7*86400000).toISOString(),graceEndsAt:new Date(Date.now()+10*86400000).toISOString()},
          invoices:[],domains:[],release:{publicEnabled:false}});
      }
      return uiResponse(url,options);
    });
    await uiNavigate(result,"subscriptions");
    uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent==="Preview two terms").listeners.click();
    assert.equal(uiWalk(result.ids["dialog-body"]).some(el=>el.name==="includeQaReceipt"),expected);
  }
});

test("private client displays tax-inclusive offline renewal, no mock conversion and no publish permission",async()=>{
  const tenant={...uiTenant(UI_TENANT),state:"approved_for_test",privateClient:true};
  const plan={planVersionId:UI_OTHER,currency:"INR",interval:"month",amountMinor:10000,taxReviewed:true,taxBps:1800,name:"Monthly",capabilities:{pms:true,pos:true}};
  const result=await runWorkspace((url,options)=>{
    if(url.endsWith("/command")){
      const c=JSON.parse(options.body);
      if(c.operation==="plans.list")return uiData({plans:[plan]});
      if(c.operation==="tenants.get")return uiData({tenant,operations:{privateClient:true},
        subscription:{recordedStatus:"paid_active",contract:plan,status:"paid_active",contractId:UI_OTHER_DOMAIN,
          periodEndsAt:new Date(Date.now()+4*86400000).toISOString(),graceEndsAt:new Date(Date.now()+6*86400000).toISOString()},
        domains:[{domainId:UI_DOMAIN,state:"claimed",hostname:"garden.example.invalid",tlsReady:false}],
        readiness:{configurationReady:true,subscriptionEligible:true},release:{website:true,profileExists:true,reviewed:true,publicEnabled:false}});
    }
    return uiResponse(url,options);
  });
  await uiNavigate(result,"subscriptions");
  assert.match(result.ids.content.textContent,/Review renewal now/);
  assert.doesNotMatch(result.ids.content.textContent,/Change plan|Extend trial|Create SaaS invoice/);
  const find=label=>uiWalk(result.ids.content).find(n=>n.tagName==="button"&&n.textContent===label);
  assert.ok(find("Preview two terms"));
  find("Record renewal").listeners.click();
  assert.match(result.ids["dialog-body"].textContent,/118\.00/);
  await uiNavigate(result,"goLive");
  assert.equal(find("OFF").disabled,true);
  assert.match(result.ids.content.textContent,/Commercial public activation/);
  find("Release settings").listeners.click();
  assert.doesNotMatch(result.ids["dialog-body"].textContent,/Request website orders/);
  assert.match(result.ids["dialog-body"].textContent,/garden\.example\.invalid/);
  await uiNavigate(result,"domains");
  assert.ok(find("Verify TXT"));
  assert.ok(!find("Simulate review"));
});
