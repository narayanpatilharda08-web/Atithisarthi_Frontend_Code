"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const app = readFileSync(join(__dirname, "../js/staff-orders.js"), "utf8");
function section(start, end) {
  const a = app.indexOf(start), b = app.indexOf(end, a + 1);
  assert(a >= 0 && b > a);
  return app.slice(a, b);
}
const code = [
  section("let staffSupportTimer", "function startStaffRealtimeUpdates("),
  section("function getNewStaffRecords(", "function showStaffOrderBrowserAlert("),
  section("function getStaffRecordId(", "function hasNewStaffRecords("),
  section("function renderWithStaffStatusDrafts(", "async function loadStaffReservations("),
  section("async function loadStaffSupportRequests(", "async function loadStaffTestimonials("),
  section('window.addEventListener("staff:realtime-event"', 'window.addEventListener("beforeunload"')
].join("\n");

const rows = ["water", "clean", "help", "bill"].map((service, i) =>
  ({ id: i+1, status:"new", service, tableNumber:"QA01" }));
const flush = () => new Promise(resolve => setImmediate(resolve));
function workspace() {
  const session = { hotelSlug:"sample" };
  const state = {staffUser:session, activeView:"support", supportRequestsLoaded:true, supportRequests:[]};
  const timers = [], intervals = new Set(), listeners = {}, alerts = [], renders = [];
  const model = {data:[], reads:0, allowed:true, kitchen:false, busy:false, controls:[]};
  const noop = () => {};
  const context = {
    STAFF_API_BASE:"/staff", STAFF_STATE:state, STAFF_AUTO_REFRESH_INTERVAL_MS:15000, URLSearchParams,
    staffRealtimePendingCards:new Set(), staffRealtimeReceivedEventIds:new Set(),
    staffRealtimeRefreshTimer:null, staffAutoRefreshTimer:null, staffAutoRefreshInFlight:false,
    staffAutoRefreshSoundPlayed:false, refreshStaffOperationalData:noop, getStaffToken:()=>"qa",
    canStaffAccessView:view=>model.allowed && view==="support", isStaffKdsDisplayMode:()=>model.kitchen,
    isStaffActionInProgress:()=>model.busy, setStaffConnectionLabel:noop, setStaffLiveRefreshStatus:noop,
    loadStaffNotificationSummary:noop, setStaffSectionLastUpdated:noop, getStaffLastUpdatedLabel:noop,
    $:()=>null, document:{hidden:false, querySelectorAll:()=>model.controls},
    window:{addEventListener:(event,fn)=>{listeners[event]=fn;},setTimeout:fn=>timers.push(fn),
      setInterval:(fn,delay)=>{assert.equal(delay,15000);intervals.add(fn);return fn;},
      clearInterval:fn=>intervals.delete(fn)},
    staffFetchJson:async url=>{
      assert.equal(url,"/staff/support-requests?range=recent");
      model.reads++;
      return {supportRequests:await model.data};
    },
    handleStaffFreshRecords:(view,fresh,opts)=>{if(fresh.length)alerts.push({view,fresh,opts});},
    hasStaffRecordStatusChanged:el=>el.value!==el.dataset.currentStatus,
    updateStaffRecordStatusButtonState:el=>{el.updated=true;},
    updateStaffViewTabCounts:noop, renderStaffDashboardSupportSummary:noop,
    renderCurrentStaffSupportRequests:()=>{
      renders.push(state.supportRequests);
      model.controls=state.supportRequests.map(row=>({
        dataset:{recordId:String(row.id),currentStatus:row.status},value:row.status
      }));
    }
  };
  vm.runInNewContext(code,context);
  const emit=(eventId,hotelScope="sample")=>listeners["staff:realtime-event"]({
    detail:{eventId,hotelScope,eventType:"support_request_created",cardKey:"support"}
  });
  async function settle() {while(timers.length)await timers.shift()();await flush();}
  return {context,model,emit,settle,state,alerts,renders,intervals,
    live:()=>listeners["staff:realtime-state"]({detail:{status:"connected"}})};
}

test("four support events refresh an empty inbox once and trigger one grouped alert",async()=>{
  const w=workspace();
  w.model.data=rows;
  for(const r of rows)w.emit(r.id);
  await w.settle();
  assert.equal(w.model.reads,1);
  assert.equal(w.renders.length,1);
  assert.deepEqual(w.alerts.map(a=>a.fresh),[rows]);
  assert(w.alerts[0].opts.playSound && w.alerts[0].opts.showBrowserAlert);
  w.emit(4);w.emit(5,"another-hotel");await w.settle();
  assert.equal(w.model.reads,1);
  w.emit(6);await w.settle();
  assert.equal(w.renders.length,1);assert.equal(w.alerts.length,1);
});

test("a later request cannot be lost behind an in-flight dashboard read",async()=>{
  const w=workspace();w.state.activeView="dashboard";
  let finish;
  w.model.data=new Promise(resolve=>{finish=resolve;});
  w.emit(1);await w.settle();
  w.model.data=rows;
  w.emit(2);await w.settle();
  assert.equal(w.model.reads,1);
  finish([]);await w.settle();
  assert.equal(w.model.reads,2);assert.deepEqual(w.state.supportRequests,rows);
});

test("connected support reconciles missed events, preserves pending choices and stops on logout",async()=>{
  const w=workspace();w.live();w.live();
  assert.equal(w.intervals.size,1);
  const tick=[...w.intervals][0];
  w.model.data=rows.slice(0,1);tick();await w.settle();
  w.model.controls[0].value="acknowledged";
  w.model.data=rows;tick();await w.settle();
  assert.equal(w.model.controls[0].value,"acknowledged");assert(w.model.controls[0].updated);
  w.model.data=[{...rows[0],status:"resolved"},...rows.slice(1)];tick();await w.settle();
  assert.equal(w.model.controls[0].value,"resolved");
  assert.equal(w.alerts.length,2);
  w.state.activeView="orders";tick();await w.settle();assert.equal(w.model.reads,3);
  w.context.stopStaffSupportWatch();assert.equal(w.intervals.size,0);
});

test("restricted and kitchen displays do not fetch support, stale responses never cross sessions",async()=>{
  const w=workspace();w.model.allowed=false;w.live();w.emit(1);await w.settle();
  w.model.allowed=true;w.model.kitchen=true;w.live();w.emit(2);await w.settle();
  assert.equal(w.intervals.size,0);assert.equal(w.model.reads,0);
  w.model.kitchen=false;w.model.data=rows;
  const pending=w.context.loadStaffSupportRequests({silent:true});
  w.state.staffUser={hotelSlug:"other"};
  await pending;assert.equal(w.renders.length,0);
});

test("a status update defers refresh and inactive views leave alerts to the summary",async()=>{
  const w=workspace();w.live();w.state.activeView="orders";
  w.model.busy=true;w.model.data=rows;w.emit(1);await w.settle();
  assert.equal(w.model.reads,0);
  w.model.busy=false;[...w.intervals][0]();await w.settle();
  assert.equal(w.model.reads,1);
  assert(!w.alerts[0].opts.showBrowserAlert && !w.alerts[0].opts.playSound);
});
