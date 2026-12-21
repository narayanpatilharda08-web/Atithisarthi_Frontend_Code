"use strict";

// Run with playwright-core and Chromium from the QA environment. No real accounts.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");
const root = path.resolve(__dirname, "..");
const origin = "https://www.servehotels.xyz";
const policyPath = "/room-booking/advance-policy";
const features = { enableFoodModule: true, enableRoomModule: true, enableFoodReports: true,
  enableRoomReports: true, commercialActive: true };
const owner = { role: "owner", isManager: true, kdsRole: "manager" };
const staff = (job, rights) => ({ role: "staff", access: { job, rights },
  kdsRole: rights.includes("prepare") ? "kitchen" : "general" });

async function workspace(t, role, { display = false, failPolicy = false, desk } = {}) {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1393, height: 850 } });
  page.setDefaultTimeout(6000);
  const events = [], errors = [];
  const user = { id: "1", displayName: "Demo", hotelSlug: "fixture", features, ...role };
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith("/api/staff/")) {
      const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Allow-Headers": req.headers()["access-control-request-headers"] || "Content-Type" };
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const endpoint = url.pathname.slice("/api/staff".length);
      events.push(endpoint);
      if (desk && (endpoint.startsWith("/cashier/") || endpoint==="/orders/4/mark-paid")) {
        const response = desk(endpoint,req);
        if (response) return route.fulfill({headers,json:{success:true,...response}});
      }
      if (endpoint !== "/login" && req.method() !== "GET") errors.push("Unexpected write " + endpoint);
      if (endpoint === policyPath) {
        if (req.headers().authorization !== "Bearer fixture") errors.push("Unauthenticated policy read");
        if (failPolicy && events.filter(x => x === policyPath).length === 1) {
          return route.fulfill({ status: 503, headers, json: { success: false, message: "Temporarily unavailable" } });
        }
      }
      const orders = ["paid_history", "payment_pending", "payment_failed", "new"].map((status, i) => ({
        id: String(i + 1), orderSource: "website", orderType: "delivery", status,
        paymentStatus: i === 0 ? "paid" : "unpaid", createdAt: new Date().toISOString(), items: []
      }));
      return route.fulfill({ headers, json: {
        success: true, token: "fixture", staffUser: user, rooms: [], requests: [], bookings: [],
        orders: endpoint === "/orders" ? orders : [], reports: { today: {} },
        policy: { version: 17, advanceMode: "optional", allowStaffAdvance: true, allowedPaymentMethods: ["cash"] }
      } });
    }
    if (url.origin !== origin || req.method() !== "GET") return route.abort();
    if (process.env.CASHIER_HOSTED_UI==="1" && (url.pathname==="/staff-orders" ||
        /^\/(js|css|vendor|img)\//.test(url.pathname))) return route.continue();
    const file = path.resolve(root, "." + (url.pathname === "/staff-orders" ? "/staff-orders.html" : url.pathname));
    if (file.startsWith(root + path.sep) && fs.existsSync(file)) return route.fulfill({ path: file });
    return route.abort();
  });
  await page.goto(origin + "/staff-orders?hotel=fixture" + (display ? "&mode=kds-display" : ""));
  assert(!events.includes(policyPath));
  await page.fill("#staffPinInput", "12345678");
  await page.click("#staffLoginForm button[type=submit]");
  await page.waitForSelector("#staffDashboardWrap");
  t.after(() => assert.deepEqual(errors, []));
  return { page, events };
}

async function expectPolicy(page) {
  await page.waitForFunction(() => document.querySelector("#staffRoomAdvancePolicyVersionInput").value === "17");
  assert.equal(await page.isDisabled("#staffRoomAdvanceOptionInput"), false);
}

test("owner labels, deferred dependencies, login and session restore", async t => {
  const { page, events } = await workspace(t, owner);
  await expectPolicy(page);
  assert.deepEqual(events.filter(x => ["/login", "/me", policyPath].includes(x)), ["/login", policyPath]);
  assert(await page.evaluate(() => Boolean(window.Chart && window.ReviewAvatar && window.StaffNotificationCards)));
  for (const id of ["staffSidebarRoleBadge", "staffHeaderRoleLabel"]) {
    assert.equal(await page.textContent("#" + id), "Owner access");
  }
  events.length = 0;
  await page.reload();
  await expectPolicy(page);
  assert.deepEqual(events.filter(x => ["/login", "/me", policyPath].includes(x)), ["/me", policyPath]);
});

