"use strict";
(()=>{
  const desk=document.getElementById("stayDesk"),body=document.getElementById("stayContent"),notice=document.getElementById("stayMessage");
  const h=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const cash=n=>"₹"+(n/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const sum=(a,k)=>a.reduce((t,x)=>t+x[k],0);
  const btn=(op,label,id="",primary=false)=>`<button type="button" data-do="${op}" data-id="${h(id)}" class="${primary?"op-primary":""}">${h(label)}</button>`;
  const input=(key,label,type="text",value="",optional=false)=>`<label>${h(label)}<input name="${key}" type="${type}" maxlength="90" value="${h(value)}" ${optional?"":"required"}></label>`;
  const num=(k,label,v="",money=false,min=0)=>`<label>${h(label)}<input required name="${k}" type="number" min="${min}" step="${money?".01":"1"}" value="${h(v)}" data-factor="${money?100:1}"></label>`;
  const amt=(k,label,v="")=>num(k,label+" (₹)",v,true);
  const select=(key,label,opts,v="",optional=false)=>`<label>${h(label)}<select name="${key}" ${optional?"":"required"}><option value="">${optional?"None":"Choose…"}</option>${opts.map(([id,t])=>`<option value="${h(id)}" ${id===v?"selected":""}>${h(t)}</option>`).join("")}</select></label>`;
  const panel=(heading,inner,tools="")=>`<section class="op-panel"><div class="op-row"><h3>${h(heading)}</h3><div class="op-row">${tools}</div></div>${inner}</section>`;
  const grid=s=>`<div class="op-grid">${s}</div>`;
  const form=(action,html,save="Save")=>`<form class="op-stack" data-action="${action}">${html}<div class="op-row">${btn("back","Cancel")}<button type="submit">${h(save)}</button></div></form>`;
  const table=(heads,rows)=>rows.length?`<div class="op-scroll" tabindex="0"><table><thead><tr>${heads.map(k=>`<th>${h(k)}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:'<p>No records here yet.</p>';
  const date=v=>new Date(v).toLocaleString("en-IN",{timeZone:m.timezone,dateStyle:"medium",timeStyle:"short"});
  const opt=list=>list.map(x=>[x.id,x.name]);
  const stay=s=>s.room+" · "+s.guest+" · #"+s.id;
  const bookOpts=a=>a.map(s=>[s.id,stay(s)]);
  const api=(path="",payload)=>staffFetchJson(STAFF_API_BASE+"/folios"+path,{cache:"no-store",signal:AbortSignal.timeout(30000),
    ...(payload?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}:{})});
  let session,generation=0,busy=false,tab,m,mode,target,rooms,proposal,filter;
  function alertText(s="",bad=false){notice.textContent=s;notice.classList.toggle("bad",bad);desk.scrollTop=0;}
  function clear(){
    generation++;session=m=rooms=proposal=null;busy=body.inert=false;body.replaceChildren();if(desk.open)desk.close();
    alertText();
  }
  async function run(task,done){
    if(busy)return;
    busy=body.inert=true;const g=++generation;alertText("Please wait…");
    try{
      const r=await task();
      if(g!==generation)return;
      if(session!==STAFF_STATE.staffUser)return clear();
      alertText();done(r);
    }catch(e){if(g===generation)alertText(e.message||"Refresh and check the latest entry.",true);}
    finally{if(g===generation)busy=body.inert=false;}
  }
  function reload(){
    run(()=>api(),r=>{m=r;mode=target=rooms=proposal=null;render();});
  }
  function save(f,kind,values){
    const id=f.dataset.key||(f.dataset.key=crypto.randomUUID());
    if(!confirm(kind==="receipt"?"Record "+cash(sum(values.lines,"amount"))+" already received? This records a receipt only.":"Confirm "+(({group:"all room bookings",link:"booking group",route:"folio split",cancel:"charge cancellation",stage:values.stage,delivery:"laundry return",statement:"corporate statement"})[kind]||kind)+"?"))return;
    run(async()=>{
      await api("",{kind,id,...values});
      try{return await api();}catch{return null;}
    },r=>{
      if(["group","receipt"].includes(kind)&&typeof loadStaffRoomOperations==="function")void loadStaffRoomOperations({silent:true}).catch(()=>{});
      if(!r){body.replaceChildren();return alertText("Saved. Refresh to reload.",true);}
      m=r;mode=target=rooms=proposal=null;
      if(kind==="group"||kind==="link"){tab="folios";filter="group:"+id;}
      if(kind==="statement"||kind==="receipt"){mode="document";target=id;}
      render();alertText("Saved.");
    });
  }
  function groups(){
    return panel("Room groups",table(["Group","Bookings","Rooms",""],m.groups.map(g=>[h(g.name),g.bookings.length,
      m.stays.filter(s=>s.group===g.id).map(s=>h(s.room)+" · "+h(s.status)).join("<br>"),btn("master","Master folio",g.id)])),
      m.canBook?btn("link","Link bookings")+btn("group","+ Group booking","",true):"")+
      panel("Stays",table(["Room","Guest","Arrival","Departure","Status",""],m.stays.map(s=>[h(s.room),h(s.guest),h(s.arrival),h(s.departure),h(s.status),btn("stay","Folio",s.id)])));
  }
  const companyOptions=()=>opt(m.companies);
  function bookingForm(){
    if(mode==="link"){
      const candidates=m.stays.filter(s=>!s.group&&["confirmed","checked_in"].includes(s.status));
      return panel("Link existing reservations",form("link",input("name","Group name")+grid(candidates.map(s=>`<label class="stay-tick"><input type="checkbox" name="bookings" value="${s.id}">${h(stay(s))}</label>`).join("")),"Link selected"));
    }
    if(proposal){
      return panel("Review · "+proposal.name+" · "+proposal.from+" – "+proposal.to,
        table(["Room","Guest","Tax","Total"],proposal.quote.lines.map(l=>[h(l.room),h(l.guest),cash(l.tax),cash(l.amount)]))+
        form("confirm","<p>No advance · All rooms are confirmed together.</p>","Reserve · "+cash(proposal.quote.total)));
    }
    if(!rooms)return panel("New group",form("availability",grid(input("from","Arrival","date",m.today)+input("to","Departure","date")),"Check availability"));
    return panel(rooms.from+" – "+rooms.to,form("quote",grid(input("name","Group name")+input("phone","Contact phone","tel")+select("company","Company pays for rooms",companyOptions(),"",true))+
      "<p>Select at least two rooms. For mandatory advances, use New booking first and link the reservations.</p>"+
      rooms.list.map(s=>`<div class="op-panel"><label class="stay-tick"><input name="selected" type="checkbox" value="${s.id}">Room ${h(s.room)} · capacity ${s.capacity}</label>
        <div class="op-grid" hidden>${input("guest"+s.id,"Lead guest","text","",true)}${num("adults"+s.id,"Adults",1,false,1)}${num("children"+s.id,"Children",0)}</div></div>`).join(""),"Review charges"));
  }
  function filtered(){
    const [type,k]=filter.split(":");
    return m.lines.filter(l=>!type||type==="group"&&l.group===k||type==="stay"&&l.booking===k||type==="company"&&l.parts.some(p=>p.payer===k)||type==="event"&&l.id===k);
  }
  const partTable=parts=>table(["Charge","Payer","Gross","Tax","Paid","Due"],parts.map(p=>[h(p.kind+" · "+p.ref),h(p.name),cash(p.amount),cash(p.tax),cash(p.paid),cash(p.due)]));
  function folios(){
    const options=[...m.groups.map(g=>["group:"+g.id,"Group · "+g.name]),...m.stays.map(s=>["stay:"+s.id,stay(s)]),
      ...m.companies.map(c=>["company:"+c.id,"Company · "+c.name]),...m.banquets.map(b=>["event:"+b.id,"Banquet · "+b.name])];
    const list=filtered(),all=list.flatMap(l=>l.parts.filter(p=>!filter.startsWith("company:")||p.payer===filter.slice(8)).map(p=>({...p,kind:l.kind,ref:l.ref,
      payerKey:p.payer==="guest"?"guest:"+(l.booking||l.id):p.payer==="master"?"master:"+l.group:
        p.payer.startsWith("person:")?p.payer+":"+(l.group||l.booking||l.id):p.payer})));
    const payers=[...new Map(all.map(p=>[p.payerKey,p.name]))];
    const parts=target?all.filter(p=>p.payerKey===target):all;
    const meals=m.stays.filter(s=>s.food&&!target&&(!filter||filter==="stay:"+s.id||filter==="group:"+s.group));
    const mealDue=meals.reduce((n,s)=>n+s.food.due,0);
    return `<div class="op-row op-no-print">${select("view","Filter folios",options,filter,true)}
      ${select("payerFilter","Separate payer copy",payers,target,true)}${btn("print","Print / PDF")}</div>`+
      panel(options.find(x=>x[0]===filter)?.[1]||"All folios",
        `<small>${h(m.hotel)} · ${target?"Payer copy · "+h(parts[0]?.name):"Master statement"} · Room-service food stays on the regular checkout bill. This statement is not a tax invoice.</small>`+
        partTable(parts)+`<strong>Gross ${cash(sum(parts,"amount"))} · Paid ${cash(sum(parts,"paid"))} · Due ${cash(sum(parts,"due"))}</strong>`,
        m.owner&&!target&&sum(parts,"due")?btn("receipt","Record receipt","",true):"")+
      (meals.length?panel("Room service · collected at checkout",table(["Room","Charges","Due"],meals.map(s=>
        [h(stay(s)),cash(s.food.total),cash(s.food.due)]))+"<strong>Due including room service · "+cash(sum(parts,"due")+mealDue)+"</strong>"):"")+
      (m.owner?`<div class="op-no-print">${panel("Charge routing",table(["Charge","Status","Amount",""],list.map(l=>[h(l.kind+" · "+l.ref),h(l.conflict?"Review receipt":l.changed?"Rate changed":l.status),cash(l.amount),
        !l.closed&&!l.routeLocked&&!l.conflict?btn("route","Split / assign",l.id):"Locked"])))}</div>`:"");
  }
  function share(l,p={}){
    const person=p.payer?.startsWith("person:");
    const opts=[["guest",l.guest],...(l.group?[["master","Group organiser"]]:[]),...companyOptions(),["person","Other guest"]];
    return grid(select("payer","Payer",opts,person?"person":p.payer)+input("person","Other guest name","text",person?p.payer.slice(7):"",true)+
      amt("amount","Share",p.amount?p.amount/100:"")+btn("remove","Remove"));
  }
  function routeForm(){
    const l=m.lines.find(l=>l.id===target);
    return panel(l.ref+" · "+cash(l.amount),form("route",`<p>Allocate the entire gross charge. Existing room receipts apply in payer order.</p><div id="shares" class="op-stack">${l.parts.map(p=>share(l,p)).join("")}</div><div>${btn("share","+ Payer")}</div>`,"Save allocation"));
  }
  function services(){
    const list=m.services.slice().reverse();
    return panel("Laundry & minibar",table(["Room","Charge","Total","Status",""],list.map(s=>[
      h(m.stays.find(b=>b.id===s.booking)?.room),h(s.type+" · "+s.qty+" × "+s.name)+"<small>"+h(s.note)+"</small>",cash(s.rate*s.qty),h(s.status),
      (s.status==="received"?btn("delivery","Return laundry",s.id):"")+(m.owner&&s.status!=="cancelled"&&!m.lines.find(l=>l.id===s.id)?.routeLocked?btn("cancel","Void",s.id):"")
    ])),btn("service","+ Post charge","",true));
  }
  function companies(){
    return panel("Corporate accounts",table(["Company","Terms","Limit","Due",""],m.companies.map(c=>[h(c.name),c.terms+" days",cash(c.limit),cash(c.due),
      btn("corporate","Ledger",c.id)+" "+btn("statement","Bill",c.id)])),btn("company","+ Company","",true))+
      panel("Statements",table(["Number","Company","Due date","Billed","Outstanding",""],m.statements.slice().reverse().map(s=>{
        const outstanding=sum(m.flat.filter(p=>p.statement===s.number),"due");
        return [h(s.number),h(s.company.name),`<span class="${s.due<m.today&&outstanding?"op-alert":""}">${s.due}</span>`,cash(s.total),cash(outstanding),btn("document","View",s.id)];
      })));
  }
  function banquets(){
    return panel("Banquet calendar",`<small>Times in ${h(m.timezone)} · Tentative events also hold the venue.</small>`+
      table(["Function","Venue","Start / end","Guests","Total","Status",""],[...m.banquets].sort((a,b)=>a.start.localeCompare(b.start)).map(e=>[
        h(e.name)+"<small>"+h(e.customer+" · "+e.contact)+"</small><small>"+h(e.package+" · "+e.note)+"</small>",
        h(m.venues.find(v=>v.id===e.venue)?.name),date(e.start)+"<br>"+date(e.end),e.people,cash(e.people*e.rate+e.fixed),e.status,
        (e.status==="tentative"?btn("confirmed","Confirm",e.id):e.status!=="cancelled"?btn("eventView","Folio",e.id):"")+
        (e.status==="confirmed"?btn("completed","Complete",e.id):"")+
        (["tentative","confirmed"].includes(e.status)?btn("cancelled","Cancel",e.id):"")
      ])),btn("venue","+ Venue")+btn("event","+ Event","",true))+
      panel("Venues",table(["Name","Capacity"],m.venues.map(v=>[h(v.name),v.capacity])));
  }
  function receipts(){
    return panel("Receipt register",table(["Time","Reference","Method","Amount",""],m.receipts.slice().reverse().map(r=>[date(r.at),h(r.reference),r.method,cash(r.total),btn("document","View",r.id)])));
  }
  function documentView(){
    const s=[...m.receipts,...m.statements].find(r=>r.id===target);
    return panel(s.company?"Corporate statement · "+s.number:"Receipt · "+s.reference,
      `<small>${h(m.hotel)} · ${date(s.at)} · ${h(s.actor)}</small>`+
      (s.company?`<strong>${h(s.company.name)}</strong><p>${h([s.company.address,s.company.gstin,s.company.contact].filter(Boolean).join(" · "))}</p><p>Due ${s.due} · ${h(s.note)}</p>`+partTable(s.lines):
        table(["Item","Payer","Statement","Received"],s.lines.map(l=>[h(l.kind+" · "+l.ref),h(l.payer),h(l.statement),cash(l.amount)])))+
      `<strong>${h(s.method||"Total billed")} · ${cash(s.total)}</strong><small>Refer to original tax documents. This is a record at issue time.</small>`,
      btn("back","Back")+btn("print","Print / PDF"));
  }

  function receiptForm(){
    const options=filtered().filter(l=>!l.closed&&!l.conflict&&!l.changed).flatMap(l=>l.parts.filter(p=>p.due&&(!filter.startsWith("company:")||p.payer===filter.slice(8))).map(p=>({...p,ref:l.ref})));
    return panel("Record money already received",form("receipt",
      "<p>Enter only amounts actually received. Room entries update the booking balance. Services and events appear in the folio receipt register.</p>"+
      grid(select("method","Method",[["cash","Cash"],["upi","UPI"],["card","Card"],["bank_transfer","Bank transfer"]])+input("reference","Unique receipt reference"))+
      table(["Charge","Payer","Due","Received"],options.map(p=>[h(p.ref),h(p.name),cash(p.due),amt("pay:"+p.key,"Received",0)])),"Review receipt"));
  }
  function statementForm(){
    const company=m.companies.find(c=>c.id===target);
    const entries=m.flat.filter(p=>p.payer===target&&!p.statement&&p.due);
    return panel(company.name+" · Unbilled shares",form("statement",input("note","PO number / note","text","",true)+
      table(["Select","Date","Charge","Guest","Balance"],entries.map(p=>[`<input type="checkbox" name="keys" aria-label="${h(p.ref)}" value="${h(p.key)}" checked>`,
        p.at.slice(0,10),h(p.kind+" · "+p.ref),h(p.guest),cash(p.due)])),"Issue statement"));
  }
  function editor(){
    if(["group","link"].includes(mode))return bookingForm();
    if(mode==="document")return documentView();
    if(mode==="route")return routeForm();
    if(mode==="receipt")return receiptForm();
    if(mode==="statement")return statementForm();
    const fields={
      company:()=>input("name","Company")+input("contact","Billing contact")+input("address","Billing address")+input("place","Place of supply · two-digit state code")+
        input("gstin","GSTIN if registered","text","",true)+amt("limit","Credit limit")+num("terms","Payment terms in days",30),
      service:()=>select("booking","In-house guest",bookOpts(m.stays.filter(s=>s.status==="checked_in")))+select("type","Service",[["Laundry","Laundry"],["Minibar","Minibar"]])+
        input("name","Item")+num("qty","Quantity",1,false,1)+amt("rate","Unit price incl. tax")+amt("tax","Included tax for line",0)+input("note","Note / ticket","text","",true),
      venue:()=>input("name","Venue")+num("capacity","Capacity",1,false,1),
      event:()=>select("venue","Venue",opt(m.venues))+input("name","Event")+input("customer","Organiser")+input("contact","Contact")+
        input("start","Start · "+m.timezone,"datetime-local")+input("end","End · "+m.timezone,"datetime-local")+
        num("people","Guests",1,false,1)+input("package","Catering / package")+amt("rate","Per guest incl. tax",0)+amt("fixed","Hall & extras incl. tax",0)+
        amt("tax","Included tax for event",0)+select("group","Link to room group",opt(m.groups),"",true)+input("note","Notes","text","",true),
      cancelled:()=>input("note","Reason"),cancel:()=>input("reason","Reason")
    };
    return panel(({company:"New company",venue:"Add venue",event:"Hold venue",service:"Post service",cancel:"Void charge",cancelled:"Cancel event"})[mode],form(mode,grid(fields[mode]())));
  }
  function render(){
    const tabs={groups:"Groups",folios:"Folios",services:"Laundry & minibar",...(m.owner?{companies:"Companies",banquets:"Banquets",receipts:"Receipts"}:{})};
    body.innerHTML=`<nav>${Object.entries(tabs).map(([k,name])=>`<button type="button" data-do="tab" data-id="${k}" aria-pressed="${tab===k}">${name}</button>`).join("")}</nav>`+
      (mode?editor():({groups,folios,services,companies,banquets,receipts})[tab]());
    desk.scrollTop=0;
  }
  // Convert the wall clock in the property's zone, even on a travelling manager's device.
  function localTime(value){
    const time=Date.parse(value+":00Z");
    const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:m.timezone,dateStyle:"short",timeStyle:"short",hourCycle:"h23"});
    const wall=n=>fmt.format(new Date(n)).replace(" ","T");
    const instant=time+(time-Date.parse(wall(time)+":00Z"));
    if(wall(instant)!==value)throw Error("Choose a valid local event time.");
    return new Date(instant).toISOString();
  }
  function submit(f){
    const k=f.dataset.action,fd=new FormData(f),v=n=>String(fd.get(n)||"").trim();
    if(k==="availability"){
      const from=v("from"),to=v("to");
      return run(()=>api("?"+new URLSearchParams({from,to})),r=>{
        if(r.rooms.length<2)return alertText("Fewer than two rooms available. Try other dates.",true);
        rooms={list:r.rooms,from,to};render();
      });
    }
    if(k==="quote"){
      const d={name:v("name"),phone:v("phone"),company:v("company")||null,from:rooms.from,to:rooms.to,
        rooms:fd.getAll("selected").map(id=>({room:id,guest:v("guest"+id),adults:Number(v("adults"+id)),children:Number(v("children"+id))}))};
      if(d.rooms.length<2||d.rooms.some(r=>r.guest.length<2))return alertText("Select two or more rooms and enter each lead guest.",true);
      return run(()=>api("/quote",d),quote=>{proposal={...d,quote};render();});
    }
    if(k==="confirm"){const {quote,...d}=proposal;return save(f,"group",{...d,stamp:quote.stamp});}
    if(k==="link")return save(f,k,{name:v("name"),bookings:fd.getAll("bookings")});
    if(k==="cancel")return save(f,k,{service:target,reason:v("reason")});
    if(k==="cancelled")return save(f,"stage",{stage:k,event:target,note:v("note")});
    if(k==="statement")return save(f,k,{company:target,stamp:m.version,keys:fd.getAll("keys"),note:v("note")});
    if(k==="receipt"){
      const lines=Array.from(fd).filter(([key,n])=>key.startsWith("pay:")&&Number(n)>0).map(([key,n])=>({key:key.slice(4),amount:Math.round(Number(n)*100)}));
      if(!lines.length)return alertText("Enter a payment amount first.",true);
      return save(f,k,{lines,stamp:m.version,method:v("method"),reference:v("reference")});
    }
    if(k==="route"){
      const l=m.lines.find(l=>l.id===target);
      const shares=Array.from(f.querySelectorAll("#shares .op-grid"),row=>{
        const payer=row.querySelector("select").value;
        return {payer:payer==="person"?"person:"+row.querySelector("[name=person]").value.trim():payer,amount:Math.round(Number(row.querySelector("[name=amount]").value)*100)};
      });
      if(sum(shares,"amount")!==l.amount)return alertText("Shares must total "+cash(l.amount)+".",true);
      return save(f,k,{line:target,stamp:l.stamp,shares});
    }
    const d={};
    for(const el of f.querySelectorAll("input,select")){
      d[el.name]=el.dataset.factor?Math.round(Number(el.value)*Number(el.dataset.factor)):v(el.name);
    }
    if(k==="event"){d.group=d.group||null;d.start=localTime(d.start);d.end=localTime(d.end);}
    if(k==="company")d.gstin=d.gstin.toUpperCase();
    save(f,k,d);
  }
  desk.addEventListener("submit",e=>{e.preventDefault();if(!busy)try{submit(e.target);}catch(err){alertText(err.message,true);}});
  desk.addEventListener("change",e=>{
    if(e.target.name==="view"){filter=e.target.value;target=null;render();}
    if(e.target.name==="payerFilter"){target=e.target.value;render();}
    if(e.target.name==="selected")e.target.closest(".op-panel").querySelector(".op-grid").hidden=!e.target.checked;
  });
  desk.addEventListener("click",e=>{
    const b=e.target.closest("[data-do]");if(!b||busy)return;
    const {do:op,id}=b.dataset;alertText();
    if(op==="exit")return clear();
    if(op==="refresh")return reload();
    if(op==="print")return window.print();
    if(op==="remove")return b.closest(".op-grid").remove();
    if(op==="share")return document.getElementById("shares").insertAdjacentHTML("beforeend",share(m.lines.find(l=>l.id===target)));
    if(op==="delivery")return save(b,"delivery",{service:id});
    if(["confirmed","completed"].includes(op))return save(b,"stage",{event:id,stage:op,note:""});
    if(op==="tab"){tab=id;filter="";mode=target=null;}
    else if(op==="back")mode=target=null;
    else if(["master","stay","corporate","eventView"].includes(op)){
      tab="folios";mode=target=null;filter=({master:"group",stay:"stay",corporate:"company",eventView:"event"})[op]+":"+id;
    }else{mode=op;target=id;}
    proposal=rooms=null;render();
  });
  desk.oncancel=e=>{e.preventDefault();if(!busy)clear();};
  document.querySelectorAll("[data-stay-desk]").forEach(b=>b.addEventListener("click",()=>{
    clear();session=STAFF_STATE.staffUser;tab="groups";filter="";desk.showModal();reload();
  }));
  async function attention(id){
    try{
      const v=await api("/attention/"+encodeURIComponent(id));
      if(!v.pending&&!v.unpaid)return "";
      return [v.pending?("Laundry to return · "+v.pending):"",v.unpaid?("Separate service balance"+(v.amount?" · "+cash(v.amount):"")):"",
        "Review Groups & folios before checkout. Extras are separate from the room invoice."].filter(Boolean).join(" · ");
    }catch{return "Check Groups & folios for laundry and minibar. Service balances could not be verified.";}
  }
  window.stayDesk={clear,attention};
})();
