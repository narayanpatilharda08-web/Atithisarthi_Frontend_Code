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
