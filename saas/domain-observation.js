(function exposeDomainObservation(root) {
  "use strict";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const STATES = ["pending", "checking", "verified", "held", "failed", "superseded", "expired"];
  const FLAGS = ["ownershipVerified", "publicAddressesVerified", "ingressVerified", "tlsReady", "frontendBuildVerified"];
  const LABELS = ["TXT ownership", "Public addresses", "Expected website destination", "TLS certificate", "Website release"];
  const STATE_LABELS = Object.freeze({ not_requested: "Not requested", pending: "Waiting for a check", checking: "Check in progress", verified: "Current observation verified", held: "Check held", failed: "Check failed", superseded: "Replaced by a newer request", expired: "Observation expired" });
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const uuid = value => typeof value === "string" && UUID.test(value);
  function fault() { throw Object.assign(new Error("TASK8_DOMAIN_UI_RESPONSE_INVALID"), { code: "TASK8_DOMAIN_UI_RESPONSE_INVALID" }); }
  function check(condition) { if (!condition) fault(); }
  function host(value) { return typeof value === "string" && value.length >= 4 && value.length <= 253 && value.includes(".")
    && value.split(".").every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) && /[a-z]/.test(value.split(".").at(-1)); }
  function time(value) { return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString().replace(".000Z", "Z") === value.replace(".000Z", "Z"); }
  function snapshot(value, keys) { check(object(value)); return Object.fromEntries(keys.map(key => [key, value[key]])); }
  function requestResult(value, hostname) {
    const v = snapshot(value, ["jobId", "state", "revision", "dnsName", "dnsChallenge", "expiresAt", "duplicate", "mode", "publicActivationApproved"]);
    check(uuid(v.jobId) && STATES.includes(v.state) && Number.isSafeInteger(v.revision) && v.revision > 0
      && v.dnsName === "_saas-verify." + hostname && typeof v.dnsChallenge === "string"
      && v.dnsChallenge.startsWith("saas-verify-") && uuid(v.dnsChallenge.slice(12))
      && time(v.expiresAt) && typeof v.duplicate === "boolean" && v.mode === "test" && v.publicActivationApproved === false);
    return Object.freeze(v);
  }
  function statusResult(value, domainId, hostname) {
    const v = snapshot(value, ["domainId", "jobId", "state", "revision", "hostname", ...FLAGS, "propertyRoutingVerified", "publicActivationApproved", "mode", "expiresAt", "observedAt", "validUntil"]);
    const hasJob = uuid(v.jobId), positive = FLAGS.some(key => v[key] === true), verified = FLAGS.every(key => v[key] === true);
    check(v.domainId === domainId && v.hostname === hostname && [...STATES, "not_requested"].includes(v.state)
      && Number.isSafeInteger(v.revision) && v.revision >= 0 && FLAGS.every(key => typeof v[key] === "boolean")
      && FLAGS.slice(1).every((key, index) => !v[key] || v[FLAGS[index]])
      && v.propertyRoutingVerified === false && v.publicActivationApproved === false && v.mode === "test"
      && (v.state === "not_requested" ? v.jobId == null && v.revision === 0
        && ["expiresAt", "observedAt", "validUntil"].every(key => v[key] == null) : hasJob && v.revision > 0 && time(v.expiresAt))
      && ["expiresAt", "observedAt", "validUntil"].every(key => v[key] == null || time(v[key]))
      && (v.observedAt == null && v.validUntil == null || time(v.observedAt) && time(v.validUntil)
        && Date.parse(v.observedAt) < Date.parse(v.validUntil) && Date.parse(v.validUntil) <= Date.parse(v.observedAt) + 300000
        && time(v.expiresAt) && Date.parse(v.validUntil) <= Date.parse(v.expiresAt))
      && (!positive || hasJob && time(v.observedAt) && ["verified", "held", "failed"].includes(v.state))
      && (v.state === "verified") === verified);
    return Object.freeze(v);
  }
  function safeError(error) {
    let status = 0;
    try { const value = error?.status; if (Number.isInteger(value) && value >= 400 && value <= 599) status = value; } catch { /* Never echo external diagnostics. */ }
    const text = status === 401 ? "Your administrator session needs renewal. Sign in again before retrying."
      : status === 403 ? "Your session is not authorized for this domain check."
      : status === 409 ? "This domain check conflicts with saved state. Refresh its status before retrying."
      : status === 400 || status === 422 ? "The request could not be accepted. Check the reason and saved domain."
      : status === 503 ? "Domain checks are unavailable or disabled."
      : "The request could not be completed. Its outcome may be unknown.";
    return { status, text };
  }

  function mount({ container, tenantId, domainId, hostname, request, onError, enabled = false,
    clock = Date.now, randomUUID, scheduleExpiry, cancelExpiry } = {}) {
    const document = container?.ownerDocument || root.document;
    if (!container || typeof container.replaceChildren !== "function" || !document || typeof document.createElement !== "function") throw new Error("TASK8_DOMAIN_UI_CONFIGURATION_INVALID");
    function el(tag, text, className) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; }
    let disposed = false, generation = 0, busy = false, pending = null, challenge = null, observation = null, timer = null, expiryEpoch = 0;
    const box = el("section", undefined, "domain-observation"), heading = el("h3", "Domain checks · TEST");
    box.append(heading, el("p", "Checks do not publish your website or enable public routing.", "domain-observation-note"));
    container.replaceChildren(box);
    if (enabled !== true) {
      box.append(el("p", "Domain checks are not enabled for this workspace.", "domain-observation-note"));
      return Object.freeze({ refresh: async () => false, dispose() { if (!disposed) { disposed = true; container.replaceChildren(); } } });
    }
    if (!uuid(tenantId) || !uuid(domainId) || !host(hostname) || typeof request !== "function" || typeof clock !== "function"
      || onError !== undefined && typeof onError !== "function"
      || scheduleExpiry !== undefined && typeof scheduleExpiry !== "function"
      || cancelExpiry !== undefined && typeof cancelExpiry !== "function") throw new Error("TASK8_DOMAIN_UI_CONFIGURATION_INVALID");
    const scope = Object.freeze({ tenantId: tenantId.toLowerCase(), domainId: domainId.toLowerCase(), hostname });
    const makeKey = randomUUID || (typeof root.crypto?.randomUUID === "function" ? root.crypto.randomUUID.bind(root.crypto) : null);
    const schedule = scheduleExpiry || (typeof root.setTimeout === "function" ? root.setTimeout.bind(root) : null);
    const cancel = cancelExpiry || (typeof root.clearTimeout === "function" ? root.clearTimeout.bind(root) : null);
    if (typeof makeKey !== "function" || typeof schedule !== "function" || typeof cancel !== "function") throw new Error("TASK8_DOMAIN_UI_CONFIGURATION_INVALID");
    const form = el("form", undefined, "domain-observation-form"), label = el("label", undefined, "domain-observation-field");
    const reason = el("textarea"); reason.name = "domainObservationReason"; reason.required = true; reason.minLength = 8; reason.maxLength = 500; reason.rows = 2;
    label.append(el("span", "Reason for this check"), reason, el("small", "Use at least 8 characters. A new request replaces the previous proof. Keep passwords and personal information out of the reason."));
    const actions = el("div", undefined, "domain-observation-actions"), submit = el("button", "Request TXT proof", "button secondary small"), refresh = el("button", "Refresh status", "button secondary small");
    submit.type = "submit"; refresh.type = "button"; actions.append(submit, refresh); form.append(label, actions);
    const note = el("p", "No current observation loaded.", "domain-observation-status"); note.setAttribute("role", "status"); note.setAttribute("aria-live", "polite");
    const errorNode = el("p", "", "domain-observation-error"); errorNode.setAttribute("role", "alert"); errorNode.hidden = true;
    const proof = el("div", undefined, "domain-observation-proof"), checks = el("ul", undefined, "domain-observation-checks");
    box.append(el("p", hostname, "domain-observation-host"), form, note, errorNode, proof, checks);
    function now() { const value = clock(); check(Number.isFinite(value)); return value; }
    function clearTimer() { expiryEpoch++; if (timer !== null) { const handle = timer; timer = null; try { cancel(handle); } catch { /* Stale callbacks are fenced by expiryEpoch. */ } } }
    function clearChallenge() { challenge = null; proof.replaceChildren(); }
    function current(ticket) { return !disposed && generation === ticket; }
    function controls() {
      reason.disabled = disposed || busy || pending !== null;
      submit.disabled = disposed || busy || pending === null && reason.value.trim().length < 8;
      refresh.disabled = disposed || busy;
      submit.textContent = pending ? "Retry same request" : challenge ? "Request new TXT proof" : "Request TXT proof";
      box.setAttribute("aria-busy", busy ? "true" : "false");
    }
    function render() {
      if (disposed) return;
      clearTimer(); let at;
      try { at = now(); } catch { failure(null); controls(); return false; }
      const deadlines = [];
      if (challenge && (Date.parse(challenge.expiresAt) <= at || ["expired", "superseded"].includes(challenge.state))) {
        const expired = Date.parse(challenge.expiresAt) <= at || challenge.state === "expired";
        clearChallenge(); if (!observation) note.textContent = expired ? "TXT proof expired. Request another when ready." : "This TXT proof was replaced by a newer request.";
      }
      proof.replaceChildren();
      if (challenge) {
        proof.append(el("strong", "Publish this TXT record"), el("span", "Name"), el("code", challenge.dnsName), el("span", "Value"), el("code", challenge.dnsChallenge),
          el("small", "TXT proof expires " + challenge.expiresAt + ". This record does not activate public routing."));
        deadlines.push(Date.parse(challenge.expiresAt));
      }
      checks.replaceChildren();
      if (observation) {
        const fresh = time(observation.observedAt) && time(observation.validUntil) && Date.parse(observation.observedAt) <= at
          && at < Date.parse(observation.validUntil) && at < Date.parse(observation.expiresAt);
        const staleVerified = observation.state === "verified" && !fresh;
        note.textContent = staleVerified ? "Observation expired. Refresh status for the latest check." : STATE_LABELS[observation.state];
        for (let index = 0; index < FLAGS.length; index++) checks.append(el("li", LABELS[index] + ": " + (fresh && observation[FLAGS[index]] ? "Observed" : "Not currently verified")));
        if (fresh) deadlines.push(Date.parse(observation.validUntil), Date.parse(observation.expiresAt));
      }
      if (pending && !busy) note.textContent = "The request outcome is uncertain. Retry the same request to recover its result.";
      const future = deadlines.filter(value => value > at);
      if (future.length) {
        // Keep local expiry checks below timer overflow limits, including when a
        // workstation clock is skewed. This never polls the API or starts work.
        const epoch = expiryEpoch;
        try { timer = schedule(() => { if (disposed || epoch !== expiryEpoch) return; timer = null; render(); }, Math.max(1, Math.min(60000, Math.min(...future) - at))); }
        catch { failure(null); controls(); return false; }
      }
      controls(); return true;
    }
    function failure(error) {
      clearChallenge(); observation = null; clearTimer(); checks.replaceChildren();
      const safe = safeError(error); errorNode.textContent = safe.text; errorNode.hidden = false;
      note.textContent = "No current observation is displayed.";
      if (onError) { try { onError(Object.freeze({ status: safe.status, code: "TASK8_DOMAIN_UI_REQUEST_FAILED" })); } catch { /* Host feedback must not leak or retain proof. */ } }
    }
    async function requestProof(event) {
      event?.preventDefault(); if (disposed || busy) return false;
      if (!pending) {
        const value = reason.value.trim(); if (value.length < 8 || value.length > 500) return false;
        let key; try { key = makeKey(); } catch { failure(null); return false; }
        if (!uuid(key)) { failure(null); return false; }
        pending = Object.freeze({ payload: Object.freeze({ tenantId: scope.tenantId, domainId: scope.domainId, reason: value }), idempotencyKey: key });
      }
      const ticket = ++generation; busy = true; errorNode.hidden = true; clearChallenge(); observation = null;
      if (!render()) { busy = false; controls(); return false; }
      try {
        const raw = await request("/domain-observations/requests", pending);
        if (!current(ticket)) return false;
        const result = requestResult(raw, scope.hostname);
        pending = null; challenge = result; note.textContent = result.duplicate ? "Existing TXT proof recovered." : "TXT proof requested. Publish the record, then refresh its status.";
        return true;
      } catch (error) { if (current(ticket)) failure(error); return false; }
      finally { if (current(ticket)) { busy = false; render(); } }
    }
    async function refreshStatus() {
      if (disposed || busy) return false;
      const ticket = ++generation; busy = true; errorNode.hidden = true;
      if (!render()) { busy = false; controls(); return false; }
      try {
        const value = await request("/domain-observations/status?tenantId=" + encodeURIComponent(scope.tenantId) + "&domainId=" + encodeURIComponent(scope.domainId));
        if (!current(ticket)) return false;
        const result = statusResult(value, scope.domainId, scope.hostname);
        observation = result;
        if (challenge && (challenge.jobId !== result.jobId || ["expired", "superseded"].includes(result.state))) clearChallenge();
        // A status response cannot prove which idempotency key created a job.
        // Keep any uncertain request key/payload until its own retry is acknowledged.
        return true;
      } catch (error) { if (current(ticket)) failure(error); return false; }
      finally { if (current(ticket)) { busy = false; render(); } }
    }
    const onInput = () => { if (!disposed) controls(); };
    const onSubmit = event => { void requestProof(event); };
    const onRefresh = () => { void refreshStatus(); };
    reason.addEventListener("input", onInput); form.addEventListener("submit", onSubmit); refresh.addEventListener("click", onRefresh); controls();
    return Object.freeze({ refresh: refreshStatus, dispose() {
      if (disposed) return; disposed = true; generation++; clearTimer(); pending = null; challenge = null; observation = null;
      reason.value = ""; proof.replaceChildren(); checks.replaceChildren();
      reason.removeEventListener("input", onInput); form.removeEventListener("submit", onSubmit); refresh.removeEventListener("click", onRefresh);
      container.replaceChildren();
    } });
  }
  const api = Object.freeze({ mount });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ServeSaasDomainObservation = api;
}(typeof window !== "undefined" ? window : globalThis));
