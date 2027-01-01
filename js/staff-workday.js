"use strict";
(()=>{
  const $=id=>document.getElementById(id), box=$("workday"),body=$("wdBody"),trigger=$("workdayOpen");
  if(!box||!trigger)return;
  const esc=v=>String(v??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x]));
  const money=v=>v==null?"—":"₹"+(v/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const hours=m=>Math.floor(m/60)+"h "+m%60+"m";
  const at=v=>new Date(v).toLocaleString("en-IN",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:data.zone});
  const button=(op,label,id="",primary=false)=>`<button type="button" data-wd="${op}" data-id="${esc(id)}" class="${primary?"wd-primary":""}">${esc(label)}</button>`;
  const field=(name,label,value="",type="text",attrs="")=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" required ${type==="text"&&name!=="order"?'minlength="2" maxlength="90"':""} ${attrs}></label>`;
  const amount=(name,label,value,zero=false)=>field(name,label+" (₹)",value==null?"":(value/100).toFixed(2),"number",
    'inputmode="decimal" step=".01" min="'+(zero?"0":"0.01")+'" max="999999999.99"');
  const select=(name,label,values,current)=>`<label>${label}<select name="${name}" required>${values.map(([k,v])=>`<option value="${esc(k)}" ${String(k)===String(current)?"selected":""}>${esc(v)}</option>`).join("")}</select></label>`;
  const form=(action,fields,label,entry="")=>`<form data-form="${action}" data-entry="${esc(entry)}">${fields}<button class="wd-primary">${label}</button></form>`;
  const metrics=rows=>`<div class="wd-grid">${rows.map(([k,v])=>`<div><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join("")}</div>`;
  const card=(title,html)=>`<section><h3>${esc(title)}</h3>${html}</section>`;
  const tabs={queue:"Approvals",pay:"Attendance & salary",summary:"Daily summary",rules:"Owner controls"};
  const labels={cancel:"Cancel order",discount:"Discount",complimentary:"Complimentary food",expense:"Expense"};
  const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  let data,tab,staff="",month="",selected="",busy=false,epoch=0,account,last="",polling=false,kind="",decision="";
  const api=(params,payload)=>staffFetchJson(STAFF_API_BASE+"/workday"+params,{cache:"no-store",signal:AbortSignal.timeout(25000),
    ...(payload?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}:{})});
  function message(text="",bad=false){$("wdMessage").textContent=text;$("wdMessage").classList.toggle("wd-error",bad);}
  function requestForm(){
    if(!data.kinds.length)return "";
    if(!data.kinds.includes(kind))kind=data.kinds[0];
    const fields=select("kind","Request",data.kinds.map(k=>[k,labels[k]]),kind)+
      (kind==="expense"?field("category","Category")+select("method","Paid via",["cash","upi","card","bank","petty"].map(k=>[k,k.toUpperCase()])):
        field("order","Order number","","text",'inputmode="numeric" maxlength="18" pattern="[1-9][0-9]*"'))+
      (["expense","discount"].includes(kind)?amount("amount",kind==="expense"?"Expense":"Discount before GST"):"")+field("note","Reason");
    return card(data.owner?"Owner action":"New request",form("request",fields,data.owner?"Apply action":"Submit request")+
      (kind==="discount"&&data.limit?`<p>Up to ${money(data.limit)} applies immediately. Larger discounts need approval.</p>`:"")+
      (["discount","complimentary"].includes(kind)?"<p>One adjustment per unbilled, unpaid staff POS order. New items are charged separately.</p>":""));
  }
  function approvals(){
    const rows=data.queue;
    const render=r=>{
      const d=r.details;
      const keys=r.mine?["withdrawn"]:data.owner?["approved","rejected"]:[];
      return `<article><div class="wd-line"><strong>${labels[r.kind]} ${d.order?"#"+esc(d.order):esc(d.category)}</strong>
        <b>${d.amount?money(d.amount):d.original!=null?money(Math.round(d.original*100)):""}</b></div>
        <p>${esc(r.requester)} · ${at(r.created)}${d.method?" · "+esc(d.method):""} · ${esc(d.note)}</p>
        ${d.totals?`<p>Order total ${money(Math.round(d.original*100))} → ${money(Math.round(d.totals.total*100))}</p>`:""}
        ${r.decision?`<small>${esc(r.decision)} · ${at(r.reviewed)} · ${esc(r.reason)}</small>`:
        decision===r.id?form("decide",select("decision","Decision",keys.map(k=>[k,{approved:"Approve & apply",rejected:"Reject",withdrawn:"Withdraw"}[k]]))+field("note","Decision note"),"Confirm",r.id)+button("back","Cancel"):
          keys.length?button("review",r.mine?"Withdraw":"Review",r.id,true):""}</article>`;
    };
    return card("Awaiting decision",rows.filter(r=>!r.decision).map(render).join("")||"<p>No pending requests.</p>")+
      requestForm()+card("Recent decisions",rows.filter(r=>r.decision).map(render).join("")||"<p>No decisions yet.</p>");
  }
  function attendance(){
    const {pay:p,people,owner,today}=data;
    if(!p)return card("Your team","<p>Add your first employee in Manage staff.</p>");
    const employee=people.find(r=>r.id===staff);
    const t=p.terms;
    const policy=t?`${money(t.daily)} / ${t.hours}h · OT ${money(t.overtime)} / h · ${days[t.off]||"No weekly"} off`:"Pay rates not set";
    const current=month===today.slice(0,7);
    let html=`<div class="wd-line wd-screen">${owner?select("employee","Team member",people.map(r=>[r.id,r.name+(r.active?"":" · inactive")+" #"+r.id]),staff):""}
      ${field("period","Pay month",month,"month",'max="'+today.slice(0,7)+'"')}${button("period","View month")}</div>`;
    html+=`<div class="wd-line"><h3>${esc(p.employee||employee.name)} · ${esc(month)}</h3>${p.final?button("print","Print payslip"):""}</div>
      <p>${esc(policy)}</p>`;
    if(current||p.active)html+=`<div class="wd-line wd-screen"><strong>${p.active?"On duty since "+at(p.active.at):"Off duty"}</strong>
      ${owner?"":button(p.active?"out":"in",p.active?"Clock out":"Clock in","",true)}</div>`;
    if(owner&&p.active?.date.startsWith(month))html+='<details class="wd-screen"><summary>Close missed punch</summary>'+
      form("closePunch",field("minutes","Minutes for open shift","","number",'min="0" max="1440"')+field("note","Reason"),"Close punch",p.active.id)+"</details>";
    html+=metrics([["Worked",hours(p.worked)],["Overtime",hours(p.ot)],["Regular pay",t?money(p.earned):"—"],
      ["Overtime pay",t?money(p.extra):"—"],["Advances",money(p.advance)],[p.paid?"Paid":p.final?"Final net":"Estimated net",t?money(p.net):"—"]]);
    if(p.paid)html+=`<p>Payment recorded ${at(p.paid)} · ${esc(p.reference)}</p>`;
    if(owner&&!p.final){
      html+=`<details class="wd-screen"><summary>Set rates & weekly off</summary>
        <p>Effective from this month until changed. Regular pay is prorated by minutes. Time beyond normal hours and work on the weekly off use the overtime rate.</p>${
        form("terms",amount("daily","Daily rate",t?.daily)+field("hours","Normal hours",t?.hours||8,"number",'min="1" max="24"')+
          amount("overtime","Overtime per hour",t?.overtime,true)+select("off","Weekly off",[[-1,"None"],...days.map((n,i)=>[i,n])],t?.off??-1),"Save rates")}${t?button("clearTerms","Stop rates from this month"):""}</details>
        <details class="wd-screen"><summary>Correct attendance</summary>${
        form("adjust",field("date","Date",current?today:month+"-01","date",'min="'+month+'-01" max="'+(current?today:new Date(Date.UTC(+month.slice(0,4),+month.slice(-2),0)).toISOString().slice(0,10))+'"')+
          field("minutes","Total minutes","","number",'min="0" max="1440"')+field("note","Reason"),"Save correction")}</details>`;
      if(current)html+=`<details class="wd-screen"><summary>Record salary advance</summary>${form("advance",amount("amount","Advance")+field("note","Payment reference"),"Record advance")}</details>`;
      if(!current&&t)html+=button("finalize","Lock monthly salary","",true);
    }
    if(owner&&p.final&&!p.paid&&p.net>0)html+=form("paid",field("note","Payment reference"),"Record paid",p.final);
    html+=card("Attendance",p.days.map(d=>`<article><div class="wd-line"><b>${d.date} ${d.rest?"· Weekly off":""}</b>${hours(d.minutes)} · OT ${hours(d.overtime||0)}</div>
      <small>${d.punches.map(a=>a.action+" "+at(a.at)+(a.note?" · "+esc(a.note):"")).reverse().join(" · ")}${d.adjustment?" · Corrected · "+esc(d.adjustment.note):""}${d.review?" · Review long shift":""}</small></article>`).join("")||"<p>No punches in this month.</p>");
    if(p.advances.length)html+=card("Advances",p.advances.map(a=>`<article>${at(a.at)} · ${money(a.amount)} · ${esc(a.note)} ${
      owner&&!p.final?decision===a.id?form("voidAdvance",field("note","Reversal reason"),"Reverse advance",a.id):button("review","Reverse",a.id):""}</article>`).join(""));
    return html;
  }
  function summary(){
    const row=data.history.find(x=>x.report.date===selected);
    const r=row?.report||data.preview;
    return `<div class="wd-line wd-screen">${select("which","Business day",[[data.today,"Today · live"],...data.history.map(x=>[x.report.date,x.report.date])],r.date)}${button("print","Print summary")}</div>`+
      card(r.date+(row?" · Saved summary":" · Live estimate"),metrics([
        ["Sales before tax",money(r.sales)],["Net receipts",money(r.receipts)],["Expenses",money(r.expenses)],
        ["Estimated profit",money(r.profit)],["Refunds",money(r.refunds)],["Cash difference",r.cash==null?"Awaiting close":money(r.cash)],
        ...(r.food==null?[]:[["Food sales",money(r.food)],["Food outstanding",money(r.unpaid)],["Cancellations",r.cancelled]]),
        ...(r.rooms==null?[]:[["Rooms & services",money(r.rooms+r.services)],["Occupancy",r.occupied+" / "+r.capacity],["In-house due",money(r.inHouseDue)]])
      ])+`<p>Operating estimate from recorded sales and costs. ${r.incomplete?"Incomplete cost or tax data. ":""}${r.excluded?r.excluded+" non-live orders excluded. ":""}${r.unverified?money(r.unverified)+" outstanding needs verification.":""}</p>`)+
      (r.low?card("Low stock · "+r.low.length,`<p>${esc(r.low.join(", ")||"No items below threshold.")}</p>`):"")+
      (row?`<p>Created ${at(row.created)} · Dashboard ${Object.entries(row.delivery).map(([k,v])=>" · "+esc(k)+" "+esc(v)).join("")}</p>`:
        "<p>Schedule the previous day’s report in Owner controls.</p>");
  }
  function rules(){
    const {policy:p,channels:ch}=data;
    const toggle=(name,label,enabled=true)=>`<label class="wd-switch"><input name="${name}" type="checkbox" ${p[name]&&enabled?"checked":""} ${enabled?"":"disabled"}>${esc(label)}</label>`;
    return form("policy",card("Approval rules",
      (data.pos?toggle("cancel","Require approval for staff cancellations")+toggle("discount","Allow POS discount requests")+
        amount("limit","Cashier discount without approval",p.limit,true)+toggle("complimentary","Allow complimentary food requests"):"")+
      toggle("expense","Allow expense requests",data.reports)+"<p>Only owners can decide. Approved expenses post once in Stock &amp; accounts.</p>")+
      card("Automatic daily summary",toggle("summary","Save yesterday’s summary each day",data.reports)+field("time","Local time · "+data.zone,p.time,"time")+
        ["email","whatsapp"].map(k=>toggle(k,(k==="email"?"Email":"WhatsApp")+(ch[k]?" · "+ch[k]:" · delivery unavailable"),!!ch[k]&&data.reports)).join("")+
        "<p>Only enable delivery to a private, verified owner address with consent.</p>")+
        field("currentPin","Owner PIN","","password",'autocomplete="current-password" inputmode="numeric"'),"Save controls");
  }
  function render(){
    $("wdHeading").textContent=tabs[tab];
    $("wdEyebrow").textContent="WORKDAY · "+data.zone;
    $("wdNav").innerHTML=Object.keys(tabs).filter(k=>!["rules","summary"].includes(k)||data.owner&&(k==="rules"||data.reports))
      .map(k=>button("tab",tabs[k],k,k===tab)).join("")+button("refresh","Refresh");
    body.innerHTML=({pay:attendance,queue:approvals,summary,rules})[tab]();
  }
  function clear(){
    epoch++;busy=false;data=account=null;
    last=month=staff=kind=selected=decision="";
    body.innerHTML=$("wdNav").innerHTML="";
    box.close();$("workdayCount").textContent="";
    $("staffProfileMenuButton")?.removeAttribute("data-wd-count");
  }
  async function load(payload){
    if(busy)return;
    const old=epoch;
    const valid=()=>old===epoch&&box.open&&STAFF_STATE.staffUser===account;
    busy=true;box.setAttribute("aria-busy","true");
    message(payload?"Saving…":"Loading…");
    let saved;
    try{
      if(payload)saved=await api("",payload);
      if(!valid())return;
      const result=await api("?"+new URLSearchParams({tab,staff,month}));
      if(!valid())return;
      data=result;decision="";
      if(data.pay){staff=data.staff;month=data.pay.period;}
      render();
      message(saved?(payload.action==="request"&&!saved.automatic?"Sent to the owner.":"Saved."):"");
      if(payload)void poll();
      if(payload?.action==="decide"||saved?.automatic){
        if(typeof loadStaffOrders==="function"&&canStaffAccessView("orders"))void loadStaffOrders().catch(()=>{});
      }
    } catch(e) {
      if(!valid())return;
      if(saved||!payload)body.innerHTML=button("refresh","Try loading again");
      const pin=body.querySelector("[name=currentPin]");if(pin)pin.value="";
      box.scrollTop=0;
      message((saved?"Saved. Refresh to see changes. ":"")+(e.message||"Unable to load workday."),true);
    } finally {if(old===epoch){busy=false;box.removeAttribute("aria-busy");}}
  }
  function save(fields,id=crypto.randomUUID()){
    if(!confirm("Confirm "+({in:"clock in",out:"clock out",policy:"owner controls",closePunch:"corrected clock out",terms:"new pay rates",adjust:"attendance correction",
      clearTerms:"stop pay rates from "+month+" until the next rate change",
      paid:"payment already made",advance:"advance already paid",voidAdvance:"advance reversal",finalize:"salary lock for "+month,
      request:labels[fields.request?.kind]+(fields.request?.order?" #"+fields.request.order:""),decide:fields.decision+" decision"}[fields.action])+
      (fields.amount||fields.request?.amount?" · "+money(fields.amount||fields.request.amount):"")+"?"))return;
    void load({...fields,id});
  }
  const period=()=>({staff,month});
  box.addEventListener("submit",event=>{
    event.preventDefault();
    if(busy)return;
    const f=event.target,a=f.dataset.form,v=Object.fromEntries(new FormData(f));
    for(const k of ["amount","limit","daily","overtime"])if(k in v)v[k]=Math.round(Number(v[k])*100);
    for(const k of ["hours","off","minutes"])if(k in v)v[k]=Number(v[k]);
    let input={action:a,...v};
    if(a==="request")input={action:a,request:v};
    else if(a==="policy"){
      for(const k of ["cancel","discount","expense","complimentary","summary","email","whatsapp"])input[k]=v[k]==="on";
      Object.assign(input,{version:data.policy.version,limit:v.limit||0,emailTo:data.channels.email,whatsappTo:data.channels.whatsapp});
    }else if(a!=="decide")Object.assign(input,period());
    if(f.dataset.entry)input.entry=f.dataset.entry;
    f.dataset.key||=crypto.randomUUID();
    save(input,f.dataset.key);
  });
  box.addEventListener("change",e=>{
    if(busy)return;
    if(e.target.name==="kind"){kind=e.target.value;render();}
    if(e.target.name==="which"){selected=e.target.value;render();}
    if(["employee","period"].includes(e.target.name)){
      const input=box.querySelector("[name=period]");
      if(input.reportValidity()){
        staff=box.querySelector("[name=employee]")?.value||staff;
        month=input.value;void load();
      }
    }
  });
  box.addEventListener("click",e=>{
    const btn=e.target.closest("[data-wd]");
    if(!btn||busy)return;
    const op=btn.dataset.wd,id=btn.dataset.id;
    if(op==="close")return box.close();
    if(op==="print")return window.print();
    if(op==="tab"){tab=id;box.scrollTop=0;body.innerHTML="";}
    if(["tab","refresh","period"].includes(op))return void load();
    if(op==="back"||op==="review"){decision=id;return render();}
    if(op==="finalize"||op==="clearTerms")return save({action:op,...period(),stamp:data.pay.stamp});
    if(op==="in"||op==="out")return save({action:op});
  });
  box.oncancel=e=>{if(busy)e.preventDefault();};
  box.onclose=()=>{epoch++;data=null;body.innerHTML=$("wdNav").innerHTML="";};
  trigger.onclick=()=>{
    if(!STAFF_STATE.staffUser)return;
    setStaffProfileMenuExpanded(false);
    account=STAFF_STATE.staffUser;staff=month=decision=selected="";
    tab=isStaffOwnerSession()?"queue":"pay";
    box.showModal();void load();
  };
  async function poll(){
    if(document.hidden||!navigator.onLine||polling||!STAFF_STATE.staffUser||!getStaffToken())return;
    const user=STAFF_STATE.staffUser;
    polling=true;
    try{
      const r=await api("?tab=badge");
      if(user!==STAFF_STATE.staffUser)return;
      const key=r.pending+"/"+r.last;
      $("workdayCount").textContent=r.pending?" · "+r.pending+" pending":"";
      const btn=$("staffProfileMenuButton");
      if(last&&key!==last){
        if(box.open&&tab==="queue"&&!busy&&!decision&&!body.querySelector("form"))void load();
        else if(box.open&&!busy)message("Approval updates available. Refresh when ready.");
        else btn?.setAttribute("data-wd-count","•");
      }
      if(r.pending)btn?.setAttribute("data-wd-count",String(r.pending));
      else if(isStaffOwnerSession()||box.open)btn?.removeAttribute("data-wd-count");
      last=key;
    }catch{}finally{polling=false;}
  }
  window.workdayDesk={clear};
  setInterval(poll,45000);
  document.addEventListener("visibilitychange",poll);
  setTimeout(poll,6000);
})();
