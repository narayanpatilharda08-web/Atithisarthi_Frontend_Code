"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../js/staff-orders.js"), "utf8");
const auth = source.slice(source.indexOf("let staffRefreshPromise"), source.indexOf("function getStaffScopedPreferenceKey"));
const requests = source.slice(source.indexOf("const pendingStaffReads ="), source.indexOf("function setStaffGatewayStatusMessage"));
const reply = (status, body = {}) => Response.json(body, { status });

function client(fetch) {
  const state = { token: "old", prompts: 0 };
  const context = {
    STAFF_API_BASE: "/api/staff", STAFF_SLOW_REQUEST_WARNING_MS: Infinity, STAFF_STATE: { staffUser: {} },
    privateOwnerTab: false, performance, window: {}, fetch,
    getStaffToken: () => state.token,
    clearStaffToken: () => { state.token = ""; },
    setStaffToken: token => { state.token = token; },
    showStaffLoginView: () => { state.prompts++; }
  };
  vm.runInNewContext(auth + "\n" + requests, context);
  return { state, read: context.staffFetchJson, refresh: context.refreshStaffAccessToken };
}

test("concurrent revoked reads clear the board once without refreshing", async () => {
  const calls = [];
  const { state, read } = client(url => {
    calls.push(url);
    return reply(401, { code: "AUTH_SESSION_REVOKED" });
  });
  await Promise.all(["/menu", "/settings"].map(url => assert.rejects(read(url), { status: 401 })));
  assert.deepEqual(calls, ["/menu", "/settings"]);
  assert.deepEqual(state, { token: "", prompts: 1 });
});

test("ordinary token expiry still refreshes and retries with the rotated token", async () => {
  const { state, read } = client((url, options) => {
    if (url.endsWith("/refresh")) return reply(200, { token: "rotated" });
    return options.headers.Authorization === "Bearer rotated" ? reply(200, { success: true }) : reply(401);
  });
  assert.equal((await read("/menu")).success, true);
  assert.deepEqual(state, { token: "rotated", prompts: 0 });
});

test("a rejected refresh ends the session while temporary errors and denied permissions do not", async () => {
  for (const status of [401, 403, 503]) {
    const { state, read } = client(url => reply(url.endsWith("/refresh") || status === 403 ? status : 401));
    await assert.rejects(read("/menu"));
    assert.equal(state.prompts, status === 401 ? 1 : 0);
    assert.equal(state.token, status === 401 ? "" : "old");
  }
});

test("late replies cannot erase or overwrite a different session", async () => {
  for (const status of [200, 401]) {
    const { state, read, refresh } = client(() => reply(status, { token: "late", code: "AUTH_SESSION_REVOKED" }));
    const pending = status === 200 ? refresh() : assert.rejects(read("/menu"));
    state.token = "new";
    await pending;
    assert.deepEqual(state, { token: "new", prompts: 0 });
  }
});

test("a stream handshake leaves the first kitchen request in flight and schedules reconciliation after render", async () => {
  const events=[];
  let finish;
  const ctx={ AbortController, URLSearchParams, STAFF_API_BASE:"/api/staff",
    STAFF_STATE:{kdsOrders:[], kdsOrdersLoaded:false}, staffKdsRequestController:null,
    canStaffAccessView:()=>true,getStaffToken:()=>"test",shouldStaffSynchronizeKds:()=>true,
    staffFetchJson:()=>new Promise(resolve=>{finish=resolve;events.push("request")}),
    applyKitchenBoard:()=>events.push("render"),
    queueStaffOrderSync:()=>events.push("sync") };
  const helper=source.slice(source.indexOf("function refreshKitchenBoard("),source.indexOf("async function refreshStaffOperationalData"));
  const loader=source.slice(source.indexOf("async function loadStaffKdsOrders("),source.indexOf("async function loadStaffDashboardTrend"));
  vm.runInNewContext(helper+loader,ctx);
  const initial=ctx.loadStaffKdsOrders({silent:true});
  const controller=ctx.staffKdsRequestController;
  ctx.refreshKitchenBoard(true,true);
  ctx.refreshKitchenBoard(true,true);
  assert.equal(controller.signal.aborted,false);
  assert.deepEqual(events,["request"]);
  finish({orders:[]});
  await initial;
  assert.deepEqual(events,["request","render","sync"]);
  const other=ctx.loadStaffKdsOrders({silent:true});
  ctx.refreshKitchenBoard(true,true);
  ctx.staffKdsRequestController.abort();
  finish({orders:[]});
  await other;
  assert.deepEqual(events,["request","render","sync","request"]);
});