test("assigned room rights apply even when the regular workspace starts on Kitchen", async t => {
  const { page, events } = await workspace(t, staff("kitchen", ["prepare", "rooms", "book", "advance"]));
  await page.waitForSelector("#staffKdsPanel");
  await page.click(".staff-view-tab[data-staff-view=rooms]");
  await expectPolicy(page);
  assert.equal(events.filter(x => x === policyPath).length, 1);
});

test("dedicated kitchen display does not load room settings", async t => {
  const { page, events } = await workspace(t, staff("kitchen", ["prepare", "rooms"]), { display: true });
  await page.waitForSelector("#staffKdsPanel");
  assert(!events.includes(policyPath));
});

test("a transient policy error can recover on entering Rooms", async t => {
  const { page, events } = await workspace(t, owner, { failPolicy: true });
  await page.waitForFunction(() => document.querySelector("#staffRoomAdvancePolicyStatus").textContent.includes("Temporarily"));
  assert(await page.isDisabled("#staffRoomAdvanceOptionInput"));
  assert(await page.isDisabled("#staffRoomAdvancePolicySaveBtn"));
  await page.click(".staff-view-tab[data-staff-view=rooms]");
  await expectPolicy(page);
  assert.equal(events.filter(x => x === policyPath).length, 2);
  assert.doesNotMatch(await page.textContent("#staffRoomAdvancePolicyStatus"), /Temporarily/);
});

test("clearing a booking preserves the saved advance policy and allowed methods", async t => {
  const { page, events } = await workspace(t, owner);
  await expectPolicy(page);
  await page.click(".staff-view-tab[data-staff-view=rooms]");
  await page.click("[data-staff-room-open-booking]");
  await page.waitForSelector("#staffRoomBookingResetBtn");
  await page.click("#staffRoomBookingResetBtn");
  const methods = await page.locator("[data-staff-room-advance-method]:checked").evaluateAll(
    inputs => inputs.map(input => input.dataset.staffRoomAdvanceMethod));
  assert.deepEqual(methods, ["cash"]);
  assert(await page.isChecked("#staffRoomAdvancePolicyStaffInput"));
  assert.equal(await page.inputValue("#staffRoomAdvancePolicyVersionInput"), "17");
  assert.equal(events.filter(x => x === policyPath).length, 1);
});

test("staff job label, gateway filters and read-only historical receipts", async t => {
  const { page, events } = await workspace(t, staff("manager", ["orders", "bill", "cancel"]));
  for (const id of ["staffSidebarRoleBadge", "staffHeaderRoleLabel"]) {
    assert.equal(await page.textContent("#" + id), "Manager");
  }
  await page.click('[data-staff-order-source-card="website"]');
  await page.waitForSelector('[data-staff-record-status-select][data-record-id="1"]', { state: "attached" });
  for (const [index, status] of ["paid_history", "payment_pending", "payment_failed"].entries()) {
    const tab = page.locator('[data-staff-order-status-filter="' + status + '"]');
    assert.equal(await tab.count(), 1, status);
    await tab.click();
    assert.equal(await page.inputValue("#staffOrdersStatusInput"), status);
    const controls = page.locator("#staffOrdersPanel [data-staff-record-status-select]");
    assert.equal(await controls.count(), 1);
    assert.equal(await controls.inputValue(), status);
    assert.equal(await controls.getAttribute("data-record-id"), String(index + 1));
    assert(await controls.isDisabled());
    assert.equal(await page.locator("#staffOrdersPanel [data-staff-mark-paid], #staffOrdersPanel [data-staff-mark-billed]").count(), 0);
  }
  await page.click('[data-staff-order-status-filter="new"]');
  assert(await page.isEnabled('[data-staff-record-status-select][data-record-id="4"]'));
  assert(!events.includes(policyPath));
});

