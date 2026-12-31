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

async function workspace(t, role, { display = false, failPolicy = false, desk, paidDemo = false, reportFor, fixture } = {}) {
  const browser = await chromium.launch(process.env.STAFF_CHROME==="1"?{channel:"chrome"}:{});
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 1393, height: 850 } });
  page.setDefaultTimeout(6000);
  const events = [], errors = [];
  const user = { id: "1", displayName: "Demo", hotelSlug: "fixture", features, ...role };
  page.on("pageerror", e => errors.push(e.message));
  if (fixture) await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (url, options) => {
      if (options?.headers?.Accept !== "text/event-stream") return original(url, options);
      const stream = new ReadableStream({ start(controller) {
        window.pushStaffFrame = data => controller.enqueue(new TextEncoder().encode(
          "event: notification\ndata: " + JSON.stringify(data) + "\n\n"
        ));
      }});
      return Promise.resolve(new Response(stream, { headers: {"Content-Type":"text/event-stream"} }));
    };
  });
  await page.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname.startsWith("/api/staff/")) {
      const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Allow-Headers": req.headers()["access-control-request-headers"] || "Content-Type" };
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const endpoint = url.pathname.slice("/api/staff".length);
      events.push(endpoint);
      const response = fixture?.(endpoint,req);
      if (response) return route.fulfill({headers,...response});
      if (reportFor && endpoint==="/reports/business" && req.method()==="GET") {
        const report=reportFor(url.searchParams.get("type"));
        return route.fulfill({headers,json:{success:true,reportType:report.reportType,report}});
      }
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
        paymentStatus: i === 0 || (i === 3 && paidDemo) ? "paid" : "unpaid", createdAt: new Date().toISOString(), items: []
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

// The browser consumes real event-stream frames. All reads and writes are fictional.
function sendFrame(page, eventType, eventId, cardKey = "staff-orders", hotelScope = "fixture") {
  return page.evaluate(data => window.pushStaffFrame(data), { eventId, eventType, cardKey, hotelScope });
}

const dish = { id:"dish", name:"Paneer tikka", price:180, category:"mains", active:true };
const menu = items => ({json:{success:true, items, categories:[{key:"mains", name:"Mains"}]}});

test("thermal routing, pairing, retry and KOT previews stay scoped and responsive",async t=>{
  const sent=[];
  let paired=false;
  const {page}=await workspace(t,owner,{fixture(path,req){
    if(path==="/printing/settings"){
      const v=req.postDataJSON();sent.push(v);
      if(v.action==="pair"){paired=true;return {json:{success:true,code:"test-pairing-code"}};}
      return {json:{success:true}};
    }
    if(path==="/printing/orders"){
      if(req.method()==="POST"){
        const v=req.postDataJSON();sent.push(v);
        return {json:{success:true,width:58,lines:["KOT-81-01","<img src=x> Tea"],mapped:true,state:"waiting"}};
      }
      return {json:{success:true,version:paired?2:0,paired,online:true,mapped:true,ready:true,
        settings:{kitchen:"K",counter:"C",kitchenWidth:58,counterWidth:80,sources:["website","qr"]},
        printers:[{name:"K",ready:true},{name:"C",ready:true}],
        jobs:[{kind:"KOT",ticket:"KOT-81-01",state:"uncertain",attempts:1,id:"abc",route:"kitchen",created_at:new Date().toISOString()}]}};
    }
    if(path==="/orders")return {json:{success:true,orders:[{id:81,orderSource:"qr",orderType:"dine-in",tableNumber:"T2",
      paymentStatus:"unpaid",createdAt:new Date().toISOString(),status:"new",items:[{...dish,qty:1}]}]}};
  }});
  page.on("dialog",d=>d.accept());
  await page.click('.staff-view-tab[data-staff-view="orders"]');
  await page.click("[data-thermal-setup]");
  await page.click('[data-tp="pair"]');
  assert.equal(await page.inputValue("#thermal-panel textarea"),"test-pairing-code");
  await page.click('[data-tp="refresh"]');
  await page.waitForSelector("#tp-kitchen");
  for(const w of [320,390,768,1393]){
    await page.setViewportSize({width:w,height:w>1000?415:710});
    assert(await page.locator("#thermal-panel").evaluate(d=>d.scrollWidth<=d.clientWidth+1 && d.offsetWidth<=innerWidth));
  }
  await page.check('#thermal-panel input[value="staff"]');
  await page.click('[data-tp="save"]');
  await page.waitForSelector("#tp-message:not([hidden])");
  assert.equal(sent[1].settings.kitchenWidth,58);
  assert.equal(sent[1].settings.counterWidth,80);
  assert.deepEqual(sent[1].settings.sources,["staff","qr","website"]);
  await page.click('[data-tp="test"][data-route="kitchen"]');
  await page.waitForFunction(()=>document.querySelector("#tp-message")?.innerText.includes("Test queued"));
  await page.click('[data-tp="retry"]');
  await page.waitForFunction(()=>document.querySelector("#tp-message")?.innerText.includes("updated"));
  assert(sent[3].checked);
  await page.click('[data-tp="close"]');
  await page.click('[data-staff-order-source-card="qr"]');
  await page.click("[data-staff-order-details] summary");
  await page.click('#staffOrdersContent [data-thermal-kot="81"]');
  assert.equal(await page.locator("#thermal-panel img").count(),0);
  await page.click('[data-tp="send"]');
  await page.waitForSelector("#tp-message:not([hidden])");
  assert.equal(sent.at(-1).preview,false);
  assert.match(await page.innerText("#tp-message"),/Waiting/);
  await page.click('[data-tp="close"]');
});

test("mobile order keeps kitchen notes and quantities, requires a table and handles a conflict once", async t => {
  const sent = [];
  const { page } = await workspace(t, owner, { fixture(path, request) {
    if (path === "/menu") return menu([dish]);
    if (path === "/orders" && request.method() === "POST") {
      sent.push(request.postDataJSON());
      return { status:409, json:{success:false, code:"TABLE_HAS_ACTIVE_ORDER",
        activeOrder:{id:"1", tableNumber:"A1", status:"new"}} };
    }
  } });
  await page.setViewportSize({width:390,height:844});
  await page.click("#staffDashboardNewOrderBtn");
  await page.click("[data-staff-table-order-plus]");
  await page.click("#staffTableOrderMobileCartBtn");
  const sheet = page.locator("#staffTableOrderMobileSheet");
  assert(await page.isHidden("#staffTableOrderMobileSubmitBtn"));
  await sheet.locator("[data-staff-table-order-item-note]").fill("No onion");
  await sheet.locator("[data-cart-change='1']").click();
  await page.click("#staffChooseTableFromCart");
  assert.equal(await page.evaluate(() => document.activeElement.id), "staffTableOrderTableInput");
  await page.fill("#staffTableOrderTableInput","A1");
  await page.click("#staffTableOrderMobileCartBtn");
  assert.equal(await sheet.locator("[data-staff-table-order-item-note]").inputValue(), "No onion");
  await page.click("#staffTableOrderMobileSubmitBtn");
  await page.waitForSelector("#staffTableOrderConflictActions");
  assert(await sheet.isHidden());
  assert.equal(sent.length,1);
  assert.equal(sent[0].tableNumber,"A1");
  assert.deepEqual(sent[0].items,[{id:"dish",qty:2,note:"No onion"}]);
  assert(await page.isVisible("#staffTableOrderOpenExistingBtn"));
});

test("menu events keep a draft and require review before repricing selected items", async t => {
  let price=180;
  const {page} = await workspace(t,owner,{fixture(path) {
    if (path === "/menu") return menu([{...dish,price}]);
  }});
  await page.click("#staffDashboardNewOrderBtn");
  await page.fill("#staffTableOrderTableInput","T2");
  await page.click("[data-staff-table-order-plus]");
  const note = page.locator("#staffTableOrderCartSummary [data-staff-table-order-item-note]");
  await note.fill("Less spicy");
  price = 210;
  await sendFrame(page,"menu_changed","menu-1");
  await page.waitForFunction(()=>document.querySelector("#staffTableOrderStatus").textContent.includes("Menu changed"));
  assert.equal(await note.inputValue(),"Less spicy");
  await page.click("#staffTableOrderSubmitBtn");
  assert.match(await page.innerText("#staffTableOrderCartSummary"),/180/);
  await page.click("#staffRefreshTableOrderMenuBtn");
  await page.waitForFunction(()=>document.querySelector("#staffTableOrderCartSummary").innerText.includes("210"));
  assert.equal(await note.inputValue(),"Less spicy");
});

test("an empty waiter queue receives its first ticket, deduplicates updates and keeps details open", async t => {
  let orders = [];
  const {page,events} = await workspace(t,staff("waiter",["orders","serve"]),{fixture(path){
    if (path === "/orders") return {json:{success:true,orders}};
  }});
  await page.click('.staff-view-tab[data-staff-view="orders"]');
  await page.click('[data-staff-order-source-card="qr"]');
  await page.waitForTimeout(350);
  const reads = () => events.filter(x=>x==="/orders").length;
  const before=reads();
  await sendFrame(page,"order_changed","foreign","qr-orders","another");
  await page.waitForTimeout(200);
  assert.equal(reads(),before);
  orders=[{id:81,orderSource:"qr",orderType:"dine-in",tableNumber:"T2",paymentStatus:"unpaid",
    createdAt:new Date().toISOString(),status:"new",items:[{...dish,qty:1}]}];
  const start = Date.now();
  await sendFrame(page,"order_changed","81","qr-orders");
  await sendFrame(page,"order_changed","81","qr-orders");
  await page.waitForSelector("#staffOrdersContent .desk-dishes");
  t.diagnostic("Fixture event to visible ticket in " + (Date.now()-start) + " ms");
  assert.equal(reads(),before+1);
  await page.click("[data-staff-order-details] summary");
  orders[0].items[0].qty=2;
  await sendFrame(page,"order_changed","82","qr-orders");
  await page.waitForFunction(()=>document.querySelector(".desk-dishes")?.textContent.includes("2 ×"));
  assert(await page.isVisible("[data-staff-order-details][open]"));
  assert(!events.some(x=>x.includes("reports")));
});

test("active inbox catches edits, missed updates and online recovery without a reload", async t => {
  let inquiries=[];
  const {page} = await workspace(t,owner,{fixture(path){
    if(path==="/inquiries") return {json:{success:true,inquiries}};
  }});
  await page.click('.staff-view-tab[data-staff-view="inquiries"]');
  await page.waitForFunction(()=>STAFF_STATE.inquiriesLoaded);
  inquiries = [{id:42, name:"Guest", specialRequirements:"Garden seating",status:"new"}];
  await sendFrame(page,"inquiry_created","q1","inquiries");
  await page.waitForFunction(()=>document.querySelector("#staffInquiriesContent").innerText.includes("Garden seating"));
  inquiries[0].specialRequirements="Family seating";
  await page.evaluate(()=>window.dispatchEvent(new Event("online")));
  await page.waitForFunction(()=>document.querySelector("#staffInquiriesContent").innerText.includes("Family seating"));
  inquiries[0].specialRequirements="Window seating";
  await page.waitForFunction(()=>document.querySelector("#staffInquiriesContent").innerText.includes("Window seating"),null,{timeout:19000});
});

test("floor changes are live and dashboard figures follow order updates", async t => {
  let name="Patio", orders=[];
  const {page,events} = await workspace(t, owner, {fixture(path){
    if (path==="/tables/floor") return {json:{success:true,tables:[
      {id:4,tableCode:"T4",tableName:name,liveStatus:"available",operationalStatus:"available"}
    ]}};
    if (path==="/orders") return {json:{success:true,orders}};
  }});
  await page.click('.staff-view-tab[data-staff-view="table-order"]');
  await page.click("#staffTakeOrderOpenTablesBtn");
  await page.waitForSelector("[data-staff-select-available-table]");
  name="Courtyard";
  await sendFrame(page,"order_changed","floor-1");
  await page.waitForFunction(()=>document.querySelector("#staffTakeOrderTableContent").innerText.includes("Courtyard"));
  await page.click('.staff-view-tab[data-staff-view="dashboard"]');
  await page.waitForTimeout(700);
  const reports = () => events.filter(x => x==="/orders-reports").length;
  const before=reports();
  orders=[{id:61,orderSource:"staff",orderType:"dine-in",tableNumber:"T4",
    status:"new",createdAt:new Date().toISOString(),items:[{...dish,qty:1}]}];
  const reload=page.waitForResponse(r => new URL(r.url()).pathname.endsWith("/orders-reports"));
  await sendFrame(page,"order_changed","orders-2");
  await reload;
  assert.equal(reports(),before+1);
});

function roomFixture(path, request) {
  const room = (id,liveStatus) => ({id,room_number:String(100+id), title:"Deluxe",floor:"1",
    is_active:true,status:"available",liveStatus});
  if (path === "/room-booking/operations") return { json:{ success:true,
    rooms:[room(1,"booked"),room(2,"available")]} };
  if (path === "/room-booking/availability") return {json:{success:true,rooms:[room(2,"available")]}};
  if (path === "/room-booking/bookings" && request.method()==="GET") {
    return {json:{success:true, bookings:[],total:0,sourceSummary:{website:{total:0},manual:{total:0}}}};
  }
}

test("Rooms on a phone keeps the selected stay on background refresh and submits the existing booking once", async t => {
  const sent=[];
  const {page}=await workspace(t,owner,{fixture(path,request){
    if (path==="/room-booking/bookings" && request.method()==="POST") {
      sent.push([request.postDataJSON(),request.headers()["idempotency-key"]]);
      return {json:{success:true,booking:{id:1}}};
    }
    return roomFixture(path,request);
  }});
  await page.click(".staff-view-tab[data-staff-view=rooms]");
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector("#staffRoomHomeAvailableCount").innerText==="1");
  assert.deepEqual(await page.locator("#staffRoomsSummary .staff-summary-value").allTextContents(),["2","1","0","0"]);
  const box=await page.locator("#staffRoomOperationsHome [data-professional-room-view=bookings]").boundingBox();
  assert(box && box.y+box.height<844);
  await page.click("[data-staff-room-open-booking]");
  await page.waitForFunction(()=>document.querySelector("#staffRoomBookingRoomInput option[value='2']") &&
    !document.querySelector("#staffRoomBookingRoomInput option[value='1']"));
  assert(await page.isHidden("#staffRoomNegotiatedRateFields"));
  assert(await page.isHidden("#staffRoomAdvanceAmountField"));
  await page.selectOption("#staffRoomBookingRoomInput","2");
  await page.fill("#staffRoomBookingGuestNameInput","Sample Guest");
  await page.fill("#staffRoomBookingGuestPhoneInput","9000000000");
  await page.click(".room-guest summary");
  await page.fill("#staffRoomBookingCompanyInput","Fictional guest company");
  await page.click(".room-guest summary");
  await page.click(".room-policy summary");
  assert(await page.isVisible("#staffRoomAdvancePolicySaveBtn"));
  await page.click(".room-policy summary");
  await page.evaluate(()=>loadStaffRooms({silent:true}));
  assert.equal(await page.locator("#staffRoomBookingRoomInput option").count(),2);
  assert.equal(await page.inputValue("#staffRoomBookingRoomInput"),"2");
  await page.click("#staffRoomBookingSubmitBtn");
  await page.waitForSelector("#staffRoomAvailabilityGrid [data-staff-room-open-detail]");
  assert.equal(sent.length,1);
  const [body,key]=sent[0];
  assert(key);
  assert.equal(body.roomId,2);
  assert.equal(body.guestName,"Sample Guest");
  assert.equal(body.guestCompanyName,"Fictional guest company");
  assert.equal(body.advanceOption,"no_advance");
  assert(body.checkInDate<body.checkOutDate);
});

