"use strict";
(function startWorkspace() {
  if (window.workspaceRedirect) return;
  const C = window.ServeSaas;
  const API = String(window.APP_RUNTIME_CONFIG?.API_BASE_URL || "").replace(/\/+$/, "");
  const TOKEN_KEY = "hotel_platform_admin_token";
  const DOMAIN_OBSERVATION_ENABLED = window.APP_RUNTIME_CONFIG?.TASK8_DOMAIN_OBSERVATION_ENABLED === true;
  const PROVIDER_BILLING_ENABLED = window.APP_RUNTIME_CONFIG?.TASK8_PROVIDER_BILLING_ENABLED === true;
  const state = { view: "overview", tenants: [], plans: [], selected: null, step: "owner", loading: false, search: "", filter: "", pending: new Map(), refresh: null, navigationGeneration: 0, sessionGeneration: 0 };
  let activeDomainObservation = null;
  let activeProviderBilling = null;
  const content = document.getElementById("content"), notice = document.getElementById("notice"), dialog = document.getElementById("action-dialog");
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }
  function button(text, action, style = "secondary") {
    const node = el("button", text, `button ${style}`);
    node.type = "button"; node.addEventListener("click", action); return node;
  }
  const paths = {
    billing:"M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2V3zm4 4h6m-6 4h6m-6 4h3",
    revenue:"M3 3v18h18M7 16l4-5 3 2 6-8m-5 0h5v5",
    security:"M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5L12 2zm-4 9 3 3 5-5",
    overview:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    tenants:"M2 21h20M5 21V3h10v18m0-13h5v13M8 7h.6M12 7h.1M8 11h.6M12 11h.1M9 21v-5h2v5",
    onboarding:"M14 4h6v6m0-6-9 9M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4",
    permissions:"M8 4H6a2 2 0 0 0-2 2v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a2 2 0 0 0-2-2h-2M9 2h6v5H9zM8 12l1 1 2-2m3 1h2m-8 5h8",
    goLive:"M9 15l-2-2C9 7 14 2 21 3c1 7-4 12-10 14zM9 9H5l-3 5 5-1m8 2v4l-5 3 1-5m-5 0-3 4m13-11a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 1 0 0 3.2",
    website:"M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 9h18M7 6h.2m3 0h.2",
    plans:"M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2ZM3 10h18M7 16h3",
    subscriptions:"M3 11a9 9 0 1 1 2.6 7.4M3 5v6h6m3-4v5l3 2",
    domains:"M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM3 12h18m-9-9.5c-5 4-5 15 0 19 5-4 5-15 0-19Z",
    usage:"M3 21V11h4v10zm7 0V4h4v17zm7 0V8h4v13z",
    support:"M3 15v-4a9 9 0 0 1 18 0v6q0 4-6 4h-3M3 12h4v6H4l-1-1zm18 0h-4v6h3",
    audit:"M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h4",
    search:"M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5",
    refresh:"M20 4v6h-6m-10 10v-6h6M4.6 9a8 8 0 0 1 14.9-.6L20 10m-16 4 .5 1.6A8 8 0 0 0 19.4 15",
    bell:"M5 10a7 7 0 1 1 14 0q0 5 2 7H3q2-2 2-7m5 10q2 3 4 0M12 2v1",
    staff:"M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M17 5a3.5 3.5 0 0 1 0 7m1 2q4 1 4 6",
    menu:"M3 5h18M3 12h18M3 19h18", close:"M5 5l14 14M5 19 19 5",
    logout:"M10 4H5q-2 0-2 2v12q0 2 2 2h5m6-13 5 5-5 5m5-5H9",
    next:"m9 6 6 6-6 6", previous:"m15 6-6 6 6 6"
  };
  function vector(tag, attrs) {
    const node = document.createElementNS?.("http://www.w3.org/2000/svg", tag) || el("span");
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  function icon(name) {
    const svg = vector("svg", {viewBox:"0 0 24 24", class:"line-icon", "aria-hidden":"true"});
    svg.append(vector("path", {d:paths[name]}));
    return svg;
  }
  function message(text, error = false) { notice.textContent = text; notice.className = error ? "notice error" : "notice"; notice.hidden = false; }
  function badge(value) { return el("span", C.label(value || "Pending"), `badge ${value === "live" ? "green" : C.statusTone(value)}`); }
  function empty(title, description) { const box = el("div", null, "empty-state"); box.append(el("strong", title), el("span", description)); return box; }
  function panel(title, description, action) {
    const node = el("section", null, "panel"), header = el("div", null, "panel-head"), copy = el("div");
    copy.append(el("h2", title)); if (description) copy.append(el("p", description)); header.append(copy); if (action) header.append(action);
    node.append(header); const body = el("div", null, "panel-body"); node.append(body); return { node, body };
  }
  function errorBox(form, text) {
    let node = form.querySelector(".field-error"); if (!node) { node = el("p", null, "field-error"); node.setAttribute("role", "alert"); form.append(node); }
    node.textContent = text; node.tabIndex = -1; node.focus();
  }
  async function refreshToken() {
    if (state.refresh) return state.refresh;
    const generation = state.sessionGeneration;
    state.refresh = (async () => {
      const response = await (window.serveFetch || fetch)(`${API}/auth/refresh`, { method: "POST", credentials: "include", headers: { "X-Auth-Intent": "session-refresh" } });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.token !== "string" || generation !== state.sessionGeneration) return false;
      localStorage.setItem(TOKEN_KEY, data.token); return true;
    })().catch(() => false).finally(() => { state.refresh = null; });
    return state.refresh;
  }
  function disposeDomainObservation(closeDialog = false) {
    disposeProviderBilling(closeDialog);
    const active = activeDomainObservation;
    activeDomainObservation = null;
    if (!active) return;
    active.disposed = true;
    try { active.handle?.dispose(); } catch { /* The scope guard is already invalidated. */ }
    active.container.replaceChildren();
    if (closeDialog && dialog.open) dialog.close();
  }
  async function request(path, body, retry = true, isCurrent) {
    const assertCurrent = () => {
      if (isCurrent && isCurrent() !== true) throw Object.assign(new Error("Domain view changed"), {status:409,code:"TASK8_DOMAIN_VIEW_CHANGED"});
    };
    assertCurrent();
    let token = localStorage.getItem(TOKEN_KEY) || "";
    if (!token && retry) {
      if (!await refreshToken()) throw Object.assign(new Error("Sign in required"), { status:401 });
      assertCurrent();
      token = localStorage.getItem(TOKEN_KEY) || "";
      retry = false;
    }
    const response = await (window.serveFetch || fetch)(`${API}/admin/saas${path}`, {
      method: body ? "POST" : "GET", credentials: "include", cache: "no-store",
      headers: { "Accept": "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const data = await response.json().catch(() => ({}));
    assertCurrent();
    const expiredSession=response.status===401 && data.code!=="TASK8_REAUTHENTICATION_FAILED";
    if (expiredSession && retry) {
      const refreshed = (localStorage.getItem(TOKEN_KEY) || "") !== token || await refreshToken();
      assertCurrent();
      if (refreshed) return request(path, body, false, isCurrent);
    }
    if (expiredSession) {
      const hadObservation = activeDomainObservation !== null || activeProviderBilling !== null;
      disposeDomainObservation(true);
      if (hadObservation) message("Sign in again to continue.",true);
    }
    if (!response.ok || data.success === false) { const error = new Error("Workspace request failed"); error.status = response.status; error.code = data.code; throw error; }
    return C.unwrap(data);
  }
  function commandKey(operation, payload) {
    const signature = JSON.stringify([operation, payload]);
    if (!state.pending.has(signature)) state.pending.set(signature, crypto.randomUUID());
    return { signature, key: state.pending.get(signature) };
  }
  async function command(operation, payload = {}, stepupToken) {
    const pending = commandKey(operation, payload);
    const response = await request("/command", { operation, payload, idempotencyKey: pending.key, ...(stepupToken ? { stepupToken } : {}) });
    state.pending.delete(pending.signature); return response;
  }
  function openDialog(title, node) { disposeDomainObservation(); document.getElementById("dialog-title").textContent = title; document.getElementById("dialog-body").replaceChildren(node); if (!dialog.open) dialog.showModal(); }
  document.getElementById("dialog-close").addEventListener("click", () => { disposeDomainObservation(); dialog.close(); });
  dialog.addEventListener("cancel", () => disposeDomainObservation());
  dialog.addEventListener("close", () => { disposeDomainObservation(); for (const input of dialog.querySelectorAll('input[type="password"]')) input.value = ""; document.getElementById("dialog-body").replaceChildren(); });
  async function mutation(operation, payload, title) {
    if (!C.SENSITIVE.has(operation)) return command(operation, payload);
    return new Promise(resolve => {
      const form = el("form"), note = el("p", "This action changes saved platform configuration. Confirm the business and reason, then reauthenticate with your existing administrator password.", "section-copy");
      form.append(note, el("p", `${title} · ${payload.reason || payload.displayName || payload.code || state.selected?.tenant?.displayName || "Platform configuration"}`, "scope-strip"));
      const password = field(form, { name: "password", label: "Administrator password", type: "password", required: true, hint: "Used only for this action. Never saved by this workspace." }); password.autocomplete = "current-password";
      const actions = el("div", null, "button-row"), submit = el("button", "Confirm action", "button"); submit.type = "submit";
      actions.append(submit, button("Cancel", () => { dialog.close(); resolve(null); })); form.append(actions);
      form.addEventListener("submit", async event => {
        event.preventDefault(); if (!form.reportValidity()) return; submit.disabled = true;
        let secret = password.value, confirmed = false; password.value = "";
        try {
          const proof = await request("/step-up", { operation, payload, password: secret }); secret = "";
          confirmed = true;
          const result = await command(operation, payload, proof.token || proof.stepupToken); resolve(result); dialog.close();
        } catch (error) {
          secret = "";
          const reviewDenied = operation === "lifecycle.transition" && !payload.staffAccess && confirmed && error.status === 403;
          errorBox(form, reviewDenied
            ? "Password confirmed. The review action was declined. Cancel, refresh this business and check its review state, readiness and administrator access."
            : C.safeError(error));
          submit.disabled = false;
        }
      });
      openDialog(title, form);
      dialog.addEventListener("cancel", () => resolve(null), { once: true });
      dialog.addEventListener("close", () => resolve(null), { once: true });
    });
  }
  function field(container, spec, value) {
    const wrap = el("label", null, `field${spec.wide ? " wide" : ""}`), title = el("span", `${spec.label}${spec.required ? " *" : ""}`, "field-label");
    let input;
    if (spec.options) { input = el("select"); for (const item of spec.options) { const [key, text] = Array.isArray(item) ? item : [item, C.label(item)]; const option = el("option", text); option.value = key; input.append(option); } }
    else if (spec.type === "textarea") input = el("textarea");
    else { input = el("input"); input.type = spec.type || "text"; }
    input.name = spec.name; input.required = !!spec.required; input.id = `field-${crypto.randomUUID()}`;
    title.id = `${input.id}-label`; input.setAttribute("aria-labelledby", title.id); wrap.htmlFor = input.id;
    if (spec.unit) {
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.value = C.decimalText(value ?? spec.default);
      input.placeholder = "0.00";
    } else if (spec.type === "checkbox") input.checked = value === true || spec.default === true;
    else input.value = value ?? spec.default ?? "";
    if (spec.type === "number") { input.min = String(spec.min ?? 0); input.max = String(spec.max ?? 100000000); input.step = "1"; }
    if (spec.type !== "checkbox" && spec.type !== "number") input.maxLength = spec.maxLength || 500;
    if (spec.placeholder) input.placeholder = spec.placeholder;
    wrap.append(title, input);
    if (spec.hint) { const hint = el("span", spec.hint, "field-hint"); hint.id = `${input.id}-hint`; input.setAttribute("aria-describedby", hint.id); wrap.append(hint); }
    container.append(wrap); return input;
  }
  function formValues(form, fields) {
    const result = {};
    for (const spec of fields) {
      const input = form.elements.namedItem(spec.name);
      if (spec.unit) result[spec.storeAs] = C.hundredths(input.value, spec);
      else if (spec.type === "checkbox") result[spec.name] = input.checked;
      else if (spec.type === "number") result[spec.name] = C.integer(input.value, spec.label, spec.min ?? 0, spec.max ?? 100000000);
      else { const value = String(input.value).trim(); if (value || spec.required) result[spec.name] = value; }
    }
    return result;
  }
  function actionForm(title, fields, onSubmit, options = {}) {
    const form = el("form"), grid = el("div", null, "form-grid");
    for (const spec of fields) field(grid, spec, options.values?.[spec.storeAs ?? spec.name]); form.append(grid);
    if (options.note) form.append(el("p", options.note, "gate-note"));
    const actions = el("div", null, "button-row"), submit = el("button", options.submit || "Save configuration", "button"); submit.type = "submit"; actions.append(submit); form.append(actions);
    form.addEventListener("submit", async event => {
      event.preventDefault(); if (!form.reportValidity()) return; submit.disabled = true;
      try { await onSubmit(formValues(form, fields), form); } catch (error) { errorBox(form, error.status ? C.safeError(error) : error.message); } finally { if (submit.isConnected) submit.disabled = false; }
    });
    if (options.dialog !== false) openDialog(title, form);
    return form;
  }
  function tenantFields() { return [{ name: "tenantId", label: "Business", required: true, options: [["", "Choose a business"], ...state.tenants.map(tenant => [tenant.tenantId, `${tenant.displayName} · ${tenant.tenantKey}`])] }]; }
  function propertyFields() { return [{ name: "propertyId", label: "Property", required: true, options: [["", "Choose a property"], ...state.tenants.filter(item => item.propertyId).map(item => [String(item.propertyId), `${item.propertyName || item.displayName} · ${item.propertySlug}`])] }]; }
  const reason = { name: "reason", label: "Reason", required: true, type: "textarea", maxLength: 500, wide: true };
  function table(columns, rows, cells) {
    if (!rows.length) return empty("Nothing here yet", "Saved records will appear here when this area is configured.");
    const wrap = el("div", null, "table-wrap"), node = el("table"), header = el("tr");
    for (const title of columns) { const th = el("th", title); th.scope = "col"; header.append(th); }
    const head = el("thead"); head.append(header); const body = el("tbody");
    for (const row of rows) {
      const tr = el("tr");
      cells(row).forEach((cell, index) => {
        const td = el("td");
        td.dataset.label = columns[index];
        td.append(cell instanceof Node ? cell : document.createTextNode(String(cell ?? "—")));
        tr.append(td);
      });
      body.append(tr);
    }
    node.append(head, body); wrap.append(node); return wrap;
  }
  function nameCell(name, detail) { const node = el("div"); node.append(el("strong", name || "Untitled")); if (detail) node.append(el("small", detail)); return node; }
  function setHeading(title, description) { document.getElementById("page-title").textContent = title; document.getElementById("page-description").textContent = description; document.getElementById("page-eyebrow").textContent = (C.NAV.find(([id]) => id === state.view)?.[1] || C.label(state.view)).toUpperCase(); }
  function selectTenant(tenantId, view = "onboarding") { state.selected = null; state.view = view; state.selectedId = tenantId; state.step = "owner"; return navigate(view); }
  async function loadTenants() { state.tenants = C.rows(await command("tenants.list"), "tenants"); }
  async function loadPlans() { state.plans = C.rows(await command("plans.list"), "plans"); }
  // Use the last visible ID only as a hint. Every tab rechecks all grants
  // and reloads the current list. Never apply detail for a different scope.
  async function loadScope({plans = false, extra = null} = {}) {
    const generation = state.navigationGeneration;
    if (state.scopedTabs) {
      const scope = state.selectedId ? {tenantId:state.selectedId} : {};
      const {listing, detail, prices, additional} = await request("/scope", {view:["goLive","website","permissions"].includes(state.view) ? "onboarding" : state.view==="billing"?"subscriptions":state.view, ...scope});
      const tenants = C.rows(listing, "tenants");
      const tenantId = state.selectedId || tenants[0]?.tenantId;
      if (generation !== state.navigationGeneration || (detail?.tenant?.tenantId || null) !== (tenantId || null)) {
        throw new Error("Business scope changed");
      }
      state.tenants = tenants;
      if (plans) state.plans = C.rows(prices, "plans");
      state.selectedId = tenantId;
      state.selected = detail;
      return additional;
    }
    const hint = state.selectedId || state.tenants[0]?.tenantId;
    const read = tenantId => command("tenants.get", {tenantId});
    const [list, prices, detail] = await Promise.all([
      command("tenants.list"),
      plans ? command("plans.list") : null,
      hint ? read(hint).then(value => ({value}), error => ({error})) : null
    ]);
    const tenants = C.rows(list, "tenants");
    const tenantId = state.selectedId || tenants[0]?.tenantId;
    if (hint && hint === tenantId && detail.error) throw detail.error;
    const selected = !tenantId ? null : hint === tenantId ? detail.value : await read(tenantId);
    if (generation !== state.navigationGeneration) throw Object.assign(new Error("View changed"), {status:409});
    if (selected && selected.tenant?.tenantId !== tenantId) throw new Error("Business scope changed");
    state.tenants = tenants;
    if (plans) state.plans = C.rows(prices, "plans");
    state.selectedId = tenantId;
    state.selected = selected;
    return extra && tenantId && selected?.tenant?.managed !== false ? command(extra,{tenantId}) : null;
  }
  async function loadSelected() {
    if (!state.selectedId && state.tenants.length) state.selectedId = state.tenants[0].tenantId;
    const tenantId = state.selectedId;
    if (tenantId) {
      const selected = await command("tenants.get", { tenantId });
      if (tenantId === state.selectedId) state.selected = selected;
    }
  }
  function scopeSelector(onChange) {
    const box = el("div", null, "filters"); const select = field(box, { name: "scope", label: "Current business", options: [["", "Choose a business"], ...state.tenants.map(item => [item.tenantId, item.displayName])] }, state.selectedId || "");
    select.addEventListener("change", () => { state.selectedId = select.value; state.selected = null; onChange(); }); return box;
  }
  function preservedBusiness() {
    const {tenant,enrollment:check,properties=[]}=state.selected;
    const property=properties.find(p=>p.propertyId===check?.propertyId && p.slug===check?.slug);
    const section=panel(tenant.displayName,"Existing business · "+(property?.slug||tenant.tenantKey),badge("Legacy"));
    const eligible=!!property && check?.eligible===true && check.singleOwner===true && !!check.review;
    section.body.append(activationControl(tenant,false,null,
      "Commercial access is OFF. Your existing website, orders and staff logins keep working."));
    for(const item of properties) section.body.append(el("p",item.name+" · "+item.slug,"scope-strip"));
    const steps=el("div",null,"button-row");
    if(eligible) {
      section.body.append(el("p","Current website · "+check.hostname,"section-copy"),
        el("p","Enrollment adds subscription and release controls to this hotel. It keeps the same owner, records, permissions, staff sessions and website. No plan is assigned and no payment is taken.","gate-note"));
      steps.append(button("Review enrollment",()=>actionForm("Enroll existing business",[
        {name:"businessType",label:"Business type",required:true,options:[["","Choose a business type"],"hotel","restaurant",["hotel_restaurant","Hotel & restaurant"]]},
        {name:"slug",label:"Type "+property.slug+" to confirm",required:true},
        {name:"ownerConfirmed",type:"checkbox",label:"I verified the current owner's identity and authorization for this property.",required:true,wide:true},
        {name:"preserveAccess",type:"checkbox",label:"Keep current access and leave commercial activation OFF.",required:true,wide:true},
        {...reason,wide:true,hint:"At least 8 characters. Do not include credentials."}
      ],async values=>{
        if(values.slug!==property.slug || !values.ownerConfirmed || !values.preserveAccess || values.reason.length<8)
          throw Error("Check the exact property slug, both confirmations and the enrollment reason.");
        const {reason:why,...details}=values;
        const result=await mutation("lifecycle.transition",{tenantId:tenant.tenantId,reason:why,
          enrollment:{...details,propertyId:property.propertyId,review:check.review}},
          "Enroll "+tenant.displayName+" · "+property.slug+" · "+C.label(details.businessType)+" · Commercial OFF");
        if(result){
          await selectTenant(tenant.tenantId,"goLive");
          message("Enrolled "+tenant.displayName+". Commercial activation is OFF. Existing access is unchanged.");
        }
      },{note:property.name+" · "+check.hostname+" · This adds management to the original hotel. The existing owner remains in place.",submit:"Continue to confirmation"}),""));
    } else {
      section.body.append(el("p","Enrollment requires one active property, one active owner, a saved profile and the existing hostname. Refresh to review the current records.","gate-note"));
    }
    section.body.append(steps);
    content.replaceChildren(scopeSelector(()=>navigate(state.view)),section.node);
  }
  function enrolledBusiness(tenant) {
    const section=panel(tenant.displayName,tenant.propertySlug+" · Managed enrollment",pdfButton(tenant));
    section.body.append(el("p","Existing staff permissions and operating settings are preserved. Use Business Go Live to manage commercial access for this website.","gate-note"),
      button("Business Go Live",()=>navigate("goLive"),""),button("Website & promotions",()=>navigate("website")),button("Business permissions",()=>navigate("permissions")));
    content.replaceChildren(scopeSelector(()=>navigate(state.view)),section.node);
  }
  function needsAttention(item) { return ["blocked", "suspended"].includes(item.state); }
  function overviewMetrics(tenants) {
    const cards = el("div", null, "cards");
    const onboarding = tenants.filter(item => ["draft", "configuring"].includes(item.state)).length;
    const attention = tenants.filter(needsAttention).length;
    const review = tenants.filter(item => item.state === "ready_for_review").length;
    const live = tenants.filter(item => item.commercialActivation && item.isPubliclyActive).length;
    // Plot actual last-update times, never estimated growth or revenue.
    const day = 86400000, now = Date.now();
    const updates = Array(7).fill(0);
    for (const tenant of tenants) {
      const age = Math.floor((now - Date.parse(tenant.updatedAt)) / day);
      if (age >= 0 && age < 7) updates[6-age]++;
    }
    const count = updates.reduce((sum, n) => sum+n, 0);
    const values = [
      ["Businesses", tenants.length, count ? count+" updated in 7 days" : "All business records"],
      ["In onboarding", onboarding, onboarding ? "Drafts can be resumed" : "No unfinished drafts"],
      ["Ready for review", review, review ? "Awaiting approval" : "No reviews pending"],
      ["Needs attention", attention, attention ? "Blocked or suspended" : "No businesses flagged"]
    ];
    values.forEach(([title, value, note], index) => {
      const metric = el("article", null, "metric");
      const heading = el("div", null, "metric-heading"), line = el("div", null, "metric-line");
      heading.append(el("p", title, "metric-label"));
      line.append(el("div", value, "metric-value"));
      if (index === 0) {
        if (live) heading.append(el("span", live+" live", "live-count"));
        if (count) {
          let total = 0;
          const points = updates.map((n, i) => (i+1)*14 + "," + (34 - 30 * (total += n) / count)).join(" ");
          const chart = vector("svg", {viewBox:"0 0 100 38",class:"trend",role:"img",
            "aria-label":"Businesses by last update, cumulative over 7 days. Daily counts "+updates.join(", ")});
          const fill = vector("linearGradient", {id:"activity-fill",x1:"0",x2:"0",y1:"0",y2:"1"});
          fill.append(vector("stop",{offset:0,"stop-color":"#139769","stop-opacity":".23"}),
            vector("stop",{offset:1,"stop-color":"#139769","stop-opacity":0}));
          chart.append(fill, vector("polygon",{points:"0,34 "+points+" 98,38 0,38",fill:"url(#activity-fill)"}),
            vector("polyline",{points:"0,34 "+points,fill:"none",stroke:"currentColor","stroke-width":"2.5","stroke-linejoin":"round"}));
          line.append(chart);
        }
      }
      if (index === 2) line.append(icon("permissions"));
      if (index === 3 && attention) line.append(el("span",attention+" pending","badge amber"));
      metric.append(heading, line);
      if (index === 1) {
        const progress = el("progress");
        progress.max = tenants.length || 1;
        progress.value = value;
        progress.setAttribute("aria-label","Businesses currently in onboarding");
        metric.append(progress);
      }
      metric.append(el("p", note, "metric-note"));
      cards.append(metric);
    });
    return cards;
  }
  function businessDirectory() {
    const controls = el("div",null,"directory-controls");
    const box = el("label",null,"search-box"), search = el("input");
    search.type = "search";
    search.placeholder = "Filter businesses…";
    search.setAttribute("aria-label","Filter businesses");
    box.append(icon("search"),search);
    controls.append(box,button("+ Add business", createTenant, ""));
    const section = panel("Your businesses","Manage setup, access and subscriptions.", controls);
    section.node.className += " directory";
    const results = el("div"), footer = el("div",null,"directory-footer");
    const count = el("span"), paging = el("div",null,"paging"), current = el("span");
    count.setAttribute("role","status");
    let page = 0;
    const size = 8;
    function pager(iconName, label, delta) {
      const control = button("", () => {
        page += delta;
        render();
        section.node.scrollIntoView?.({block:"start"});
        search.focus();
      }, "secondary small");
      control.setAttribute("aria-label",label);
      control.append(icon(iconName));
      return control;
    }
    const back = pager("previous","Previous page",-1), next = pager("next","Next page",1);
    paging.append(current, back, next);
    footer.append(count, paging);
    section.body.replaceWith(results, footer);
    function render() {
      const query = String(search.value || "").trim();
      const rows = state.tenants.filter(item => C.matches(item, query, ""));
      const start = page*size, end = Math.min(start+size, rows.length);
      results.replaceChildren(query && !rows.length
        ? empty("No matching businesses","Try a different business name or property slug.")
        : tenantTable(rows.slice(start,end)));
      count.textContent = rows.length ? "Showing "+(start+1)+"–"+end+" of "+rows.length+(rows.length===1?" business":" businesses") : "0 businesses";
      paging.hidden = rows.length <= size;
      current.textContent = "Page "+(page+1)+" of "+Math.max(1,Math.ceil(rows.length/size));
      back.disabled = page === 0;
      next.disabled = end >= rows.length;
    }
    search.addEventListener("input",()=>{page=0;render();});
    render();
    return section;
  }
  function clientPortfolio(){
    const toggle=button("View all clients",open);
    const section=panel("Renewals & handover","Monthly receipts, access dates and setup checks across managed properties.",toggle);
    section.node.className+=" client-portfolio";
    const list=section.body, generation=state.navigationGeneration;
    list.hidden=true;
    toggle.setAttribute("aria-expanded","false");
    async function open(){
      if(!list.hidden){
        list.hidden=true;list.replaceChildren();toggle.textContent="View all clients";
        toggle.setAttribute("aria-expanded","false");return;
      }
      list.hidden=false;toggle.disabled=true;toggle.textContent="Hide";
      toggle.setAttribute("aria-expanded","true");
      list.textContent="Checking subscriptions and database…";
      const current=()=>generation===state.navigationGeneration&&list.isConnected;
      try{
        const data=await request("/portfolio",undefined,true,current);
        if(!current())return;
        const stamp=Date.parse(data.asOf);
        const fmt=new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",year:"numeric"});
        const clients=data.clients.map(row=>{
          const days=row.end?Math.ceil((Date.parse(row.end)-stamp)/86400000):null;
          const due=["paid_active","trialing","complimentary"].includes(row.status)&&days!==null&&days>=0&&days<=7;
          const progress=C.progressFor(row.model,row.steps.map(step=>({step})),{ownerAssigned:row.ownerReady,configurationReady:row.privateClient},row.state);
          const next=C.stepsFor(row.model).find(s=>!progress.completedIds.includes(s.id));
          const setup=row.legacy?"Legacy enrollment":row.state==="suspended"?"Suspended":row.privateClient?"Private client":
            row.state==="approved_for_test"?(row.ownerReady?"Review private client":"Set owner PIN"):
            progress.done+"/"+progress.total+" · "+(next?.name||"Review");
          return {...row,days,due,setup};
        });
        const stats=el("div",null,"portfolio-stats");
        const stat=(label,value)=>{const item=el("div");item.append(el("span",label),el("strong",value));stats.append(item);};
        stat("Receipts this month",C.currency(clients.reduce((n,x)=>n+x.received,0)));
        stat("Ends within 7 days",clients.filter(x=>x.due).length);
        stat("Payment pending",clients.filter(x=>x.status==="pending_payment").length);
        stat("Grace / expired",clients.filter(x=>["grace","expired"].includes(x.status)).length);
        const search=el("input"); search.type="search";search.placeholder="Filter businesses";search.setAttribute("aria-label",search.placeholder);
        const filter=el("select");filter.setAttribute("aria-label","Subscription filter");
        for(const [k,label] of [["all","All clients"],["soon","Due within 7 days"],["pending_payment","Payment pending"],
          ["expired","Expired"],["grace","In grace"],["paid_active","Paid"],["trialing","Trials"],["unassigned","Unassigned"],
          ["setup","Setup incomplete"],["received","Receipts this month"]])filter.add(new Option(label,k));
        const controls=el("div",null,"controls"),result=el("div");
        controls.append(search,filter);
        function render(){
          const query=search.value.trim().toLowerCase();
          const matches=clients.filter(x=>(x.name+" "+x.slug).toLowerCase().includes(query)&&
            (filter.value==="all"||x.status===filter.value||filter.value==="soon"&&x.due||
             filter.value==="received"&&x.receipts>0||filter.value==="setup"&&!x.legacy&&!x.privateClient));
          result.replaceChildren(table(["Business","Setup","Subscription","Term end (IST)","Received","Review"],matches,row=>{
            const actions=el("div",null,"portfolio-actions");
            actions.append(button("Billing",()=>visit("subscriptions",row.tenantId),"secondary small"),
              button("Setup",()=>visit("onboarding",row.tenantId),"secondary small"));
            const end=row.end?fmt.format(new Date(row.end)):"—";
            const term=row.due?end+" · "+row.days+"d":row.status==="grace"&&row.grace?"Grace to "+fmt.format(new Date(row.grace)):end;
            const access=row.published?" · Commercial ON":row.reviewed?" · Reviewed":"";
            return [nameCell(row.name,row.slug),row.setup+access,badge(row.status),el("span",term,row.due?"warning":""),C.currency(row.received),actions];
          }));
        }
        search.oninput=render;filter.onchange=render;
        const mb=Math.round(data.dbBytes/10000)/100,rss=Math.ceil(data.memoryBytes/1048576);
        const health=el("p","API and database reachable · Query "+data.queryMs+" ms · Database "+mb+" MB · API memory "+rss+" MiB · "+new Date(data.asOf).toLocaleString(),"section-copy");
        list.replaceChildren(stats,el("p","Gross INR subscription receipts recorded this month (IST), including tax. Excludes guest bills and simulations. Open Billing for invoice history.","section-copy"),health);
        if(mb>=400||rss>=400)list.append(el("p","Review capacity before adding clients. "+(mb>=400?"Database has reached 400 MB. ":"")+(rss>=400?"API memory has reached 400 MiB. ":"")+"Check your current plan and remaining usage.","warning"));
        list.append(el("p","Early warnings at 400 MB database size or 400 MiB process memory. Check file storage, egress and remaining credits in the provider dashboards.","section-copy"),controls,result);
        render();
      }catch(e){if(current())list.textContent=e.status===403?"Platform-wide reporting access is required.":"Summary unavailable. Close and retry.";}
      finally{toggle.disabled=false;}
    }
    return section.node;
  }
  async function overview() {
    setHeading("A clear view of every business.", "Onboarding, commercial access and readiness, brought together.");
    const data = await request("/overview");
    state.scopedTabs = data.scopedTabs === true;
    if (Array.isArray(data.tenants)) state.tenants = data.tenants;
    else await loadTenants();
    const cards = overviewMetrics(state.tenants), businesses = businessDirectory();
    const split = el("div", null, "grid-two"), safety = panel("Activation stays controlled", "Review configuration before private testing."), getting = panel("A considered path to launch", "One saved step at a time.");
    safety.body.append(el("p", "Manage public access for each business under Business Go Live. Payment collection, DNS and notifications are separate.", "gate-note"));
    getting.body.append(el("p", "Create a business draft, assign its existing owner identity, select reviewed commercial terms and work through the relevant configuration steps.", "section-copy"), button("Continue onboarding →", () => navigate("onboarding")));
    split.append(safety.node, getting.node); content.replaceChildren(cards, businesses.node, clientPortfolio(), split);
  }
  function loginAnchor(url, name) {
    const link = el("a", "Staff Login", "button secondary small staff-link");
    link.append(icon("staff"));
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", "Staff Login for " + name);
    return link;
  }
  async function copyStaffLink(url, name, trigger) {
    try {
      await window.navigator.clipboard.writeText(url);
    } catch {
      if (trigger.isConnected === false) return;
      const field = el("label", null, "field");
      const input = el("input");
      input.readOnly = true;
      input.value = url;
      field.append(el("span", "Select and copy the staff login link for " + name), input);
      openDialog("Copy Link", field);
      input.focus();
      input.select();
      return;
    }
    trigger.textContent = "Copied!";
    trigger.dataset.copied = "true";
    trigger.setAttribute("aria-label", "Link copied for " + name);
    window.clearTimeout(trigger.copyTimer);
    trigger.copyTimer = window.setTimeout(() => {
      trigger.textContent = "Copy Link";
      trigger.dataset.copied = "false";
      trigger.setAttribute("aria-label", "Copy Link for " + name);
    }, 2200);
  }
  function staffActions(item) {
    const actions = el("div", null, "business-actions");
    const name = item.displayName || item.propertySlug || item.tenantKey;
    let url = C.staffLoginUrl(item.propertySlug);
    const copy = button("Copy Link", () => url ? copyStaffLink(url, name, copy) : resolveProperty(true), "secondary small copy-link");
    copy.setAttribute("aria-label", "Copy Link for " + name);
    copy.setAttribute("aria-live", "polite");
    const login = url ? loginAnchor(url, name) : button("Staff Login", () => resolveProperty(false), "secondary small staff-link");
    login.setAttribute("aria-label", "Staff Login for " + name);
    if (!url) login.append(icon("staff"));
    copy.title = "Copy staff login link";
    const access = el("div", null, "staff-access"), links = el("div",null,"business-links");
    access.append(login,copy);
    if (item.managed !== false && !item.legacyEnrolled) links.append(button("Permissions",()=>selectTenant(item.tenantId,"permissions"),"text-action"));
    links.append(button("Open →", () => selectTenant(item.tenantId), "text-action"));
    actions.append(access, links);

    // Unmanaged rows lack a property slug. Resolve only the clicked business,
    // using the existing authorized detail read. A tenant key is not a login slug.
    async function resolveProperty(copyOnly) {
      const session = state.sessionGeneration, navigation = state.navigationGeneration;
      const current = () => session === state.sessionGeneration && navigation === state.navigationGeneration && actions.isConnected !== false;
      const tab = copyOnly ? null : window.open("about:blank", "_blank");
      if (tab) tab.opener = null;
      login.disabled = copy.disabled = true;
      try {
        const detail = await command("tenants.get", { tenantId: item.tenantId });
        if (!current()) { tab?.close(); return; }
        if (!item.tenantId || detail.tenant?.tenantId !== item.tenantId) throw new Error("Business changed");
        const properties = C.rows(detail, "properties");
        if (properties.length === 1) url = C.staffLoginUrl(properties[0].slug);
        if (url) {
          login.replaceWith(loginAnchor(url, name));
          if (copyOnly) return copyStaffLink(url, name, copy);
          if (tab && !tab.closed) { tab.location.replace(url); return; }
        }
        tab?.close();
        const choices = el("div", null, "staff-choices");
        for (const property of properties) {
          const target = C.staffLoginUrl(property.slug);
          if (!target) continue;
          const row = el("div", null, "business-actions");
          const share = button("Copy Link", () => copyStaffLink(target, property.slug, share), "secondary small copy-link");
          row.append(el("strong", property.slug), loginAnchor(target, property.slug), share);
          choices.append(row);
        }
        if (!choices.children.length) choices.append(el("p", "No property login is configured for this business."));
        openDialog("Staff Login · " + name, choices);
      } catch {
        tab?.close();
        if (current()) openDialog("Staff Login", el("p", "Could not load the property for this business. Refresh the workspace and try again."));
      } finally {
        login.disabled = copy.disabled = false;
      }
    }
    return actions;
  }
  function businessIdentity(item) {
    const cell = el("div",null,"business-identity");
    const art = vector("svg",{viewBox:"0 0 48 48",class:"property-art","aria-hidden":"true"});
    art.append(vector("use",{href:item.businessType==="restaurant"?"#restaurant-art":"#hotel-art"}));
    const name = nameCell(item.displayName || item.propertyName, item.propertySlug || item.tenantKey);
    const activation = item.managed===false ? "Review enrollment" : item.commercialActivation ? (item.isPubliclyActive?"Commercial · ON":"Commercial · Paused") : "Commercial · OFF";
    const mode = item.managed===false ? "review" : item.commercialActivation ? (item.isPubliclyActive?"live":"paused") : "off";
    const control = button(activation,()=>selectTenant(item.tenantId,"goLive"),"commercial-link "+mode);
    control.title = "Review commercial access for " + (item.displayName || item.tenantKey);
    name.append(control);
    cell.append(art, name);
    return cell;
  }
  function directoryBadge(value) {
    const node = badge(value);
    if (["live","active","paid_active","complimentary","approved_for_test"].includes(value)) node.className = "badge green";
    if (["unassigned","archived"].includes(value)) node.className = "badge neutral";
    if (["draft","trialing","private_client"].includes(value)) node.className = "badge blue";
    return node;
  }
  function tenantTable(rows) {
    const list = table(["Business", "Model", "Onboarding", "Subscription", "Actions"], rows, item => [
      businessIdentity(item), item.businessType === "hotel_restaurant" ? "Hotel & restaurant" : C.label(item.businessType),
      directoryBadge(item.isPubliclyActive && item.managed ? "live" : item.privateClient && item.state==="approved_for_test" ? "private_client" : item.state), directoryBadge(item.subscriptionStatus || "unassigned"), staffActions(item)
    ]);
    if (rows.length) list.className += " business-table";
    return list;
  }
  function createTenant() {
    const fields = [{ name: "tenantKey", label: "Business key", required: true, placeholder: "river-house", hint: "A stable internal identifier; lowercase letters, numbers and hyphens." }, { name: "displayName", label: "Business name", required: true }, { name: "businessType", label: "Business model", options: [["hotel", "Hotel only"], ["restaurant", "Restaurant only"], ["hotel_restaurant", "Hotel with restaurant"]], required: true }, { name: "slug", label: "Property URL slug", required: true, placeholder: "river-house", hint: "Must be unique. Preserve existing slugs." }, { name: "name", label: "Property name", required: true, wide: true }];
    actionForm("Create a business draft", fields, async values => {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.slug) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values.tenantKey)) throw new Error("Use lowercase letters, numbers and single hyphens for the key and URL slug.");
      const result = await command("tenants.create", { tenantKey: values.tenantKey, displayName: values.displayName, businessType: values.businessType, property: { slug: values.slug, name: values.name } });
      dialog.close(); message("Business draft saved. Public access remains off."); await selectTenant(result.tenantId);
    }, { submit: "Create draft", note: "This creates an inactive property draft. It does not send an invitation, enable payment or activate public access." });
  }
  async function tenants() {
    setHeading("Every business, thoughtfully managed.", "Search saved tenants, review progress and resume configuration."); await loadTenants();
    const section = panel("Businesses", `${state.tenants.length} saved business records`, button("+ Add business", createTenant, ""));
    const filters = el("div", null, "filters"), search = el("input", null, "search"); search.type = "search"; search.placeholder = "Search business, property or slug"; search.setAttribute("aria-label", "Search businesses"); search.value = state.search;
    const status = el("select"); status.setAttribute("aria-label", "Filter onboarding state"); for (const item of ["", "draft", "configuring", "ready_for_review", "approved_for_test", "blocked", "suspended", "archived"]) { const option = el("option", item ? C.label(item) : "All states"); option.value = item; status.append(option); } status.value = state.filter;
    const result = el("div"); function render() { result.replaceChildren(tenantTable(state.tenants.filter(item => C.matches(item, state.search, state.filter)))); }
    search.addEventListener("input", () => { state.search = search.value; render(); }); status.addEventListener("change", () => { state.filter = status.value; render(); }); filters.append(search, status); section.body.replaceWith(filters, result); render(); content.replaceChildren(section.node);
  }
  function readinessView(value) {
    const data = value || {}, node = el("div");
    node.append(el("p", data.configurationReady === true ? "Configuration ready for review." : data.subscriptionEligible === false ? "Assign or renew an eligible subscription before approval." : "Configuration review is incomplete.", "gate-note"));
    const list = el("ul", null, "readiness-list"), checks = Array.isArray(data.checks) ? data.checks : [];
    for (const check of checks) { const item = el("li"), copy = el("div"); item.append(el("span", check.ready === true || check.pass === true ? "✓" : "○", "check-icon")); copy.append(el("strong", C.label(check.label || check.name || check.code || check.key))); if (check.message || check.detail) copy.append(el("small", check.message || check.detail)); item.append(copy); list.append(item); }
    if (!checks.length && Array.isArray(data.missingSteps)) {
      const required = C.stepsFor(state.selected?.tenant?.businessType).filter(item => !["owner", "readiness", "activation"].includes(item.id));
      for (const step of required) { const item = el("li"); item.append(el("span", data.missingSteps.includes(step.id) ? "○" : "✓", "check-icon"), el("span", `${step.name}: ${data.missingSteps.includes(step.id) ? "not saved" : "saved"}`)); list.append(item); }
      const owner = el("li"); owner.append(el("span", data.ownerAssigned ? "✓" : "○", "check-icon"), el("span", `Property owner: ${data.ownerAssigned ? "assigned" : "required"}`)); list.append(owner);
      const resources = el("li"); resources.append(el("span", data.configurationReady ? "✓" : "○", "check-icon"), el("span", "Actual room/menu resources and subscription are checked by the server.")); list.append(resources);
    }
    if (!list.children.length) node.append(empty("Readiness evidence is unavailable", "Run the server checks after saving the required configuration.")); else node.append(list);
    if (Array.isArray(data.platformGates)) { const gates = el("ul", null, "readiness-list"); for (const gate of data.platformGates) { const item = el("li"); item.append(el("span", "○", "check-icon"), el("span", C.label(gate))); gates.append(item); } node.append(el("h3", "Independent production gates"), gates); }
    node.append(el("p", "Review this property's public access under Business Go Live.", "section-copy")); return node;
  }
  function stepFields(id) {
    const checkbox = (name, title) => ({ name, label: title, type: "checkbox", required: true });
    const paymentModes = [["offline", "Approved offline payment"], ["cod", "Cash on delivery"], ["byog_test", "Property-specific online payment · TEST only"]];
    const map = {
      business: [{ name: "legalName", label: "Legal business name", required: true, maxLength: 150 }, { name: "businessType", label: "Business model", default: state.selected?.tenant?.businessType, options: [[state.selected?.tenant?.businessType, C.label(state.selected?.tenant?.businessType)]], required: true }],
      plan: [{ name: "planVersionId", label: "Reviewed plan version", options: [["", "Choose a plan"], ...state.plans.filter(item => !item.retiredAt).map(item => [item.planVersionId, `${item.name || item.code} · ${C.currency(item.amountMinor, item.currency)}`])], required: true }, { name: "mode", label: "Access mode", options: ["trial", "paid", "complimentary"] }],
      property: [{ name: "name", label: "Property name", required: true, maxLength: 150 }, { name: "address", label: "Property address", required: true, maxLength: 300, type: "textarea" }, { name: "city", label: "City", required: true, maxLength: 100 }, { name: "country", label: "Country", default: "IN", options: [["IN", "India"]], required: true }],
      outlets: [{ name: "name", label: "Property restaurant name", required: true, maxLength: 120 }, checkbox("enabled", "Food operations configuration reviewed")],
      rooms: [{ name: "roomCount", label: "Configured room count", type: "number", min: 1, max: 99999, required: true }, { name: "capacity", label: "Configured guest capacity", type: "number", min: 1, max: 99999, required: true }],
      menu: [{ name: "itemCount", label: "Configured menu item count", type: "number", min: 1, max: 99999, required: true }, checkbox("reviewed", "Existing menu and restaurant settings reviewed")],
      tax: [checkbox("reviewed", "Property tax and billing configuration reviewed"), { name: "paymentMode", label: "Reviewed payment mode", options: paymentModes }],
      staff: [checkbox("rolesReviewed", "Existing staff roles and permissions reviewed")],
      payments: [{ name: "mode", label: "Guest payment mode", options: paymentModes }, checkbox("reviewed", "Payment policy and property ownership reviewed")],
      notifications: [checkbox("reviewed", "Operational notification settings reviewed"), checkbox("sendersOff", "Live notification senders remain off")],
      domain: [{ name: "mode", label: "Website routing mode", options: [["slug", "Existing hotel slug"], ["preview", "Private preview"], ["custom", "Custom domain · manual checkpoint"]] }, { name: "hostname", label: "Requested hostname", placeholder: "hotel.example.com", maxLength: 253, hint: "Leave blank for an existing slug. A requested name is not ownership verification." }],
      preview: [checkbox("reviewed", "I reviewed this business configuration and its remaining gaps")]
    };
    return map[id] || [];
  }
  function operationControls(tenant, snapshot, firstApproval) {
    if (!snapshot || snapshot.propertyId !== tenant.propertyId || snapshot.slug !== tenant.propertySlug) return null;
    const group = el("section", null, "private-ops");
    const fields = el("div", null, "private-ops-grid"), hint = el("p", "", "gate-note");
    const eligible = C.privateDefaults(snapshot);
    const controls = {};
    const labels = { roomBooking:"Room Booking", staffOrdering:"Staff Ordering", roomService:"Room Service",
      combinedBilling:"Combined Billing", foodReports:"Food Reports", roomReports:"Room Reports", combinedReports:"Combined Reports" };
    const original = snapshot.settings;
    const suggested = firstApproval && !Object.values(original).some(Boolean);
    const values = () => Object.fromEntries(Object.entries(controls).map(([key, input]) => [key,input.checked]));
    const toggle = (key, enabled) => { controls[key].checked = enabled && eligible[key]; };
    function render(key) {
      if (snapshot.combined && ["roomBooking","roomService","combinedBilling"].includes(key)) {
        for (const name of ["roomBooking","roomService","combinedBilling"]) toggle(name, controls[key].checked);
      }
      const v = values();
      const changes = Object.keys(v).filter(k => v[k] !== original[k]);
      const notices = [];
      if (v.roomBooking && snapshot.combined) notices.push("Room Booking, Room Service and Combined Billing stay together so guests can check out.");
      if (v.roomService && !v.staffOrdering) notices.push("Staff Ordering is paused. New food orders will be blocked.");
      if (snapshot.rooms && !v.roomBooking) notices.push("Room bookings will be unavailable.");
      if (v.roomBooking && !snapshot.taxConfigured) notices.push("Before the first booking, the owner must save the room tax settings under Rooms → Configuration → GST.");
      if (!snapshot.reporting) notices.push("Reporting is outside the current plan.");
      if (snapshot.openBookings) notices.push("Finish open stays and reservations before switching off room booking.");
      hint.textContent = notices.join(" ");
      hint.hidden = notices.length === 0;
      status.textContent = changes.length ? "Changes to save · " + changes.map(k => labels[k] + (v[k] ? " ON" : " OFF")).join(", ") : "Saved settings shown.";
      for (const [k,input] of Object.entries(controls)) {
        input.disabled = !eligible[k] || (snapshot.openBookings && original.roomBooking && ["roomBooking","roomService","combinedBilling"].includes(k));
      }
    }
    const status = el("p", "", "section-copy");
    status.setAttribute("role", "status");
    group.append(el("h3", "Private operations"),
      el("p", tenant.propertySlug + " · Staff access only. Guest ordering, public activation and payment settings stay unchanged.", "section-copy"));
    for (const [key,label] of Object.entries(labels)) {
      const row = el("label", null, "private-ops-option"), input = el("input");
      input.type = "checkbox"; input.name = key; controls[key] = input;
      toggle(key, suggested || original[key]);
      input.addEventListener("change", () => render(key));
      row.append(input, el("span",label), el("small", eligible[key] ? (original[key] ? "Saved ON" : "Saved OFF") : "Unavailable"));
      fields.append(row);
    }
    const actions = el("div",null,"button-row");
    actions.append(button("Use plan settings", () => { for (const k of Object.keys(controls)) toggle(k,true); render(); }),
      button("Reset changes", () => { for (const k of Object.keys(controls)) toggle(k,original[k]); render(); }));
    group.append(fields, hint, actions, status);
    render();
    return {group, payload() {
      const settings = values();
      if (snapshot.openBookings && original.roomBooking && !settings.roomBooking) throw new Error("Finish open bookings before switching off Room Booking.");
      if (settings.roomBooking && snapshot.combined && !(settings.roomService && settings.combinedBilling))
        throw new Error("Select Room Service and Combined Billing for checkout, or turn off Room Booking.");
      return {propertyId:snapshot.propertyId, etag:snapshot.etag, settings};
    }};
  }

  function renderPrivateSetup(body, tenant, detail) {
    const snapshot = detail.operations;
    if (tenant.commercialActivation) {
      body.append(el("p","Private setup is locked while public approval is in place. Use Business Go Live to manage guest access.","gate-note"));
      return;
    }
    if (!snapshot) {
      body.append(el("p", "Complete property details, assign a subscription and save Payment readiness to see private settings.", "gate-note"));
      return;
    }
    const approved = tenant.state === "approved_for_test";
    const ops = operationControls(tenant,snapshot,!approved);
    if (!ops) return;
    body.append(ops.group);
    if (!approved) {
      body.append(el("p", "Review these choices in Authorized private test when approving. No public access will be enabled.", "section-copy"));
      return;
    }
    const status = panel(snapshot.privateClient ? "Private client" : "Private test",
      snapshot.privateClient ? "Operational records are retained. Manage website access separately under Business Go Live." :
      "Complete owner setup before admitting a client. Use a clean business with no test stays or orders.");
    if (!snapshot.ownerVerified) status.body.append(button("Set up owner PIN",()=>recoverOwner(tenant),"secondary"));
    else status.body.append(el("p","Owner PIN setup complete.","section-copy"));
    if (!snapshot.privateClient && snapshot.ownerVerified) {
      status.body.append(button("Review private client access",()=>actionForm("Approve private client",[
        {name:"propertySlug",label:"Enter the exact property slug",required:true},
        {name:"verified",label:"I verified the owner, subscription, invoice details, tax setup and recovery arrangements",type:"checkbox",required:true,wide:true},
        {...reason,label:"Approval reason"}
      ],async values=>{
        if(values.propertySlug!==tenant.propertySlug || !values.verified) throw new Error("Check the property slug and complete the review.");
        const operations=ops.payload();
        if(Object.keys(operations.settings).some(k=>operations.settings[k]!==snapshot.settings[k])) throw new Error("Save pending operation changes separately before approval.");
        operations.client={propertySlug:values.propertySlug,verified:true};
        const saved=await mutation("lifecycle.transition",{tenantId:tenant.tenantId,revision:tenant.revision,state:"approved_for_test",
          reason:values.reason,operations},"Approve staff-only client access · "+tenant.displayName);
        if(saved){message("Private client approved. Staff must sign in again. Public access stays off.");await navigate("onboarding",true);}
      },{submit:"Continue to confirmation",note:tenant.propertySlug+" · This permanently separates this business from simulation billing. Only private staff access is permitted."}),"secondary"));
    }
    body.append(status.node);
    body.append(actionForm("Private operations", [{...reason, label:"Reason for change",hint:"At least 8 characters"}], async values => {
      if (values.reason.length < 8) throw new Error("Enter a reason of at least 8 characters.");
      const operations = ops.payload();
      if (Object.keys(operations.settings).every(k => operations.settings[k] === snapshot.settings[k])) throw new Error("No changes to save.");
      const result = await mutation("lifecycle.transition", {
        tenantId:tenant.tenantId, revision:tenant.revision, state:"approved_for_test", reason:values.reason, operations
      }, "Save private operations · " + tenant.displayName);
      if (result) {
        message("Private settings saved. Staff can sign in again to refresh their workspace. Website access is unchanged.");
        await navigate("onboarding", true);
      }
    }, {dialog:false,submit:"Save private operations"}));
  }

  async function onboarding(detailOnly = false) {
    setHeading("A confident start for every business.", "A resumable setup shaped around the way this property operates.");
    // A step save changes only the selected draft. Manual refresh still reloads both lists.
    if (detailOnly) await loadSelected();
    else await loadScope({plans:true});
    if (!state.selected?.tenant) { const section = panel("Start onboarding", "Create an inactive business draft to begin.", button("+ Add business", createTenant, "")); section.body.append(empty("No business selected", "Create a business or choose a saved draft.")); content.replaceChildren(section.node); return; }
    if (state.selected.tenant.managed === false) { preservedBusiness(); return; }
    if (state.selected.tenant.legacyEnrolled) return enrolledBusiness(state.selected.tenant);
    const detail = state.selected, tenant = detail.tenant, steps = C.stepsFor(tenant.businessType), saved = Array.isArray(detail.steps) ? detail.steps : [];
    if (tenant.state === "approved_for_test") steps.push({id:"operations", name:"Private operations"});
    if (!steps.some(item => item.id === state.step)) state.step = steps[0]?.id || "owner";
    const active = steps.find(item => item.id === state.step), section = panel(tenant.displayName, `${C.label(tenant.businessType)} · ${tenant.propertySlug || "Property draft"} · Revision ${tenant.revision}`, badge(detail.operations?.privateClient && tenant.state==="approved_for_test" ? "private_client" : tenant.state));
    if(tenant.propertySlug) section.body.append(pdfButton(tenant));
    const navigation = el("div", null, "step-list");
    const completion = C.progressFor(tenant.businessType, saved, detail.readiness, tenant.state);
    for (const [index, step] of steps.entries()) { const done = completion.completedIds.includes(step.id); const item = el("button", `${done ? "✓" : index + 1} ${step.name}`, `step-button${done ? " completed" : ""}`); item.type = "button"; if (step.id === state.step) item.setAttribute("aria-current", "step"); item.addEventListener("click", () => { state.step = step.id; renderOnboardingStep(); }); navigation.append(item); }
    const progress = el("div", null, "progress-track"), fill = el("div", null, "progress-fill"); fill.style.width = `${Math.round(completion.done / completion.total * 100)}%`; progress.setAttribute("role", "progressbar"); progress.setAttribute("aria-label", "Saved configuration steps"); progress.setAttribute("aria-valuemin", "0"); progress.setAttribute("aria-valuemax", String(completion.total)); progress.setAttribute("aria-valuenow", String(completion.done)); progress.append(fill);
    const body = el("div");
    function renderOnboardingStep() {
      const current = steps.find(item => item.id === state.step); for (const [index, buttonNode] of [...navigation.children].entries()) { if (steps[index].id === state.step) buttonNode.setAttribute("aria-current", "step"); else buttonNode.removeAttribute("aria-current"); }
      body.replaceChildren(el("h3", current.name));
      if (current.id === "operations") { renderPrivateSetup(body,tenant,detail); return; }
      if (current.id === "owner") { renderOwner(body, tenant); return; }
      if (current.id === "readiness") { body.append(readinessView(detail.readiness), button("Run readiness checks", async () => { try { detail.readiness = await command("readiness.get", { tenantId: tenant.tenantId }); renderOnboardingStep(); } catch (error) { message(C.safeError(error), true); } })); return; }
      if (current.id === "activation") { renderLifecycle(body, tenant, detail.readiness); return; }
      const existing = saved.find(item => item.step === current.id)?.values || {};
      if (["rooms", "menu"].includes(current.id)) { body.append(resourceEditor(current.id, existing, tenant, async () => { const index = steps.findIndex(item => item.id === current.id); state.step = steps[Math.min(index + 1, steps.length - 1)].id; await navigate("onboarding", true); })); return; }
      const fields = stepFields(current.id), form = actionForm(current.name, fields, async values => {
        if (current.id === "domain") values.hostname = values.hostname || "";
        await command("onboarding.save", { tenantId: tenant.tenantId, step: current.id, revision: tenant.revision, values });
        message(`${current.name} saved. Your draft can be resumed.`); const index = steps.findIndex(item => item.id === current.id); state.step = steps[Math.min(index + 1, steps.length - 1)].id; await navigate("onboarding", true);
      }, { dialog: false, values: existing, submit: "Save & continue", note: ["rooms", "menu", "staff", "tax"].includes(current.id) ? "These checks review existing property configuration. Use the existing hotel workspace to manage operational records; a checkmark cannot override server readiness evidence." : undefined });
      body.append(form);
      if (current.id === "plan") body.append(el("p", "Saving a plan selection does not accept a subscription contract. Assign reviewed terms in Subscriptions before readiness review.", "section-copy"), button("Review subscription →", () => navigate("subscriptions")));
    }
    if (tenant.state === "approved_for_test") {
      const ops = detail.operations, s = ops?.settings;
      const missing = [];
      if (ops?.rooms && !s.roomBooking) missing.push("Room Booking off");
      if (ops?.food && !s.staffOrdering) missing.push("Staff Ordering off");
      if (ops?.combined && !(s.roomService && s.combinedBilling)) missing.push("Combined checkout unavailable");
      if (ops?.rooms && !ops.taxConfigured) missing.push("Owner setup pending under Rooms → Configuration → GST");
      if (ops?.reporting && ((ops.rooms && !s.roomReports) || (ops.food && !s.foodReports) || (ops.combined && !s.combinedReports))) missing.push("Some reports off");
      const summary = el("div",null,"private-ops-summary");
      summary.append(el("span",missing.join(" · ") || "Review the settings for private staff access."),button("Manage operations",()=>{state.step="operations";renderOnboardingStep();body.scrollIntoView({block:"nearest"});}));
      section.body.append(summary);
    }
    section.body.append(navigation, progress, body); content.replaceChildren(scopeSelector(() => navigate("onboarding")), section.node); renderOnboardingStep();
  }
  function resourceEditor(kind, existing, tenant, afterSave) {
    const form = el("form"), list = el("div"), entries = [], records = kind === "rooms" ? existing.rooms : existing.items;
    const specs = kind === "rooms" ? [{ name: "roomNumber", label: "Room number", required: true, maxLength: 40 }, { name: "title", label: "Room name", required: true, maxLength: 120 }, { name: "roomTypeName", label: "Room type", required: true, maxLength: 80, placeholder: "Standard" }, { name: "capacity", label: "Guest capacity", type: "number", min: 1, max: 100, required: true }, { name: "basePriceRupees", storeAs: "basePriceMinor", label: "Base price (₹)", unit: "₹", max: 9999999999, required: true }] : [{ name: "itemId", label: "Menu item identifier", required: true, maxLength: 60, placeholder: "masala-tea" }, { name: "name", label: "Item name", required: true, maxLength: 120 }, { name: "category", label: "Category identifier", required: true, maxLength: 60, placeholder: "beverages" }, { name: "priceRupees", storeAs: "priceMinor", label: "Item price (₹)", unit: "₹", max: 9999999999, required: true }];
    form.append(el("p", "Enter each real resource explicitly. Saving creates these property-scoped records atomically while public access remains off. Existing realized records can be replayed unchanged; later operational changes use the existing hotel tools.", "gate-note"));
    function add(values = {}) {
      if (entries.length >= 100) { errorBox(form, "A setup step supports at most one hundred explicit records."); return; }
      const row = el("section", null, "resource-row"), grid = el("div", null, "form-grid"), inputs = {};
      for (const spec of specs) inputs[spec.name] = field(grid, { ...spec, name: `${spec.name}-${crypto.randomUUID()}` }, values[spec.storeAs ?? spec.name]);
      const entry = { row, inputs }; entries.push(entry);
      row.append(el("h3", kind === "rooms" ? "Room details" : "Menu item details"), grid, button("Remove record", () => { if (entries.length === 1) { errorBox(form, "Keep at least one actual resource record."); return; } entries.splice(entries.indexOf(entry), 1); row.remove(); }, "secondary small")); list.append(row);
    }
    for (const values of Array.isArray(records) && records.length ? records : [{}]) add(values);
    form.append(list, button(kind === "rooms" ? "+ Add another room" : "+ Add another menu item", () => add(), "secondary small"));
    let reviewed;
    if (kind === "menu") reviewed = field(form, { name: "reviewed", label: "I reviewed these actual menu records and their prices", type: "checkbox", required: true }, existing.reviewed);
    const actions = el("div", null, "button-row"), submit = el("button", "Save resources & continue", "button"); submit.type = "submit"; actions.append(submit); form.append(actions);
    form.addEventListener("submit", async event => {
      event.preventDefault(); if (!form.reportValidity()) return; submit.disabled = true;
      try {
        if (reviewed && !reviewed.checked) throw new Error("Review the actual menu records before saving.");
        const values = C.resourceValues(kind, entries.map(entry => Object.fromEntries(specs.map(spec => {
          const value = entry.inputs[spec.name].value;
          return spec.unit ? [spec.storeAs, C.hundredths(value, spec)] : [spec.name, value];
        }))));
        await command("onboarding.save", { tenantId: tenant.tenantId, step: kind, revision: tenant.revision, values }); message("Property resources saved atomically. Public access remains off."); await afterSave();
      } catch (error) { errorBox(form, error.status ? C.safeError(error) : error.message); } finally { if (submit.isConnected) submit.disabled = false; }
    });
    return form;
  }
  function renderOwner(body, tenant) {
    body.append(el("p", "Assign an active owner identity from this same property, or create an owner using the existing staff PIN identity. This does not grant platform administrator access.", "section-copy"));
    if (tenant.state === "approved_for_test") {
      body.append(button("Set up or recover owner PIN",()=>recoverOwner(tenant),"secondary"));
      return;
    }
    const form = actionForm("Assign owner", [{ name: "ownerId", label: "Existing owner identity", required: true, hint: "The owner must already belong to this property's canonical tenant and property." }, reason], async values => {
      const result = await mutation("owner.assign", { tenantId: tenant.tenantId, propertyId: C.identity(tenant.propertyId), ownerId: C.identity(values.ownerId), reason: values.reason }, "Assign property owner"); if (result) { message("Owner assignment saved."); await navigate("onboarding", true); }
    }, { dialog: false, submit: "Assign existing owner" });
    body.append(form, button("Create owner identity", () => {
      const fields = [{ name: "displayName", label: "Owner display name", required: true }, { name: "password", label: "Administrator password", type: "password", required: true, hint: "Reauthenticate this exact owner-creation action." }];
      const pendingKey = crypto.randomUUID();
      actionForm("Create property owner", fields, async (values, ownerForm) => {
        try { await request("/owners", { tenantId: tenant.tenantId, propertyId: C.identity(tenant.propertyId), displayName: values.displayName, password: values.password, idempotencyKey: pendingKey }); }
        finally { values.password = ""; for (const input of ownerForm.querySelectorAll('input[type="password"]')) input.value = ""; }
        message("Identity created. After private approval, verify the owner and issue a one-time setup code in Private operations."); dialog.close(); await navigate("onboarding", true);
      }, { submit: "Create owner", note: "The owner sets their own PIN after private approval. No temporary PIN or notification is sent." });
    }, "secondary small"));
  }
  function privateOwnerControls(body, tenant) {
    if (window.location.origin !== "http://localhost:5501" || API !== "http://localhost:5001/api" ||
        document.querySelector('meta[name="local-owner-test"]')?.content !== "royal-test-01" ||
        tenant.propertySlug !== "royal-test-01" || tenant.isPubliclyActive !== false) return;
    const slug = tenant.propertySlug;
    const section = panel("Private owner access", "Localhost only · Shared Supabase · Public access stays off");
    const status = el("p", "Start a supervised session for this owner. Saved bookings and orders persist. Access ends with the admin session or after 15 minutes.", "section-copy");
    status.setAttribute("role","status");
    const actions = el("div", null, "button-row");
    const link = el("a", "Open owner login ↗", "button secondary");
    link.href = "../staff-orders.html?hotel=" + encodeURIComponent(slug);
    link.target = "_blank"; link.rel = "noopener noreferrer";
    function start() {
      actionForm("Start private owner access", [{name:"password",label:"Administrator password",type:"password",required:true}],
        async (values, form) => {
          try {
            const result = await request("/private-owner", {action:"start",slug,password:values.password});
            status.textContent = "Private access started for " + slug + " until " + new Date(result.expires).toLocaleTimeString() +
              ". Subscription " + result.status + ". Open owner login and use your owner PIN.";
            dialog.close(); link.focus();
          } finally {
            values.password = ""; form.querySelector('input[type="password"]').value = "";
          }
        }, {submit:"Start access",note:"Only the owner of royal-test-01 can use this session. Starting again signs out the previous test session."});
    }
    if (tenant.state === "approved_for_test") actions.append(button("Start private access",start,""),link);
    else status.textContent = "Private login requires approval for the private test simulation.";
    actions.append(button("Stop private access",async()=>{
      try { await request("/private-owner",{action:"stop",slug}); status.textContent="Private owner access stopped."; }
      catch (error) { message(C.safeError(error),true); }
    }));
    section.body.append(status,actions);
    body.append(section.node);
  }

  // Mirror saas_control.execute. The server still checks state, revision,
  // readiness, authorization and a fresh confirmation on each transition.
  const reviewTargets = new Map([
    ["draft", ["configuring", "blocked", "archived"]],
    ["configuring", ["ready_for_review", "blocked", "suspended", "archived"]],
    ["ready_for_review", ["approved_for_test", "configuring", "blocked", "suspended", "archived"]],
    ["approved_for_test", ["configuring", "suspended", "archived", "blocked"]],
    ["blocked", ["configuring", "archived"]],
    ["suspended", ["configuring", "approved_for_test", "archived"]]
  ]);
  const reviewLabels = {
    configuring: "Continue configuration", ready_for_review: "Submit for review",
    approved_for_test: "Approve private test simulation", blocked: "Block pending review",
    suspended: "Suspend safely", archived: "Archive and retain history"
  };
  function renderLifecycle(body, tenant, readiness) {
    privateOwnerControls(body,tenant);
    const client = tenant.privateClient || state.selected?.operations?.privateClient;
    const allowed = (reviewTargets.get(tenant.state) || []).filter(key=>!client || ["suspended","archived","approved_for_test"].includes(key));
    const guidance = new Map([
      ["draft", "Choose Continue configuration to start setting up this business."],
      ["configuring", "Choose Submit for review first. Once the business is Ready for review, return here to approve the private test."],
      ["ready_for_review", "Review the saved configuration, then choose Approve private test simulation to allow private access."],
      ["approved_for_test", client ? "Private client approved. Staff access follows the subscription." : "Private testing is already approved. Use Staff Login in Businesses with a valid PIN and an eligible subscription."],
      ["blocked", "Choose Continue configuration to resolve the review issues."],
      ["suspended", "Review the suspension reason before restoring any access."],
      ["archived", "This business is archived. Its history is retained."]
    ]);
    body.append(el("p", (guidance.get(tenant.state) || "Refresh to check the current review state.") +
      " Review guest access under Business Go Live.", "gate-note"));
    if (!allowed.length) return;
    const needsReview = target => target === "ready_for_review" || target === "approved_for_test";
    const incomplete = readiness?.configurationReady === false && allowed.some(needsReview);
    if (incomplete) {
      body.append(el("p", "Complete the missing requirements in Readiness checks, then run the checks again before submitting or approving.", "section-copy"));
    }
    const targets = allowed.filter(target => !incomplete || !needsReview(target));
    const titleFor = target => client && target==="approved_for_test" ? "Resume private client access" : reviewLabels[target];
    const options = [["", "Choose an action"], ...targets.map(target => [target, titleFor(target)])];
    const ops = tenant.state === "ready_for_review" && targets.includes("approved_for_test")
      ? operationControls(tenant,state.selected?.operations,true) : null;
    if (ops) {
      body.append(ops.group,el("p","Only approval saves the selected operations. Other review actions leave these settings unchanged.","section-copy"));
    }
    const fields = [{ name: "state", label: "Requested review state", required: true, options },
      { ...reason, hint: "Use at least 8 characters to explain this change." }];
    body.append(actionForm("Lifecycle review", fields, async values => {
      if (!targets.includes(values.state)) throw new Error("Refresh and choose an available review action.");
      if (values.reason.length < 8) throw new Error("Enter a reason of at least 8 characters.");
      const result = await mutation("lifecycle.transition", { tenantId: tenant.tenantId, revision: tenant.revision, state: values.state, reason: values.reason, ...(ops && values.state === "approved_for_test" ? { operations: ops.payload() } : {}) },
        titleFor(values.state) + " · " + tenant.displayName);
      if (result) {
        if (ops && values.state === "approved_for_test") state.step = "operations";
        message("Review saved. Check Business Go Live for website access.");
        await navigate("onboarding", true);
      }
    }, { dialog: false, submit: "Review transition" }));
  }
  async function plans() {
    setHeading("Commercial terms with a clear history.", "Versioned prices and access terms preserve every accepted contract."); await loadPlans();
    const section = panel("Plan versions", "Retiring a plan preserves existing subscriptions and invoice history.", button("+ Create plan version", createPlan, ""));
    section.body.replaceWith(table(["Plan", "Price", "GST", "Trial", "State", "Version", ""], state.plans, plan => [nameCell(plan.name || plan.code, plan.planVersionId), `${C.currency(plan.amountMinor, plan.currency)} / ${C.label(plan.interval || "month")}`, plan.taxReviewed?plan.taxBps/100+"%":"Unreviewed", `${plan.trialDays || 0} days`, badge(plan.retiredAt ? "retired" : "available"), button("Copy to new version",()=>createPlan(plan),"secondary small"), button("Retire", () => actionForm("Retire plan", [reason], async values => { const result = await mutation("plans.retire", { planVersionId: plan.planVersionId, reason: values.reason }, "Retire plan version"); if (result) await navigate("plans"); }), "secondary small")])); content.replaceChildren(section.node);
  }
  function createPlan(source) {
    const fields = [{ name: "code", label: "Stable plan code", required: true }, { name: "name", label: "Plan name", required: true }, { name: "priceRupees", storeAs: "amountMinor", label: "Plan price (₹)", unit: "₹", max: 1000000000000, required: true, hint: "Before GST. Enter 1999 for ₹1,999." }, { name: "interval", label: "Billing interval", options: [["month", "Monthly"], ["year", "Annual"]] }, { name: "trialDays", label: "Trial days", type: "number", default: 0, max: 366 }, { name: "graceDays", label: "Grace days", type: "number", default: 0, max: 90 }, { name: "gstPercent", storeAs: "taxBps", label: "GST rate (%)", unit: "%", default: 0, max: 10000, required: true, hint: "Enter 18 for 18%. Match Billing & GST." }, { name: "taxReviewed", label: "SaaS tax policy reviewed", type: "checkbox" }, ...["pms", "pos", "qr_ordering", "reporting", "website"].map(name => ({ name, label: C.label(name), type: "checkbox" })), ...["properties", "rooms", "outlets", "staff"].map(name => ({ name, label: `${C.label(name)} limit`, type: "number", min: ["properties", "staff"].includes(name) ? 1 : 0, default: ["properties", "staff"].includes(name) ? 1 : 0, max: name === "outlets" ? 1 : 100000 }))];
    actionForm("Create immutable plan version", fields, async values => {
      const capabilities = {}, limits = {}; for (const key of ["pms", "pos", "qr_ordering", "reporting", "website"]) { capabilities[key] = values[key]; delete values[key]; } for (const key of ["properties", "rooms", "outlets", "staff"]) { limits[key] = values[key]; delete values[key]; }
      const result = await mutation("plans.create", { ...values, currency: "INR", capabilities, limits }, "Create plan version · " + C.currency(values.amountMinor) + " + " + values.taxBps / 100 + "% GST"); if (result) { message("Plan version saved. Collection remains disabled."); await navigate("plans"); }
    }, { values:source?.planVersionId?{...source,...source.capabilities,...source.limits,taxReviewed:false}:undefined,submit: "Review plan version", note: "The plan records commercial access for supported product features. It does not enable billing collection, engineering rollouts or operational modules." });
  }
  function gstRehearsal(tenant,subscription){
    const net=subscription.contract.amountMinor;
    const amount=Number((BigInt(net)*1800n+5000n)/10000n);
    actionForm("Test GST invoices · "+tenant.displayName,[
      {name:"password",label:"Administrator password",type:"password",required:true,wide:true}
    ],async (values,form)=>{
      const current=()=>state.selectedId===tenant.tenantId&&state.view==="subscriptions"&&dialog.open&&form.isConnected;
      const password=form.elements.password.value;
      form.elements.password.value="";values.password="";
      const data=await request("/preview-terms",{tenantId:tenant.tenantId,contractId:subscription.contractId,
        includeGst:true,password},false,current);
      if(!current())return;
      if(!data.rolledBack||!data.duplicateBlocked||data.customerCharged!==false||data.samples?.length!==2)
        throw Error("The test could not be verified. Refresh the subscription.");
      const urls=[],box=el("div",null,"founder-action");
      box.append(el("p","Test rolled back · No payment, subscription change or invoice number retained.","gate-note"));
      for(const [i,row] of data.samples.entries()){
        const group=el("div",null,"founder-actions");
        const lines=Object.entries(row.taxes).map(([name,value])=>name.toUpperCase()+" "+C.currency(value));
        box.append(el("strong",(i?"Renewal · Maharashtra":"First term · Madhya Pradesh")+" · "+row.serial),
          el("p",C.currency(row.net)+" + "+lines.join(" + ")+" = "+C.currency(row.total),"section-copy"));
        for(const type of ["original","supplier"]){
          const blob=new Blob([Uint8Array.from(atob(row[type]),c=>c.charCodeAt(0))],{type:"application/pdf"});
          const link=el("a",type==="original"?"Recipient PDF":"Supplier PDF","button secondary small");
          link.href=URL.createObjectURL(blob);urls.push(link.href);
          link.download="ServeHotels-VOID-"+(i?"IGST":"CGST-SGST")+"-"+type+".pdf";
          group.append(link);
        }
        box.append(group);
      }
      box.append(el("p","Duplicate receipt rejected. Original tax split preserved after changing the client state.","section-copy"),
        button("Done",()=>dialog.close()));
      openDialog("GST test complete · "+tenant.displayName,box);
      dialog.addEventListener("close",()=>urls.forEach(url=>URL.revokeObjectURL(url)),{once:true});
    },{note:"Private QA only. Test two monthly terms of "+C.currency(net)+" plus 18% GST ("+C.currency(net+amount)+" each) using fictional profiles. Both terms and all billing changes roll back. Commercial access stays off.",
      submit:"Run GST test"});
  }
  function privateRenewal(tenant,subscription,section,actions) {
    const end=new Date(subscription.periodEndsAt);
    const days=Math.ceil((end.getTime()-Date.now())/86400000);
    const until=new Date(subscription.graceEndsAt).toLocaleDateString();
    const excluded=subscription.recordedStatus==="cancelled";
    const summary=subscription.recordedStatus==="pending_payment"?"Payment pending. Verify an offline receipt to start the paid term.":excluded?"Renewal cancelled. Access ends "+end.toLocaleDateString():
      days<=0?(subscription.status==="grace"?"Grace ends "+until:"Term expired"):
      "Term ends "+end.toLocaleDateString()+" · "+days+" days remaining · Grace ends "+until;
    section.body.append(el("p",summary+(days<=7?" · Review renewal now.":""),"gate-note"));
    const eligible=state.plans.filter(p=>!p.retiredAt&&p.taxReviewed&&p.amountMinor>0&&p.currency==="INR"&&
      (!tenant.legacyEnrolled || p.capabilities?.website===true) &&
      (tenant.businessType==="restaurant"||p.capabilities?.pms===true)&&
      (tenant.businessType==="hotel"||p.capabilities?.pos===true)&&
      (days<=0||p.planVersionId===subscription.contract.planVersionId));
    if(tenant.privateClient===true && !tenant.legacyEnrolled && tenant.commercialActivation===false &&
      tenant.isPubliclyActive===false && tenant.state==="suspended" && /^qa-/.test(tenant.propertySlug) &&
      /\bQA\b/i.test(tenant.displayName) && subscription.status==="expired" && subscription.recordedStatus==="trialing" &&
      subscription.contract?.interval==="month" && subscription.contract.amountMinor>=100 &&
      subscription.contract.amountMinor<=10000000 && subscription.contract.taxReviewed===true &&
      !state.selected.invoices?.length && !state.selected.release?.releaseDomain)
      actions.append(button("Test GST invoices",()=>gstRehearsal(tenant,subscription)));
    if(!eligible.length){
      section.body.append(el("p","No eligible priced plan. Check reviewed plans and the current term end.","section-copy"));
      return;
    }
    const total=p=>Number(p.amountMinor)+Number((BigInt(p.amountMinor)*BigInt(p.taxBps)+5000n)/10000n);
    const choices=eligible.map(p=>[p.planVersionId,p.name+" · "+p.interval+" · "+C.currency(total(p),"INR")]);
    const current=()=>state.view==="subscriptions" && state.selected?.tenant?.tenantId===tenant.tenantId &&
      state.selected.subscription?.contractId===subscription.contractId;
    const qaReceipt=tenant.privateClient===true && tenant.legacyEnrolled===false &&
      tenant.commercialActivation===false && tenant.isPubliclyActive===false && tenant.state==="approved_for_test" &&
      /^qa-/.test(tenant.propertySlug) && /\bQA\b/i.test(tenant.displayName) &&
      subscription.status==="trialing" && subscription.contract?.taxBps===0 &&
      !state.selected.invoices?.length && !state.selected.domains?.length;
    if(!tenant.legacyEnrolled) actions.append(button("Preview two terms",()=>actionForm("Preview subscription and renewal",[
      {name:"planVersionId",label:"Plan including tax",required:true,wide:true,options:choices,default:choices[0][0]},
      {name:"includePrivateReview",type:"checkbox",label:"Also rehearse suspension, reactivation and website review with a temporary hostname. No public access or DNS changes.",wide:true},
      ...(qaReceipt?[{name:"includeQaReceipt",type:"checkbox",label:"Prepare a void receipt PDF for this zero-tax QA trial. Run separately from website review.",wide:true}]:[]),
      {name:"password",label:"Administrator password",type:"password",required:true}
    ],async(values,form)=>{
      const plan=eligible.find(p=>p.planVersionId===values.planVersionId);
      if(!plan||!current())throw Error("Select the business and plan again.");
      if(values.includeQaReceipt && values.includePrivateReview)throw Error("Run the receipt and website checks separately.");
      values.password=form.elements.password.value;
      form.elements.password.value="";
      try{
        const preview=await request("/preview-terms",{tenantId:tenant.tenantId,contractId:subscription.contractId,
          planVersionId:plan.planVersionId,amountMinor:total(plan),password:values.password,
          ...(values.includeQaReceipt?{includeQaReceipt:true}:{}),
          ...(values.includePrivateReview?{includePrivateReview:true}:{})},false,current);
        if(!form.isConnected||!current())return;
        if(!preview.rolledBack||!preview.duplicateBlocked||preview.customerCharged!==false||preview.terms?.length!==2)
          throw Error("Preview incomplete. Refresh the subscription before proceeding.");
        const list=el("div");
        list.append(el("p",tenant.displayName+" · "+plan.name,"scope-strip"));
        preview.terms.forEach((t,n)=>list.append(el("p",(n?"Renewal":"Next term")+" · "+
          C.currency(t.totalMinor,"INR")+" · "+new Date(t.periodStart).toLocaleDateString()+" – "+new Date(t.periodEndsAt).toLocaleDateString())));
        if(values.includeQaReceipt){
          const receipt=preview.qaReceipt;
          if(!receipt?.pdf || receipt.tax!==0 || receipt.total!==total(plan))
            throw Error("The QA receipt could not be verified. Refresh the trial before retrying.");
          const file=new Blob([Uint8Array.from(atob(receipt.pdf),ch=>ch.charCodeAt(0))],{type:"application/pdf"});
          const url=URL.createObjectURL(file),link=el("a","Download QA receipt PDF","button secondary");
          link.href=url;link.download="ServeHotels-"+tenant.propertySlug+"-VOID.pdf";
          dialog.addEventListener("close",()=>URL.revokeObjectURL(url),{once:true});
          list.append(el("p","QA only · No money received. This receipt is void.","gate-note"),link);
        }
        if(preview.privateReview?.suspended && preview.privateReview.resumed)
          list.append(el("p","Private suspension and reactivation passed."+
            (preview.privateReview.reviewWithdrawn?" Website settings, review and withdrawal passed.":"")));
        list.append(el("p","Duplicate receipt rejected. Preview rolled back. No invoice, payment or access change saved.","gate-note"),
          button("Done",()=>dialog.close()));
        openDialog("Subscription preview",list);
      }finally{values.password="";}
    },{note:tenant.displayName+" · Check two consecutive terms and duplicate protection. No funds required. All preview entries are discarded.",submit:"Run preview"})));
    const label=subscription.recordedStatus==="paid_active"?"Record renewal":"Record offline payment";
    actions.append(button(label,()=>actionForm(label,[
      {name:"planVersionId",label:"Paid term including tax",required:true,wide:true,
       options:[["","Choose a plan"],...choices]},
      {name:"method",label:"Received by",required:true,options:[["","Choose"],"bank","cash","upi","cheque"]},
      {name:"reference",label:"Unique receipt reference",required:true,maxLength:64,hint:"6–64 characters. No account or card details."},
      {name:"amount",storeAs:"amount",label:"Received amount (₹)",unit:"₹",min:1,max:2000000000000,required:true},reason,
      {name:"confirmed",type:"checkbox",label:"I verified the exact payment in our records.",required:true,wide:true}
    ],async (values,form)=>{
      const plan=eligible.find(p=>p.planVersionId===values.planVersionId);
      if(!plan||values.amount!==total(plan))
        throw Error("Enter the exact tax-inclusive amount received.");
      if(!/^[A-Za-z0-9][A-Za-z0-9._/-]{5,63}$/.test(values.reference)||values.reason.length<8)
        throw Error("Check the receipt reference and provide a reason of at least 8 characters.");
      const profile=await request("/billing?tenantId="+encodeURIComponent(tenant.tenantId),undefined,true,()=>current()&&form.isConnected&&dialog.open);
      const {supplier,recipient}=profile;
      let review="Zero-tax receipt";
      if(supplier?.mode==="regular"){
        if(!recipient||supplier.gstin===recipient.gstin)throw Error("Review this client's legal address and GSTIN under Billing & GST.");
        if(supplier.rateBps!==plan.taxBps)throw Error("Choose a plan matching the supplier's GST rate in Billing & GST. No payment was recorded.");
        review="Tax invoice · "+supplier.name+" ("+supplier.gstin+") → "+recipient.name+" ("+(recipient.gstin||"Unregistered")+
          ") · "+profile.states[recipient.state]+" · GST "+supplier.rateBps/100+"% · "+C.currency(total(plan)-plan.amountMinor);
      }else if(plan.taxBps>0)throw Error("Configure a registered supplier in Billing & GST before recording tax.");
      const {amount,...entry}=values;
      const result=await mutation("subscriptions.change",{...entry,tenantId:tenant.tenantId,contractId:subscription.contractId,
        mode:"offline",amountMinor:total(plan)},tenant.displayName+" · "+plan.name+" · "+plan.interval+" · "+C.currency(total(plan),"INR")+" · "+review);
      if(result){await navigate("subscriptions");message("Recorded "+result.number+". Term ends "+new Date(result.periodEndsAt).toLocaleDateString()+".");}
    },{note:tenant.displayName+" · Record funds already received. No money moves. Unused days are preserved. A suspended business stays suspended.",submit:"Review payment"}),""));
  }
  async function subscriptions() {
    setHeading("Subscriptions, with every decision preserved.", "Review accepted terms, trial boundaries and independent SaaS invoices."); await loadScope({plans:true});
    const tenant = state.selected?.tenant, section = panel("Subscription contract", "SaaS company billing is separate from hotel guest payments.",tenant && tenant.managed!==false?pdfButton(tenant):null);
    content.replaceChildren(clientPortfolio(),scopeSelector(() => navigate("subscriptions")), section.node);
    if (!tenant) { section.body.append(empty("Choose a business", "Select a business to review its commercial contract.")); return; }
    if (tenant.managed === false) { preservedBusiness(); return; }
    section.body.append(button("Billing & GST",()=>navigate("billing"),"secondary small"));
    const subscription = state.selected.subscription;
    if (subscription) { const dl = el("dl"), contract = subscription.contract || {}, projection = { status: subscription.status, contractId: subscription.contractId, plan: contract.name || contract.code, price: C.currency(contract.amountMinor, contract.currency), trialEndsAt: subscription.trialEndsAt, periodEndsAt: subscription.periodEndsAt, graceEndsAt: subscription.graceEndsAt }; for (const [key, value] of Object.entries(projection)) if (value !== undefined && value !== null) { const row = el("div", null, "key-value"); row.append(el("dt", C.label(key)), el("dd", value)); dl.append(row); } section.body.append(dl); }
    else section.body.append(empty("No contract assigned", "Assign a reviewed plan or configurable trial to this business."));
    const actions = el("div", null, "button-row");
    const client=tenant.privateClient||state.selected?.operations?.privateClient;
    if(tenant.legacyEnrolled){
      section.body.append(el("p","This subscription governs the commercial website. Original staff and legacy website access stay in place.","gate-note"));
      if(!subscription) actions.append(button("Assign website plan",()=>{
        const plans=state.plans.filter(p=>!p.retiredAt && p.taxReviewed && p.currency==="INR" && p.amountMinor>0 &&
          p.capabilities?.website && (tenant.businessType==="restaurant"||p.capabilities.pms) &&
          (tenant.businessType==="hotel"||p.capabilities.pos));
        actionForm("Assign website plan",[
          {name:"planVersionId",label:"Website plan",required:true,options:[["","Choose a plan"],...plans.map(p=>[p.planVersionId,p.name+" · "+C.currency(p.amountMinor,p.currency)+" / "+p.interval])]},
          {name:"mode",label:"Approved terms",required:true,options:[["","Choose terms"],["paid","Paid · receipt required"],["complimentary","Complimentary term"]]},reason
        ],async values=>{
          const plan=plans.find(p=>p.planVersionId===values.planVersionId);
          if(!plan || values.reason.length<8) throw Error("Select a reviewed plan and provide a reason.");
          const result=await mutation("subscriptions.assign",{tenantId:tenant.tenantId,...values},
            tenant.displayName+" · "+plan.name+" · "+C.label(values.mode));
          if(result) await navigate("subscriptions");
        },{note:"Paid access requires recording a verified offline receipt. Complimentary access lasts one plan term. Neither action publishes the website.",submit:"Review terms"});
      },""));
      actions.append(button("Business Go Live",()=>navigate("goLive")));
    }
    if(client&&subscription)privateRenewal(tenant,subscription,section,actions);
    if(!client)actions.append(button(subscription ? "Change plan" : "Assign plan", () => {
      actionForm("Review subscription terms", [{ name: "planVersionId", label: "Plan version", required: true, options: [["", "Choose a plan"], ...state.plans.filter(plan => !plan.retiredAt).map(plan => [plan.planVersionId, `${plan.name || plan.code} · ${C.currency(plan.amountMinor, plan.currency)}`])] }, { name: "mode", label: "Access mode", options: ["trial", "paid", "complimentary"] }, reason], async values => { const result = await mutation(subscription ? "subscriptions.change" : "subscriptions.assign", { tenantId: tenant.tenantId, ...values }, "Confirm subscription terms"); if (result) await navigate("subscriptions"); });
    }, ""), button("Extend trial", () => actionForm("Audited trial extension", [{ name: "until", label: "New trial end (UTC)", required: true, placeholder: "2026-12-03T00:00:00Z", hint: "Must extend the current trial; server time and configured limits apply." }, reason], async values => { const result = await mutation("trials.extend", { tenantId: tenant.tenantId, ...values }, "Extend trial"); if (result) await navigate("subscriptions"); })), button("Create SaaS invoice", () => actionForm("Create SaaS invoice", [], async () => { await command("invoices.create", { tenantId: tenant.tenantId, periodKey: "initial" }); dialog.close(); message("Independent SaaS invoice recorded. No payment was charged."); await navigate("subscriptions"); }, { note: "The server invoices the accepted contract's immutable initial period. Repeated requests reuse the same invoice; no client amount or arbitrary invoice period is accepted." })), button("Record invoice credit", () => actionForm("Credit finalized SaaS invoice", [{ name: "invoiceId", label: "SaaS invoice identity", required: true }, { name: "creditRupees", storeAs: "amountMinor", label: "Credit amount (₹)", unit: "₹", min: 1, max: 100000000, required: true }, reason], async values => { const result = await mutation("invoices.credit", { tenantId: tenant.tenantId, ...values }, "Record invoice credit · " + C.currency(values.amountMinor)); if (result) { message("Credit recorded without rewriting the original invoice."); await navigate("subscriptions"); } })));
    if (!tenant.legacyEnrolled && subscription && subscription.recordedStatus!=="cancelled" && !PROVIDER_BILLING_ENABLED) actions.append(button("Cancel renewal", () => actionForm("Cancel subscription renewal", [reason], async values => { const result = await mutation("subscriptions.cancel", { tenantId: tenant.tenantId, ...values }, "Cancel renewal"); if (result) await navigate("subscriptions"); }, { note: "Cancellation preserves accepted financial records and ongoing hotel completion obligations." })));
    if (PROVIDER_BILLING_ENABLED && typeof window.ServeSaasProviderBilling?.mount === "function") actions.append(button("TEST provider billing", () => openProviderBilling(tenant, subscription?.contractId, state.navigationGeneration)));
    section.body.append(actions, el("p", tenant.legacyEnrolled?"Commercial access requires an eligible plan, domain verification and separate approval.":client?"Only confirmed receipts extend private access. Automatic charging is off.":"SaaS payment simulations are separate from guest orders. This workspace never initiates a charge.", "gate-note"));
    const invoices = panel("SaaS invoice history", "Each receipt keeps its original tax, amount and service period."); invoices.body.replaceWith(table(["Invoice", "Created", "Net", "Tax", "Total","Receipt","Paid period","PDF"], state.selected.invoices || [], invoice => [nameCell(invoice.number, invoice.invoiceId), invoice.createdAt, C.currency(invoice.amountMinor, invoice.currency), C.currency(invoice.taxMinor, invoice.currency), C.currency(invoice.totalMinor, invoice.currency),invoice.documentMode==="private_offline"?C.label(invoice.method)+" · …"+invoice.referenceEnd:"Test",invoice.periodEnd?new Date(invoice.periodStart).toLocaleDateString()+" – "+new Date(invoice.periodEnd).toLocaleDateString():"—",pdfButton(tenant,invoice)])); content.append(invoices.node);
    if (subscription?.paymentHistory?.length) {
      const history = panel("SaaS payment history", "Test evidence only. No money moved.");
      history.body.replaceWith(table(["Invoice", "Recorded", "Amount", "Status"], subscription.paymentHistory,
        entry => [entry.invoiceId, entry.createdAt, C.currency(entry.amountMinor, entry.currency), badge(entry.status)]));
      content.append(history.node);
    }
  }
  function disposeProviderBilling(closeDialog = false) {
    const active = activeProviderBilling; activeProviderBilling = null;
    if (!active) return; active.disposed = true;
    try { active.handle?.dispose(); } catch { /* Scope fence is already closed. */ }
    active.container.replaceChildren(); if (closeDialog && dialog.open) dialog.close();
  }
  function openProviderBilling(tenant, contractId, generation) {
    if (!PROVIDER_BILLING_ENABLED || state.view !== "subscriptions" || generation !== state.navigationGeneration
      || String(state.selectedId).toLowerCase() !== String(tenant.tenantId).toLowerCase()
      || typeof window.ServeSaasProviderBilling?.mount !== "function") return;
    const container = el("div", null, "domain-observation-container"); openDialog("Platform TEST billing", container);
    const active = {container,handle:null,disposed:false}; activeProviderBilling = active;
    const isCurrent = () => activeProviderBilling === active && !active.disposed && dialog.open === true && state.view === "subscriptions"
      && generation === state.navigationGeneration && String(state.selectedId).toLowerCase() === String(tenant.tenantId).toLowerCase();
    try {
      active.handle = window.ServeSaasProviderBilling.mount({enabled:true,container,tenantId:tenant.tenantId,contractId,
        planVersions:state.plans,isCurrent,request:(path,body) => request(path,body,false,isCurrent),
        onError:error => { if (error?.status === 401 && isCurrent()) { disposeProviderBilling(true); message("Sign in again to continue.",true); } }});
      if (!active.handle || typeof active.handle.dispose !== "function") throw new Error("Provider view unavailable");
    } catch { disposeProviderBilling(true); message("Provider billing is unavailable. Refresh the workspace.",true); }
  }
  function openDomainObservation(tenant, domain, generation) {
    if (!DOMAIN_OBSERVATION_ENABLED || generation !== state.navigationGeneration || state.view !== "domains"
      || String(state.selectedId).toLowerCase() !== String(tenant.tenantId).toLowerCase()
      || typeof window.ServeSaasDomainObservation?.mount !== "function") return;
    const container = el("div", null, "domain-observation-container");
    openDialog("Domain checks", container);
    const active = {container,handle:null,disposed:false};
    activeDomainObservation = active;
    const isCurrent = () => activeDomainObservation === active && !active.disposed && dialog.open === true && state.view === "domains"
      && generation === state.navigationGeneration && String(state.selectedId).toLowerCase() === String(tenant.tenantId).toLowerCase();
    try {
      active.handle = window.ServeSaasDomainObservation.mount({container,tenantId:tenant.tenantId,
        domainId:domain.domainId || domain.id,hostname:domain.hostname,enabled:true,
        request:(path,body) => request(path,body,true,isCurrent),
        onError:error => { if (error?.status === 401 && isCurrent()) { disposeDomainObservation(true); message("Sign in again to continue.",true); } }});
      if (!active.handle || typeof active.handle.dispose !== "function") throw new Error("Domain checks unavailable");
    } catch { disposeDomainObservation(true); message("Domain checks are unavailable. Refresh the workspace before trying again.",true); }
  }
  function platformPanel(tenant,generation) {
    const records=state.selected.domains||[];
    const owns=name=>records.find(d=>d.state==="claimed" && d.hostname===name);
    const suspended=tenant.state==="suspended";
    const canSave=!suspended&&state.selected.release?.website===true;
    const box=panel("ServeHotels web address","Use the shared ServeHotels domain. DNS and HTTPS are checked automatically.");
    box.node.className+=" platform-site";
    const active=()=>state.navigationGeneration===generation && state.view==="domains" &&
      state.selected?.tenant?.tenantId===tenant.tenantId;
    const group=el("div",null,"platform-site-fields"),actions=el("div",null,"button-row");
    const address=el("p",null,"platform-site-url");
    const label=field(group,{name:"siteLabel",label:"Subdomain",required:true,maxLength:63,
      placeholder:"royalpalace",default:tenant.propertySlug,
      hint:"Use letters, numbers and single hyphens. Enter the first part only."});
    label.autocomplete="off";label.spellcheck=false;label.autocapitalize="none";
    const valid=()=>/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(label.value.trim().toLowerCase()) &&
      /[a-z]/i.test(label.value) && label.value.length<=63;
    const name=()=>label.value.trim().toLowerCase()+".servehotels.xyz";
    const confirm=(preview,hostname=name())=>{
      if(!active())return;
      const part=hostname.split(".")[0];
      const form=el("form"),details=el("p",tenant.displayName+" · "+hostname,"scope-strip");
      form.append(details,el("p",preview?"Checks DNS, HTTPS and the deployed site. The trial reservation is rolled back. No website goes live.":
        "Reserve or verify this address for the selected business. Publishing and order acceptance stay unchanged.","gate-note"));
      const pwd=field(form,{type:"password",label:"Administrator password",name:"password",required:true,maxLength:256});
      pwd.autocomplete="current-password";
      const row=el("div",null,"button-row"),save=el("button",preview?"Confirm test":"Confirm setup","button");
      const cancel=button("Cancel",()=>dialog.close());
      const close=document.getElementById("dialog-close");
      save.type="submit";row.append(save,cancel);form.append(row);
      const status=el("p","","section-copy");status.setAttribute("role","status");form.append(status);
      const block=e=>{if(save.disabled)e.preventDefault();};
      dialog.addEventListener("cancel",block);
      dialog.addEventListener("close",()=>{dialog.removeEventListener("cancel",block);pwd.value="";},{once:true});
      form.addEventListener("submit",async e=>{
        e.preventDefault();
        if(save.disabled||!active()||!form.reportValidity())return;
        const payload={tenantId:tenant.tenantId,propertyId:String(tenant.propertyId),revision:tenant.revision,
          label:part,preview,password:pwd.value};
        pwd.value="";save.disabled=cancel.disabled=close.disabled=true;
        status.textContent="Checking DNS, HTTPS and website build…";
        try{
          const data=await request("/platform-site",payload,true,active);
          if(!active())return;
          if(data?.hostname!==hostname||data.preview!==preview||data.published!==false||!data.dns||!data.https||!data.build ||
              (!preview&&(!data.domainId||!data.ownershipCheckedAt)))throw Error("Incomplete verification");
          // A native close event clears the dialog body asynchronously. Replace
          // the test form in place, or finish closing before the scope refresh.
          if(!preview){
            await new Promise(resolve=>{
              dialog.addEventListener("close",resolve,{once:true});
              dialog.close();
            });
            if(!active())return;
            await navigate("domains",true);
          }
          if(state.view!=="domains"||state.selected?.tenant?.tenantId!==tenant.tenantId)return;
          const result=el("div"),next=el("div",null,"button-row");
          result.append(el("p","https://"+hostname,"scope-strip"),el("p","DNS verified · HTTPS verified · Website build matched","section-copy"),
            el("p",preview?"Test complete. No address or website changes were saved.":
              "Address saved. In Business Go Live, select this hostname in Release settings and review the website. Commercial activation is still OFF.","gate-note"));
          if(!preview)next.append(button("Business Go Live",()=>{dialog.close();navigate("goLive");},""));
          next.append(button("Done",()=>dialog.close()));result.append(next);
          openDialog(preview?"Setup test passed":"Website address ready",result);
        }catch(error){
          if(active()){status.textContent="";errorBox(form,C.safeError(error));}
        }finally{
          payload.password="";save.disabled=cancel.disabled=close.disabled=false;
        }
      });
      openDialog(preview?"Test website setup":"Set up website address",form);
    };
    const trial=button("Test setup",()=>confirm(true));
    const setup=button("Set up address",()=>confirm(false),"");
    const update=()=>{
      address.textContent=valid()?"https://"+name():"Enter a valid subdomain";
      trial.disabled=setup.disabled=!valid();
      setup.textContent=owns(name())?"Recheck address":"Set up address";
    };
    label.addEventListener("input",update);update();
    actions.append(trial);if(canSave)actions.append(setup);
    group.append(actions);box.body.append(group,address);
    if(!canSave)box.body.append(el("p",suspended?"Test only while suspended. Reactivate this business before reserving a website address.":
      "A website plan is required to save an address.","gate-note"));
    else box.body.append(el("p","Setup keeps the website private. Publish separately in Business Go Live.","section-copy"));
    return {node:box.node,recheck:canSave?hostname=>confirm(false,hostname):null};
  }
  async function domains() {
    const generation = state.navigationGeneration;
    setHeading("Website addresses", "Set up a ServeHotels address or verify your own domain.");
    await loadScope(); if (generation !== state.navigationGeneration || state.view !== "domains") return;
    const tenant = state.selected?.tenant;
    if (tenant?.managed === false) { preservedBusiness(); return; }
    const section = panel("Domain claims", "A claim never changes public DNS or grants public activation.", tenant ? button("+ Reserve hostname", () => actionForm("Reserve property hostname", [{ name: "hostname", label: "Hostname", required: true, default:state.selected.release?.legacyHostname, placeholder: "hotel.example.com" }, { name: "kind", label: "Domain type", options: ["custom", "platform"] }], async values => {
      if(tenant.legacyEnrolled && C.normalizedHost(values.hostname)!==state.selected.release.legacyHostname)
        throw Error("Use this business’s existing hostname.");
      if(!tenant.legacyEnrolled && /^[a-z0-9-]+\.servehotels\.xyz$/.test(C.normalizedHost(values.hostname)))
        throw Error("Use ServeHotels web address after private client approval to set up this subdomain automatically.");
      const response = await command("domains.claim", { tenantId: tenant.tenantId, propertyId: C.identity(tenant.propertyId), ...values, hostname: C.normalizedHost(values.hostname) });
      dialog.close(); await navigate("domains");
      if (response.dnsChallenge) { const review = el("div"); review.append(el("p", "Add this TXT value at _saas-verify."+values.hostname+". Keep the challenge for your records. This does not change routing.", "section-copy"), el("p", response.dnsChallenge, "scope-strip"), button("Done", () => dialog.close())); openDialog("Domain claim challenge", review); }
      message("Domain claim saved. Existing routing is unchanged.");
    }), "") : null);
    const platform=tenant?.managed && tenant.privateClient && !tenant.legacyEnrolled && !tenant.commercialActivation &&
      !tenant.isPubliclyActive && ["approved_for_test","suspended"].includes(tenant.state) ? platformPanel(tenant,generation) : null;
    const automatic=d=>platform && /^[a-z0-9-]+\.servehotels\.xyz$/.test(d.hostname);
    const fresh=d=>Math.abs(Date.now()-Date.parse(d.ownershipCheckedAt))<86400000;
    section.body.replaceWith(table(["Hostname", "State", "Ownership", "HTTPS", ""], state.selected?.domains || [], domain => [domain.hostname, badge(domain.state || domain.status), badge(fresh(domain)?"verified":"not_verified"), domain.tlsReady?badge("ready"):automatic(domain)&&fresh(domain)?"Recheck at release":badge("not_verified"), (() => {
      const actions = el("div",null,"button-row");
      if(automatic(domain) && platform.recheck) actions.append(button("Recheck address",()=>platform.recheck(domain.hostname),"secondary small"));
      else actions.append(button("Verify TXT",async()=>{
        const result=await mutation("domains.verify",{tenantId:tenant.tenantId,domainId:domain.domainId,simulation:false},"Verify ownership · "+domain.hostname);
        if(result){
          const check=result.observation;
          await navigate("domains");
          if(state.selected?.tenant?.tenantId!==tenant.tenantId||state.view!=="domains")return;
          const label=ok=>ok?"verified":"pending";
          message(domain.hostname+" · TXT verified · Platform routing "+label(check?.ingress)+
            " · TLS "+label(check?.tls)+" · Website build "+label(check?.build)+
            ". Observation only. No publication or routing changes.");
        }
      },"secondary small"));
      if(!tenant.privateClient)actions.append(button("Simulate review", () => actionForm("Simulate domain evidence review", [{ name: "evidenceRef", label: "Local test evidence reference", required: true, hint: "A descriptive reference to the disposable test evidence. This is not a live ownership verification." }], async values => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(values.evidenceRef));
      const evidenceDigest = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
      const result = await mutation("domains.verify", { tenantId: tenant.tenantId, domainId: domain.domainId || domain.id, evidenceDigest, simulation: true }, "Simulate domain review"); if (result) await navigate("domains");
    }, { note: "This local simulation records a test review only. Ownership, DNS and TLS remain NOT VERIFIED. No public traffic is activated." }), "secondary small"));
      if (tenant && DOMAIN_OBSERVATION_ENABLED && typeof window.ServeSaasDomainObservation?.mount === "function")
        actions.append(button("DNS checks", () => openDomainObservation(tenant,domain,generation),"secondary small"));
      return actions;
    })()])); content.replaceChildren(scopeSelector(() => navigate("domains")), ...(platform?[platform.node]:[]),section.node);
  }
  async function usage() {
    setHeading("Resource usage, grounded in real records.", "Tenant-scoped counts, with no write on every page view."); const usageData = await loadScope({extra:"usage.get"});
    if (state.selected?.tenant?.managed === false) { preservedBusiness(); return; }
    const section = panel("Resource usage", "These counts support reviewed resource limits; historical records remain intact.");
    if (state.selected?.tenant) { const data = usageData; const resources = Array.isArray(data.resources) ? data.resources : ["properties", "rooms", "outlets", "staff"].filter(key => data[key] !== undefined).map(key => ({ resource: key, used: typeof data[key] === "object" ? data[key].used : data[key], limit: data[key]?.limit })); section.body.replaceWith(table(["Resource", "Used", "Contract limit"], resources, item => [C.label(item.resource || item.name), item.used ?? item.count, item.limit ?? "Not assigned"])); }
    else section.body.append(empty("Choose a business", "Select a business to see its resource counts."));
    const records=Array.isArray(usageData?.resources)?usageData.resources:
      Object.entries(usageData||{}).map(([resource,item])=>({resource,used:item?.used,limit:item?.limit}));
    const high=records.filter(r=>Number(r.limit)>0&&Number(r.used??r.count)>=Number(r.limit)*0.8);
    if(high.length)section.node.append(el("p","At least 80% used · "+high.map(r=>C.label(r.resource||r.name)).join(", ")+". Review capacity before adding more.","gate-note"));
    content.replaceChildren(clientPortfolio(),scopeSelector(() => navigate("usage")), section.node);
  }
  async function support() {
    setHeading("Support access with clear boundaries.", "Explicit scope, an expiry and an accountable reason for every grant."); await loadScope(); const tenant = state.selected?.tenant;
    if (tenant?.managed === false) { preservedBusiness(); return; }
    const section = panel("Support grants", "A recorded grant does not create hidden operational access.", tenant ? button("+ Review grant", () => actionForm("Create a time-limited metadata grant", [{ name: "adminUserId", label: "Platform principal identity", required: true }, { name: "capability", label: "Narrow metadata scope", options: ["configuration.read", "usage.read", "readiness.read"] }, { name: "expiresAt", label: "Expires at (UTC)", required: true, placeholder: "2026-11-03T13:00:00Z", hint: "Must be in the future and within eight hours of server time." }, reason], async values => {
      const { capability, ...payload } = values;
      const result = await mutation("support.grant", { tenantId: tenant.tenantId, propertyId: C.identity(tenant.propertyId), ...payload, adminUserId: C.identity(payload.adminUserId), capabilities: [capability] }, "Review metadata grant"); if (result) await navigate("support");
    }, { note: "These grants cover control-plane metadata only and do not grant hotel operational access. Any future customer-data support access requires independent owner authorization and an approved scoped adapter." }), "") : null);
    const grants = state.selected?.supportGrants || [];
    section.body.replaceWith(table(["Scope", "Principal", "Expires", "State", ""], grants, grant => [Array.isArray(grant.capabilities) ? grant.capabilities.join(", ") : "Metadata", grant.adminUserId, grant.expiresAt, badge(grant.revokedAt ? "revoked" : "recorded"), button("Revoke", () => actionForm("Revoke support grant", [reason], async values => { const result = await mutation("support.revoke", { tenantId: tenant.tenantId, grantId: grant.grantId || grant.id, ...values }, "Revoke support grant"); if (result) await navigate("support"); }), "secondary small")])); content.replaceChildren(scopeSelector(() => navigate("support")), section.node);
  }
  async function audit() {
    setHeading("A durable record of platform decisions.", "Safe action evidence, scoped to the selected business."); const auditData = await loadScope({extra:"audit.list"});
    if (state.selected?.tenant?.managed === false) { preservedBusiness(); return; }
    const section = panel("Audit history", "Audit records preserve actor, scope, operation and timestamp without secrets.");
    const data = auditData || await command("audit.list", {}), rows = Array.isArray(data.events) ? data.events : data.audit || [];
    function operation(event){
      const a=event.after;
      if(a?.action!=="staffPermissions")return C.label(event.operation);
      const detail=el("details"),changes=el("div",null,"section-copy");
      const before=event.before?.rules||{},after=a.current||{};
      const from=a.staffId?before.rules||{}:before,to=a.staffId?after.rules||{}:after;
      const mode=x=>x===undefined?"Default":x?"ON":"OFF";
      for(const key of new Set([...Object.keys(from),...Object.keys(to)])){
        if(from[key]!==to[key])changes.append(el("div",C.label(key)+" · "+mode(from[key])+" → "+mode(to[key])));
      }
      detail.append(el("summary","Staff permissions · "+C.label(a.job)+(a.staffId?" #"+a.staffId:"")),changes);
      return detail;
    }
    section.body.replaceWith(table(["When", "Operation", "Actor", "Scope", "Outcome"], rows, event => [event.createdAt || event.timestamp, operation(event), event.actorId || event.actor || "Recorded actor", event.tenantId || "Platform", badge(event.outcome || "recorded")])); content.replaceChildren(scopeSelector(() => navigate("audit")), section.node);
  }
  function securityAction(action, enabled, ref, setup) {
    const meta={
      stage:["Set up two-step login","Continue","Confirm your password to create a new setup QR code."],
      activate:["Scan with your authenticator","Verify & turn on","Use Google Authenticator or another TOTP app. Confirm within ten minutes. Other sign-ins will end."],
      password:["Change password","Update & sign out","Use at least 12 characters and a new, unique password. All founder sessions for your account will end."],
      codes:["Replace recovery codes","Replace codes","Old recovery codes will stop working and your other sessions will end."],
      disable:["Turn off two-step login","Confirm turn off","Your authenticator and recovery codes will stop working. Your other sessions will end."],
      others:["Sign out other devices","Sign out others","Only this founder session will stay signed in."],
      revoke:["Sign out this device","Confirm sign-out","The selected device will need to sign in again."]
    }[action];
    const form=el("form",null,"founder-action");
    form.append(el("p",meta[2],"section-copy"));
    if(setup){
      const image=el("img"); image.src=setup.qr;image.alt="Authenticator setup QR";image.className="factor-qr";
      const detail=el("details");detail.append(el("summary","Enter a setup key instead"),el("code",setup.setup,"factor-key"));
      form.append(image,detail);
    }
    const current=field(form,{name:"password",type:"password",label:"Current password",required:true});
    current.autocomplete="current-password";
    let next,again,factor;
    if(action==="password"){
      next=field(form,{name:"newPassword",type:"password",label:"New password",required:true,maxLength:72});
      again=field(form,{name:"repeat",type:"password",label:"Repeat new password",required:true,maxLength:72});
      next.autocomplete=again.autocomplete="new-password";next.minLength=12;
    }
    if(enabled || setup){
      factor=field(form,{name:"code",type:"text",label:setup?"Six-digit authenticator code":"Authenticator or recovery code",
        maxLength:40,required:true,hint:setup?"Keep the setup key private.":"Use a fresh code. Each code works once."});
      factor.autocomplete="one-time-code";factor.spellcheck=false;
      if(setup)factor.inputMode="numeric";
    }
    const submit=el("button",meta[1],"button");submit.type="submit";
    form.append(submit);
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      if(next&&next.value!==again.value){errorBox(form,"The new passwords do not match.");return;}
      submit.disabled=true;
      const active=()=>dialog.open && form.isConnected;
      try{
        const data=await request("/security",{action,password:current.value,code:factor?.value.trim(),newPassword:next?.value,ref},true,active);
        if(action==="stage"){securityAction("activate",false,undefined,data);return;}
        if(action==="password"){
          localStorage.removeItem(TOKEN_KEY);dialog.close();location.replace("./");return;
        }
        if(data.codes){
          const box=el("div",null,"founder-action"),codes=el("div",null,"factor-codes");
          for(const c of data.codes)codes.append(el("code",c));
          const save=button("Download codes",()=>{
            const url=URL.createObjectURL(new Blob(["ServeHotels founder recovery codes\nStore offline. Each code works once.\n\n"+data.codes.join("\n")],{type:"text/plain"}));
            const a=el("a");a.href=url;a.download="ServeHotels-recovery-codes.txt";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
          },"secondary");
          box.append(el("p","Two-step login is on. Store these single-use codes safely offline. They will not be shown again.","gate-note"),
            codes,save,button("I saved my codes",()=>dialog.close(),""));
          openDialog("Save your recovery codes",box);
          dialog.addEventListener("close",()=>navigate("security"),{once:true});
        }else{dialog.close();await navigate("security");message(action==="disable"?"Two-step login is off.":"Updated your active sessions.");}
      }catch(error){
        if(active())errorBox(form,({
          TASK8_FACTOR_REJECTED:"Code invalid or already used. Wait for the next code or use a recovery code.",
          TASK8_FACTOR_CHANGED:"Setup expired or changed. Close this form and start again.",
          TASK8_PASSWORD_WEAK:"Choose a different, stronger password of 12 or more characters (maximum 72 bytes).",
          TASK8_FACTOR_THROTTLED:"Too many incorrect codes. Wait ten minutes before trying again."
        })[error.code] || C.safeError(error));
      }finally{
        for(const input of form.querySelectorAll("input"))input.value="";
        submit.disabled=false;
      }
    };
    openDialog(meta[0],form);
  }
  async function security(){
    setHeading("Account security","Manage your founder login and signed-in devices.");
    content.replaceChildren(el("p","Checking your security settings…","section-copy"));
    const data=await request("/security");
    const on=data.enabled===true;
    const factor=panel("Two-step login",on?"Enter a fresh authenticator code after your password.":"Protect this account with a code from your authenticator app.",
      el("span",on?"Enabled":"Not enabled","badge "+(on?"green":"amber")));
    const controls=el("div",null,"founder-actions");
    if(on){
      factor.body.append(el("p",data.remaining+" single-use recovery codes left.",data.remaining<=2?"warning":"section-copy"));
      controls.append(button("Replace recovery codes",()=>securityAction("codes",true),""),
        button("Turn off two-step login",()=>securityAction("disable",true)));
    }else controls.append(button("Set up authenticator",()=>securityAction("stage",false),""));
    controls.append(button("Change password",()=>securityAction("password",on)));
    factor.body.append(controls);
    const devices=panel("Active sessions","Only your founder sessions are listed. Times are in India.",
      data.sessions.length>1?button("Sign out other devices",()=>securityAction("others",on)):null);
    const date=d=>new Date(d).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"medium",timeZone:"Asia/Kolkata"});
    devices.body.replaceWith(table(["Device","Signed in","Last active","Access"],data.sessions,s=>[
      s.current?"This device":s.device||"Other device",date(s.started),date(s.lastSeen),
      s.current?el("span","Current","badge green"):button("Sign out",()=>securityAction("revoke",on,s.ref),"secondary small")
    ]));
    content.replaceChildren(factor.node,devices.node);
  }
  function editBilling(action,profile,tenant){
    const seller=action==="supplier", prior=profile[action]||{};
    const form=el("form",null,"founder-action gst-form"), grid=el("div",null,"form-grid");
    const title=seller?"Supplier details":"Client billing details";
    form.append(el("p",seller?"Platform-wide · Applies to future paid subscriptions for every business.":tenant.displayName+" · Use the address of the service recipient in India.","scope-strip"),grid);
    const add=(name,label,extra={},value=prior[name])=>field(grid,{name,label,required:true,...extra},value);
    const mode=add("mode",seller?"Supplier registration":"Client registration",{wide:true,options:[
      ["","Choose registration"],["regular","Regular GST registration"],["unregistered",seller?"Unregistered · receipts only":"Unregistered client"]
    ]});
    const company=add("name","Legal name",{maxLength:100,wide:true});
    const address=add("address","Full billing address, including city",{type:"textarea",maxLength:160,wide:true});
    const options=Object.entries(profile.states).sort(([a],[b])=>a.localeCompare(b)).map(([code,name])=>[code,code+" · "+name]);
    const stateField=add("state",seller?"Supplier state or UT":"Place of supply · state or UT",{options:[["","Choose state or UT"],...options]});
    const pin=add("pin","Postal PIN code",{maxLength:6});
    pin.inputMode="numeric";pin.pattern="[1-9][0-9]{5}";
    const email=add("email","Billing email",{type:"email",maxLength:100,wide:true,required:false});
    const gstin=add("gstin","GSTIN",{wide:true,maxLength:15,hint:"Check the registration on the GST portal. This form validates format, state and checksum."});
    const gstOnly=[gstin];
    let sac,rate,signatory,series,standard;
    if(seller){
      sac=add("sac","Service code (SAC)",{maxLength:6,hint:"Six digits starting with 99"});
      sac.pattern="99[0-9]{4}";sac.inputMode="numeric";
      rate=add("rate","Reviewed GST rate (%)",{maxLength:6,hint:"Must match the selected plan."},prior.rateBps?String(prior.rateBps/100):"");
      rate.inputMode="decimal";
      series=add("series","Invoice prefix",{maxLength:4,hint:"Reserve a unique 1–4 character series. Numbering restarts in April."});
      signatory=add("signatory","Authorised signatory",{maxLength:70,hint:"Sign the printed copy before delivery."});
      standard=add("standard","I verified regular domestic forward-charge billing. No IRN, special declaration or mandatory QR applies. I will handle exceptions separately.",
        {type:"checkbox",wide:true},false);
      gstOnly.push(sac,rate,series,signatory,standard);
    }
    const info=el("p","","gate-note");form.append(info);
    function toggle(){
      const active=mode.value==="regular";
      for(const input of gstOnly){input.disabled=!active;input.required=active;input.parentElement.hidden=!active;}
      info.textContent=active?(seller?"GST starts on new verified paid terms. Missing client details or a mismatched tax rate will block recording. Existing plans and invoices stay unchanged.":
        "The registration state must match the place of supply. Use this form for domestic clients outside SEZ arrangements."):
        seller?"Unregistered suppliers can only record zero-tax receipts.":"The client's recorded address determines the place of supply.";
    }
    mode.onchange=toggle;toggle();
    const checked=field(form,{type:"checkbox",label:seller?"I verified the supplier details and the effect on all businesses.":"I verified this domestic client’s name, registration and service address. No special tax treatment applies.",name:"confirmed",required:true});
    const password=field(form,{name:"password",type:"password",label:"Administrator password",required:true});
    password.autocomplete="current-password";
    const actions=el("div",null,"button-row"),submit=el("button",seller?"Save supplier":"Save client","button");
    submit.type="submit";actions.append(submit,button("Cancel",()=>dialog.close()));form.append(actions);
    const current=()=>form.isConnected&&dialog.open&&state.selectedId===tenant.tenantId;
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled||!form.reportValidity()||!current())return;
      submit.disabled=true;
      try{
        const details={name:company.value.trim(),address:address.value.trim().replace(/\s+/g," "),state:stateField.value,pin:pin.value.trim(),mode:mode.value};
        if(email.value.trim())details.email=email.value.trim();
        if(mode.value==="regular"){
          details.gstin=gstin.value.trim().toUpperCase();
          if(seller){
            if(!/^\d{1,3}(\.\d{1,2})?$/.test(rate.value.trim())||Number(rate.value)<=0||Number(rate.value)>100)
              throw Error("Enter a positive percentage with up to two decimal places.");
            Object.assign(details,{sac:sac.value.trim(),rateBps:Math.round(Number(rate.value)*100),
              series:series.value.trim().toUpperCase(),signatory:signatory.value.trim(),standard:standard.checked});
          }
        }
        const body={action,tenantId:tenant.tenantId,version:profile[action+"Version"],details,confirmed:checked.checked,password:password.value};
        password.value="";
        await request("/billing",body,false,current);
        if(!current())return;
        dialog.close();await navigate("billing");
        message(seller?"Supplier profile saved for future subscription billing.":"Saved billing details for "+tenant.displayName+".");
      }catch(error){
        if(current())errorBox(form,error.status?C.safeError(error):error.message);
      }finally{password.value="";submit.disabled=false;}
    };
    openDialog(title,form);
  }

  async function billing(){
    setHeading("Billing & GST","Manage ServeHotels subscription invoices. Hotel and restaurant guest bills stay separate.");
    content.replaceChildren(el("p","Loading billing details…","section-copy"));
    const hint=state.selectedId||state.tenants[0]?.tenantId;
    const get=id=>request("/billing?tenantId="+encodeURIComponent(id));
    const [,data]=await Promise.all([loadScope({plans:true}),hint?get(hint).catch(e=>({error:e})):null]);
    const t=state.selected?.tenant;
    const choose=scopeSelector(()=>navigate("billing"));
    content.replaceChildren(choose);
    if(!t||t.managed===false){content.append(empty("Select a managed business","Choose a business with a recorded enrollment."));return;}
    const profile=hint===t.tenantId?data:await get(t.tenantId);
    if(profile?.error){content.append(empty("Billing unavailable",C.safeError(profile.error)));return;}
    const {supplier,recipient}=profile;
    function card(action,heading,note){
      const d=profile[action];
      const box=panel(heading,note,button(action==="supplier"?"Edit supplier":"Edit client",()=>editBilling(action,profile,t),"secondary small"));
      if(!d){box.body.append(el("span","Not configured","badge amber"));return box.node;}
      box.body.classList.add("gst-identity");
      box.body.append(el("strong",d.name),el("span",d.address),el("span",d.state+" · "+profile.states[d.state]+" "+d.pin),
        el("span",d.gstin?"GSTIN "+d.gstin:"Unregistered","badge "+(d.gstin?"green":"")));
      if(d.email)box.body.append(el("span",d.email));
      if(d.sac)box.body.append(el("span","SAC "+d.sac+" · "+d.rateBps/100+"% GST · Series "+d.series),el("span","Signatory · "+d.signatory));
      return box.node;
    }
    const pair=el("div",null,"grid-two");
    pair.append(card("supplier","Supplier","One legal profile for ServeHotels."),card("recipient","Bill to",t.displayName));
    const eligible=state.plans.filter(p=>supplier?.mode==="regular"&&p.taxReviewed&&p.taxBps===supplier.rateBps&&p.currency==="INR"&&!p.retiredAt&&p.amountMinor>0);
    const review=panel("Invoice readiness","Review your next subscription before recording a payment.",pdfButton(t,null,{preview:true}));
    const notice=!supplier?"Start by entering the supplier’s legal details.":supplier.mode!=="regular"?"Receipts only. GST invoices require a registered supplier.":
      !recipient?"Add billing details for this business.":supplier.gstin===recipient.gstin?"The supplier and recipient have the same GSTIN. Check the client.":
      !eligible.length?"No priced plan matches "+supplier.rateBps/100+"% GST. Create a reviewed plan version in Plans & pricing.":null;
    if(notice)review.body.append(el("p",notice,"gate-note"));
    else{
      const local=supplier.state===recipient.state;
      const type=local?"CGST + "+(["04","26","31","35","38"].includes(supplier.state)?"UTGST":"SGST"):"IGST";
      review.body.append(el("p",type+" · Place of supply "+profile.states[recipient.state]+" · Reverse charge No","gate-note"));
      review.body.append(table(["Plan","Taxable value","GST","Total","Preview"],eligible,p=>{
        const tax=Number((BigInt(p.amountMinor)*BigInt(p.taxBps)+5000n)/10000n);
        return [p.name+" · "+C.label(p.interval),C.currency(p.amountMinor),C.currency(tax),C.currency(Number(p.amountMinor)+tax),
          pdfButton(t,null,{preview:true,planVersionId:p.planVersionId})];
      }));
    }
    const links=el("div",null,"button-row");
    links.append(button("Plans & pricing",()=>navigate("plans")),button("Subscriptions",()=>navigate("subscriptions"),""));
    review.body.append(links,el("p","Use Subscriptions to record a verified offline payment or renewal. Sign issued copies before delivery. Previews and TEST receipts never consume a GST number.","section-copy"));
    const history=panel("GST invoice register","Original amounts and identities are preserved. Use the supplier copy for your own records.");
    if(profile.issued.length)history.body.replaceWith(table(["Number","Date (IST)","GST","Total","Recipient","Supplier"],profile.issued,i=>{
      const item={invoiceId:i.id,number:i.number};
      return [i.number,new Date(i.issued).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}),C.currency(i.tax),C.currency(i.total),pdfButton(t,item),pdfButton(t,item,{duplicate:true})];
    }));
    else history.body.append(el("p","No GST invoices issued for this business.","section-copy"));
    content.append(pair,review.node,history.node);
  }
  function pdfButton(tenant,invoice,options={}){
    const caption=options.preview?(options.planVersionId?"Preview PDF":"Sample PDF"):options.duplicate?"Supplier copy":invoice?"Invoice PDF":"Handover PDF";
    const trigger=button(caption,async()=>{
      if(trigger.disabled)return;
      const generation=state.navigationGeneration;
      const current=()=>generation===state.navigationGeneration&&trigger.isConnected;
      trigger.disabled=true;trigger.textContent="Preparing…";
      try{
        const payload={tenantId:tenant.tenantId,kind:invoice?"invoice":"handover"};
        if(invoice)payload.invoiceId=invoice.invoiceId;
        if(options.preview){payload.kind="preview";if(options.planVersionId)payload.planVersionId=options.planVersionId;}
        if(options.duplicate)payload.copy="supplier";
        const data=await request("/document",payload,true,current);
        const file=new File([Uint8Array.from(atob(data.pdf),c=>c.charCodeAt(0))],
          ("ServeHotels-"+payload.kind+"-"+(options.duplicate?"supplier-":"")+(data.serial||invoice?.number||tenant.propertySlug||"client")).replace(/[^a-z0-9_-]/gi,"-")+".pdf",
          {type:"application/pdf"});
        const url=URL.createObjectURL(file);
        const box=el("div",null,"founder-action"),links=el("div",null,"founder-actions");
        const download=el("a","Download PDF","button");
        download.href=url;download.download=file.name;
        const open=el("a","Open / print","button secondary");open.href=url;open.target="_blank";open.rel="noopener";
        links.append(download,open);
        if(navigator.canShare?.({files:[file]}))links.append(button("Share PDF",async()=>{
          try{await navigator.share({files:[file],title:caption});}
          catch(e){if(e.name!=="AbortError")errorBox(box,"Sharing unavailable. Download the file instead.");}
        }));
        box.append(el("strong",options.preview&&!options.planVersionId?"Fictional sample":tenant.displayName),
          el("p",options.preview?"Preview only. No payment, issued invoice or series number.":data.serial?data.serial+" · Sign before delivery.":invoice?invoice.number:"Check business details before sharing this owner copy.","section-copy"),links);
        if(navigator.pdfViewerEnabled){
          const preview=el("iframe");preview.title=caption;preview.src=url;preview.className="founder-preview";box.append(preview);
        }
        openDialog(caption,box);
        dialog.addEventListener("close",()=>URL.revokeObjectURL(url),{once:true});
      }catch(error){if(current())message(error.status===403?"This document is not available for the selected business.":"Could not prepare the PDF. Refresh and try again.",true);}
      finally{trigger.disabled=false;trigger.textContent=caption;}
    },"secondary small");
    return trigger;
  }
  async function revenue(){
    setHeading("Subscription revenue","ServeHotels billing in INR. Guest orders and simulations are excluded.");
    const current=Number(new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"Asia/Kolkata"}).format(new Date()));
    const year=state.revenueYear||current, filter=el("select");
    filter.setAttribute("aria-label","Reporting year");
    for(let y=current;y>=Math.min(current-2,2026);y--)filter.add(new Option(String(y),String(y)));
    filter.value=String(year);
    filter.onchange=()=>{state.revenueYear=Number(filter.value);navigate("revenue");};
    content.replaceChildren(el("p","Loading revenue…","section-copy"));
    const data=await request("/revenue?year="+year);
    const months=data.months, monthName=i=>new Date(Date.UTC(2024,i-1,1)).toLocaleDateString("en-IN",{month:"short",timeZone:"UTC"});
    const sum=k=>months.reduce((a,v)=>a+v[k],0);
    const money=C.currency;
    const box=panel("Collections · "+year,"Receipt and credit dates use India Standard Time.",filter);
    function metrics(items){
      const grid=el("div",null,"founder-metrics");
      for(const [title,value,note] of items){
        const card=el("div");card.append(el("span",title),el("strong",value),el("small",note));grid.append(card);
      }
      return grid;
    }
    const now=panel("Current subscriptions","As of "+new Date(data.asOf).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"})+" · independent of the selected year");
    now.body.append(metrics([
      ["Monthly recurring",money(data.mrr),"Active paid terms before tax"],
      ["Annual run rate",money(data.arr),"Annualised plan value"],
      ["Paying clients",data.active,"Active paid coverage"],
      ["Payment pending",money(data.pending.reduce((a,x)=>a+x.amount,0)),data.pending.length+" pending plans · estimated with tax"]
    ]));
    if(data.pending.length){
      const details=el("details",null,"founder-pending");
      details.append(el("summary","Review pending plan amounts"),table(["Business","Expected"],data.pending,row=>[row.business,money(row.amount)]));now.body.append(details);
    }
    const gross=sum("gross"),credit=sum("credits");
    box.body.append(metrics([
      ["Gross receipts",money(gross),sum("receipts")+" recorded payments"],
      ["Tax collected",money(sum("tax")),"Included in gross receipts"],
      ["After credits",money(gross-credit),money(credit)+" in credits · includes tax"],
      ["New paying clients",sum("newPaid"),"First recorded payment"]
    ]));
    const trend=el("div",null,"founder-trend"),max=Math.max(1,...months.map(m=>m.gross));
    trend.setAttribute("aria-hidden","true");
    for(const m of months){
      const col=el("div"),bar=el("span");
      bar.style.height=(m.gross*100/max)+"%";col.title=monthName(m.month)+" · "+money(m.gross);
      col.append(bar,el("small",monthName(m.month)));trend.append(col);
    }
    box.body.append(gross?trend:el("p","No paid subscription receipts in "+year+".","gate-note"));
    const detail=panel("Monthly collections","Recorded subscription receipts and credits. Trial and complimentary plans do not count as paid clients.");
    detail.body.replaceWith(table(["Month","Gross","Tax","Credits","After credits","New clients"],months,m=>[
      monthName(m.month),money(m.gross),money(m.tax),money(m.credits),money(m.gross-m.credits),m.newPaid]));
    content.replaceChildren(now.node,box.node,detail.node);
  }
  function showLogin() {
    document.body.classList.add("founder-login");
    setHeading("Sign in to ServeHotels", "One administrator account for all your businesses.");
    notice.hidden = true;
    const form = el("form", null, "panel founder-form");
    form.id = "adminLoginForm";
    const email = field(form,{name:"email",type:"email",label:"Administrator email",required:true});
    email.autocomplete = "username";
    const password = field(form,{name:"password",type:"password",label:"Password",required:true});
    password.autocomplete = "current-password";
    const submit = el("button","Sign in","button");
    submit.type = "submit";
    const extra=el("details");
    extra.append(el("summary","Use two-step login"));
    const factor=field(extra,{name:"code",label:"Authenticator or recovery code",maxLength:40});
    factor.autocomplete="one-time-code";factor.spellcheck=false;
    form.append(extra,submit);
    form.onsubmit = async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        const response = await (window.serveFetch || fetch)(API+"/auth/login",{
          method:"POST", credentials:"include", cache:"no-store",
          headers:{"Content-Type":"application/json"},
          body:JSON.stringify({email:email.value.trim(),password:password.value,code:factor.value.trim()||undefined})
        });
        const data = await response.json();
        if(data.code==="FACTOR_REQUIRED"||data.code==="FACTOR_INVALID"){
          extra.open=true;factor.required=true;
          errorBox(form,data.code==="FACTOR_REQUIRED"?"Enter the code from your authenticator or a recovery code.":"Code incorrect or already used. Try a fresh code.");
          factor.value="";factor.focus();return;
        }
        password.value = "";
        if (!response.ok || !data.token) {
          errorBox(form,response.status === 429 ? "Too many attempts. Please try again later." : "Sign-in failed. Check your administrator email and password.");
          return;
        }
        localStorage.setItem(TOKEN_KEY,data.token);
        document.body.classList.remove("founder-login");
        await navigate("overview");
      } catch { errorBox(form,"Unable to connect. Check your connection and try again."); }
      finally { submit.disabled = false; factor.value="";if(!factor.required||!form.isConnected)password.value=""; }
    };
    content.replaceChildren(form);
    email.focus();
  }
  async function signOut() {
    const token = localStorage.getItem(TOKEN_KEY);
    invalidateDomainView();
    const control = document.getElementById("founderLogout");
    control.disabled = true;
    try {
      const res = await (window.serveFetch || fetch)(API+"/auth/logout", {
        method:"POST",credentials:"include",cache:"no-store",
        headers:{"X-Auth-Intent":"session-logout",...(token ? {Authorization:"Bearer "+token} : {})}
      });
      if (!res.ok && res.status!==401) throw new Error();
      localStorage.removeItem(TOKEN_KEY);
      location.replace("./");
    } catch {
      message("Session sign-out could not be confirmed. Reconnect and try again.", true);
      control.disabled = false;
    }
  }
  function releaseRequest(tenant, title, help, data, nextState=tenant.state) {
    const publish=data?.action==="publish";
    const confirmation=publish?[
      {name:"hostname",label:"Type "+data.hostname+" to confirm",required:true},
      {name:"ownerApproved",label:"I verified owner approval for this hostname and order setting",type:"checkbox",required:true}
    ]:[];
    actionForm(title,[...confirmation,{...reason,hint:"At least 8 characters. Do not enter credentials."}],async values=>{
      if (publish && (values.hostname!==data.hostname || values.ownerApproved!==true)) {
        throw new Error("Confirm the exact hostname and owner approval.");
      }
      if (values.reason.length<8) throw new Error("Give a reason of at least 8 characters.");
      const result = await mutation("lifecycle.transition",{
        tenantId:tenant.tenantId, revision:tenant.revision, state:nextState, reason:values.reason,
        ...(data ? {release:{...data,propertyId:String(tenant.propertyId),...(publish?{ownerApproved:true,commercialActivation:true}:{})}} : {})
      }, title+" · "+tenant.displayName+" / "+tenant.propertySlug);
      if (result) {
        message(C.releaseNotice(tenant,result,title,data?.action));
        await navigate(state.view);
      }
    },{note:tenant.displayName+" · "+tenant.propertySlug+" — "+help,submit:"Review change"});
  }
  // Only touched overrides are submitted, so untouched customisations stay intact.
  function websiteAppearance(section, saved, changes) {
    const fields={
      "typography.preset": [
        "default",
        "system"
      ],
      "layout.containerPreset": [
        "default",
        "compact",
        "wide"
      ],
      "buttons.preset": [
        "default",
        "solid",
        "crisp"
      ],
      "radius.base": "px",
      "radius.small": "px",
      "loadingScreen.logoPrimaryText": 40,
      "loadingScreen.logoSecondaryText": 80,
      "loadingScreen.tagline": 160,
      "loadingScreen.backgroundColor": "color",
      "loadingScreen.accentColor": "color",
      "loadingScreen.textColor": "color",
      "aiAssistant.enabled": "boolean",
      "aiAssistant.title": 160,
      "aiAssistant.intro": 320,
      "aiAssistant.tone": [
        "default",
        "friendly",
        "formal"
      ],
      "aiAssistant.examplePrompt": 160,
      "content.navLabels.about": 80,
      "content.navLabels.menu": 80,
      "content.navLabels.rooms": 80,
      "content.navLabels.gallery": 80,
      "content.navLabels.events": 80,
      "content.navLabels.testimonials": 80,
      "content.navLabels.contact": 80,
      "content.navLabels.reservation": 80,
      "content.menuCategories.starters": 80,
      "content.menuCategories.mains": 80,
      "content.menuCategories.desserts": 80,
      "content.menuCategories.drinks": 80,
      "content.menuSection.eyebrow": 320,
      "content.menuSection.title": 320,
      "content.menuSection.subtitle": 320,
      "content.menuSection.fullEyebrow": 320,
      "content.menuSection.fullTitle": 320,
      "content.menuSection.fullSubtitle": 320,
      "content.menuSection.viewFullMenu": 320,
      "content.ctaLabels.heroPrimary": 160,
      "content.ctaLabels.heroReservation": 160,
      "content.ctaLabels.aboutReservation": 160,
      "content.ctaLabels.cartButton": 160,
      "content.ctaLabels.menuScrollHint": 160,
      "content.ctaLabels.loadMore": 160,
      "content.ctaLabels.loadMoreHint": 160,
      "content.footerLabels.exploreHeading": 160,
      "content.footerLabels.about": 160,
      "content.footerLabels.menu": 160,
      "content.footerLabels.gallery": 160,
      "content.footerLabels.events": 160,
      "content.footerLabels.reviews": 160,
      "content.footerLabels.reservationsHeading": 160,
      "content.footerLabels.bookTable": 160,
      "content.footerLabels.privateDining": 160,
      "content.footerLabels.contact": 160,
      "content.footerLabels.openingHoursHeading": 160,
      "content.footerLabels.findUsHeading": 160,
      "content.footerLabels.copyrightSuffix": 160
    };
    const titles = { typography:"Type, buttons & layout",layout:"Type, buttons & layout",buttons:"Type, buttons & layout",radius:"Type, buttons & layout",
      aiAssistant:"Website assistant",loadingScreen:"Loading screen",navLabels:"Navigation links",
      menuSection:"Menu headings",menuCategories:"Menu categories",ctaLabels:"Buttons & hints",footerLabels:"Footer links"};
    const groups=new Map();
    for (const [key,kind] of Object.entries(fields)) {
      const [,group,name]=key.match(/(?:^|\.)([^.]+)\.([^.]+)$/);
      const title=titles[group];
      if (!groups.has(title)) {
        const box=el("details",null,"appearance-group"), area=el("div",null,"form-grid");
        box.append(el("summary",title),area);section.append(box);groups.set(title,area);
      }
      const current=saved?.[key], choices=Array.isArray(kind);
      const label=C.label((name==="preset" ? group : group==="radius" ? name+" corner radius" : name).replace(/([A-Z])/g," $1"));
      const spec={name:key,label};
      let value=current;
      if (choices) {spec.options=kind;value=kind.includes(current)?current:kind[0];}
      else if (kind==="boolean") {spec.type="checkbox";value=current!==false;}
      else if (kind==="color") {spec.type="color";value=/^#[0-9a-f]{6}$/i.test(current)?current:"#ffffff";}
      else if (kind==="px") {spec.type="number";spec.max=99;spec.hint="Pixels";value=/^[0-9]{1,2}px$/.test(current)?parseInt(current,10):"";}
      else {spec.maxLength=kind;spec.placeholder="Use default";if (kind>160) spec.type="textarea";}
      const control=field(groups.get(title),spec,value);
      const update=()=>{
        if (kind==="px" && control.value==="") delete changes[key];
        else changes[key]=kind==="boolean" ? control.checked : kind==="px" ? control.value+"px" : control.value.trim();
      };
      control.addEventListener("input",update);
      control.addEventListener("change",update);
    }
  }
  // Only changed values are sent. A blank inherited field must never overwrite a live profile.
  function websiteContent(host,config) {
    const saved=config.editor.content, readers=new Map();
    const group=(name,note)=>{
      const box=el("details",null,"appearance-group"), grid=el("div",null,"form-grid web-content");
      box.append(el("summary",name));
      if(note)box.append(el("p",note,"section-copy"));
      box.append(grid);host.append(box);
      return grid;
    };
    function watch(key,read){
      const before=JSON.stringify(read());
      readers.set(key,()=>{const v=read();return before===JSON.stringify(v)?undefined:v;});
    }
    function input(grid,key,label,size=160,type="text",hint=""){
      const control=field(grid,{name:key,label,maxLength:size,type,hint,wide:type==="textarea"||type==="url"},saved[key]||"");
      if(type==="url")control.placeholder="https://";
      watch(key,()=>control.value.trim());
      return control;
    }
    const lines=(grid,key,label,size,defaults=[])=>{
      const box=field(grid,{name:key,label,type:"textarea",wide:true,maxLength:12000,hint:"One entry per line"},
        (saved[key]||defaults).join("\n"));
      watch(key,()=>box.value.split("\n").map(s=>s.trim()).filter(Boolean));
    };
    function list(grid,key,label,columns,max) {
      const wrap=el("section",null,"wide content-list"), rows=el("div"), items=[];
      const add=button("Add "+label,()=>append({}));
      function append(item){
        const row=el("div",null,"form-grid content-item"),inputs={};
        for(const [name,title,size] of columns){
          inputs[name]=field(row,{name:key+"."+name,label:title,maxLength:size,wide:size>320,
            type:size>320?"textarea":"text",hint:name==="icon"?"Example • fas fa-star":""},item[name]??"");
        }
        const entry={row,inputs};
        items.push(entry);
        row.append(button("Remove "+label,()=>{
          items.splice(items.indexOf(entry),1); row.remove();add.disabled=false;
        },"secondary small"));
        rows.append(row);add.disabled=items.length>=max;
      }
      for(const item of saved[key]||[])append(item);
      wrap.append(rows,add);grid.append(wrap);
      watch(key,()=>items.map(({inputs})=>Object.fromEntries(Object.entries(inputs).map(([k,c])=>[k,c.value.trim()]))));
    }
    const heading=(grid,key)=>{
      input(grid,key+".eyebrow","Short introduction");
      input(grid,key+".title","Section title",200);
      input(grid,key+".subtitle","Description",600,"textarea");
    };
    const brand=group("Brand images & hero","Use public HTTPS image links you have permission to display. The owner can also upload a logo and banner from Business settings.");
    input(brand,"branding.logoTextSecondary","Second logo text");
    input(brand,"branding.logoUrl","Logo image URL",2000,"url");
    input(brand,"hero.titleLine2","Headline • line 2");
    input(brand,"hero.titleLine3","Headline • line 3");
    input(brand,"hero.backgroundImageUrl","Banner image URL",2000,"url");
    input(brand,"hero.backgroundImageAlt","Banner image description",300);
    list(brand,"hero.stats","statistic",[["value","Value",80],["label","Label",120]],8);
    const about=group("About & highlights");
    input(about,"about.eyebrow","Short introduction");input(about,"about.title","About title",200);
    lines(about,"about.paragraphs","Story paragraphs");
    for(const k of ["primary","secondary"]){
      input(about,"about."+k+"ImageUrl",C.label(k)+" photo URL",2000,"url");
      input(about,"about."+k+"ImageAlt","Photo description",300);
    }
    list(about,"about.features","highlight",[["icon","Icon",75],["title","Title",160],["value","Detail",320]],12);
    const events=group("Events & packages");heading(events,"events");
    lines(events,"theme.guest.eventTypes","Event choices",80,["Wedding","Anniversary","Birthday"]);
    const more=group("Guest forms & section headings","Optional questions appear above the submit button. Answers go into the existing staff notes or message. Avoid sensitive personal information.");
    for(const [key,label] of [
      ["galleryTitle","Gallery heading"],["galleryIntro","Gallery introduction"],
      ["reviewsTitle","Reviews heading"],["reviewsIntro","Reviews introduction"],
      ["eventsQuestion","Extra event question"],["contactQuestion","Extra contact question"],
      ["contactSuccess","Contact confirmation"],["eventSuccess","Event confirmation"],
      ...(config.food?[["reservationQuestion","Extra reservation question"],["cartTitle","Cart heading"],
        ["orderHint","Order note hint"],["addressHint","Delivery address hint"]]:[]),
      ...(config.rooms?[["roomsTitle","Rooms heading"],["roomsIntro","Rooms introduction"],["roomsDescription","Rooms description"]]:[])
    ])input(more,"theme.guest."+key,label,key.endsWith("Question")?80:240);
    list(events,"events.cards","event",[["icon","Icon",75],["title","Event name",160],["text","Description",600]],12);
    if(config.food){
      const grid=group("Table reservations","Automatic follows business and restaurant hours. Without saved hours it uses 6–10 PM. Custom times are also limited to opening hours. The last start time is included if open.");
      heading(grid,"reservation");
      const key="reservation.schedule",s=saved[key]||{};
      const mode=field(grid,{name:"slotMode",label:"Availability",options:[["auto","Automatic"],["custom","Custom range"]]},s.mode||"auto");
      const step=field(grid,{name:"slotStep",label:"Interval",options:[15,30,60].map(n=>[String(n),n+" minutes"])},s.interval||30);
      const start=field(grid,{name:"slotStart",type:"time",label:"First start time",required:true},s.start||"18:00");
      const end=field(grid,{name:"slotEnd",type:"time",label:"Last start time",required:true},s.end||"22:00");
      mode.onchange=()=>{start.disabled=end.disabled=mode.value==="auto";};mode.onchange();
      watch(key,()=>({mode:mode.value,interval:Number(step.value),start:start.value,end:end.value}));
      lines(grid,"reservation.guestGroups","Guest groups",80,["1 Guest","2 Guests","3 Guests","4 Guests","5 Guests","6 Guests","7–10 Guests","10+ Guests (Contact Us)"]);
      lines(grid,"reservation.occasions","Occasions",80,["Anniversary","Birthday","Business Dinner","Date Night","Other"]);
      input(grid,"reservation.success","Confirmation message",240);
    }
    const contact=group("Contact, map & social links","Use a Google Maps directions link and a Google Maps embed URL. Paste the URL only.");
    heading(contact,"contact_section");
    input(contact,"contact.phone","Public phone",26,"tel");input(contact,"contact.email","Public email",254,"email");
    input(contact,"contact.address","Street address",320);input(contact,"location.city","City",100);
    input(contact,"location.state","State",100);input(contact,"location.mapLink","Directions URL",2000,"url");
    input(contact,"location.mapEmbedUrl","Google Maps embed URL",2000,"url");
    for(const k of ["facebook","instagram","youtube"])input(contact,"social."+k,C.label(k)+" URL",2000,"url");
    input(contact,"footer.description","Footer description",1200,"textarea");
    for(const [page,title] of [["home","Homepage"],["menu","Full menu"],["rooms","Rooms"]]){
      if((page==="menu"&&!config.food)||(page==="rooms"&&!config.rooms))continue;
      const grid=group(title+" · SEO & sharing","Blank fields use the website defaults. Sharing previews depend on the receiving app.");
      const k="theme.seo."+page+".";
      input(grid,k+"title","Page title",120);input(grid,k+"keywords","Keywords",300);
      input(grid,k+"description","Search description",320,"textarea");
      input(grid,k+"image","Social preview image URL",2000,"url");
    }
    list(group("Extra information pages","Add plain-text pages such as directions, policies or FAQs. Links appear in the homepage footer."),
      "theme.pages","page",[["title","Page title",80],["body","Page text",3000]],8);
    return ()=>{
      const result={};
      for(const [key,read] of readers){
        const v=read();if(v===undefined)continue;
        if(typeof v==="string"&&v&&(key.endsWith("Url")||key==="location.mapLink"||key.endsWith(".image")||key.startsWith("social."))){
          if(!v.startsWith("https://"))throw Error("Use an HTTPS URL for "+key+".");
          if(key==="location.mapEmbedUrl"&&!/^https:\/\/(www\.|maps\.)?google\.com\/maps[/?]/.test(v))throw Error("Use the Google Maps embed URL only.");
        }
        if(Array.isArray(v)){
          if(key.startsWith("reservation.")&&(!v.length||new Set(v).size!==v.length||v.length>20||v.some(x=>x.length>80)))
            throw Error("Provide 1–20 unique group sizes or occasions, up to 80 characters each.");
          if(key==="theme.guest.eventTypes"&&(!v.length||new Set(v).size!==v.length||v.length>20||v.some(x=>x.length>80||x.length<2)))
            throw Error("Use up to 20 unique event choices of 2–80 characters each.");
          if(key==="about.paragraphs"&&(v.length>12||v.some(x=>x.length>2000)))throw Error("Use at most 12 story paragraphs of up to 2,000 characters.");
          if(v.some(x=>typeof x==="object"&&(("title" in x&&!x.title)||("body" in x&&!x.body)||("label" in x&&(!x.label||!x.value)))))
            throw Error("Complete or remove unfinished entries in "+key+".");
        }
        if(/[<>]/.test(JSON.stringify(v)))throw Error("Use plain text without HTML in "+key+".");
        result[key]=v;
      }
      return result;
    };
  }
  function recoverOwner(tenant) {
    actionForm("Recover owner PIN",[
      {name:"identityChecked",label:"I verified the owner independently against the original onboarding records",type:"checkbox",required:true,wide:true},
      {name:"password",label:"Administrator password",type:"password",required:true}
    ],async(values,form)=>{
      const password=form.elements.password;
      let result;
      try {
        result=await request("/owner-recovery",{tenantId:tenant.tenantId,propertyId:String(tenant.propertyId),
          password:password.value,identityChecked:values.identityChecked});
      } finally { password.value="";values.password=""; }
      if(!dialog.open||!form.isConnected)return;
      const box=el("div");
      box.append(el("p",tenant.propertySlug+" · Valid once until "+new Date(result.expiresAt).toLocaleTimeString(),"scope-strip"),
        el("p","Give this code directly to the verified owner through an approved private channel. They must choose Forgot owner PIN and set a new PIN. Closing this window removes the code.","section-copy"));
      const code=field(box,{label:"One-time recovery code",name:"recoveryCode",wide:true},result.code);
      code.readOnly=true;code.autocomplete="off";
      box.append(button("Done",()=>dialog.close()));
      openDialog("Owner recovery approved",box);
      const timer=setTimeout(()=>{if(box.isConnected)dialog.close();},Math.max(0,Date.parse(result.expiresAt)-Date.now()));
      dialog.addEventListener("close",()=>{clearTimeout(timer);code.value="";},{once:true});
    },{submit:"Issue recovery code",note:tenant.displayName+" · "+tenant.propertySlug+
      ". This signs out the owner and blocks PIN login until setup is complete. If a code expires, issue a replacement. Never use recently edited business contact details to verify ownership."});
  }
  function staffControls(tenant){
    let openHandler=()=>load();
    const open=button("Manage staff access",()=>openHandler());
    const panelView=panel("Staff & manager permissions","Set limits for a job or change one employee’s access at this property.",open);
    const host=panelView.body;
    const current=()=>host.isConnected && tenant===state.selected?.tenant;
    const scope={tenantId:tenant.tenantId,propertyId:String(tenant.propertyId)};
    let sequence=0;
    async function load(target="role:manager",saved=false){
      const ticket=++sequence;
      open.disabled=true;
      host.textContent="Loading staff permissions…";
      try{
        const data=await request("/staff-access",scope,true,current);
        if(!current()||ticket!==sequence)return;
        if(data.tenantId!==scope.tenantId||data.propertyId!==scope.propertyId)throw Error("Scope changed");
        const {tasks,presets,members,etag}=data, {roles={},staff={}}=data.rules;
        const choices=el("select"),bar=el("div",null,"staff-rule-tools"),summary=el("div",null,"section-copy");
        const roleList=el("optgroup"),staffList=el("optgroup");
        roleList.label="Job rules";staffList.label="Individual employee";
        const grid=el("div",null,"staff-rule-grid"),feedback=el("p",null,"section-copy");
        const actions=el("div",null,"button-row");
        const review=button("Review staff changes",approve,"");
        const reset=button("Discard changes",()=>select(chosen));
        const search=el("input");search.type="search";search.placeholder="Find a permission";
        choices.setAttribute("aria-label","Job or employee");
        search.setAttribute("aria-label","Find a permission");
        feedback.setAttribute("role","status");
        for(const job of Object.keys(presets)){
          const n=members.filter(x=>x.job===job&&x.active).length;
          roleList.append(new Option(C.label(job)+" · "+n+" active","role:"+job));
        }
        for(const x of members)staffList.append(new Option(x.name+" · "+C.label(x.job)+" #"+x.id+(x.active?"":" · Inactive"),"staff:"+x.id));
        choices.append(roleList,staffList);
        bar.append(choices,search);
        actions.append(review,reset);
        host.replaceChildren(bar,summary,grid,feedback,actions);
        host.classList.add("staff-rule-editor");
        open.textContent="Close";
        let chosen,member,job,original,values,labels,changed,group;
        const boxes=new Map();
        const describe=k=>values[k]===undefined?"Default":values[k]?"ON":"OFF";
        function select(key){
          choices.value=key;
          if(!choices.value)choices.value=roleList.firstChild.value;
          chosen=choices.value;
          member=members.find(x=>"staff:"+x.id===chosen);
          job=member?.job||chosen.slice(5);
          group=member?[member]:members.filter(x=>x.job===job&&x.active);
          const prior=member?staff[member.id]:null;
          original=member?prior?.rules||{}:roles[job]||{};
          values={...original};
          // A former job cannot carry personal grants over to the new job.
          if(member&&prior&&prior.job!==job)values=Object.fromEntries(Object.entries(values).filter(([,v])=>v===false));
          labels=Object.keys(tasks).filter(k=>!tasks[k][2]||tasks[k][2]===job);
          search.value="";grid.replaceChildren();boxes.clear();
          summary.textContent=(member?"Default follows the job and owner assignment. Job OFF cannot be overridden. ":
            "Job rules apply to current and future staff. Default follows the owner’s assignment. Individual OFF still applies. ")+
            "Plan and business restrictions always apply. Owner-only actions stay protected.";
          for(const k of labels){
            const row=el("label",null,"staff-rule-row"),copy=el("span"),status=el("small"),control=el("select");
            control.setAttribute("aria-label",tasks[k][0]);
            const parent=tasks[k][1];
            copy.append(el("strong",tasks[k][0]),status);
            if(parent)copy.append(el("small","Requires "+tasks[parent][0].toLowerCase()));
            control.add(new Option("Default",""));
            control.add(new Option("ON","on"));control.add(new Option("OFF","off"));
            control.value=values[k]===true?"on":values[k]===false?"off":"";
            control.onchange=()=>{
              if(control.value==="")delete values[k];else values[k]=control.value==="on";
              if(values[k]===true){
                for(let p=tasks[k][1];p;p=tasks[p][1]){
                  if(member&&roles[job]?.[p]===true&&values[p]!==false)continue;
                  values[p]=true;boxes.get(p).control.value="on";
                }
              }
              if(values[k]===false)for(const child of labels){
                for(let p=tasks[child][1];p;p=tasks[p][1]){
                  if(p===k&&values[child]===true){delete values[child];boxes.get(child).control.value="";}
                }
              }
              update();
            };
            row.append(copy,control);grid.append(row);boxes.set(k,{row,status,control});
          }
          update();
        }
        function update(){
          changed=Object.keys(tasks).filter(k=>values[k]!==original[k]);
          const rule=member?roles[job]||{}:values;
          function locked(k){return rule[k]===false||!!(tasks[k][1]&&locked(tasks[k][1]));}
          function enabled(x,k){
            const local=member?values:staff[x.id]?.rules||{};
            const parent=tasks[k][1];
            if(locked(k)||local[k]===false||(parent&&!enabled(x,parent)))return false;
            return rule[k]===true || x.assigned.includes(k) ||
              (local[k]===true&&(!!member||staff[x.id]?.job===job));
          }
          for(const [k,{row,status,control}] of boxes){
            const blocked=member&&locked(k);
            control.options[1].disabled=!!blocked;
            row.dataset.mode=control.value;
            row.hidden=!tasks[k][0].toLowerCase().includes(search.value.toLowerCase().trim());
            const count=group.filter(x=>enabled(x,k)).length;
            status.textContent=blocked?"Blocked by job rule":member?"Staff permission · "+(count?"ON":"OFF"):
              group.length?count+" of "+group.length+" active staff allowed":"No active staff in this job";
          }
          review.disabled=reset.disabled=changed.length===0;
          const none=[...boxes.values()].every(item=>item.row.hidden);
          feedback.textContent=none?"No matching permission. Clear the search to see all tasks.":changed.length?changed.length+" changed · Review before saving.":saved?"Staff permissions saved and reloaded.":"No unsaved changes.";
        }
        async function approve(){
          if(!current()||!changed.length)return;
          const name=choices.selectedOptions[0].textContent;
          const change={propertyId:scope.propertyId,etag,job,...(member?{staffId:member.id}:{}),rules:{...values}};
          const list=changed.map(k=>tasks[k][0]+" → "+describe(k)).join(" · ");
          actionForm("Review staff permissions",[reason],async input=>{
            if(input.reason.length<8)throw Error("Give a reason of at least 8 characters.");
            if(!current())throw Error("Refresh this business and try again.");
            const result=await mutation("lifecycle.transition",{tenantId:scope.tenantId,staffAccess:change,reason:input.reason},
              "Save staff permissions · "+tenant.displayName+" / "+tenant.propertySlug+" · "+name);
            if(!result||!current())return;
            if(result.revision===Number(tenant.revision)+1)tenant.revision=result.revision;
            message("Staff permissions saved for "+name+".");
            await load(chosen,true);
          },{note:tenant.displayName+" · "+name+" · "+list+". "+group.filter(x=>x.active).length+
            " active staff in scope will need to sign in again. Check pending offline tickets first.",submit:"Continue to confirmation"});
        }
        choices.onchange=()=>{
          if(changed.length&&!confirm("Discard unsaved staff changes?")){choices.value=chosen;return;}
          saved=false;select(choices.value);
        };
        search.oninput=update;
        select(target);
        openHandler=()=>{
          if(changed.length&&!confirm("Discard unsaved staff changes?"))return;
          host.replaceChildren();open.textContent="Manage staff access";openHandler=()=>load();
        };
      }catch(error){
        if(current())host.textContent="Staff access unavailable. Refresh the business and check administrator permissions.";
        open.textContent="Retry";openHandler=()=>load();
      }finally{if(current()&&ticket===sequence)open.disabled=false;}
    }
    return panelView.node;
  }
  async function permissions() {
    setHeading("Business permissions","Manage owner access, staff permissions and creation limits for one business.");
    await loadScope();
    const detail=state.selected, tenant=detail?.tenant, resources=detail?.resources;
    if (tenant?.managed===false) return preservedBusiness();
    const legacy=tenant?.legacyEnrolled===true;
    if(legacy&&!detail.release?.editor?.legacy)return enrolledBusiness(tenant);
    content.replaceChildren(scopeSelector(()=>navigate("permissions")));
    if (!tenant || !resources) {
      content.append(empty("Select a managed business","Complete the business setup to manage its permissions."));
      return;
    }
    const approved=tenant.state==="approved_for_test";
    const info=panel(tenant.displayName,tenant.propertySlug+" · "+C.label(tenant.businessType),badge(tenant.privateClient && tenant.state==="approved_for_test" ? "private_client" : tenant.state));
    const shortcuts=el("div",null,"button-row");
    if(approved&&!legacy)shortcuts.append(button("Recover owner PIN",()=>recoverOwner(tenant),"secondary"));
    if(!legacy)shortcuts.append(button("Operations & reports",()=>{state.step=approved?"operations":"activation";navigate("onboarding");}));
    else info.body.append(el("p","Website permissions apply to the verified owner. Manage staff separately below. Neither action changes commercial activation.","gate-note"));
    shortcuts.append(button("Website & promotions",()=>navigate("website")),button("Business Go Live",()=>navigate("goLive")));
    info.body.append(shortcuts);
    content.append(info.node);
    if(approved)content.append(staffControls(tenant));
    const box=panel("Owner self-service","Turning off a catalogue section blocks editing. Existing products, photos, bookings and staff remain intact.");
    content.append(box.node);
    const form=el("form"), inputs={};
    const definitions={
      items:["Menu items","Single dishes, excluding combos"],
      categories:["Categories","All categories, including hidden ones"],
      combos:["Combo offers","Choose at least two different dishes"],
      gallery:["Gallery","Website photo entries"],
      rooms:["Add rooms","All physical rooms, including inactive rooms"],
      staff:["Add or reactivate staff","Active accounts, including the owner"]
    };
    for (const [key,[label,description]] of Object.entries(definitions)) {
      const r=resources[key], inherited=key==="rooms"||key==="staff";
      if(legacy&&inherited)continue;
      const row=el("div",null,"permission-row");
      const access=el("label",null,"permission-access"), toggle=el("input");
      toggle.type="checkbox";toggle.name="grant-"+key;toggle.checked=r.enabled&&r.eligible;
      toggle.disabled=!approved||!r.eligible;
      const copy=el("div");copy.append(el("strong",label),el("small",r.eligible?description:"Unavailable for this business type or plan"));
      access.append(toggle,copy);
      const usage=el("div",null,"permission-usage");
      usage.append(el("strong",r.used+" / "+r.effective),el("small",inherited?"In use · plan max "+r.ceiling:"In use · current limit"));
      const control=el("div");
      const limit=field(control,{name:"limit-"+key,label:"Maximum "+label.toLowerCase().replace(/^add (or reactivate )?/,""),type:"number",
        min:0,max:r.ceiling,required:!inherited,placeholder:inherited?"Plan · "+r.ceiling:"0"},r.limit??"");
      limit.disabled=toggle.disabled;
      const note=el("small");control.append(note);
      function explain() {
        const target=limit.value===""?r.ceiling:Number(limit.value);
        note.textContent=!r.eligible?"":target<r.used?"Existing entries kept. New additions blocked.":target===r.used?"No free slots":(target-r.used)+" slots available";
      }
      limit.oninput=explain;explain();
      inputs[key]={toggle,limit};
      row.append(access,usage,control);form.append(row);
    }
    form.append(el("p",legacy?"Enter 0 to block additions. Current entries stay in place.":"Enter 0 to block additions. Leave the room or staff maximum blank to inherit the plan limit. Unavailable items still count until removed.","gate-note"));
    const preferences=detail.release?.settings, settingsInputs={};
    const labels={profile:"Business profile & logo",hours:"Weekly hours & closures",hotel:"Stay policies & contacts",
      restaurant:"Guest ordering & delivery",website:"Website & banner",billing:"GST & invoice formats",advance:"Room advance policy"};
    if(preferences){
      form.append(el("h3","Business settings"),el("p","Changes apply to this property only.","section-copy"));
      for(const [k,title] of Object.entries(labels)){
        if(legacy&&["billing","advance"].includes(k))continue;
        const eligible=legacy&&k==="hotel"?detail.release.editor.rooms:k==="website"?resources.gallery.eligible:k==="restaurant"?resources.items.eligible:
          ["hotel","advance"].includes(k)?resources.rooms.eligible:k==="billing"?resources.rooms.eligible||resources.items.eligible:true;
        const row=el("div",null,"permission-row"),label=el("label",null,"permission-access"),toggle=el("input");
        toggle.type="checkbox";toggle.name="setting-"+k;toggle.checked=eligible&&preferences[k];toggle.disabled=!approved||!eligible;
        label.append(toggle,el("strong",title));row.append(label);
        if(!eligible)row.append(el("small","Unavailable on this plan"));
        form.append(row);settingsInputs[k]=toggle;
      }
    }
    if (approved) {
      const save=el("button","Save permissions","button");save.type="submit";form.append(save);
      form.onsubmit=event=>{
        event.preventDefault();
        const rules=legacy?{rooms:{enabled:true,limit:null},staff:{enabled:true,limit:null}}:{};
        let different=false;
        for (const [k,{toggle,limit}] of Object.entries(inputs)) {
          const old=resources[k];
          const enabled=toggle.disabled?old.enabled:toggle.checked;
          const n=limit.disabled?old.limit:limit.value===""?null:Number(limit.value);
          rules[k]={enabled,limit:n};
          if (enabled!==old.enabled||n!==old.limit) different=true;
        }
        const prefs={...preferences}, changed=[];
        for(const [k,toggle] of Object.entries(settingsInputs))if(!toggle.disabled&&toggle.checked!==prefs[k]){
          prefs[k]=toggle.checked;changed.push(labels[k]+(toggle.checked?" on":" off"));
        }
        if (!different&&!changed.length) {errorBox(form,"No changes to save.");return;}
        const summary=Object.entries(rules).filter(([k,x])=>x.enabled!==resources[k].enabled||x.limit!==resources[k].limit)
          .map(([k,x])=>definitions[k][0]+" · "+(x.enabled?"on":"off")+" · "+(x.limit??"plan")).concat(changed).join("  /  ");
        if(changed.length)rules.settings=prefs;
        releaseRequest(tenant,"Save permissions",summary,{action:"permissions",rules});
      };
    } else form.append(el("p","Private approval is required to change owner permissions.","section-copy"));
    box.body.append(form);
  }
  function activationControl(tenant,enabled,change,description) {
    const row=el("div",null,"activation-control"), copy=el("div");
    const control=button(enabled?"ON":"OFF",change||(()=>{}),"secondary commercial-switch");
    control.setAttribute("role","switch");
    control.setAttribute("aria-checked",String(enabled));
    control.setAttribute("aria-label","Commercial public activation for "+tenant.displayName);
    control.setAttribute("aria-describedby","activation-guidance");
    control.disabled=!change;
    const guidance=el("p",description,"section-copy");
    guidance.id="activation-guidance";
    copy.append(el("strong","Commercial public activation"),guidance);
    row.append(copy,control);
    return row;
  }
  function goLive() { return businessPanel(false); }
  function website() { return businessPanel(true); }
  async function businessPanel(web) {
    setHeading(web ? "Website & promotions" : "Business Go Live",
      web ? "Choose the guest homepage and delegate offers to the owner." : "Review one business at a time. Reactivation restores private access only.");
    await loadScope();
    const detail = state.selected, tenant=detail?.tenant;
    let config=detail?.release;
    if (tenant?.managed === false) return preservedBusiness();
    const legacy=tenant?.legacyEnrolled===true;
    if(legacy&&web){
      if(!config?.editor?.legacy)return enrolledBusiness(tenant);
      config={...config,website:true,food:config.editor.food,rooms:config.editor.rooms};
    }
    content.replaceChildren(scopeSelector(()=>navigate(state.view)));
    if (!tenant || !config) {
      content.append(empty("Select a managed business","Choose an enrolled business to see the controls."));
      return;
    }
    const live=tenant.isPubliclyActive===true, approved=tenant.state==="approved_for_test";
    const enabled=config.publicEnabled===true || tenant.commercialActivation===true || live;
    const ready=detail.readiness?.configurationReady===true || (web&&legacy&&config.editor?.legacy===true);
    const status=live ? "Live" : enabled ? "Guest access paused" : legacy ? "Managed · commercial off" : !approved ? C.label(tenant.state) : config.reviewed && ready && config.website ? "Reviewed · still private" : "Private test";
    const head=panel(tenant.displayName,tenant.propertySlug+" · "+C.label(tenant.businessType),badge(status));
    content.append(head.node);
    const actions=el("div",null,"button-row");
    const selected=detail.domains?.find(d=>d.domainId===config.releaseDomain && d.state==="claimed");
    const paid=detail.readiness?.subscriptionEligible && ["paid_active","complimentary"].includes(detail.subscription?.status)
      && Date.parse(detail.subscription.periodEndsAt)>Date.now();
    if (!web) {
      const checks=[["Private approval",approved],["Client enrollment",tenant.privateClient && config.activationAvailable],
        ["Verified owner",detail.operations?.ownerVerified??config.ownerVerified],["Paid or complimentary term",paid],
        ["Property setup",ready && config.profileExists],["Website included",config.website],
        ["Website review",config.reviewed],["Verified hostname",selected && config.ownershipFresh],
        ["Checkout settings",config.channelReady && (!config.orderingRequested || config.food)]];
      const pending=checks.filter(([,ok])=>!ok).map(([label])=>label);
      const publish=()=>releaseRequest(tenant,"Turn public activation ON",
        "Publish "+selected.hostname+" with website orders "+(config.orderingRequested?"ON (cash, plus Razorpay if the owner has enabled LIVE checkout)":"OFF")+
        ". DNS, TLS and the website build will be checked again.",
        {action:"publish",domainId:selected.domainId,hostname:selected.hostname,ordering:config.orderingRequested});
      const withdraw=()=>releaseRequest(tenant,"Turn public activation OFF",
        legacy?"Withdraw commercial approval and restore the original website behavior, including existing order and payment settings. Staff stay signed in.":"Close the guest website and stop new website orders for this property. Staff stay signed in. Publishing again requires a new review.",
        {action:"withdraw"});
      const guidance=enabled ? (live?"The guest website is live. ":"Guest access is paused. ")+
        (legacy?"Turn OFF to restore the original website and checkout settings. Staff access is unchanged.":"Turn OFF to withdraw approval and stop website orders. Staff access stays unchanged.") :
        pending.length ? "Complete these checks to turn ON — "+pending.join(", ")+"."
        : "Turn ON to confirm this hostname and the owner's approval. Online checkout requires a separate LIVE gateway for this property.";
      head.body.append(activationControl(tenant,enabled,enabled?withdraw:pending.length?null:publish,guidance));
      if(legacy) head.body.append(el("p","Managed enrollment"+(config.legacyHostname?" · "+config.legacyHostname:"")+
        ". OFF keeps the original website available and stops new LIVE payments. ON allows approved orders. Only an owner-enabled LIVE account can take online payments.","gate-note"));
      const list=el("div",null,"release-checks");
      for (const [label,ok] of checks) {
        const row=el("div"); row.append(el("span",label),badge(ok?"Ready":"Pending")); list.append(row);
      }
      head.body.append(list);
      const choices=(detail.domains||[]).filter(d=>d.state==="claimed");
      head.body.append(el("p","Release domain · "+(selected?.hostname||"Choose a claimed hostname")+
        " · DNS ownership "+(config.ownershipFresh?"checked within 24h":"pending")+" · TLS "+(selected?.tlsReady?"ready":"pending")+
        " · Website orders requested "+(config.orderingRequested?"on":"off"),"section-copy"));
      if (!enabled && !legacy) head.body.append(el("p","Before release, verify the owner and paid or complimentary term. Set up the address in Domains, select it in Release settings and review the website. Only custom domains need a TXT record. For orders, enable cash and keep online payment, manual UPI and WhatsApp ordering off.","section-copy"));
      if(!enabled&&!legacy&&config.orderingRequested)head.body.append(el("p","New categories start on the staff menu. Use Check release readiness to verify that guests can see at least one dish.","gate-note"));
      if(legacy&&!enabled) head.body.append(el("p","Assign a website plan under Subscription. Reserve the existing hostname and verify TXT under Domains. Choose Release settings, then review the website.","section-copy"));
      if(approved&&!enabled&&config.website&&choices.length)actions.append(button("Release settings",()=>actionForm("Release settings",[
        {name:"domainId",label:"Property hostname",options:choices.map(d=>[d.domainId,d.hostname]),required:true,default:selected?.domainId||choices[0].domainId},
        ...(config.food?[{name:"ordering",label:"Request website orders on release",type:"checkbox",default:config.orderingRequested}]:[]),reason
      ],async v=>{
        const result=await mutation("lifecycle.transition",{tenantId:tenant.tenantId,revision:tenant.revision,state:tenant.state,reason:v.reason,
          release:{propertyId:String(tenant.propertyId),action:"channels",domainId:v.domainId,ordering:v.ordering===true}},
          tenant.displayName+" · "+choices.find(d=>d.domainId===v.domainId).hostname+" · Orders "+(v.ordering?"requested":"off"));
        if(result){await navigate("goLive");message("Private settings saved. Review again before publishing.");}
      },{note:"Saving clears prior release approval. This does not change DNS, route traffic or enable orders.",submit:"Review settings"})));
      const inspect=button("Check release readiness",async()=>{
        inspect.disabled=true;inspect.textContent="Checking…";
        const current=()=>inspect.isConnected&&state.selected?.tenant?.tenantId===tenant.tenantId;
        try {
          const report=await request("/release-check",{tenantId:tenant.tenantId},true,current);
          if(!current())return;
          const summary=el("div");
          summary.append(el("p",tenant.displayName+" · "+(report.hostname||"No release hostname"),"scope-strip"));
          const rows=el("div",null,"release-checks");
          for(const [key,title] of Object.entries({approved:"Private approval",owner:"Verified owner",subscription:"Paid or complimentary term",
            website:"Website plan and content",review:"Website review",domain:"Selected hostname",ownership:"Ownership checked in 24 hours",
            origin:"Eligible HTTPS hostname",tls:"TLS verified at release",ordering:"Ordering matches plan",
            ...(typeof report.checks.websiteMenu==="boolean"?{websiteMenu:"Dishes visible to guests"}:{}),
            channel:"Checkout settings match release",privateRestrictionCleared:"Client enrollment",
            approvedForPublicUse:"Commercial authorization"})){
            const row=el("div");
            row.append(el("span",title),badge(report.checks[key]?"Ready":"Pending"));rows.append(row);
          }
          summary.append(rows);
          if(report.checks.websiteMenu===false) summary.append(el("p",C.safeError({code:"TASK8_WEBSITE_MENU_EMPTY"}),"gate-note"));
          summary.append(el("p","Use Domains to check the address. The HTTPS certificate and website build are checked again at release. Staff-only properties remain private. No changes saved.","gate-note"),
            button("Done",()=>dialog.close()));
          openDialog("Release readiness",summary);
        }catch(error){if(current())message(C.safeError(error),true);}
        finally{inspect.disabled=false;inspect.textContent="Check release readiness";}
      });
      actions.append(inspect,button("Domains",()=>navigate("domains")));
      const canReview=approved && !enabled && ready && config.website && config.profileExists;
      if (canReview && !config.reviewed) actions.append(button("Review private website",()=>releaseRequest(tenant,
        "Review private website","Record a private readiness review. This does not publish the property.",{action:"review"}),""));
      if (!enabled && config.reviewed) actions.append(button("Withdraw review",()=>releaseRequest(tenant,
        "Withdraw review","Clear the review and keep staff access private.",{action:"withdraw"})));
      if (!legacy && ["approved_for_test","ready_for_review","configuring"].includes(tenant.state)) actions.append(button("Suspend",
        ()=>releaseRequest(tenant,"Suspend","Close guest access and sign out staff. Records and subscription are preserved.",null,"suspended"),"secondary caution"));
      if (tenant.state==="suspended") {
        const resume=button("Reactivate",()=>releaseRequest(tenant,"Reactivate","Restore eligible private staff access. A new review is required before publication.",null,"approved_for_test"),"");
        resume.disabled=!ready;
        actions.append(resume);
        if (!ready) head.body.append(el("p","Resolve incomplete setup or an expired subscription before reactivation.","gate-note"));
      }
      actions.append(button("Permissions",()=>navigate("permissions")),button("Website & promotions",()=>navigate("website")));
      if(!legacy)actions.append(button("Onboarding",()=>navigate("onboarding")));
      actions.append(button("Subscription",()=>navigate("subscriptions")));
      head.body.append(actions);
      return;
    }
    head.body.append(el("p","Owner website promotions · "+(config.ownerPromotions?"Allowed":"Off"),"scope-strip"),
      el("p","Owners manage website popups from their profile menu. Revocation ends editing access. No texts, emails or push messages are sent.","section-copy"));
    const grant=button(config.ownerPromotions?"Revoke promotions":"Allow promotions",
      ()=>releaseRequest(tenant,config.ownerPromotions?"Revoke promotions":"Allow promotions",
        "Change this owner's website popup permission only.",{action:"promotions",allow:!config.ownerPromotions}),"");
    grant.disabled=!approved || (!config.ownerPromotions && (!ready || !config.website || !config.profileExists));
    if(legacy)head.body.append(el("p","Edits appear on the existing guest website even while commercial access is off. Saving does not change ordering permissions or publication status.","gate-note"));
    actions.append(grant,button("Business permissions",()=>navigate("permissions")),button("Business Go Live",()=>navigate("goLive")));
    head.body.append(actions);
    if (!config.website || !approved || !ready || !config.profileExists) {
      head.body.append(el("p",!config.website?"The current plan does not include a website.":"Complete onboarding and private approval with an eligible plan to edit this site.","gate-note"));
      return;
    }
    const section=panel("Guest homepage","Set the brand and arrange sections from top to bottom. Room and order settings still apply.");
    content.append(section.node);
    const hostname=legacy?config.legacyHostname:selected?.hostname;
    if((live||legacy)&&hostname&&/^[a-z0-9.-]+$/i.test(hostname)){
      const shares=el("div",null,"button-row");
      for(const [key,label,eligible] of [["home","homepage",true],["menu","menu",config.food],["rooms","rooms",config.rooms]]){
        if(!eligible||config.sections?.[key]===false)continue;
        const url="https://"+hostname.toLowerCase()+"/share/"+key;
        shares.append(button("Copy "+label+" link",async()=>{
          try{await navigator.clipboard.writeText(url);message("Copied the "+label+" sharing link for "+tenant.displayName+".");}
          catch{message("Sharing link · "+url);}
        },"secondary small"));
      }
      section.body.append(el("p","Use these links for social previews. They show the saved title, description and image, then open the guest page.","section-copy"),shares);
    }
    const form=el("form"), grid=el("div",null,"form-grid");
    for (const [key,label] of [["brand","Logo text"],["tagline","Tagline"],["headline","Hero headline"]]) {
      field(grid,{name:key,label,maxLength:160}, (key==="headline"?config.editor?.headline:null)??config[key]??"");
    }
    field(grid,{name:"layout",label:"Hero layout",options:["default","split","stacked"]},config.layout || "default");
    const palette=el("div",null,"site-palette"), colors={};
    for (const [key,label,base] of [["primary","Primary","#c9a84c"],["primaryLight","Light","#e8d08a"],["primaryDark","Dark","#a07830"],
      ["background","Background","#fbf8f3"],["backgroundAlt","Contrast","#f3ede3"],["text","Text","#333333"],["textMuted","Secondary","#6b6b6b"]]) {
      const saved=config.colors?.[key], valid=/^#[0-9a-f]{6}$/i.test(saved);
      const pick=field(palette,{name:key,label,type:"color"},valid?saved:base);
      pick.oninput=()=>{colors[key]=pick.value;};
    }
    const labels={about:"About",menu:"Menu",rooms:"Rooms",reservation:"Table reservation",events:"Events",gallery:"Gallery",testimonials:"Testimonials",contact:"Contact"};
    const savedOrder=Array.isArray(config.sections?.order)?[...config.sections.order]:[];
    if (savedOrder.includes("menu") && !savedOrder.includes("rooms")) savedOrder.splice(savedOrder.indexOf("menu")+1,0,"rooms");
    const order=[...new Set([...savedOrder,...Object.keys(labels)])].filter(k=>Object.hasOwn(labels,k));
    const rows=el("div",null,"site-order"), checks={},initialOrder=order.join(","),initialChecks={};
    function renderOrder(focus) {
      rows.replaceChildren();
      order.forEach((key,i)=>{
        const row=el("div",null,"site-section"),label=el("label");
        const show=checks[key] || el("input");
        const supported=key==="rooms"?config.rooms:["menu","reservation"].includes(key)?config.food:true;
        if (!checks[key]) {
          show.type="checkbox"; show.name="show-"+key; show.disabled=!supported;
          show.checked=!!supported && config.sections?.[key]!==false;
          checks[key]=show;initialChecks[key]=show.checked;
        }
        label.append(show,document.createTextNode(labels[key]+(supported?"":" · unavailable")));
        row.append(label);
        for (const dir of [-1,1]) {
          const move=button(dir<0?"↑":"↓",()=>{
            order.splice(i,1); order.splice(i+dir,0,key); renderOrder(key); reflect();
          },"secondary small");
          move.setAttribute("aria-label","Move "+labels[key]+(dir<0?" up":" down"));
          move.disabled=!supported || i+dir<0 || i+dir>=order.length;
          row.append(move);
        }
        rows.append(row);
      });
      if (focus) checks[focus].focus();
    }
    renderOrder();
    const preview=el("section",null,"site-preview"), sample=el("div",null,"site-sample");
    preview.append(el("small","HOMEPAGE LAYOUT PREVIEW"),sample);
    function reflect() {
      const text=key=>grid.querySelector('[name="'+key+'"]').value.trim();
      const color=key=>palette.querySelector('[name="'+key+'"]').value;
      sample.style.background=color("background");sample.style.color=color("text");
      const heading=el("strong",text("brand") || tenant.displayName);
      heading.style.color=color("primary");
      sample.replaceChildren(heading,el("span",text("headline") || text("tagline")));
      const links=el("div");
      for (const key of order) if (checks[key]?.checked) links.append(el("span",
        options["content.navLabels."+key] || config.options?.["content.navLabels."+key] || labels[key]));
      sample.append(links);
    }
    const options={};
    const advanced=el("div");
    const readContent=config.editor?websiteContent(advanced,config):null;
    websiteAppearance(advanced,config.options,options);
    const basics=["brand","tagline","headline","layout"];
    const initial=Object.fromEntries(basics.map(k=>[k,grid.querySelector('[name="'+k+'"]').value.trim()]));
    form.addEventListener("invalid",e=>{const d=e.target.closest("details");if(d)d.open=true;},true);
    form.addEventListener("input",reflect);
    const save=el("button","Save website","button");save.type="submit";
    const saveRow=el("div",null,"button-row");saveRow.append(save,button("Cancel",()=>navigate("website")));
    if (config.canRestore) saveRow.append(button("Restore previous website",()=>releaseRequest(tenant,
      "Restore previous website","Undo the last saved homepage for this property. This consumes its restore point and clears private review.",{action:"restore"})));
    form.append(grid,el("h3","Theme colours"),palette,preview,el("h3","Section order & visibility"),rows,advanced,saveRow);
    reflect();
    form.onsubmit=event=>{
      event.preventDefault();
      const site={colors,options,sections:{}};
      if(!readContent)return errorBox(form,"Reload the workspace before saving changes.");
      try{site.content=readContent();}catch(e){return errorBox(form,e.message);}
      site.etag=config.editor.etag;
      for(const key of basics){
        const value=form.elements.namedItem(key).value.trim();
        if(initial[key]!==value)site[key]=value;
      }
      for(const key of order)if(initialChecks[key]!==checks[key].checked)site.sections[key]=checks[key].checked;
      if(initialOrder!==order.join(","))site.sections.order=order;
      if(!basics.some(k=>k in site)&&![colors,options,site.sections,site.content].some(m=>Object.keys(m).length))
        return errorBox(form,"No changes to save.");
      if(new TextEncoder().encode(JSON.stringify(site)).length>17000)
        return errorBox(form,"Save fewer sections at once. Your edits are still here.");
      releaseRequest(tenant,"Save website",live||legacy?"Update the existing guest website. Commercial access stays unchanged.":"Save the private homepage and clear any prior readiness review.",{action:"website",site});
    };
    section.body.append(form);
  }
  async function navigate(view, detailOnly = false) {
    state.navigationGeneration++;
    disposeDomainObservation(true);
    state.view = view; state.loading = true; content.setAttribute("aria-busy", "true");
    for (const item of document.querySelectorAll(".nav-item")) { item.disabled = true; if (item.dataset.view === view) item.setAttribute("aria-current", "page"); else item.removeAttribute("aria-current"); }
    document.getElementById("refresh").disabled = true;
    try {
      await ({ overview, tenants, onboarding, goLive, website, permissions, plans, subscriptions, domains, billing, revenue, usage, support, audit, security }[view] || overview)(detailOnly);
      if (notice.textContent === "Loading platform workspace…" || notice.hidden) message("Public access is managed per business.");
      const alerts = document.getElementById("workspace-alerts");
      if (alerts) {
        const total = state.tenants.filter(flagged).length;
        alerts.dataset.pending = String(total > 0);
        alerts.setAttribute("aria-label", "Review queue, "+total+" businesses");
      }
    }
    catch (error) {
      if (error.status === 401) {
        showLogin();
        return;
      }
      message(C.safeError(error), true);
      content.replaceChildren(empty(error.status === 503 ? "Control plane is safely disabled" : "Workspace unavailable", C.safeError(error)));
    }
    finally { state.loading = false; content.setAttribute("aria-busy", "false"); document.getElementById("refresh").disabled = false; for (const item of document.querySelectorAll(".nav-item")) item.disabled = false; }
  }
  function flagged(item) { return needsAttention(item) || item.state === "ready_for_review"; }
  const drawer = document.getElementById("nav-drawer");
  const finder = document.getElementById("workspace-finder");
  function visit(view, tenantId) {
    if (state.loading) return;
    if (drawer?.open) drawer.close();
    if (finder?.open) finder.close();
    if (tenantId) selectTenant(tenantId,view); else navigate(view);
    document.getElementById("main").focus({preventScroll:true});
    window.scrollTo?.(0,0);
  }
  function bindHeader() {
    const sidebar = document.getElementById("workspace-sidebar");
    const shell = sidebar.parentElement;
    for (const node of document.querySelectorAll("[data-icon]")) node.prepend(icon(node.dataset.icon));
    document.getElementById("open-menu").addEventListener("click",()=>{
      drawer.append(sidebar);
      drawer.showModal();
      sidebar.querySelector(".close-menu").focus();
    });
    sidebar.querySelector(".close-menu").addEventListener("click",()=>drawer.close());
    drawer.addEventListener("close",()=>{ if (!drawer.open) shell.prepend(sidebar); });
    window.matchMedia("(min-width: 1001px)").addEventListener("change",event=>{
      if (event.matches && drawer.open) drawer.close();
    });
    for (const overlay of [drawer,finder]) overlay.addEventListener("click",event=>{
      if (event.target !== overlay) return;
      const bounds = overlay.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) overlay.close();
    });
    const search = finder.querySelector("input"), results = finder.querySelector(".finder-results");
    let review = false;
    function renderMatches() {
      const query = search.value.trim().toLocaleLowerCase();
      const views = review ? [] : C.NAV.filter(([,title])=>title.toLocaleLowerCase().includes(query));
      const tenants = state.tenants.filter(item=>review ? flagged(item) : C.matches(item,query,""));
      results.replaceChildren();
      function settings() {
        if (!views.length) return;
        results.append(el("p","Workspace","eyebrow"));
        for (const [id,title] of views) {
          const row = button("",()=>visit(id),"find-row");
          row.append(icon(id), el("span",title),icon("next"));
          results.append(row);
        }
      }
      if (!query) settings();
      if (tenants.length && !review) results.append(el("p","Businesses","eyebrow"));
      for (const tenant of tenants) {
        const row = button("",()=>visit("onboarding",tenant.tenantId),"find-row");
        row.append(icon("tenants"),nameCell(tenant.displayName,tenant.propertySlug || tenant.tenantKey),directoryBadge(tenant.state));
        results.append(row);
      }
      if (query) settings();
      if (!views.length && !tenants.length) results.append(review
        ? empty("All caught up","No businesses are blocked, suspended or ready for review.")
        : empty("No results","Try another business or section name."));
      results.scrollTop = 0;
    }
    function openFinder(queue) {
      if (state.loading || dialog.open || drawer.open || finder.open || document.body.classList.contains("founder-login")) return;
      review = queue;
      document.getElementById("finder-title").textContent = review ? "Review queue" : "Search workspace";
      search.value = "";
      search.parentElement.hidden = review;
      renderMatches();
      finder.showModal();
      if (!review) search.focus();
    }
    document.getElementById("find-workspace").addEventListener("click",()=>openFinder(false));
    document.getElementById("workspace-alerts").addEventListener("click",()=>openFinder(true));
    finder.querySelector("button").addEventListener("click",()=>finder.close());
    finder.addEventListener("close",()=>{if (!finder.open) {results.replaceChildren(); search.value="";}});
    search.addEventListener("input",renderMatches);
    search.addEventListener("keydown",event=>{
      if (event.key==="Escape") { event.preventDefault(); finder.close(); }
      if (event.key==="Enter" && !event.isComposing) results.querySelector("button")?.click();
    });
    if (/Mac|iPad|iPhone/.test(window.navigator.platform)) document.querySelector(".quick-search kbd").textContent="⌘ K";
    document.addEventListener("keydown",event=>{
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase()!=="k" || dialog.open || document.body.classList.contains("founder-login")) return;
      event.preventDefault();
      openFinder(false);
    });
  }
  if (drawer && finder) bindHeader();
  const nav = document.getElementById("navigation");
  for (const [id, title] of C.NAV) {
    const item = button("",()=>visit(id));
    item.className = "nav-item";
    item.dataset.view = id;
    item.append(icon(id),el("span",title));
    nav.append(item);
  }
  document.getElementById("refresh").addEventListener("click", () => navigate(state.view));
  const invalidateDomainView = () => { state.sessionGeneration++; state.navigationGeneration++; disposeDomainObservation(true); };
  document.getElementById("founderLogout")?.addEventListener("click", signOut);
  window.addEventListener?.("pagehide", invalidateDomainView);
  window.addEventListener?.("storage", event => {
    if ((event.key === TOKEN_KEY || event.key === null) && (!event.storageArea || event.storageArea === localStorage)) {
      invalidateDomainView();
      if (!localStorage.getItem(TOKEN_KEY)) { location.replace("./"); return; }
      if (document.body?.classList?.contains("founder-login")) { location.reload(); return; }
      if (state.view === "domains") message("Administrator session changed. Refresh the workspace before continuing.",true);
    }
  });
  if (!API || API.includes("__runtime_config_missing__")) { message("The existing administrator API configuration needs review.", true); content.replaceChildren(empty("Runtime configuration required", "Check the configured API address.")); content.setAttribute("aria-busy", "false"); return; }
  window.workspaceStarted = true;
  if (window.workspaceDeadline) window.clearTimeout(window.workspaceDeadline);
  navigate("overview");
}());