test("login audio respects the chosen property's setting including explicit opt-out", () => {
  const prefs = new Map([["sound","true"],["sound_a","false"],["sound_b","true"]]);
  const ctx = {STAFF_SOUND_ALERT_ENABLED_KEY:"sound", localStorage:{getItem:key => prefs.get(key) ?? null}};
  vm.runInNewContext(source.slice(source.indexOf("function shouldUnlockStaffLoginAudio("),
    source.indexOf("function isStaffSoundAlertEnabled(")),ctx);
  assert.equal(ctx.shouldUnlockStaffLoginAudio(" A "),false);
  assert.equal(ctx.shouldUnlockStaffLoginAudio("c"),true);
  prefs.clear();
  assert.equal(ctx.shouldUnlockStaffLoginAudio("b"),false);
  prefs.set("sound_b","true");
  assert.equal(ctx.shouldUnlockStaffLoginAudio("b"),true);
});

test("kitchen starts tickets and stream immediately, with no late summary on logout", async () => {
  let resolve;
  const events = [];
  const ctx = {getAllowedStaffViews:()=>["kds"],showStaffDashboardView:()=>{},
    STAFF_STATE:{staffUser:{}}, shouldStaffSynchronizeKds:()=>true,canStaffAccessView:()=>true,
    isStaffKdsDisplayMode:()=>true,getStaffToken:()=>"test",
    loadStaffKdsOrders:()=>new Promise(done=>{resolve=done;events.push("tickets")}),
    startStaffAutoRefresh:()=>events.push("stream"), loadStaffNotificationSummary:()=>events.push("summary")};
  vm.runInNewContext(source.slice(source.indexOf("function startStaffWorkspace("),
    source.indexOf("async function checkExistingStaffSession(")),ctx);
  ctx.startStaffWorkspace(ctx.STAFF_STATE.staffUser);
  assert.deepEqual(events,["tickets","stream"]);
  resolve();
  await new Promise(done=>setImmediate(done));
  assert.deepEqual(events,["tickets","stream","summary"]);
  events.length=0;
  ctx.startStaffWorkspace(ctx.STAFF_STATE.staffUser);
  ctx.STAFF_STATE.staffUser=null;
  resolve();
  await new Promise(done=>setImmediate(done));
  assert.deepEqual(events,["tickets","stream"]);
});

test("only Kitchen Display includes the optional scheduling hint",async()=>{
  for (const display of [true,false]) {
    let sent;
    const ctx={URLSearchParams,window:{serveFetch:async(url,opts)=>{
      assert.equal(opts.redirect,"error");
      assert.equal(url,"/api/staff/login");
      sent=Object.fromEntries(opts.body);
      return {ok:true,json:async()=>({success:true})};
    }},STAFF_API_BASE:"/api/staff",isStaffKdsDisplayMode:()=>display};
    vm.runInNewContext(source.slice(source.indexOf("async function loginStaff("),
      source.indexOf("function startStaffWorkspace(")),ctx);
    await ctx.loginStaff("example","fixture");
    assert.deepEqual(sent,{hotelSlug:"example",pin:"fixture",...(display?{kitchenDisplay:"true"}:{})});
  }
});

test("first Kitchen render requires a matching hotel and role and still connects the live stream",async()=>{
  const events=[];
  const user={hotelSlug:"hotel",kdsRole:"kitchen"};
  const ctx={STAFF_STATE:{staffUser:user},getAllowedStaffViews:()=>["kds"],showStaffDashboardView:()=>{},
    shouldStaffSynchronizeKds:()=>true,canStaffAccessView:()=>true,isStaffKdsDisplayMode:()=>true,
    loadStaffKdsOrders:async()=>{events.push("read")},applyKitchenBoard:()=>events.push("render"),
    startStaffAutoRefresh:()=>events.push("stream"),getStaffToken:()=>"test",loadStaffNotificationSummary:()=>{}};
  vm.runInNewContext(source.slice(source.indexOf("function startStaffWorkspace("),
    source.indexOf("async function checkExistingStaffSession(")),ctx);
  const initial={success:true,hotelSlug:"hotel",orders:[],capabilities:{role:"kitchen"}};
  ctx.startStaffWorkspace(user,initial);
  ctx.startStaffWorkspace(user,{...initial,hotelSlug:"another"});
  ctx.startStaffWorkspace(user,{...initial,capabilities:{role:"general"}});
  assert.deepEqual(events,["render","stream","read","stream","read","stream"]);
});