test("Rooms shortcuts, source filters, history and manager-only sections respect staff access",async t=>{
  const {page}=await workspace(t,staff("receptionist",["rooms","book"]),{fixture:roomFixture});
  await page.click(".staff-view-tab[data-staff-view=rooms]");
  await page.setViewportSize({width:320,height:568});
  await page.waitForSelector("#staffRoomOperationsHome");
  assert.equal(await page.locator("#staffRoomsPanel [data-staff-manager-only]:visible").count(),0);
  assert(await page.isHidden("[data-staff-room-open-service]"));
  await page.click("#staffRoomOperationsHome [data-professional-room-view=bookings]");
  await page.click("[data-room-booking-source=manual]");
  await page.click(".room-filter-options summary");
  assert(await page.isHidden("#staffRoomsPaymentStatusInput"));
  await page.selectOption("#staffRoomsSortInput","created_asc");
  await page.waitForFunction(()=>document.querySelector("#roomExtraFiltersCount").textContent.includes("1"));
  await page.click(".room-filter-options summary");
  await page.click("#staffResetRoomsFiltersBtn");
  await page.waitForFunction(()=>document.querySelector("#roomExtraFiltersCount").textContent==="");
  await page.click("#staffRoomBookingsView [data-staff-room-back-home]");
  await page.click("#roomMoreBtn");
  await page.click('[data-room-shell-view="booking"]');
  await page.waitForSelector("#staffRoomBookingSubmitBtn");
  await page.waitForFunction(()=>document.querySelector("#staffRoomBookingRoomInput option[value='2']") &&
    !document.querySelector("#staffRoomBookingRoomInput option[value='1']"));
  const from = await page.inputValue("#staffRoomBookingCheckInInput");
  assert(from && from < await page.inputValue("#staffRoomBookingCheckOutInput"));
  assert(await page.isHidden(".room-policy"));
  assert(await page.isHidden("#staffRoomNegotiatedRatePanel"));
  await page.goBack();
  await page.waitForSelector("#staffRoomOperationsHome");
});

