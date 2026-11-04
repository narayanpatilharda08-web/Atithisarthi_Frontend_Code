"use strict";
(function stagingSessionCheck() {
  const form = document.getElementById("signin"), status = document.getElementById("status"), actions = document.getElementById("session-actions");
  let token = "", busy = false;
  // Access token stays in this page's memory. Existing HttpOnly refresh cookie
  // handling, principal lookup and session revocation remain server-owned.
  function message(value, error = false) { status.textContent = value; status.dataset.error = String(error); }
  function lock(value) { busy = value; for (const button of document.querySelectorAll("button")) button.disabled = value; }
  async function request(url, { body, intent, authenticated = false } = {}) {
    const response = await fetch(url, { method: body ? "POST" : "GET", credentials: "same-origin", cache: "no-store",
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}),
        ...(intent ? { "X-Auth-Intent": intent } : {}), ...(authenticated && token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    return { response, data: await response.json().catch(() => ({})) };
  }
  async function check() {
    const current = await request("/api/auth/me", { authenticated: true });
    if (!current.response.ok || current.data.success !== true || !current.data.adminUser) throw Error("Session verification failed. Sign in again with your existing administrator account.");
    const off = await request("/api/admin/saas/overview", { authenticated: true });
    if (off.response.status !== 503 || off.data.code !== "TASK8_DISABLED") throw Error("The expected OFF response was not received. Stop this check and report the result.");
    message("Administrator session verified. SaaS controls are OFF (TASK8_DISABLED). No control-plane mutation was attempted.");
  }
  async function run(work) {
    if (busy) return;
    lock(true);
    try { await work(); }
    catch (error) { message(error.message === "Failed to fetch" ? "The local check is unavailable. Verify the launcher is still running." : error.message, true); }
    finally { lock(false); }
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!form.reportValidity() || busy) return;
    let password = document.getElementById("password").value;
    document.getElementById("password").value = "";
    return run(async () => {
      const pending = request("/api/auth/login", { body: { email: document.getElementById("email").value.trim(), password } });
      password = "";
      const result = await pending;
      if (!result.response.ok || result.data.success !== true || typeof result.data.token !== "string" || !result.data.accessExpiresAt) throw Error("Sign-in was rejected. Check your existing administrator credentials or staging authentication configuration.");
      token = result.data.token; form.hidden = true; actions.hidden = false;
      await check();
    });
  });
  document.getElementById("check").addEventListener("click", () => run(check));
  document.getElementById("refresh").addEventListener("click", () => run(async () => {
    const result = await request("/api/auth/refresh", { body: {}, intent: "session-refresh" });
    if (!result.response.ok || typeof result.data.token !== "string") throw Error("Session refresh was rejected. Sign out and sign in again.");
    token = result.data.token; await check();
  }));
  document.getElementById("logout").addEventListener("click", () => run(async () => {
    // Keep the in-memory token on an ambiguous transport failure so the user
    // can retry revocation. Clear it only after the same old Bearer is rejected.
    try {
      const result = await request("/api/auth/logout", { body: {}, intent: "session-logout", authenticated: true });
      if (!result.response.ok || result.data.success !== true) throw Error("unconfirmed");
      const revoked = await request("/api/auth/me", { authenticated: true });
      if (revoked.response.status !== 401) throw Error("unconfirmed");
    } catch { throw Error("Server sign-out was not confirmed; the session may remain active. Retry Sign out while this page is open; report the failure if it continues."); }
    token = ""; form.hidden = false; actions.hidden = true;
    message("Signed out. Server session revocation confirmed. SaaS controls remain OFF.");
  }));
}());
