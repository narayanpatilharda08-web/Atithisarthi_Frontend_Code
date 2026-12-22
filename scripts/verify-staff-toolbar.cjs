"use strict";

// Run with playwright-core and Chromium from the QA environment. All traffic is intercepted.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright-core");

test("owner toolbar keeps alerts distinct and account actions reachable", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block" });
  const root = path.resolve(__dirname, "..");
  const origin = "https://www.servehotels.xyz";
  const errors = [];
  page.on("pageerror", err => errors.push(err.message));
  page.setDefaultTimeout(8000);
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) {
      const headers = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": request.headers()["access-control-request-headers"] || "Content-Type"
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      return route.fulfill({ headers, json: {
        success: true, token: "fixture", orders: [], reports: { today: {} },
        staffUser: { id: "1", role: "owner", displayName: "Long fictional owner name", hotelSlug: "fixture",
          isManager: true, kdsRole: "manager", features: { enableFoodModule: true, enableFoodReports: true } }
      } });
    }
    const file = path.resolve(root, "." + url.pathname);
    if (url.origin === origin && file.startsWith(root + path.sep) && existsSync(file)) {
      return route.fulfill({ path: file });
    }
    return route.abort();
  });
  await page.goto(origin + "/staff-orders.html?hotel=fixture");
  await page.fill("#staffPinInput", "12345678");
  await page.click("#staffLoginForm button[type=submit]");
  await page.waitForSelector("#staffHeaderSearchInput");

  for (const [width, height] of [[1393,415], [1081,720], [901,768], [768,1024], [561,680], [390,844], [320,568], [568,320]]) {
    await page.setViewportSize({ width, height });
    const issues = await page.evaluate(() => {
      const header = document.querySelector(".staff-reference-topbar");
      const controls = Array.from(header.querySelectorAll("input,select,button:not(.staff-sr-only),h2"))
        .filter(el => el.clientWidth);
      const problems = [];
      if (header.scrollWidth > header.clientWidth) problems.push("header overflow");
      for (const [index, el] of controls.entries()) {
        const box = el.getBoundingClientRect();
        if (box.left < 0 || box.right > innerWidth) problems.push(el.id + " outside viewport");
        if (el.matches("button, select") && (box.height < 44 || box.width < 44)) problems.push(el.id + " too small");
        for (const other of controls.slice(index + 1)) {
          const next = other.getBoundingClientRect();
          if (box.left < next.right && box.right > next.left && box.top < next.bottom && box.bottom > next.top) {
            problems.push(el.id + " overlaps " + other.id);
          }
        }
      }
      return problems;
    });
    assert.deepEqual(issues, [], "toolbar at " + width + "px: " + issues.join(", "));
    await page.click("#staffProfileMenuButton");
    const menu = await page.locator("#staffProfileMenu").boundingBox();
    assert.ok(menu.y + menu.height <= height, "profile menu at " + width);
    await page.keyboard.press("Escape");
    await page.waitForSelector("#staffProfileMenu", { state: "hidden" });
  }
  // Check immediately after rotation, before another interaction can trigger a reflow.
  for (const width of [560, 561, 390, 568, 320, 568, 480, 481, 560, 768]) {
    await page.setViewportSize({ width, height: width > 560 ? 320 : 844 });
    const spill = await page.evaluate(() => {
      const button = document.getElementById("staffSoundAlertToggleBtn");
      const volume = document.getElementById("staffSoundVolumeSelect").getBoundingClientRect();
      const labelEnd = Math.max(...Array.from(button.children, child => child.getBoundingClientRect().right));
      return Math.max(button.scrollWidth - button.clientWidth, labelEnd - volume.left);
    });
    assert.ok(spill <= 1, "sound label spills into volume at " + width + "px by " + spill + "px");
  }
  assert.deepEqual(errors, []);
});