test("view-only Rooms has no booking actions and narrow navigation can reach every assigned tab",async t=>{
  const {page}=await workspace(t,staff("receptionist",["rooms"]),{fixture:roomFixture});
  await page.click(".staff-view-tab[data-staff-view=rooms]");
  await page.setViewportSize({width:390,height:844});
  await page.waitForSelector("#staffRoomOperationsHome");
  assert(await page.isHidden("[data-staff-room-open-booking]"));
  assert(await page.isHidden('[data-room-shell-view="booking"]'));
  assert(await page.isHidden('[data-room-shell-view="inventory"]'));
  await page.click("#roomMoreBtn");
  await page.waitForSelector("#roomMoreTabs");
  await page.keyboard.press("Escape");
  assert(await page.isHidden("#roomMoreTabs"));
  await page.click("#roomMoreBtn");
  await page.click('[data-room-shell-view="maintenance"]');
  await page.waitForSelector("#staffRoomMaintenanceView");
  assert(await page.isHidden("#staffRoomMaintenanceForm"));
  await page.click("#staffRoomMaintenanceView [data-staff-room-back-home]");
  await page.waitForSelector("#staffRoomOperationsHome");
  assert(await page.isHidden("#roomMoreTabs"));
});

async function expectPolicy(page) {
  await page.waitForFunction(() => document.querySelector("#staffRoomAdvancePolicyVersionInput").value === "17");
  assert.equal(await page.isDisabled("#staffRoomAdvanceOptionInput"), false);
}

