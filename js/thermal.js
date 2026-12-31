"use strict";
(() => {
  let session=null, current={}, timer, modal, endpoint, busy=false;
  const esc=v=>String(v??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
  const $=q=>modal?.querySelector(q);
  const tag=(action,title,extra="",primary=false)=>`<button type="button" class="staff-btn ${primary?"":"secondary"}" data-tp="${action}" ${extra}>${esc(title)}</button>`;
  const owner=()=>session?.role==="owner";
  const valid=()=>session && session===STAFF_STATE.staffUser && getStaffToken();
  async function api(path,body){
    const handle=session;
    if(!valid())throw Error("Sign in again.");
    const data=await staffFetchJson(STAFF_API_BASE+"/printing/"+path,body?
      {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{});
    if(!valid() || handle!==session)throw Error("Session changed.");
    return data;
  }
  function health(message=""){
    const s=current;
    let warning=message;
    if(!warning && s.paired){
      if(!s.online)warning="Print station offline. Check the Windows app.";
      else if(s.mapped && !s.ready)warning="Kitchen printer unavailable. Check power, paper and connection.";
      else if(s.counter && s.printers && !s.printers.some(p=>p.ready && p.name===s.settings.counter))warning="Counter printer unavailable.";
      else if(s.jobs?.some(j=>["failed","uncertain"].includes(j.state)))warning="Check failed or unconfirmed tickets in Printers.";
    } else if(!warning && (s.mapped||s.counter))warning="Printer pairing expired. Reconnect in Printers.";
    document.querySelectorAll("[data-thermal-health]").forEach(el=>{
      el.hidden=!warning;if(el.textContent!==warning)el.textContent=warning;
    });
  }
  async function refresh(){
    const s=await api(endpoint);
    current=s;
    health();
    return s;
  }
  function reset(){
    clearTimeout(timer);
    session=null;current={};busy=false;
    modal?.close();modal?.remove();modal=null;
    document.querySelectorAll("[data-thermal-setup]").forEach(b=>b.hidden=true);
    health();
  }
  function start(user){
    reset();
    if(!user.features?.canUseFood || (!canStaffAccessView("orders",user) && !canStaffAccessView("kds",user)))return;
    session=user;
    endpoint=canStaffAccessView("orders",user)?"orders":"board";
    document.querySelectorAll("[data-thermal-setup]").forEach(b=>b.hidden=!owner());
    async function tick(){
      if(user!==session)return;
      if(valid() && !document.hidden && !modal?.open && !busy){
        try{await refresh();}catch{if(user===session && current.paired)health("Could not check the print station.");}
      }
      if(session===user)timer=setTimeout(tick,current.paired?15000:90000);
    }
    timer=setTimeout(tick,1800);
  }
  function button(order,n=1,path="orders"){
    if(!/^\d+$/.test(order.id)||!Number.isInteger(+n)||["payment_pending","payment_failed","legacy_closed"].includes(order.status))return "";
    return `<button class="staff-btn secondary" type="button" data-thermal-kot="${order.id}" data-kot-round="${+n}" data-kot-path="${path}">Print KOT${+n>1?" · "+n:""}</button>`;
  }
  function dialog(title,body){
    if(!modal){
      modal=document.createElement("dialog");
      modal.id="thermal-panel";
      modal.setAttribute("aria-labelledby","tp-title");
      modal.onclose=()=>{if(!modal?.open && modal)modal.replaceChildren();};
      document.body.append(modal);
    }
    modal.innerHTML=`<header><h2 id="tp-title">${title}</h2>${tag("close","Close")}</header>
      <p id="tp-message" role="status" hidden></p>${body}`;
    if(!modal.open)modal.showModal();
    modal.scrollTop=0;
  }
  function message(value){
    const el=$("#tp-message");
    if(!modal?.open || !el){if(session)window.alert(value);return;}
    el.hidden=false;el.textContent=value;modal.scrollTop=0;
  }
  const text={waiting:"Waiting",sent:"Sent · awaiting Windows",spooled:"In Windows spooler",uncertain:"Check paper before retry",failed:"Failed",skipped:"Skipped"};
  function queue(jobs){
    return jobs?.length?jobs.map(j=>{
      const key=`data-id="${esc(j.id)}" data-attempts="${Number(j.attempts)}"`;
      return `<li><div><strong>${esc(j.ticket)} · ${esc(j.kind)}</strong><small>${esc(j.route)} · ${esc(new Date(j.created_at).toLocaleString())} · ${esc(text[j.state])}</small></div>
        ${["failed","uncertain"].includes(j.state)?tag("retry","Retry",key):""}
        ${["waiting","failed","uncertain"].includes(j.state)?tag("dismiss","Skip",key):""}</li>`;
    }).join(""):"<li>No recent print jobs</li>";
  }
  const choices=(values,v)=>values.map(([value,label])=>`<option value="${esc(value)}" ${v===value?"selected":""}>${esc(label)}</option>`).join("");
  async function setup(){
    const s=await refresh(),p=s.settings||{};
    const devices=[["","Off"],...(s.printers||[]).map(x=>[x.name,x.name+(x.ready?"":" · offline")])];
    const mapping=(key,label)=>`<section><h3>${label}</h3><div class="tp-row">
      <label>Windows printer<select id="tp-${key}">${choices([...devices,...(p[key]&&!devices.some(([v])=>v===p[key])?[[p[key],p[key]+" · missing"]]:[])],p[key])}</select></label>
      <label>Roll<select id="tp-${key}Width">${choices([[58,"58 mm"],[80,"80 mm"]],p[key+"Width"]||80)}</select></label></div>
      ${p[key]?tag("test","Test saved printer",`data-route="${key}"`):""}</section>`;
    dialog("Printers",`
      <div class="tp-line"><strong>${s.paired?(s.online?"Station online":"Station offline"):"Windows station"}</strong>${tag("refresh","Refresh")}</div>
      <p>Use installed Windows receipt printers. Keep the station app open for automatic KOTs.</p>
      <div class="tp-tools"><a href="/vendor/ServeHotels-Print-Station.zip" download>Download Windows app</a>
      ${tag("pair",s.paired?"Replace station":"Get pairing code")}
      ${s.paired?tag("revoke","Disconnect"):""}</div>
      ${s.paired?`<div class="tp-grid">${mapping("kitchen","Kitchen · KOT")}${mapping("counter","Counter · bill copy")}</div>
      <fieldset><legend>Automatic kitchen tickets</legend>
        ${[["staff","Counter POS"],["qr","Table QR"],["website","Website"],["room_service","Room service"]].map(([k,v])=>
        `<label><input type="checkbox" value="${k}" ${p.sources?.includes(k)?"checked":""}> ${v}</label>`).join("")}
      </fieldset><p>Includes add-ons, revisions and cancellations. Offline orders keep their paper KOT. No old order backfill.</p>
      ${tag("save","Save routing","",true)}
      <h3>Recent jobs</h3><p>Windows acceptance does not confirm paper output. Check the spooler before retrying.</p>
      <ul>${queue(s.jobs)}</ul>`:"<p>Extract the ZIP and open ServeHotels Station. Paste a fresh code there, then refresh this panel. Pairing lasts 90 days.</p>"}
    `);
  }
  async function change(action,b){
    let v={version:current.version,action};
    if(action==="save"){
      const p={sources:[...modal.querySelectorAll("fieldset input:checked")].map(x=>x.value)};
      for(const r of ["kitchen","counter"]){
        p[r]=$("#tp-"+r).value;p[r+"Width"]=Number($("#tp-"+r+"Width").value);
      }
      if(!confirm("Save these routes for this property? Waiting jobs on changed routes will be skipped. Check the kitchen first."))return;
      v.settings=p;
    }
    if(action==="pair" && current.paired && !confirm("Disconnect this station and clear waiting jobs before pairing a new PC?"))return;
    if(action==="revoke" && !confirm("Disconnect and clear waiting jobs? Paper already sent to Windows cannot be recalled."))return;
    if(action==="test")v.route=b.dataset.route;
    if(["retry","dismiss"].includes(action)){
      v.id=b.dataset.id;
      if(action==="retry"){
        if(!confirm("Checked the printer AND Windows queue and confirmed no slip was printed or queued? Send one retry?"))return;
        v.checked=true;v.attempts=Number(b.dataset.attempts);
      }else if(!confirm("Skip this job? Check the kitchen and printer first."))return;
    }
    const r=await api("settings",v);
    if(r.code){
      dialog("Pair this PC",`<p>Paste into ServeHotels Station on the trusted Windows PC within 5 minutes. Do not share this code.</p>
        <textarea aria-label="Single-use pairing code" readonly rows="5">${esc(r.code)}</textarea>
        <div class="tp-tools">${tag("copy","Copy code")}${tag("refresh","Check connection","",true)}</div>`);
      return;
    }
    await setup();
    message(action==="test"?"Test queued. Check the paper.":"Printer settings and queue updated.");
  }
  function result(r){
    return (r.duplicate?"Already recorded. ":"")+(text[r.state]||"Check the queue")+". Check Printers for status before printing a copy.";
  }
  async function preview(b){
    const v={order:b.dataset.thermalKot,round:Number(b.dataset.kotRound),preview:true};
    const path=b.dataset.kotPath;
    const r=await api(path,v);
    dialog("Kitchen ticket",`<pre>${esc(r.lines.join("\n"))}</pre>
      ${r.mapped&&!r.copy?tag("send","Send to kitchen printer",`data-order="${v.order}" data-round="${v.round}" data-path="${path}"`,true):""}
      <p>${r.mapped||r.copy?"Check the paper and queue. Browser copies are labelled to avoid duplicate preparation.":"Choose the same paper size in your browser and printer."}</p>
      <div class="tp-tools"><select aria-label="Roll width" id="tp-roll">${choices([[58,"58 mm"],[80,"80 mm"]],r.width)}</select>
      ${tag("print",r.copy||r.mapped?"Print copy":"Print KOT",r.copy||r.mapped?'data-copy="1"':"")}</div>`);
  }
  function print(b){
    const width=$("#tp-roll").value==="58"?48:72;
    const popup=window.open("","_blank","width=400,height=650");
    if(!popup)throw Error("Allow pop-ups to print kitchen tickets.");
    popup.opener=null;
    popup.document.write(`<!doctype html><meta charset="utf-8"><title>Kitchen ticket</title><style>@page{margin:0}body{margin:2mm auto;width:${width}mm;max-width:96%;font:700 11pt/1.4 Arial;white-space:pre-wrap;overflow-wrap:anywhere}</style><body>${b.dataset.copy?"COPY - DO NOT PREPARE TWICE\n":""}${esc($("pre").textContent)}</body>`);
    popup.document.close();popup.focus();popup.print();
  }
  document.addEventListener("click",async e=>{
    const b=e.target.closest?.("[data-tp],[data-thermal-setup],[data-thermal-counter],[data-thermal-kot]");
    if(!b||!valid())return;
    const d=b.dataset,a=d.tp,handle=session;
    if(a==="close"){modal.close();return;}
    if(busy)return;
    busy=true;b.disabled=true;b.setAttribute("aria-busy","true");
    try{
      if("thermalSetup" in d || a==="refresh")await setup();
      else if(d.thermalKot)await preview(b);
      else if(d.thermalCounter)window.alert(result(await api("counter",{order:d.thermalCounter})));
      else if(a==="send")message(result(await api(d.path,{order:d.order,round:Number(d.round),preview:false})));
      else if(a==="print")print(b);
      else if(a==="copy") { $("textarea").select();await navigator.clipboard.writeText($("textarea").value);message("Code copied. Paste it only into your station."); }
      else await change(a,b);
    }catch(err){if(handle===session)message(err.message||"Check the station and retry.");}
    finally{if(handle===session)busy=false;b.disabled=false;b.removeAttribute("aria-busy");}
  });
  window.ServeThermal={start,reset,button,counter:()=>current.paired && current.counter};
})();
