"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../js/staff-orders.js"), "utf8");
const section = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));
const operations = [
  section("function showStaffRoomOperationsView(", "function getStaffRoomOperationStatus("),
  section("async function loadStaffRoomOperations(", "function buildStaffRoomDetailMarkup("),
  section("async function loadStaffRooms(", "async function loadStaffInquiries("),
  section("function getStaffCheckedInRoomBookings(", "function renderStaffRoomServiceMenuOptions(")
].join("\n");

const occupied = { room_number: "201", blockingBooking: { id: 55, booking_status: "checked_in" } };

function service(enabled = true) {
  const select = { value: "", innerHTML: "" };
  const ctx = {
    STAFF_STATE: { roomBookings: [], roomOperationsRooms: [] },
    $: id => id === "#staffRoomServiceBookingInput" ? select : null,
    document: { querySelectorAll: () => [] }, window: {},
    getStaffFeatureConfig: () => ({ commercialActive: true }),
    canStaffUseFeature: () => enabled, normalizeStatus: String, escapeHTML: String,
    ensureStaffRoomOperationsDates: () => ({ checkInDate: "2026-12-18", checkOutDate: "2026-12-19" }),
    STAFF_API_BASE: "/staff", URLSearchParams, renderStaffRoomAvailabilityGrid() {}
  };
  vm.runInNewContext(operations, ctx);
  const open = () => ctx.showStaffRoomOperationsView("service", { focus: false });
  return { ctx, select, open };
}

test("Room Service uses live assignments even when the booking queue omits manual stays", () => {
  const { ctx, select, open } = service();
  ctx.STAFF_STATE.roomOperationsRooms = [occupied, { blockingBooking: { id: 56, booking_status: "confirmed" } }];
  open();
  assert.match(select.innerHTML, /value="55">Room 201/);
  assert.doesNotMatch(select.innerHTML, /value="56"/);
  select.value = "55";
  open();
  assert.equal(select.value, "55");
  ctx.STAFF_STATE.roomOperationsRooms = [];
  open();
  assert.equal(select.value, "");
  assert.doesNotMatch(select.innerHTML, /value="55"/);
});

test("an availability response arriving after navigation updates the visible stay selector", async () => {
  const { ctx, select, open } = service();
  ctx.staffFetchJson = async () => ({ rooms: [occupied] });
  const pending = ctx.loadStaffRoomOperations();
  open();
  await pending;
  assert.match(select.innerHTML, /value="55">Room 201/);
});

test("the service shortcut cannot populate the picker for a disabled feature", () => {
  const { ctx, select, open } = service(false);
  ctx.STAFF_STATE.roomOperationsRooms = [occupied];
  open();
  assert.equal(ctx.STAFF_STATE.roomOperationsView, "home");
  assert.equal(select.innerHTML, "");
});

test("a background refresh can update stays without rebuilding an active service form", async () => {
  const { ctx, select, open } = service();
  open();
  Object.assign(ctx, {
    canStaffAccessView: () => true,
    getStaffRoomBookingFilterValues: () => ({}),
    buildStaffRoomBookingQueryString: () => "source=website",
    staffFetchJson: async url => url.includes("/operations?") ? { rooms: [occupied] } : { bookings: [] },
    applyStaffRoomBookingListResult() {}, updateStaffViewTabCounts() {},
    isStaffActionInProgress: () => true,
    setStaffSectionLastUpdated() {}, getStaffLastUpdatedLabel: () => "now"
  });
  await ctx.loadStaffRooms({ silent: true });
  assert.match(select.innerHTML, /value="55">Room 201/);
});