test("Booking details on mobile jump directly to the permitted sections", async t => {
  const booking = {id:32,room_id:1,guest_name:"Sample Guest",booking_status:"confirmed",
    total_amount:1800,booking_source:"website",payment_status:"unpaid"};
  const {page}=await workspace(t, owner, {fixture(path,request) {
    if (path==="/room-booking/bookings" && request.method()==="GET") {
      return {json:{success:true,bookings:[booking],total:1,sourceSummary:{website:{total:1},manual:{total:0}}}};
    }
    if (path==="/room-booking/bookings/32") {
      return {json:{success:true,booking,room:{id:1,room_number:"101"},
        permissions:{canManageBooking:true,canViewFinancials:true}}};
    }
    return roomFixture(path,request);
  }});
  await page.click('.staff-view-tab[data-staff-view="rooms"]');
  await page.setViewportSize({width:390,height:844});
  await page.click('#staffRoomOperationsHome [data-professional-room-view="bookings"]');
  await page.click('.staff-btn[data-staff-room-booking-detail]');
  for (const section of ["stay-room","guest","actions"]) {
    await page.click('[data-room-jump="'+section+'"]');
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.staffRoomBookingDetailSection),section);
  }
  await page.click('[data-staff-close-room-booking-detail]');
  await page.waitForSelector("#staffRoomBookingDetailDialog",{state:"hidden"});
});

test("Room settings keep compact controls and separate saves at desktop and mobile widths", async t => {
  const writes = [];
  let used = 2;
  const { page } = await workspace(t, owner, { fixture(path, req) {
    if (path === "/room-management/configuration") {
      return { json: { success:true, rooms:[],
        floors:[{id:7, floor_code:"F1", floor_name:"First floor", is_active:true}],
        roomTypes:[{id:9, name:"Deluxe", base_price:2500, is_active:true}] } };
    }
    if (path === "/catalogue") {
      return { json: { success:true, resources:{rooms:{used,effective:3,allowed:true}} } };
    }
    if (path.startsWith("/room-management/") && req.method() === "POST") {
      if (path === "/room-management/rooms") used++;
      writes.push([path, req.postDataJSON()]);
      return { json:{success:true} };
    }
  }});
  await page.setViewportSize({ width:1600, height:773 });
  await page.click('.staff-view-tab[data-staff-view="rooms"]');
  await page.click('[data-room-shell-view="configuration"]');
  await page.waitForFunction(() => document.querySelector("#roomUsageConfiguration").textContent.includes("2 of 3"));
  await page.waitForSelector("#staffManagerRoomTypeInput option[value='9']", {state:"attached"});
  for (const [section, count] of [["masters",4],["pricing",1],["tax",2]]) {
    await page.click('[data-room-config-view="'+section+'"]');
    const forms = page.locator('#staffRoomConfigurationView form:visible');
    assert.equal(await forms.count(), count);
    for (const width of [1600,1393,1081,768,390,320]) {
      await page.setViewportSize({width, height:773});
      const issues = await forms.evaluateAll(cards => {
        const errors = [];
        for (const form of cards) {
          const bounds = form.getBoundingClientRect();
          if (bounds.left < 0 || bounds.right > innerWidth + 1) errors.push(form.id);
          for (const field of form.querySelectorAll("input,select,button")) {
            const r = field.getBoundingClientRect();
            if (r.height < 40 || r.height > 50 || r.left < bounds.left || r.right > bounds.right + 1) {
              errors.push([form.id, field.id || field.textContent, r.height]);
            }
          }
        }
        return errors;
      });
      assert.deepEqual(issues, [], section + " at " + width);
    }
  }
  await page.click('[data-room-config-view="masters"]');
  assert.equal(await page.inputValue("#staffManagerRoomTypeInput"), "");
  assert.equal(await page.inputValue("#staffRatePlanRoomTypeInput"), "");
  const save = async (id, endpoint, body) => {
    await page.click("#"+id+" button[type=submit]");
    await page.waitForFunction(name => !document.querySelector("#"+name+" button").disabled ||
      document.querySelector("#roomUsageConfiguration").textContent.includes("limit reached"), id);
    assert.deepEqual(writes.splice(0), [["/room-management/"+endpoint,body]]);
  };
  await page.fill("#staffFloorCodeInput","F1");
  await page.fill("#staffFloorNameInput","First floor");
  await save("staffFloorForm","floors",{floorCode:"F1",floorName:"First floor"});
  await page.fill("#staffManagerRoomTypeNameInput","Deluxe");
  await page.fill("#staffManagerRoomTypeRateInput","2500");
  await save("staffRoomTypeManagerForm","room-types",{name:"Deluxe",basePrice:2500});
  await page.fill("#staffRoomAmenityCodeInput","WIFI");
  await page.fill("#staffRoomAmenityNameInput","Wi-Fi");
  await save("staffRoomAmenityForm","amenities",{amenityCode:"WIFI",amenityName:"Wi-Fi",description:"",isActive:true});
  await page.fill("#staffManagerRoomNumberInput","101");
  await page.selectOption("#staffManagerRoomFloorInput","7");
  await page.selectOption("#staffManagerRoomTypeInput","9");
  await page.fill("#staffManagerRoomRateInput","2450");
  await save("staffRoomInventoryForm","rooms",{roomNumber:"101",floorId:7,roomTypeId:9,basePrice:2450,capacity:2,maxAdults:2});
  await page.waitForFunction(()=>document.querySelector("#roomUsageConfiguration").textContent.includes("limit reached"));
  assert(await page.isDisabled("#staffRoomInventoryForm button[type=submit]"));
});

