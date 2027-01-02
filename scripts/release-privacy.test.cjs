"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildRelease, verifyRelease } = require("./build-task7-release.cjs");

test("Cloudflare releases exclude private files and reject embedded server settings", t => {
  const base = path.resolve(__dirname, "../.cache");
  fs.mkdirSync(base, { recursive: true });
  const root = fs.mkdtempSync(path.join(base, "release-test-"));
  t.after(() => {
    if (path.dirname(root) === base && fs.realpathSync(root) === root)
      fs.rmSync(root, { recursive: true, force: true });
  });
  const source = path.resolve(__dirname, "..");
  for (const name of fs.readdirSync(source).filter(file => file.endsWith(".html") || file === "_headers"))
    fs.copyFileSync(path.join(source, name), path.join(root, name));
  for (const dir of ["css", "js", "saas"])
    fs.cpSync(path.join(source, dir), path.join(root, dir), { recursive: true });
  const data = path.join(root, "data", "nested");
  fs.mkdirSync(data, { recursive: true });
  const marker = ["SERVICE_ROLE", "KEY"].join("_");
  const example = JSON.stringify({ ["SUPABASE_" + marker]: "synthetic-not-for-display" });
  for (const name of [".env", ".env.production", ".dev.vars", "credentials.json",
    "merchant.env.json", "service-account-prod.json", "service_account.json", "notes.bak.js"])
    fs.writeFileSync(path.join(data, name), example);
  fs.writeFileSync(path.join(data, "public.json"), "{}");
  const configPath = "config.json";
  fs.copyFileSync(path.join(__dirname, "release-config.operator-test.json"), path.join(root, configPath));
  const outputPath = ".cache/task7e/frontend/good";
  const options = {projectRoot: root};
  const release = buildRelease({configPath, outputPath}, options);
  const published = path.join(root, outputPath, "data", "nested");
  assert.deepEqual(fs.readdirSync(published), ["public.json"]);
  assert.equal(fs.readdirSync(path.join(root, outputPath, "saas")).some(file => file.startsWith("staging-signin.")), false);
  const config = JSON.parse(fs.readFileSync(path.join(root, configPath), "utf8"));
  const pages = fs.readdirSync(root).filter(file => file.endsWith(".html")).concat("saas/index.html");
  const retired = ["css/admin.css", "css/admin-login-branding.css", "js/admin.js", "js/admin-login-branding.js"];
  for (const asset of retired) {
    assert.equal(fs.existsSync(path.join(root, outputPath, asset)), false, asset);
  }
  for (const page of pages) {
    const raw = fs.readFileSync(path.join(root, page), "utf8");
    const served = fs.readFileSync(path.join(root, outputPath, page), "utf8");
    if (page === "admin.html") assert.match(served, /http-equiv="refresh" content="0; url=\/saas\/"/);
    for (const asset of retired) assert.equal(served.includes(asset), false, page + " references " + asset);
    for (const [key, url] of [["backend", config.backendBaseUrl], ["api", config.apiBaseUrl]]) {
      const tag = '<meta name="app-' + key + '-base-url" content="';
      assert.ok(raw.includes(tag + '"'), page);
      assert.ok(served.includes(tag + url + '"'), page);
    }
  }
  assert.equal(verifyRelease(outputPath, options).artifactSha256, release.artifactSha256);
  const blocked = error => error.code === "TASK7_RELEASE_PRIVATE_CONTENT" && !error.message.includes("synthetic-not-for-display");
  fs.writeFileSync(path.join(published, "public.json"), example);
  assert.throws(() => verifyRelease(outputPath, options), blocked);
  fs.writeFileSync(path.join(data, "public.json"), example);
  const bad = ".cache/task7e/frontend/bad";
  assert.throws(() => buildRelease({configPath, outputPath: bad}, options), blocked);
  assert.equal(fs.existsSync(path.join(root, bad)), false);
});
