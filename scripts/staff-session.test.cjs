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

test("Kitchen confirmation distinguishes original order completion from stage and add-on changes", () => {
  const start = source.indexOf("function getStaffKdsStatusConfirmMessage(");
  const end = source.indexOf("function hasStaffRecordStatusChanged(", start);
  const ctx = {
    findStaffOrder: () => ({ tableNumber: "G02" }),
    getStaffOrderRounds: () => [],
    findStaffKdsOrder: () => ({ tableNumber: "G02", kitchenStatus: "ready" }),
    getStaffOrderTableLabel: order => order.tableNumber,
    getStaffKdsOrderKitchenStatus: order => order.kitchenStatus,
    getStaffKdsStatusLabel: status => status
  };
  vm.runInNewContext(source.slice(start, end), ctx);
  const confirm = ctx.getStaffKdsStatusConfirmMessage;
  for (const sequence of [0, 1]) {
    assert.match(confirm("354", "served", sequence), /marks the original order as completed/);
  }
  const extra = confirm("354", "served", 2);
  assert.match(extra, /Round 2/);
  assert.match(extra, /Only this round/);
  assert.doesNotMatch(extra, /completed/);
  for (const stage of ["accepted", "preparing", "ready", "delayed"]) {
    assert.doesNotMatch(confirm("354", stage), /completed/);
  }
  for (const message of [confirm("354", "served"), extra, confirm("354", "ready")]) {
    assert.match(message, /G02/);
    assert.match(message, /Billing and payment stay unchanged/);
  }
});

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

const logout = source.slice(source.indexOf("function sameStaffSession("), source.indexOf("function bindStaffSoundAlertToggle("));
const tabToken = (sid, serial) => "test." + Buffer.from(JSON.stringify({sid})).toString("base64url") + "." + serial;

function staffTab(fetch, shared = {token:tabToken("first", 1)}, locks) {
  const state = { status:"", events:{}, login:{}, pin:{value:"hidden"} };
  const button = { addEventListener(name, fn) { this[name] = fn; } };
  const status = { append(_, retry) { state.retry = retry; } };
  const setStaffLoginStatus = (text, error) => {
    state.status = text;
    state.error = error;
    state.retry = null;
  };
  const context = {
    fetch, atob, STAFF_API_BASE:"/api/staff", STAFF_TOKEN_KEY:"staff", privateOwnerTab:false,
    staffWorkspaceToken:shared.token, getStaffToken:()=>shared.token,
    setStaffToken:token=>{ shared.token = token; }, clearStaffToken:()=>{ shared.token = ""; },
    window:{navigator:{locks}, addEventListener:(key,fn)=>{ state.events[key] = fn; }},
    document:{createElement:()=>({...button})},
    $:selector=>({"#staffLogoutBtn":button, "#staffPinInput":state.pin, "#staffLoginStatus":status,
      "#staffLoginForm button[type=submit]":state.login})[selector],
    setStaffLoginStatus, showStaffLoginView:text=>{ context.staffWorkspaceToken = ""; setStaffLoginStatus(text); }
  };
  vm.runInNewContext(auth + "\n" + logout, context);
  context.bindStaffLogout();
  return {state, shared, click:button.click, refresh:context.refreshStaffAccessToken};
}

test("logout locks immediately, never refreshes and waits for server confirmation", async () => {
  let complete;
  const calls = [];
  const {shared, click, state} = staffTab((url, options) => {
    calls.push([url, options]);
    return new Promise(resolve=>{ complete = resolve; });
  });
  const token = shared.token;
  const request = click();
  assert.equal(shared.token, "");
  assert.equal(state.pin.value, "");
  assert.equal(state.login.disabled, true);
  assert.equal(state.status, "Signing out…");
  complete(reply(200, {success:true}));
  await request;
  assert.equal(state.login.disabled, false);
  assert.equal(state.status, "Logged out.");
  assert.equal(calls.length, 1);
  const [[url, opts]] = calls;
  assert.equal(url, "/api/staff/logout");
  assert.equal(opts.method, "POST");
  assert.equal(opts.keepalive, true);
  assert.equal(opts.credentials, "include");
  assert.equal(opts.redirect, "error");
  assert.equal(opts.headers.Authorization, "Bearer " + token);
  assert.equal(opts.headers["X-Auth-Intent"], "session-logout");
});

test("logout denial, timeout and malformed success never present a false confirmation", async () => {
  for (const result of [401,403,503,200,"offline"]) {
    let count = 0;
    const tab = staffTab(async url => {
      assert.equal(url, "/api/staff/logout");
      if (++count === 2) return reply(200,{success:true});
      if (result === "offline") throw Error("offline");
      return reply(result);
    });
    await tab.click();
    assert.equal(tab.shared.token, "");
    assert.equal(tab.state.error, true);
    assert.match(tab.state.status, /unconfirmed/);
    assert.equal(tab.state.retry.type, "button");
    assert.equal(count, 1);
    tab.state.retry.click();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(tab.state.status, "Logged out.");
    assert.equal(count, 2);
  }
});