test("order filters stay reachable and room inventory keeps its own scroll area", async t => {
  const { page } = await workspace(t, owner, {fixture:roomFixture});
  await page.click('.staff-view-tab[data-staff-view="orders"]');
  await page.click('[data-staff-order-source-card="website"]');
  const filters = page.locator("#staffOrdersFiltersPanel summary");
  const widths = [1440, 1081, 768, 390, 320];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 720 });
    await filters.click();
    await page.waitForSelector("#staffOrdersStatusInput");
    await filters.click();
    assert(await page.isHidden("#staffOrdersStatusInput"));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('.staff-view-tab[data-staff-view="rooms"]');
  await page.waitForSelector("#staffRoomsSummary .staff-summary-card");
  await page.setViewportSize({ width: 768, height: 1024 });
  assert(await page.locator("#staffRoomsSummary").evaluate(el => {
    const cards = Array.from(el.querySelectorAll(".staff-summary-card"));
    return cards.length === 4 && cards.every(card => card.scrollWidth <= card.clientWidth + 1)
      && cards[0].offsetTop < cards[2].offsetTop;
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('[data-room-shell-view="inventory"]');
  await page.click('[data-room-inventory-layout="table"]');
  const table = page.locator("#staffManagerInventoryTableWrap");
  await table.waitFor();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 720 });
    const fits = await table.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth + 1 &&
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        (el.scrollWidth <= el.clientWidth || getComputedStyle(el).overflowX === "auto");
    });
    assert(fits, "Inventory width " + width);
  }
});

test("POS filters and maintenance fields fit beside one another", async t => {
  const { page } = await workspace(t, owner);
  async function checkRow(selectors) {
    for (const width of [320, 390, 568, 768, 1081, 1280]) {
      await page.setViewportSize({ width, height: width === 568 ? 320 : 820 });
      const usable = await page.evaluate(list => {
        const fields = list.map(s => document.querySelector(s).getBoundingClientRect());
        return fields.every((a, i) => a.width > 0 && a.left >= 0 && a.right <= innerWidth + 1 &&
          fields.every((b, j) => i === j || a.right <= b.left || b.right <= a.left ||
            a.bottom <= b.top || b.bottom <= a.top));
      }, selectors);
      assert(usable, selectors[0] + " at " + width);
    }
  }
  await page.click('.staff-view-tab[data-staff-view="table-order"]');
  await page.click("#staffTakeOrderOpenCreateBtn");
  await checkRow(["#staffTableOrderSearchInput", "#staffTableOrderCategoryFilter"]);
  await page.click('.staff-view-tab[data-staff-view="rooms"]');
  if (await page.isVisible("#roomMoreBtn")) await page.click("#roomMoreBtn");
  await page.click('[data-room-shell-view="maintenance"]');
  await checkRow(["#staffMaintenanceRoomInput", "#staffMaintenanceStartInput",
    "#staffMaintenanceEndInput", "#staffMaintenanceDescriptionInput"]);
});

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

async function testCorrection(page,id,pin,reverse=false) {
  const details=page.locator('[data-staff-order-details][data-order-id="'+id+'"]');
  if (!await details.evaluate(el=>el.open)) await details.locator("summary").first().click();
  await page.click('[data-pos-receipt="'+id+'"]');
  const modal=page.locator("#cashDesk");
  const label=reverse?"Reverse last correction":"Correct allocation";
  await modal.getByRole("button",{name:label,exact:true}).click();
  if (!reverse) await modal.locator('[name="method"]').first().selectOption("card");
  const submit=modal.locator("button[type=submit]");
  await modal.locator('[name="reason"]').fill(reverse?"Owner checked the original receipt":"Correction to card");
  await modal.locator('[name="currentPin"]').fill(pin);
  for (const [width,height] of [[320,568],[844,390],[1393,415]]) {
    await page.setViewportSize({width,height});
    assert(await modal.evaluate(d=>d.querySelector("#cashBody").scrollWidth<=d.querySelector("#cashBody").clientWidth+1));
  }
  await submit.click();
  await modal.getByText("Correction history",{exact:true}).waitFor().catch(async error=>{
    const panel=await modal.evaluate(d=>({status:d.querySelector("#cashStatus").textContent,
      invalid:Array.from(d.querySelectorAll("input:invalid,textarea:invalid")).map(el=>el.name),
      visible:d.open,actions:Array.from(d.querySelectorAll("button")).map(b=>b.textContent)}));
    throw new Error(JSON.stringify(panel),{cause:error});
  });
  await modal.locator("section h3").first().getByText(reverse?/Cash/:/Card/).waitFor();
  assert.equal(await modal.locator("input[type=password]").count(),0);
  await modal.getByRole("button",{name:"Close cashier desk"}).click();
  await page.setViewportSize({width:1393,height:850});
}

test("owner can correct a receipt and reverse only the last correction",async t=>{
  const original=[{method:"cash",amount:4000},{method:"upi",amount:6000}];
  const receipt={paid_at:new Date().toISOString(),tracked:true,closed:true,total:10000,original,parts:original,history:[],revision:0};
  const calls=[];
  const desk=(url,req)=>{
    if (url==="/cashier/receipt/4/correct") {
      const body=req.postDataJSON();
      const after=body.action==="correct"?body.parts:original;
      calls.push(body);
      receipt.revision++;
      receipt.history.unshift({action:body.action,before:receipt.parts,after,reason:body.reason,at:Date.now(),by:"Demo",revision:receipt.revision});
      receipt.parts=after;
    }
    return {receipt,timezone:"Asia/Kolkata"};
  };
  const {page}=await workspace(t,owner,{desk,paidDemo:true});
  page.on("dialog",d=>d.accept());
  await page.click('.staff-view-tab[data-staff-view=orders]');
  await page.click('[data-staff-order-source-card="website"]');
  await page.click('[data-staff-order-status-filter="new"]');
  await testCorrection(page,"4","739154");
  await testCorrection(page,"4","739154",true);
  assert.equal(calls.length,2);
  assert.equal(calls[0].parts[0].amount,4000);
  assert.equal(calls[0].parts[0].method,"card");
  assert.equal(calls[1].revision,1);
  assert.equal(calls[1].action,"reverse");
  assert.equal(calls[1].parts,undefined);
});

