(function exposeProviderBilling(root) {
  "use strict";
  const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
  const validId = value => typeof value === "string" && UUID.test(value);
  function fault() { throw new Error("TASK8_PROVIDER_UI_RESPONSE_INVALID"); }
  function mount({ enabled = false, container, tenantId, contractId, planVersions = [], request, onError = () => {},
    isCurrent = () => true, clock = Date.now, checkoutFactory, scheduleExpiry, cancelExpiry } = {}) {
    if (enabled !== true) return Object.freeze({ dispose() {} });
    scheduleExpiry = scheduleExpiry || setTimeout; cancelExpiry = cancelExpiry || clearTimeout;
    if (!container?.replaceChildren || !validId(tenantId) || contractId != null && !validId(contractId) || typeof request !== "function") throw new Error("TASK8_PROVIDER_UI_CONFIGURATION_INVALID");
    const doc = container.ownerDocument, pending = new Map(); let disposed = false, busy = false, kind = "intents", cursor = null, widget = null, expiryTimer = null, checkout = null;
    const current = () => !disposed && isCurrent() === true;
    const checkCurrent = () => { if (!current()) throw new Error("TASK8_PROVIDER_UI_VIEW_CHANGED"); };
    const element = (tag, text, className) => { const node = doc.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
    const message = element("p", "Review the separate platform TEST subscription. Public activation remains off.", "notice"); message.setAttribute("role", "status");
    const actions = element("div", undefined, "button-row"), rows = element("div"), formHost = element("div");
    const button = (label, fn) => { const node = element("button", label, "button secondary small"); node.type = "button"; node.addEventListener("click", fn); return node; };
    const setBusy = value => { busy = value; for (const node of container.querySelectorAll("button")) node.disabled = value; };
    const call = async (path, body) => { checkCurrent(); const result = await request(path, body, false, current); checkCurrent(); return result; };
    const say = text => { if (current()) message.textContent = text; };
    async function run(fn) {
      if (!current() || busy) return;
      setBusy(true);
      try { await fn(); }
      catch (error) { if (current()) { say(error?.status === 401 ? "Sign in again to continue." : "The outcome could not be confirmed. Refresh status before retrying."); onError(error); } }
      finally { if (current()) setBusy(false); }
    }
    function field(form, name, label, options = {}) {
      const wrap = element("label", undefined, "field"), node = options.values ? element("select") : element("input");
      wrap.append(element("span", label, "field-label")); node.name = name;
      if (options.values) for (const [value, text] of options.values) { const option = element("option", text); option.value = value; node.append(option); }
      else { node.type = options.type || "text"; node.required = options.required !== false; if (options.value !== undefined) node.value = options.value; if (options.type === "password") node.autocomplete = "current-password"; }
      wrap.append(node); form.append(wrap); return node;
    }
    function showForm(title, configure, execute, withReason = true) {
      if (!current() || busy) return;
      clearCheckout(); const form = element("form", undefined, "form-grid"), inputs = configure(form), reason = withReason ? field(form, "reason", "Review reason") : null, password = field(form, "password", "Administrator password", { type: "password" });
      if (reason) { reason.minLength = 8; reason.maxLength = 500; } password.minLength = 8; password.maxLength = 256;
      const submit = element("button", "Confirm TEST request", "button"); submit.type = "submit"; form.append(submit, button("Cancel", () => formHost.replaceChildren()));
      form.addEventListener("submit", event => { event.preventDefault(); const values = Object.fromEntries(Object.entries(inputs).map(([key, node]) => [key, node.value]));
        const reasonValue = reason?.value || "", passwordValue = password.value; password.value = "";
        if (withReason && (reasonValue.trim().length < 8 || reasonValue.length > 500) || passwordValue.length < 8 || passwordValue.length > 256) { say("Enter the required review reason and administrator password."); return; }
        run(() => execute(values, reasonValue, passwordValue));
      }, false);
      formHost.replaceChildren(element("h3", title), form);
    }
    async function command(base, operation, payload, password, route, proofRoute = "/step-up", wrapOperation = true) {
      const signature = JSON.stringify([base, operation, payload]);
      if (!pending.has(signature)) pending.set(signature, "task8-ui-" + root.crypto.randomUUID());
      const proofInput = wrapOperation || base === "/provider-recovery" ? { operation, payload, password } : { payload, password };
      const proof = await call(base + proofRoute, proofInput);
      if (!proof || typeof proof.token !== "string" || !/^[a-f0-9]{64}$/.test(proof.token)) fault();
      const input = { ...(wrapOperation ? { operation } : {}), payload, idempotencyKey: pending.get(signature), stepupToken: proof.token };
      const result = await call(base + route, input); pending.delete(signature); return result;
    }
    function clearCheckout() { checkout = null; if (expiryTimer !== null) { cancelExpiry(expiryTimer); expiryTimer = null; } const active = widget; widget = null; try { active?.close?.(); } catch {} }
    async function defaultCheckout(options) {
      if (typeof root.Razorpay !== "function") {
        await new Promise((resolve, reject) => { const script = doc.createElement("script"); script.src = "https://checkout.razorpay.com/v1/checkout.js"; script.onload = resolve; script.onerror = () => { script.remove(); reject(new Error("Checkout unavailable")); }; doc.head.append(script); });
      }
      checkCurrent(); return new root.Razorpay(options);
    }
    function authorize(intent) {
      showForm("Authorize TEST recurring subscription", () => ({}), async (_values, _reason, password) => {
        const result = await call("/provider-review/mandate", { tenantId, intentId: intent.id, password });
        if (!result || result.tenantId !== tenantId || result.intentId !== intent.id || result.mode !== "test" || result.productionActivationApproved !== false
          || !/^rzp_test_[A-Za-z0-9]{1,80}$/.test(result.keyId) || !/^sub_[A-Za-z0-9]{1,80}$/.test(result.subscriptionId)
          || !Number.isFinite(Date.parse(result.expiresAt)) || Date.parse(result.expiresAt) <= clock() || Date.parse(result.expiresAt) > clock() + 61000
          || typeof result.checkoutRequired !== "boolean") fault();
        if (!result.checkoutRequired) { formHost.replaceChildren(); say("This subscription is already authorized. Refresh its provider and invoice status."); return; }
        clearCheckout(); checkout = Object.freeze({ ...result }); const snapshot = checkout;
        expiryTimer = scheduleExpiry(() => { if (checkout === snapshot) { clearCheckout(); say("Authorization link expired. Request a fresh one."); } }, Math.max(0, Date.parse(snapshot.expiresAt) - clock()));
        const handler = response => {
          if (!current() || checkout !== snapshot || clock() >= Date.parse(snapshot.expiresAt)) return;
          if (!response || response.razorpay_subscription_id !== snapshot.subscriptionId || !/^pay_[A-Za-z0-9]{1,80}$/.test(response.razorpay_payment_id)
            || !/^[a-f0-9]{64}$/.test(response.razorpay_signature)) { say("Authorization response needs review. Refresh status."); return; }
          const input = { tenantId, intentId: intent.id, paymentId: response.razorpay_payment_id, signature: response.razorpay_signature };
          clearCheckout(); run(async () => {
            const receipt = await call("/provider-review/mandate-result", input);
            if (receipt?.signatureVerified !== true || receipt.entitlementsChanged !== false || receipt.paymentCapturedVerified !== false) fault();
            formHost.replaceChildren(); say("Authorization signature verified. Invoice and access updates await provider reconciliation.");
          });
        };
        const instance = await (checkoutFactory || defaultCheckout)({ key: snapshot.keyId, subscription_id: snapshot.subscriptionId,
          name: "AtithiSarthi TEST", description: "Platform subscription authorization", handler,
          modal: { ondismiss() { if (current() && checkout === snapshot) say("Authorization closed. Refresh status before trying again."); } } });
        if (!current() || checkout !== snapshot || clock() >= Date.parse(snapshot.expiresAt)) { instance?.close?.(); return; }
        widget = instance; setBusy(false); widget.open(); say("Complete authorization in the TEST checkout. This page does not treat checkout success as a paid invoice.");
      }, false);
    }
    function draw(items) {
      rows.replaceChildren();
      for (const item of items) {
        if (!item || !validId(item.id)) fault();
        const card = element("section", undefined, "panel-body"), controls = element("div", undefined, "button-row");
        card.append(element("strong", item.name || item.reasonCode || item.operation || "Mandate receipt"), element("p", item.id, "muted"));
        if (item.state) card.append(element("p", "Status: " + item.state));
        if (kind === "mappings" && validId(contractId)) controls.append(button("Start TEST subscription", () => showForm("Prepare recurring TEST subscription", () => ({}), async (_v, reason, password) => {
          if (!validId(contractId) || !Number.isSafeInteger(item.totalCount)) fault();
          await command("/provider-test", "initiate", { tenantId, contractId, planMappingId: item.id, totalCount: item.totalCount, reason }, password, "/intents");
          formHost.replaceChildren(); say("Request saved. Refresh provider intents after the worker processes it.");
        })));
        if (kind === "intents" && item.operation === "initiate" && item.state === "bound") {
          controls.append(button("Authorize TEST mandate", () => authorize(item)), button("Approve renewal calendar", () => showForm("Approve recurring invoice calendar", () => ({}), async (_v, reason, password) => {
            await command("/provider-test", "schedule", { tenantId, intentId: item.id, policy: "CONTRACT_UTC_ORIGINAL_ANCHOR_V1", reason }, password, "/schedules", "/schedule-step-up", false);
            formHost.replaceChildren(); say("Calendar approval recorded. Captured evidence remains independently verified.");
          })), button("Cancel provider renewal", () => showForm("Cancel future provider renewal", () => ({}), async (_v, reason, password) => {
            await command("/provider-test", "cancel", { tenantId, intentId: item.id, reason }, password, "/intents");
            formHost.replaceChildren(); say("Cancellation request saved. Accepted invoices and paid access remain unchanged pending the reviewed lifecycle policy.");
          })));
        }
        if (kind === "intents" && item.state === "unknown") controls.append(button("Review uncertain request", () => showForm("Read existing provider subscription", form => ({ subscriptionId: field(form, "subscriptionId", "Existing TEST subscription ID") }), async (values, reason, password) => {
          await command("/provider-recovery", "unknown.resolve", { tenantId, intentId: item.id, providerSubscriptionId: values.subscriptionId, reason }, password, "/unknown-resolutions", "/step-up", false);
          formHost.replaceChildren(); say("Recovery review recorded. The original provider request was not repeated.");
        })));
        if (kind === "holds") controls.append(button("Review financial hold", () => showForm("Record hold disposition", form => ({ disposition: field(form, "disposition", "Review decision", { values: [["retain_hold", "Retain hold"], ["external_action_required", "External action required"], ["linked_invoice_recorded", "Link existing canonical invoice"]] }) }), async (values, reason, password) => {
          await command("/provider-recovery", "hold.disposition", { tenantId, holdId: item.id, disposition: values.disposition, reason }, password, "/hold-dispositions", "/step-up", false);
          formHost.replaceChildren(); say("Review recorded. No refund, hold release or access change was performed.");
        })));
        card.append(controls); rows.append(card);
      }
      if (!items.length) rows.append(element("p", "No records in this view.", "muted"));
    }
    async function refresh(next = false) {
      const query = new URLSearchParams({ tenantId, kind, limit: "25" }); if (next && cursor) query.set("afterId", cursor);
      const page = await call("/provider-review/page?" + query);
      if (!page || page.tenantId !== tenantId || page.kind !== kind || page.mode !== "test" || !Array.isArray(page.items) || page.items.length > 25 || page.nextCursor !== null && !validId(page.nextCursor)) fault();
      cursor = page.nextCursor; draw(page.items); say("Current TEST records loaded.");
    }
    const selector = element("select"); selector.setAttribute("aria-label", "Provider record type");
    for (const [value, text] of [["intents", "Provider requests"], ["mappings", "Approved plans"], ["holds", "Financial holds"], ["mandates", "Mandate receipts"]]) { const option = element("option", text); option.value = value; selector.append(option); }
    selector.addEventListener("change", () => { if (!current() || busy) return; kind = selector.value; cursor = null; formHost.replaceChildren(); clearCheckout(); run(() => refresh()); });
    actions.append(selector, button("Refresh records", () => run(() => refresh())), button("Next page", () => { if (cursor) run(() => refresh(true)); }));
    const bootstrap = button("Prepare TEST plan", () => showForm("Create or import platform TEST plan", form => ({
      operation: field(form, "operation", "Plan action", { values: [["plan.import", "Import existing TEST plan"], ["plan.create", "Create TEST plan"], ["plan.resolve", "Resolve uncertain plan creation"]] }),
      planVersionId: field(form, "planVersionId", "Approved SaaS plan", { values: planVersions.filter(p => validId(p.planVersionId)).map(p => [p.planVersionId, String(p.name || p.planVersionId)]) }),
      totalCount: field(form, "totalCount", "Billing cycles", { type: "number", value: "12" }), accountId: field(form, "accountId", "Pinned platform TEST account"),
      credentialVersion: field(form, "credentialVersion", "Configured TEST credential version"), accountProofRef: field(form, "accountProofRef", "Configured signed account proof reference"),
      providerPlanId: field(form, "providerPlanId", "Existing provider plan ID (import/resolve)", { required: false }), unknownRequestId: field(form, "unknownRequestId", "Original uncertain request (resolve)", { required: false })
    }), async (values, reason, password) => {
      const { operation, providerPlanId, unknownRequestId, ...rest } = values, payload = { ...rest, totalCount: Number(values.totalCount), tenantId, reason };
      if (operation !== "plan.create") payload.providerPlanId = providerPlanId; if (operation === "plan.resolve") payload.unknownRequestId = unknownRequestId;
      const result = await command("/provider-bootstrap", operation, payload, password, "/requests");
      if (!validId(result?.requestId)) fault(); formHost.replaceChildren(element("p", "Saved TEST plan request: " + result.requestId)); say("Plan request saved. Binding enablement remains a separate review.");
    }));
    actions.append(bootstrap); container.replaceChildren(message, actions, rows, formHost);
    return Object.freeze({ refresh: () => run(() => refresh()), dispose() { if (disposed) return; disposed = true; clearCheckout(); pending.clear(); for (const input of formHost.querySelectorAll('input[type="password"]')) input.value = ""; container.replaceChildren(); } });
  }
  root.ServeSaasProviderBilling = Object.freeze({ mount });
  if (typeof module === "object" && module.exports) module.exports = root.ServeSaasProviderBilling;
})(typeof window === "object" ? window : globalThis);
