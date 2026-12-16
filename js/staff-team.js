"use strict";
(() => {
  const el = id => document.getElementById(id);
  const dialog = el("staffTeamDialog"), form = el("teamForm"), list = el("teamList");
  const fields = form.elements;
  const departments = {general:"General",front_desk:"Front desk",restaurant:"Restaurant",kitchen:"Kitchen",housekeeping:"Housekeeping"};
  const roles = {general:"General · prepare & serve",kitchen:"Kitchen · prepare",expo:"Expo · serve",manager:"Manager · prepare & serve"};
  const labels = {create:"Add staff",edit:"Edit",reset:"Reset PIN",activate:"Activate",deactivate:"Deactivate"};
  const endpoint = STAFF_API_BASE + "/team";
  let members = [], current, action, busy = false, generation = 0;
  for (const [select, choices] of [[fields.department,departments],[el("teamFilter"),departments],[fields.kitchenRole,roles]]) {
    for (const [value,label] of Object.entries(choices)) select.add(new Option(label,value));
  }

  function view(id, message = "") {
    form.reset();
    el("teamIssued").textContent = "";
    el("teamIssuedFor").textContent = "";
    el("teamMessage").textContent = message;
    for (const section of [list,form,el("teamReceipt")]) section.hidden = section.id !== id;
    dialog.scrollTop = 0;
  }
  function draw() {
    const root = el("teamMembers");
    root.replaceChildren();
    const search = el("teamSearch").value.trim().toLowerCase();
    for (const member of members) {
      const {displayName,role,department,kitchenRole,active,lastLogin} = member;
      const state = active ? "Active" : "Inactive";
      if (!displayName.toLowerCase().includes(search) ||
          (el("teamStatus").value && el("teamStatus").value !== state.toLowerCase()) ||
          (el("teamFilter").value && el("teamFilter").value !== department)) continue;
      const row = document.createElement("article");
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = displayName + " · " + state;
      const detail = document.createElement("small");
      detail.textContent = role === "owner" ? "Owner" : departments[department] + " · " + roles[kitchenRole];
      const seen = document.createElement("small");
      seen.textContent = lastLogin ? "Last login " + new Date(lastLogin).toLocaleString() : "No sign-in yet";
      info.append(name,detail,seen);
      row.append(info);
      if (role === "staff") {
        const controls = document.createElement("div");
        controls.className = "teamActions";
        for (const key of active ? ["edit","reset","deactivate"] : ["edit","activate"]) {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = labels[key];
          button.onclick = () => begin(key, member);
          controls.append(button);
        }
        row.append(controls);
      }
      root.append(row);
    }
    if (!root.children.length) root.textContent = "No matching staff.";
  }
  async function reload(message = "") {
    const ticket = ++generation;
    view("", "Loading staff…");
    try {
      const data = await staffFetchJson(endpoint);
      if (!dialog.open || ticket !== generation) return;
      members = data.members;
      el("teamCount").textContent = members.filter(m => m.active).length +
        (data.limit == null ? "" : " of " + data.limit) + " active accounts, including owners";
      draw();
      view("teamList",message);
    } catch (error) {
      if (ticket === generation) view("",error.message);
    }
  }
  function begin(key,member) {
    current = member;
    action = key;
    view("teamForm");
    el("teamAction").textContent = labels[key] + (member ? " · " + member.displayName : "");
    const edit = key === "create" || key === "edit";
    const issue = ["create","reset","activate"].includes(key);
    el("teamFields").hidden = el("teamFields").disabled = !edit;
    el("teamProof").hidden = fields.ownerPin.disabled = !issue;
    if (member && edit) for (const field of ["displayName","department","kitchenRole"]) fields[field].value = member[field];
    el("teamNotice").textContent = issue ? "A new PIN replaces any previous PIN. Existing sessions will end."
      : edit ? "Changing the kitchen role signs this staff member out. Their PIN stays the same." : "Revoke access immediately? Past orders and bookings will stay on record.";
    form.querySelector("button[type=submit]").textContent = key === "edit" ? "Save" : labels[key];
    (edit ? fields.displayName : issue ? fields.ownerPin : el("teamCancel")).focus();
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || form.hidden || !isStaffOwnerSession()) return;
    const ticket = generation;
    const data = Object.fromEntries(new FormData(form));
    fields.ownerPin.value = "";
    if (current) data.action = action;
    busy = true;
    form.querySelectorAll("button").forEach(b => b.disabled = true);
    el("teamMessage").textContent = "Saving…";
    try {
      const result = await staffFetchJson(endpoint + (current ? "/" + current.id : ""), {
        method:current ? "PATCH" : "POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data)
      });
      if (!dialog.open || ticket !== generation) return;
      if (result.issuedPin) {
        view("teamReceipt");
        el("teamIssuedFor").textContent = "PIN for " + result.member.displayName;
        el("teamIssued").textContent = result.issuedPin;
        el("teamDone").focus();
      } else if (action === "edit" && result.member.kitchenRole !== current.kitchenRole) {
        await reload("Role updated. This staff member can sign in again with the same PIN.");
      } else await reload("Staff account updated.");
    } catch (error) {
      if (ticket === generation) el("teamMessage").textContent = error.message;
    } finally {
      busy = false;
      form.querySelectorAll("button").forEach(b => b.disabled = false);
    }
  };
  el("staffTeamBtn").onclick = () => {
    if (!isStaffOwnerSession() || busy) return;
    setStaffProfileMenuExpanded(false);
    dialog.showModal();
    reload();
  };
  el("teamSearch").oninput = el("teamStatus").onchange = el("teamFilter").onchange = draw;
  el("teamNew").onclick = () => begin("create");
  el("teamCancel").onclick = () => view("teamList");
  el("teamDone").onclick = () => reload();
  el("teamClose").onclick = () => dialog.close();
  dialog.onclose = () => {
    generation++;
    members = [];
    current = null;
    view("");
    el("teamMembers").replaceChildren();
    for (const key of ["teamSearch","teamStatus","teamFilter","teamAction","teamCount"]) {
      if ("value" in el(key)) el(key).value = "";
      else el(key).textContent = "";
    }
  };
  window.addEventListener("pagehide", () => dialog.close());
})();