// Measure individual controls in addition to testing for page overflow. A stretched
// grid row can otherwise produce very tall buttons without spilling outside its card.
async function checkDashboardControls(page, scope) {
  for (const width of [320,390,768,1081,1393,1600]) {
    await page.setViewportSize({width, height:width === 1393 ? 415 : 773});
    const invalid = await page.locator(scope).evaluate(panel => {
      const issues = [];
      const fields = [...panel.querySelectorAll("button, input, select")].filter(e =>
        e.getClientRects().length && !e.matches("[type=checkbox],[type=hidden]"));
      for (const field of fields) {
        const r = field.getBoundingClientRect();
        if (r.left < -1 || r.right > innerWidth + 1 || r.height > 52 || r.height < 40) {
          issues.push([field.id || field.textContent.trim(),r.width,r.height]);
        }
      }
      if (!fields.length || document.documentElement.scrollWidth > innerWidth + 1) issues.push("panel");
      return issues;
    });
    assert.deepEqual(invalid, [], scope+" at "+width);
  }
}

test("Guest inboxes keep filters, refresh and status controls within reach", async t => {
  const record = { id:41, status:"new", name:"Sample Guest", createdAt:new Date().toISOString(),
    tableNumber:"5", serviceLabel:"Water", requestType:"water", message:"Please bring water" };
  const inboxes = [
    ["support","Support","support-requests","supportRequests"],
    ["reservations","Reservations","reservations","reservations"],
    ["inquiries","Inquiries","inquiries","inquiries"],
    ["contacts","Contacts","contact-submissions","contactSubmissions"],
    ["testimonials","Testimonials","testimonials","testimonials"]
  ];
  const {page} = await workspace(t,owner,{fixture(path) {
    const match = inboxes.find(row => "/"+row[2] === path);
    if (match) return {json:{success:true,[match[3]]:[record]}};
  }});
  for (const [view,name,endpoint] of inboxes) {
    await page.click('.staff-view-tab[data-staff-view="'+view+'"]');
    await page.waitForSelector("#staff"+name+"Content .staff-order-card");
    await checkDashboardControls(page,"#staff"+name+"Panel");
    const refreshed = page.waitForResponse(r => r.request().method()==="GET" &&
      new URL(r.url()).pathname.endsWith("/"+endpoint),{timeout:6000});
    await page.click("#staffRefresh"+name+"Btn");
    await refreshed;
  }
  await page.click('.staff-view-tab[data-staff-view=support]');
  const update = "#staffSupportContent [data-staff-update-record-status]";
  await page.waitForSelector(update);
  assert(await page.isDisabled(update));
  await page.selectOption("#staffSupportContent [data-staff-record-status-select]","acknowledged");
  assert(await page.isEnabled(update));
});

test("Report layout respects module visibility and restores the date controls",async t => {
  const {page} = await workspace(t,owner,{reportFor:type=>({
    reportType:type,summary:{},recommendations:[],period:{label:"Today"}
  })});
  await page.click('.staff-view-tab[data-staff-view=reports]');
  await page.waitForSelector("#staffReportsContent .folio-head");
  assert(await page.isHidden('[data-staff-report-type="combined"]'));
  assert.equal(await page.locator("#staffReportsContent .staff-summary-card").count(),0);
  await page.selectOption("#staffReportsRangeInput","custom");
  await page.waitForSelector("#staffReportsFromDateInput");
  await checkDashboardControls(page,"#staffReportsPanel");
  await page.selectOption("#staffReportsRangeInput","month_select");
  assert(await page.isHidden("#staffReportsFromDateInput"));
  assert(await page.isVisible("#staffReportsMonthInput"));
  await page.selectOption("#staffReportsRangeInput","today");
  await page.click('[data-staff-report-type="rooms"]');
  await page.waitForSelector('[data-staff-report-type="rooms"][aria-pressed=true]');
  await page.waitForSelector("#staffReportRegister[data-module=rooms]");
  assert(await page.isVisible("#staffReportsContent .folio-end"));
  await page.click('[data-staff-report-type="food"]');
  await page.waitForSelector("#staffReportsContent .folio-head");
  await page.waitForSelector("#staffReportRegister[data-module=food]");
});

test("Kitchen keeps stage selection, clear, refresh and ticket actions accessible",async t => {
  const {page} = await workspace(t,staff("kitchen",["prepare"]),{display:true,fixture(path,req){
    if(path==="/printing/board" && req.method()==="POST")return {json:{success:true,width:80,lines:["KOT-21-01","1 x Water"]}};
    if (path === "/kds/orders") return {json:{success:true,
      orders:[{id:21,tableNumber:2,orderType:"dine-in",orderSource:"qr",kitchenStatus:"new",
        status:"new",createdAt:new Date().toISOString(),items:[{name:"Water",qty:1}]}],
      capabilities:{canPrepare:true,role:"kitchen"}}};
  }});
  await page.waitForSelector("#staffKdsContent .staff-kds-card");
  await checkDashboardControls(page,"#staffKdsPanel .staff-section-toolbar");
  await page.setViewportSize({width:390,height:844});
  await page.click('[data-staff-kds-summary-filter="new"]');
  assert.equal(await page.inputValue("#staffKdsStatusInput"),"new");
  await page.click("#staffClearKdsFiltersBtn");
  assert.equal(await page.inputValue("#staffKdsStatusInput"),"all");
  await page.click("#staffRefreshKdsBtn");
  await page.waitForSelector("#staffKdsContent .staff-kds-card .staff-kds-action-btn");
  assert(await page.isHidden("[data-thermal-setup]"));
  await page.click('#staffKdsContent [data-thermal-kot="21"]');
  assert.equal(await page.inputValue("#tp-roll"),"80");
  assert.match(await page.innerText("#thermal-panel pre"),/1 x Water/);
  await page.click('[data-tp="close"]');
  assert(await page.isVisible("#staffKitchenDisplayFreshness"));
  assert(await page.isHidden("#staffKdsLastUpdated"));
});

