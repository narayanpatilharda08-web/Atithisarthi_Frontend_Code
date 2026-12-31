"use strict";
(() => {
  const el = id => document.getElementById(id);
  const dialog = el("staffTeamDialog"), form = el("teamForm"), list = el("teamList");
  const fields = form.elements;
  const departments = {general:"General",front_desk:"Front desk",restaurant:"Restaurant",kitchen:"Kitchen",housekeeping:"Housekeeping"};
  const roles = {receptionist:"Receptionist",cashier:"Cashier",waiter:"Waiter",kitchen:"Kitchen",manager:"Manager"};
  let presets, tasks, policy={};
  const selected = () => Array.from(el("teamRights").querySelectorAll("input:checked"), input=>input.value);
  const isDefault = (job,rights) => presets[job].length === rights.length && presets[job].every(key=>rights.includes(key));
  function describe() {
    const rights=selected();
    el("teamSummary").textContent=rights.length
      ? rights.length+" selected · "+(isDefault(fields.job.value,rights) ? "Role defaults" : "Custom access")
      : "Choose at least one permission or deactivate the account.";
    form.querySelector("button[type=submit]").disabled=rights.length===0;
  }
  function renderChecks(rights) {
    const root=el("teamRights");
    root.replaceChildren();
    const boxes=new Map();
    const roleRules=policy.roles?.[fields.job.value]||{};
    const member=policy.staff?.[current?.id];
    function adminRule(key){
      const parent=tasks[key][1];
      if(roleRules[key]===false||member?.rules[key]===false||(parent&&adminRule(parent)===false))return false;
      if(roleRules[key]===true||(member?.job===fields.job.value&&member.rules[key]===true))return true;
      return null;
    }
    el("teamDeskHint").hidden=fields.job.value!=="receptionist" || !tasks.roomCheckout;
    for(const [key,[title,,job]] of Object.entries(tasks)){
      if(job && job!==fields.job.value) continue;
      const label=document.createElement("label"), box=document.createElement("input");
      box.type="checkbox";
      box.value=key;
      box.checked=rights.includes(key);
      boxes.set(key,box);
      const rule=adminRule(key);
      label.append(box,document.createTextNode(title+(rule===null?"":" · Admin "+(rule?"ON if prerequisites met":"OFF"))));
      root.append(label);
      box.onchange=()=>{
        // Parent rights are prerequisites. Removing one removes dependent actions too.
        function set(id,on) {
          boxes.get(id).checked=on;
          if(on && tasks[id][1]) set(tasks[id][1],true);
          if(!on) for(const [child,[,parent]] of Object.entries(tasks)) if(parent===id && boxes.has(child)) set(child,false);
        }
        set(key,box.checked);
        describe();
      };
    }
    describe();
  }
  fields.job.onchange=el("teamDefaults").onclick=()=>renderChecks(presets[fields.job.value]);
  const labels = {create:"Add staff",edit:"Edit",reset:"Reset PIN",activate:"Activate",deactivate:"Deactivate"};
  const endpoint = STAFF_API_BASE + "/team";
  let members = [], current, action, busy = false, generation = 0;
  for (const [select, choices] of [[fields.department,departments],[el("teamFilter"),departments],[fields.job,roles]]) {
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
      const {displayName,role,department,access,active,lastLogin} = member;
      const state = active ? "Active" : "Inactive";
      if (!displayName.toLowerCase().includes(search) ||
          (el("teamStatus").value && el("teamStatus").value !== state.toLowerCase()) ||
          (el("teamFilter").value && el("teamFilter").value !== department)) continue;
      const row = document.createElement("article");
      const info = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = displayName + " · " + state;
      const detail = document.createElement("small");
      detail.textContent = role === "owner" ? "Owner" : departments[department] + " · " + roles[access.job] + (isDefault(access.job,access.rights) ? "" : " · Custom");
      if(access&&(policy.roles?.[access.job]||policy.staff?.[member.id]))detail.textContent+=" · Admin rules apply";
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
          if (key==="activate") button.disabled=el("teamNew").disabled;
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
      const [data,permissions]=await Promise.all([staffFetchJson(endpoint),
        staffFetchJson(STAFF_API_BASE+"/catalogue").catch(()=>null)]);
      if (!dialog.open || ticket !== generation) return;
      if (!data.presets || !data.tasks) throw new Error("Access settings unavailable. Refresh this page.");
      presets=data.presets;
      tasks=data.tasks;
      policy=data.policy||{};
      members = data.members;
      const active=members.filter(m=>m.active).length, rule=permissions?.resources?.staff;
      const capacity=rule?.effective??data.limit;
      el("teamNew").disabled=(!!rule&&!rule.allowed)||(capacity!=null&&active>=capacity);
      el("teamCount").textContent=active+(capacity==null?"":" of "+capacity)+" active accounts, including owners"+
        (rule&&!rule.allowed?" · Adding staff disabled":el("teamNew").disabled?" · Staff limit reached":"");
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
    if (edit) {
      if (member) for (const field of ["displayName","department"]) fields[field].value = member[field];
      fields.job.value=member?.access.job || "waiter";
      renderChecks(member?.access.rights || presets[fields.job.value]);
    }
    el("teamNotice").textContent = issue ? "A new PIN replaces any previous PIN. Existing sessions will end."
      : edit ? "Changing access signs this employee out. Their PIN stays the same." : "Revoke access immediately? Past orders and bookings will stay on record.";
    if(edit&&(Object.keys(policy.roles||{}).length||policy.staff?.[member?.id]))el("teamNotice").textContent+=" Check marks store owner assignments. Admin rules take priority.";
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
    if(action==="edit" || action==="create") {
      data.access={job:data.job,rights:selected()};
      delete data.job;
      if(!data.access.rights.length)return;
    }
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
      } else if (action === "edit" && JSON.stringify(result.member.access) !== JSON.stringify(current.access)) {
        await reload("Access updated. Sign in again with the same PIN.");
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