test("cashier split, shift count and hotel day signing through staff UI",async t=>{
  let shift, paid=false, stage="daily";
  const sums={cash:4000,upi:6025,card:0,bank:0};
  const calls=[];
  function desk(path,req) {
    const payload=req.postDataJSON();
    if(payload) calls.push([path,payload]);
    if(path==="/cashier/shifts") {
      if(!payload) return {shifts:shift?[shift]:[],timezone:"Asia/Kolkata"};
      if(payload.action==="open") shift={id:payload.id,opening:payload.opening,cashier:"Demo",mine:true,
        opened:Date.now(),sums,orders:0,expected:payload.opening,stamp:"x"};
      else Object.assign(shift,{closed:Date.now(),variance:payload.counted-shift.expected,
        counted:payload.counted,closedBy:"Demo",note:payload.note});
      return {shift};
    }
    if(path==="/cashier/quote/4") return {total:10025,due:[{id:"4",amount:10025}],shift:shift.id,stamp:"a".repeat(64)};
    if(path==="/orders/4/mark-paid") {
      paid=true;
      shift.orders=1;
      shift.expected+=4000;
      return {order:{id:"4",paymentStatus:"paid",status:"new",orderSource:"website",items:[]}};
    }
    if(path==="/cashier/day") {
      if(payload) {stage=stage==="daily"?"night":null;return {saved:true};}
      return {owner:true,type:"rooms",date:"2025-01-03",today:"2025-01-04",timezone:"Asia/Kolkata",
        stage,history:[],stamp:"x",result:{entries:[],gross:10025,total:10025,net:{...sums,online:0,other:0},
        stay:{rooms:8,occupied:2,inHouseDue:0},refunds:0,issues:[],offShift:0,unpaid:0,test:0,shifts:[]}};
    }
  }
  const {page}=await workspace(t,owner,{desk});
  page.on("dialog",dialog=>dialog.accept());
  const modal=page.locator("#cashDesk");
  const button=name=>modal.getByRole("button",{name,exact:true});
  const fill=(name,value)=>modal.locator('[name="'+name+'"]').fill(value);
  async function size() {
    for (const [width,height] of [[320,568],[390,844],[844,390],[768,1024],[1393,415],[1440,900]]) {
      await page.setViewportSize({width,height});
      assert(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1 &&
        d.querySelector("#cashBody").scrollWidth<=d.querySelector("#cashBody").clientWidth+1), "Overflow at "+width);
    }
  }
  await page.click('.staff-view-tab[data-staff-view=orders]');
  await page.click('#staffOrdersPanel [data-desk=shift]');
  await fill("opening","100");
  await size();
  await button("Open shift").click();
  await button("View shifts").waitFor();
  await button("Close cashier desk").click();
  await page.click('[data-staff-order-source-card="website"]');
  await page.click('[data-staff-order-status-filter="new"]');
  await page.click('[data-staff-order-details][data-order-id="4"] > summary');
  await page.click('[data-staff-mark-paid][data-order-id="4"]');
  await fill("amount","40");
  assert(await modal.locator("button[type=submit]").isDisabled());
  await button("+ Split payment").click();
  await size();
  await modal.locator("button[type=submit]").click();
  await modal.waitFor({state:"hidden"});
  assert(paid);
  assert.deepEqual(calls[1][1].parts.map(({method,amount})=>[method,amount]),[["cash",4000],["upi",6025]]);
  await page.click('#staffOrdersPanel [data-desk=shift]');
  await fill("counted","139");
  await button("Close shift").click();
  assert.match(await page.textContent("#cashStatus"),/note/);
  await fill("note","Verified shortage");
  await button("Close shift").click();
  await button("View shifts").waitFor();
  assert.equal(shift.variance,-100);
  await button("Close cashier desk").click();
  await page.click('.staff-view-tab[data-staff-view=reports]');
  await page.click('#staffReportsPanel [data-desk=day]');
  await button("Load day").waitFor();
  await modal.locator("[name=type]").selectOption("rooms");
  await button("Load day").click();
  await fill("cash","40");
  await fill("upi","60.25");
  await size();
  await button("Sign daily close").click();
  await button("View signed records").click();
  await button("Sign night audit").click();
  await button("View signed records").waitFor();
  assert.equal(stage,null);
  assert.equal(calls.length,5);
});