test("food and combined report tables and CSV export actual net split entries",async t=>{
  const food={reportType:"food",period:{label:"Today"},summary:{},payments:{byMethod:[
    {label:"Cash",orders:1,revenue:40},{label:"UPI",orders:1,revenue:60.25}
  ]}};
  const reportFor=type=>type==="combined"?{reportType:type,summary:{},period:food.period,food,rooms:{}}:food;
  const {page}=await workspace(t,{...owner,features:{...features,enableCombinedReports:true}},{reportFor});
  await page.click('.staff-view-tab[data-staff-view=reports]');
  for (const type of ["food","combined"]) {
    const response=page.waitForResponse(r=>r.url().includes("/reports/business?") && new URL(r.url()).searchParams.get("type")===type && r.request().method()==="GET");
    await page.click('[data-staff-report-type="'+type+'"]');
    await response;
    const card=page.locator("#staffReportsContent section").filter({hasText:"Food collections by payment date"});
    await card.waitFor();
    const rows=await card.locator("tbody tr").allTextContents();
    assert.equal(rows.length,2);
    assert.match(rows[0],/Cash[\s\S]*40/);
    assert.match(rows[1],/UPI[\s\S]*60\.25/);
    const [download]=await Promise.all([page.waitForEvent("download"),page.click("#staffReportsCsvBtn")]);
    const csv=fs.readFileSync(await download.path(),"utf8");
    assert.match(csv,/Food collections by payment date/);
    assert.match(csv,/UPI[^\n]*60\.25/);
    await download.delete();
  }
});

test("statements switch locally, paginate, and export every row to A4, XLSX and safe CSV",async t=>{
  const out=process.env.REPORT_QA_DIR;
  if(out) fs.mkdirSync(out,{recursive:true});
  const period={label:"December",range:"month",from:"2026-12-01",to:"2026-12-04",generatedAt:"2026-12-03T14:10:00Z",timeZone:"Asia/Kolkata"};
  const base={hotelName:"Lakeview Inn • Sample",hotelSlug:"lakeview-sample",period};
  const register=Array.from({length:64},(_,i)=>({date:"2026-12-0"+(1+i%3),orderId:String(801+i),bill:"F-2026-"+(401+i),
    table:"T"+(i%5+1),source:["QR","Staff-assisted","Room Service","Website"][i%4],status:"completed",
    payment:i<60?"paid":"unpaid",gross:315,discount:0,tax:15,refund:i===0?15:0,net:i===0?300:315,paid:i<60?i===0?300:315:0,due:i<60?0:315}));
  const dailySales=[0,1,2].map(i=>({date:register[i].date,orders:i?21:22,cancelled:0,gross:i?6615:6930,
    tax:i?315:330,discount:0,refund:i?0:15,net:i?6615:6915,paid:6295-(i===0?10:-5),due:i===0?630:315}));
  const method=[{label:"Cash",orders:20,revenue:6300},{label:"UPI",orders:41,revenue:12585}];
  const food={...base,reportType:"food",summary:{totalOrders:64,cancelledOrders:0,grossRevenue:20160,refunds:15,netRevenue:20145,
    paidRevenue:18885,unpaidAmount:1260,roomServiceRevenue:5040,taxes:960,discounts:0,averageOrderValue:314.77,highestOrderValue:315},
    dailySales,register,payments:{byMethod:method,daily:dailySales.map(x=>({...x,receipts:6300,refunds:x.refund,cash:2100,upi:x.paid-2100,card:0,bank:0,other:0,online:0,total:x.paid}))},
    itemRows:[{itemName:"  =Example() <b> & rice",quantitySold:1,orderCount:1,revenue:300}],
    recommendations:["Sample note"],orderSources:[{label:"QR",orders:16,cancellations:0,revenue:5025},{label:"Other",orders:48,cancellations:0,revenue:15120}]};
  const stays=Array.from({length:6},(_,i)=>({roomNumber:String(101+i),guestName:"Sample Guest "+(i+1),bookingId:"B-"+(201+i),phoneMasked:"******0012",
    checkInDate:period.from,checkOutDate:period.to,status:"checked_in",paymentStatus:"partial",periodNights:3,net:6300,paid:5000,advance:1000,due:1300,gross:6300,discount:0,refund:0,tax:300,balance:1300}));
  const rooms={...base,reportType:"rooms",bookingStatuses:[{label:"checked_in",orders:6,revenue:37800}],summary:{totalBookings:6,availableRoomNights:24,roomNightsSold:18,occupancyRate:75,
    grossRoomRevenue:37800,refunds:0,netRoomRevenue:37800,averageBookingValue:6300,discounts:0,advances:6000,unpaidAmount:7800,
    taxes:1800,paidAmount:30000,adr:2100,revpar:1575},guestStays:stays,arrivals:stays,departures:[],
    dailyRooms:dailySales.map(x=>({date:x.date,sold:6,inHouse:6,rooms:8,net:12600,occupancy:75,adr:2100,revpar:1575})),
    payments:{byMethod:[{label:"Card",orders:6,revenue:30000}],daily:[{date:period.from,total:30000,receipts:30000,card:30000,refunds:0}]}};
  const combined={...base,reportType:"combined",food,rooms,summary:{foodRevenue:20145,roomRevenue:37800,combinedRevenue:57945,
    foodOrders:64,roomBookings:6,roomServiceRevenue:5040,pendingFoodAmount:1260,pendingRoomAmount:7800}};
  const {page,events}=await workspace(t,{...owner,features:{...features,enableCombinedReports:true}},
    {fixture:()=>null,reportFor:k=>({food,rooms,combined})[k]});
  // Let the dashboard's initial order sync finish before counting report requests.
  await page.waitForFunction(()=>!orderSyncRunning && !orderSyncTimer && !staffOrdersRequestController);
  await page.click('.staff-view-tab[data-staff-view=reports]');
  const sel=page.locator('#staffReportRegister');
  const shot=async name=>{if(out)await page.screenshot({path:path.join(out,name+".jpg"),quality:85})};
  const save=async(id,name,ext)=>{
    const [file]=await Promise.all([page.waitForEvent("download"),page.click(id)]);
    assert(file.suggestedFilename().endsWith("."+ext));
    if(out)await file.saveAs(path.join(out,name+"."+ext));
    const bytes=fs.readFileSync(await file.path());
    await file.delete();return bytes;
  };
  let checks=0;
  for (const [type,views] of Object.entries({food:["summary","daily","orders","items"],rooms:["summary","occupancy","arrivals"],combined:["summary","daily","departments"]})) {
    if (type!=="food") await page.click('[data-staff-report-type="'+type+'"]');
    await page.waitForSelector('#staffReportRegister[data-module='+type+']:enabled');
    const reads=events.filter(x=>x==="/reports/business").length;
    const options=await sel.locator("option").evaluateAll(opts=>opts.map(o=>o.value));
    for(const view of views) assert(options.includes(view));
    for (const width of [320,390,568,768,1081,1393,1600]) {
      await page.setViewportSize({width,height:width===568?320:920});
      const issues=await page.evaluate(options=>{
        const picker=document.querySelector("#staffReportRegister"),content=document.querySelector("#staffReportsContent"),bad=[];
        for(const id of options) {
          picker.value=id;picker.dispatchEvent(new Event("change"));
          if(document.documentElement.scrollWidth>innerWidth+1 || !content.querySelector("h2") ||
            content.scrollWidth>content.clientWidth+1 || content.querySelector(".staff-summary-card") ||
            /undefined|NaN|\[object Object\]/.test(content.innerText)) bad.push(id);
        }
        return bad;
      },options);
      assert.deepEqual(issues,[],type+" at "+width+" "+issues.join(","));
      checks+=options.length;
      if (width===390||width===1600) {await sel.selectOption(views[1]);await shot(type+"-"+width)}
    }
    // Switching statements must not require a new business report. Returning
    // from the print window may legitimately trigger a visibility refresh.
    assert.equal(events.filter(x=>x==="/reports/business").length,reads);
    for(const view of views){
      const name=type+"-"+view;
      await sel.selectOption(view);
      if (view==="orders") {
        await page.click("#staffReportNext");
        assert.match(await page.locator("#staffReportsContent").innerText(),/F-2026-464/);
      }
      const csv=(await save("#staffReportsCsvBtn",name,"csv")).toString();
      const xlsx=await save("#staffReportsExcelBtn",name,"xlsx");
      assert.equal(xlsx.subarray(0,2).toString(),"PK");
      assert(csv.includes(base.hotelName));
      if (view==="orders") {assert(csv.includes("F-2026-401") && csv.includes("F-2026-464"));assert(xlsx.includes("F-2026-464"))}
      if (view==="items") assert(csv.includes("'  =Example()"));
      if(type==="combined" && view==="daily"){
        assert.match(csv,/"Date","Food","Rooms","Services","Revenue","Food receipts","Hotel receipts","Net receipts"/);
        assert.match(csv,/"Total","20145","37800","0","57945","18885","30000","48885"/);
        assert.match(await page.locator("#staffReportsContent tfoot").innerText(),/48,885.00/);
      }
      const [preview]=await Promise.all([page.waitForEvent("popup"),page.click("#staffReportsPrintBtn")]);
      await preview.waitForLoadState("load");
      await preview.emulateMedia({media:"print"});
      assert(await preview.isHidden("#printStatement"));
      assert.equal(await preview.locator("h2").innerText(),await page.locator("#staffReportsContent h2").innerText());
      assert.equal(await preview.locator("b").count(),0);
      if (view==="orders") assert.equal(await preview.locator("table tbody tr").count(),64);
      const pdf=await preview.pdf({format:"A4",preferCSSPageSize:true,printBackground:true});
      assert(pdf.length>4000);
      if(out)fs.writeFileSync(path.join(out,name+".pdf"),pdf);
      await preview.close();
    }
  }
  t.diagnostic(checks+" responsive statement checks and ten sets of PDF, XLSX and CSV");
});