test("a missing refresh cookie closes only the expired session without another rotation", async () => {
  const calls = [];
  const tab = staffTab((url, options) => {
    calls.push([url, options.headers.Authorization]);
    if (url.endsWith("/refresh")) return reply(401, {code:"AUTH_REFRESH_REJECTED"});
    return reply(200, {success:true});
  });
  const bearer = "Bearer " + tab.shared.token;
  assert.equal(await tab.refresh(), false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(tab.shared.token, "");
  assert.equal(tab.state.status, "Session expired. Please sign in again.");
  assert.deepEqual(calls, [["/api/staff/refresh",bearer], ["/api/staff/logout",bearer]]);
});

test("a stale workspace never logs out a newer login and late logout cannot remove it", async () => {
  const stale = staffTab(()=>assert.fail("wrong session"));
  stale.shared.token = tabToken("second", 1);
  await stale.click();
  assert.equal(stale.shared.token, tabToken("second", 1));
  assert.match(stale.state.status, /changed/);
  let end;
  const tab = staffTab(()=>new Promise(resolve=>{end=resolve;}));
  const pending = tab.click();
  tab.shared.token = tabToken("third", 1);
  end(reply(200, {success:true}));
  await pending;
  assert.equal(tab.shared.token, tabToken("third", 1));
  assert.notEqual(tab.state.status, "Logged out.");
});

test("a late refresh cannot resurrect a logged-out tab and another open tab locks too", async () => {
  let end;
  const first = staffTab(url=>url.endsWith("/refresh") ? new Promise(resolve=>{ end=resolve; }) : reply(200,{success:true}));
  const second = staffTab(()=>assert.fail("no second request"), first.shared);
  const pending = first.refresh();
  await first.click();
  second.state.events.storage({key:"staff"});
  end(reply(200,{token:tabToken("first", 2)}));
  assert.equal(await pending, false);
  assert.equal(first.shared.token, "");
  assert.match(second.state.status, /changed/);
});

test("two tabs share a single refresh rotation and logout uses the rotated token", async () => {
  const shared = {token:tabToken("first", 1)};
  const next = tabToken("first", 2);
  let chain = Promise.resolve();
  const locks = {request:(_, fn) => (chain = chain.then(fn))};
  const calls = [];
  const request = (url, options) => {
    calls.push([url,options.headers.Authorization]);
    return reply(200, url.endsWith("/refresh") ? {token:next} : {success:true});
  };
  const first = staffTab(request, shared, locks);
  const second = staffTab(request, shared, locks);
  assert.deepEqual(await Promise.all([first.refresh(),second.refresh()]), [true,true]);
  second.state.events.storage({key:"staff"});
  assert.equal(second.state.status, "");
  await second.click();
  assert.deepEqual(calls, [["/api/staff/refresh","Bearer " + tabToken("first",1)],
    ["/api/staff/logout","Bearer " + next]]);
});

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

test("room policy requests require access, coalesce and ignore late responses after a session change", async () => {
  const start = source.indexOf("async function loadStaffRoomAdvancePolicySafely(");
  const policy = source.slice(start, source.indexOf("async function saveStaffRoomAdvancePolicy(", start));
  const reads = [], applied = [];
  let token = "", allowed = false;
  const status = { textContent: "" };
  const state = { staffUser: {hotelSlug:"one"}, roomAdvancePolicyState:"idle" };
  const ctx = {
    STAFF_STATE: state, STAFF_API_BASE: "/api/staff", getStaffToken: () => token,
    canStaffAccessView: view => allowed && view === "rooms", $: () => status,
    staffFetchJson: () => new Promise((resolve, reject) => reads.push({resolve,reject})),
    syncStaffRoomAdvanceFields() {}, fillStaffRoomAdvancePolicy: value => applied.push(value.version)
  };
  vm.runInNewContext(policy, ctx);
  await ctx.loadStaffRoomAdvancePolicySafely();
  token = "fixture";
  await ctx.loadStaffRoomAdvancePolicySafely();
  assert.equal(reads.length, 0);
  allowed = true;
  const first = ctx.loadStaffRoomAdvancePolicySafely();
  await ctx.loadStaffRoomAdvancePolicySafely();
  assert.equal(reads.length, 1);
  state.staffUser = {hotelSlug:"two"};
  state.roomAdvancePolicyState = "idle";
  const second = ctx.loadStaffRoomAdvancePolicySafely();
  reads[1].resolve({success:true, policy:{advanceMode:"optional",version:9}});
  await second;
  reads[0].resolve({success:true, policy:{advanceMode:"required",version:1}});
  await first;
  await ctx.loadStaffRoomAdvancePolicySafely();
  assert.deepEqual(applied, [9]);
  assert.equal(reads.length, 2);
  assert.equal(state.roomAdvancePolicyState, "ready");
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
