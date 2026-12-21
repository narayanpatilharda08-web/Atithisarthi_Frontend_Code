"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../js/rooms.js"), "utf8");

function discovery(status, code, search = "") {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: id === "roomsUnavailable", value: "", textContent: id, dataset: {},
      querySelector: selector => element(id + " " + selector),
      setAttribute(name, value) { this[name] = value; },
      replaceChildren() { this.innerHTML = ""; }
    });
    return elements.get(id);
  }
  const requests = [];
  const context = {
    URLSearchParams, AbortController, clearTimeout, location: { search },
    document: {
      getElementById: element, querySelector: element, head: { append() {} }
    },
    window: { location: { origin: "https://example.test" } },
    fetch: async url => {
      requests.push(url);
      return { status, ok: false, json: async () => ({ success: false, code }) };
    }
  };
  vm.runInNewContext(source.replace(
    'document.addEventListener("DOMContentLoaded", init, { once: true });',
    'state.hotelSlug = "test-restaurant"; hydrateForms(); globalThis.load = () => restorePages(4);'
  ), context);
  return { load: context.load, element, requests };
}

for (const code of ["FEATURE_DISABLED", "ROOM_BOOKING_DISABLED"]) {
  test(code + " hides room controls and sends old links back to the right property", async () => {
    const { load, element, requests } = discovery(403, code);
    await load();
    assert.equal(element("roomsMain").hidden, true);
    assert.equal(element("roomsUnavailable").hidden, false);
    assert.equal(element("roomsCards")["aria-busy"], "false");
    assert.equal(element("roomsCards").innerHTML, "");
    for (const link of ["roomsHotelHome", "roomsBackHome", "roomsUnavailable a"]) {
      assert.equal(element(link).href, "index.html?hotel=test-restaurant");
    }
    await load();
    assert.equal(requests.length, 1);
  });
}

test("Explore all does not silently select room type 1, explicit links keep their type", async () => {
  for (const search of ["", "?roomTypeId=", "?roomTypeId=0", "?roomTypeId=-1", "?roomTypeId=37", "?mode=rooms"]) {
    const { load, requests } = discovery(503, "TEMPORARY", search);
    await load();
    const params = new URL(requests[0]).searchParams;
    const specific = search === "?roomTypeId=37";
    assert.equal(params.get("roomTypeId"), specific ? "37" : null);
    assert.equal(params.get("mode"), specific || search === "?mode=rooms" ? "rooms" : "types");
  }
});

test("other errors keep the existing recovery UI", async () => {
  for (const [status, code] of [[503, "FEATURE_DISABLED"], [403, "OTHER"]]) {
    const { load, element } = discovery(status, code);
    await load();
    assert.equal(element("roomsMain").hidden, false);
    assert.equal(element("roomsUnavailable").hidden, true);
    assert.match(element("roomsCards").innerHTML, /data-retry-rooms/);
  }
});