test("front desk report prints completed stays and clears a stale export on date changes",async t=>{
  const {page}=await workspace(t,owner,{fixture:path=>path==="/room-management/reports/summary"?{json:{
    success:true,hotelSlug:"sample",period:{from:"2026-12-01",to:"2026-12-20"},
    summary:{completedStays:1,roomTax:105,netRoomRevenue:2100,gstComponents:{sgst:52.5,cgst:52.5}},
    bookings:[{id:"B-1",room_id:42,booking_source:"  =A1",total_amount:2205}],
    maintenance:[{room_id:42,status:"completed",cost:125,start_at:"2026-12-01T03:00:00Z"}]
  }}:null});
  await page.click(".staff-view-tab[data-staff-view=rooms]");
  if(!await page.isVisible('[data-room-shell-view="reports"]')) await page.click("#roomMoreBtn");
  await page.click('[data-room-shell-view="reports"]');
  await page.waitForSelector("#staffRoomReportContent .folio-head");
  assert.match(await page.locator("#staffRoomReportContent").innerText(),/2,100.00/);
  for(const width of [320,390,768,1393]){
    await page.setViewportSize({width,height:820});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"front desk page width "+width);
  }
  const [file]=await Promise.all([page.waitForEvent("download"),page.click("#staffRoomReportCsvBtn")]);
  assert(fs.readFileSync(await file.path(),"utf8").includes("'  =A1"));
  await file.delete();
  const [preview]=await Promise.all([page.waitForEvent("popup"),page.click("#staffRoomReportPrintBtn")]);
  await preview.waitForSelector(".folio-head");
  assert.match(await preview.locator(".folio").innerText(),/Included CGST/);
  await preview.close();
  await page.fill("#staffRoomReportFromInput","2026-12-02");
  await page.dispatchEvent("#staffRoomReportFromInput","change");
  assert(await page.isDisabled("#staffRoomReportPrintBtn"));
  assert(await page.isDisabled("#staffRoomReportCsvBtn"));
});
