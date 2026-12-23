"use strict";
(()=>{
  const dialog=document.getElementById("opsDesk"),content=document.getElementById("opsContent"),
    title=document.getElementById("opsHeading"),status=document.getElementById("opsMessage");
  if(!dialog)return;
  const h=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money=n=>"₹"+(n/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
  const qty=n=>(n/1000).toLocaleString("en-IN",{maximumFractionDigits:3});
  const btn=(op,label,id="",primary=false)=>`<button type="button" data-op="${op}" data-id="${h(id)}" class="${primary?"op-primary":""}">${h(label)}</button>`;
  const field=(name,label,type="text",v="",optional=false)=>`<label>${h(label)}<input name="${name}" type="${type}" value="${h(v)}"
    ${optional?"":"required"} ${type==="text"?'maxlength="90"':""}></label>`;
  const num=(name,label,v="",scale=100,zero=false)=>`<label>${h(label)}<input name="${name}" type="number" step="${1/scale}"
    min="${zero?0:1/scale}" required inputmode="decimal" data-scale="${scale}" value="${v===""?"":v/scale}"></label>`;
  const select=(name,label,options,v="")=>`<label>${h(label)}<select name="${name}" required><option value="">Select…</option>${options.map(([id,text])=>`<option value="${h(id)}" ${String(id)===String(v)?"selected":""}>${h(text)}</option>`).join("")}</select></label>`;
  const table=(headers,rows)=>rows.length?`<div class="op-scroll" role="region" aria-label="${h(headers.join(", "))}" tabindex="0"><table><thead><tr>${headers.map(v=>`<th>${h(v)}</th>`).join("")}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:'<p>No entries yet.</p>';
  const panel=(head,body,actions="")=>`<section class="op-panel"><div class="op-row"><h3>${h(head)}</h3>${actions}</div>${body}</section>`;
  const stats=rows=>`<div class="op-stats">${rows.map(([k,v])=>`<div><small>${h(k)}</small><strong>${h(v)}</strong></div>`).join("")}</div>`;
  const sum=(a,k)=>a.reduce((total,x)=>total+x[k],0);
  const label={stock:"Ingredient",recipe:"Recipe",supplier:"Supplier",customer:"Customer",purchase:"Purchase",
    return:"Purchase return",waste:"Wastage",count:"Stock count",supplierPayment:"Supplier payment",credit:"Credit sale",
    recovery:"Recovery",float:"Petty cash deposit",expense:"Expense",edit:"Edit details",void:"Reversal"};
  const methods=[["cash","Cash"],["upi","UPI"],["bank","Bank"],["card","Card"]];
  const api=(path,body)=>staffFetchJson(STAFF_API_BASE+"/operations/"+path,{cache:"no-store",signal:AbortSignal.timeout(25000),
    ...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  let user,generation=0,busy=false,page,tab,data,period,account,formKind,quote,saved,editing;
  function message(s="",bad=false){status.textContent=s;status.classList.toggle("bad",bad);if(s)dialog.scrollTop=0;}
  function clear(){
    generation++;user=data=quote=saved=editing=null;busy=false;
    if(dialog.open)dialog.close();
    message();content.replaceChildren();content.inert=false;dialog.removeAttribute("aria-busy");
  }
  async function run(task,update){
    if(busy)return;
    const runId=++generation;
    busy=content.inert=true;dialog.setAttribute("aria-busy","true");message("Please wait…");
    try{
      const result=await task();
      if(runId!==generation)return;
      if(user!==STAFF_STATE.staffUser){clear();return;}
      message();update(result);
    }catch(e){if(runId===generation)message(e.message||"Could not load records. Try again.",true);}
    finally{if(runId===generation){busy=content.inert=false;dialog.removeAttribute("aria-busy");}}
  }
  const path=()=>page+(period?"?"+new URLSearchParams(period):"");
  function render(){
    if(page==="floor")return renderFloor();
    if(page==="checks")return renderChecks();
    if(!tab)tab=data.food?"inventory":"expenses";
    const p=data.period;
    const tabs={...(data.food?{inventory:"Stock",recipes:"Recipes",suppliers:"Purchases & suppliers"}:{}),
      expenses:"Expenses",customers:"Khata",profit:"Profit & loss",journal:"History"};
    content.innerHTML=`<nav>${Object.entries(tabs).map(([id,text])=>`<button type="button" data-op="tab" data-id="${id}" aria-pressed="${tab===id}">${text}</button>`).join("")}</nav>
      <div class="op-row"><form class="op-dates" data-form="period">${field("from","From","date",p.from)}${field("to","Through","date",p.to)}<button type="submit">Apply</button></form>
      ${btn("print","Print / PDF")}</div>
      <small>${h(STAFF_STATE.staffUser.hotelSlug||"")} · ${p.from} – ${p.to} · ${h(p.timezone)} · Balances are current</small>
      ${formKind?editForm():""}${({inventory,recipes,suppliers:()=>accounts("supplier"),customers:()=>accounts("customer"),expenses,profit,journal})[tab]() }`;
  }
  function reload(){
    run(()=>api(path()),r=>{data=r;quote=saved=formKind=null;render();});
  }
  function open(key){
    clear();user=STAFF_STATE.staffUser;page=key;period=tab=account=formKind=null;
    title.textContent=({books:"Stock & accounts",checks:"Split by item",floor:"Move or merge tables"})[page];
    setStaffProfileMenuExpanded(false);dialog.showModal();reload();
  }
  const add=(kind,text,primary=false)=>btn("new",text||"+ "+label[kind],kind,primary);
  const stockOption=()=>data.stock.map(s=>[s.id,s.name+" · "+qty(s.onHand)+" "+s.unit]);
  const accountOption=kind=>data.accounts.filter(a=>a.kind===kind).map(a=>[a.id,a.name+" · "+money(a.balance)]);
  const findName=id=>data.stock.find(s=>s.id===id)?.name||data.accounts.find(s=>s.id===id)?.name||"";
  const date=v=>new Date(v).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:data.period?.timezone||"Asia/Kolkata"});
  function inventory(){
    const a=data.stock;
    return stats([["Ingredients",a.length],["Low stock",a.filter(s=>s.onHand<=s.low).length],
      ["Stock value",money(sum(a,"value"))],["Used in period",money(sum(a,"consumption"))]])+
      panel("Ingredients",`<p>Usage follows active order quantities from the time a recipe is saved. Cancelled orders release stock. Record discarded food under Wastage.</p>`+
        table(["Name","On hand","Low at","₹ / unit","Used","Wasted","Value",""],a.map(s=>[h(s.name),
          `<span class="${s.onHand<=s.low?"op-alert":""}">${qty(s.onHand)} ${s.unit}${s.onHand<=s.low?" · Low":""}</span>`,
          qty(s.low),money(s.cost),qty(s.used),qty(s.lost),money(s.value),btn("edit","Edit",s.id)])),
        `<div class="op-row">${add("stock",null,true)}${add("purchase")}${add("waste")}${add("count")}</div>`);
  }
  function recipes(){
    return panel("Cost per portion",`<p>Use the same units as your stock. Changes apply to new orders. For a combo, enter the full recipe once.</p>`+
      table(["Dish","Ingredients","Cost","Menu price","Cost %",""],data.recipes.map(r=>{
        const price=Math.round(Number(data.menu.find(m=>m.code===r.code)?.price)*100);
        return [h(r.name),r.lines.map(l=>h(findName(l.stock))+" "+qty(l.qty)+" "+h(data.stock.find(s=>s.id===l.stock)?.unit)).join("<br>"),
          money(r.cost),price?money(price):"—",price?(r.cost*100/price).toFixed(1)+"%":"—",btn("recipe","Edit",r.code)];
      })),add("recipe",null,true));
  }
  function accounts(kind){
    const vendor=kind==="supplier",a=data.accounts.filter(p=>p.kind===kind);
    return stats([[vendor?"Suppliers":"Customers",a.length],[vendor?"Payable":"Receivable",money(sum(a.filter(x=>x.balance>0),"balance"))],
      ...(vendor?[["Supplier credit",money(-sum(a.filter(x=>x.balance<0),"balance"))]]:[])])+
      panel(vendor?"Suppliers":"Customer khata",
        `<p>${vendor?"Enter purchases at stock cost. Use one line per ingredient per invoice. Record settlements separately.":"Enter the original bill reference. Khata tracks debt separately. Recoveries do not create sales or change the POS payment status."}</p>`+
        table([label[kind],"Contact",...(vendor?[]:["Limit"]),"Balance",""],a.map(p=>[h(p.name),h(p.contact),...(vendor?[]:[money(p.limit)]),money(p.balance),
          btn("ledger","Ledger",p.id)+" "+btn("edit","Edit",p.id)])),
        `<div class="op-row">${add(kind,null,true)}${vendor?add("purchase")+add("return")+add("supplierPayment"):add("credit")+add("recovery")}</div>`)+
        (a.some(p=>p.id===account)?panel(findName(account)+" · Period entries",logTable(data.logs.filter(l=>l.account===account)),btn("ledger","Close")):"");
  }
  function expenses(){
    return stats([["Expenses",money(data.pnl.expenses)],["Petty cash on hand",money(data.petty)]])+
      panel("Operating expenses",`<p>Petty cash is a separate fund. A deposit increases the fund. Only spending reduces profit. Leave ingredient purchases out of expenses.</p>`+
        table(["Category","Amount"],data.expenses.map(([cat,v])=>[h(cat),money(v)])),
        `<div class="op-row">${add("expense",null,true)}${add("float")}</div>`)+
      logTable(data.logs.filter(l=>["expense","float"].includes(l.kind)));
  }
  function profit(){
    const p=data.pnl;
    return panel("Operating profit & loss · estimate",
      (p.uncosted||p.missing||data.negative?`<p class="op-warning">Incomplete costs or sales · ${p.uncosted} item lines without recipes · ${p.missing} bills with missing totals or tax · ${data.negative?"Negative stock in history":"Check item coverage"}</p>`:"")+
      stats([["Sales excluding tax",money(p.food+p.rooms+(p.services||0))],["Ingredient cost",money(p.cost)],["Estimated result",money(p.net)]])+
      table(["Statement","Amount"],[["Food sales",p.food],["Rooms checked out",p.rooms],
        ...(data.rooms?[["Laundry, minibar & events",p.services||0]]:[]),["Recorded refunds",-p.refunds],
        ["Ingredients consumed",-p.cost],["Wastage",-p.waste],["Stock variance",-p.variance],...data.expenses.map(([k,v])=>[k,-v]),
        ["Estimated operating profit / loss",p.net]].map(([k,v])=>[h(k),money(v)]))+
      `<small>Food recognised at first billing or payment. Rooms and related credits at checkout, excluding returned excess. Food refunds on processing date. Uses recorded tax and expenses. Excludes ${p.excluded} test or unverified gateway orders. For management use.</small>`)+
      (data.unmapped.length?panel("Missing recipe at time of order",table(["Item","Order lines"],data.unmapped.map(([k,v])=>[h(k),v]))):"");
  }
  function logTable(logs){
    return table(["Time","Entry","Details","Quantity","Amount","Recorded by",""],logs.map(e=>[h(date(e.at)),h(label[e.kind])+(e.voided?" · Reversed":""),
      h([e.label,e.note,e.ref,e.method].filter(Boolean).join(" · ")),e.n?qty(e.n):"—",e.value?money(e.value):"—",h(e.actor),e.voidable?btn("reverse","Reverse",e.id):""]));
  }
  function journal(){return panel("Activity in period",logTable(data.logs),btn("csv","Export CSV"));}
  function csv(){
    const lines=[["Time","Entry","Details","Note","Reference","Method","Quantity","INR","Recorded by","Reversed"],
      ...data.logs.map(e=>[date(e.at),label[e.kind],e.label,e.note,e.ref,e.method,e.n/1000,e.value/100,e.actor,e.voided])];
    const encode=x=>'"'+(typeof x==="string"&&/^\s*[=+@-]/.test(x)?"'":"")+String(x).replaceAll('"','""')+'"';
    const url=URL.createObjectURL(new Blob(["\ufeff"+lines.map(row=>row.map(encode).join(",")).join("\r\n")],{type:"text/csv"}));
    const a=document.createElement("a");a.href=url;a.download="operations-"+data.period.to+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function ingredient(l={}){
    return `<div class="op-grid" data-line>${select("stock","Ingredient",stockOption(),l.stock)}${num("qty","Units per serving",l.qty,1000)}${btn("remove","Remove")}</div>`;
  }
  function editForm(){
    const x=editing||{},kind=formKind;
    const stock=()=>select("stock","Ingredient",stockOption()),amount=()=>num("amount","Amount (₹)"),
      ref=()=>field("ref","Bill / reference"),method=()=>select("method","Method",methods),
      supplier=()=>select("supplier","Supplier",accountOption("supplier"),account),
      customer=()=>select("customer","Customer",accountOption("customer"),account),
      name=()=>field("name","Name","text",x.name),contact=()=>field("contact","Contact","text",x.contact,true),
      limit=()=>num("limit","Credit limit (₹)",x.limit,100,true),low=()=>num("low","Low stock threshold",x.low||0,1000,true),
      reason=()=>field("note","Reason"),units=()=>num("qty","Quantity","",1000);
    const inputs={
      stock:()=>name()+select("unit","Unit",["kg","g","L","ml","pc","pack"].map(s=>[s,s]))+num("opening","Opening quantity",0,1000,true)+num("cost","Cost per unit (₹)")+low(),
      edit:()=>name()+(x.kind?contact()+(x.kind==="customer"?limit():""):low()),
      supplier:()=>name()+contact(),customer:()=>name()+contact()+limit(),
      purchase:()=>supplier()+stock()+units()+num("amount","Line cost (₹)")+ref(),
      return:()=>select("purchase","Purchase",data.purchases.map(p=>[p.id,[findName(p.supplier),p.ref,findName(p.stock),qty(p.qty-p.returned)+" available"].join(" · ")]))+units(),
      supplierPayment:()=>supplier()+amount()+method()+ref(),
      credit:()=>customer()+amount()+ref(),recovery:()=>customer()+amount()+method()+ref(),
      waste:()=>stock()+units()+reason(),count:()=>stock()+num("actual","Actual quantity","",1000,true)+reason(),
      expense:()=>field("category","Category")+amount()+select("method","Paid from",[...methods,["petty","Petty cash"]])+field("note","Description / reference"),
      float:()=>amount()+field("note","Source"),void:()=>`<p>${h(x.label)} · ${money(x.value)} · ${h(x.ref)}</p>`+reason(),
      recipe:()=>select("code","Dish",data.menu.filter(m=>x.code?x.code===m.code:!data.recipes.some(r=>r.code===m.code)).map(m=>[m.code,m.name]),x.code)
    };
    return panel(label[kind],`<form class="op-stack" data-form="entry"><div class="op-grid">${inputs[kind]()}</div>
      ${kind==="recipe"?`<div class="op-stack" id="opLines">${(x.lines||[{}]).map(ingredient).join("")}</div><div>${btn("ingredient","+ Ingredient")}</div>`:""}
      <div class="op-row">${btn("cancel","Cancel")}<button type="submit">Save ${h(label[kind].toLowerCase())}</button></div>
      <small>${h(["supplierPayment","recovery","expense","float"].includes(kind)?"Record only. No funds will be transferred.":"")}</small></form>`);
  }
  function renderFloor(){
    const available=data.tables.filter(t=>t.valid);
    const choices=a=>a.map(t=>[t.code,t.code+(t.order?" · #"+t.order:" · Free")]);
    content.innerHTML=panel("Change seating",`<p>Move to a free table or merge with an open ticket. Only unbilled, unpaid staff orders without QR submissions can move.</p>
      <form class="op-stack" data-form="move"><div class="op-grid">${select("from","From",choices(available.filter(t=>t.order)))}${select("to","Destination",choices(available))}</div>
      <div><button type="submit">Review move</button></div></form>`)+
      panel("Floor",table(["Table","Order","Status"],data.tables.map(t=>[h(t.code),t.order?"#"+h(t.order):"—",!t.valid?"Locked":t.order?"Open":"Free"])))+
      panel("Recent changes",table(["Time","Order","From","To","Staff"],data.history.map(r=>[date(r.recorded_at),"#"+h(r.details.source),h(r.details.from),h(r.details.to),h(r.actor_name)])));
  }
  function renderChecks(){
    if(saved){
      content.innerHTML=`<div class="op-row">${btn("refresh","Back")}${btn("print","Print guest checks")}${saved.fresh?btn("collect","Go to payment","",true):""}</div>`+
        saved.checks.map((g,i)=>`<section class="op-panel op-check"><small>${h(user.hotelSlug)} · #${h(saved.order)} · ${h(date(saved.at))}</small>
        ${saved.fresh?'<div class="op-no-print">'+select("guestMethod"+i,"Payment method for "+g.name,methods,"cash")+'</div>':""}
        <h3>${h(g.name)} · ${money(g.total)}</h3>${table(["Item","Qty","Share"],g.items.map(l=>[h(l.name),l.qty,money(l.amount)]))}
        <small>Includes ${money(g.tax)} tax · Guest check only · Refer to the original invoice for billing. Payment recorded separately.</small></section>`).join("");
      return;
    }
    if(!quote){
      content.innerHTML=panel("Choose a ticket",`<form data-form="quote" class="op-stack"><div class="op-grid">${select("order","Unpaid order",data.orders.map(o=>[o.id,"#"+o.id+(o.table_number?" · "+o.table_number:"")]))}
        ${select("family","Include add-ons",[["0","This order"],["1","Whole table"]],"0")}<label>Guests<input name="guests" type="number" min="2" max="25" required value="2"></label></div>
        <div><button type="submit">Assign items</button></div></form>`)+
        panel("Saved guest checks",table(["Date","Order","Guests","Total",""],data.history.map((e,i)=>[date(e.recorded_at),"#"+h(e.details.order),e.details.checks.length,money(e.details.total),btn("view","View",i)])));
      return;
    }
    const guests=Array.from({length:quote.count},(_,i)=>i);
    content.innerHTML=panel("#"+quote.order+" · "+money(quote.total),`<p>Assign quantities to each guest. Taxes, charges and discounts are shared by item value. The original invoice stays intact.</p>
      <form data-form="split" class="op-stack">${table(["Item","Qty",...guests.map(i=>"Guest "+(i+1))],[
        ["Guest names","",...guests.map(i=>`<input aria-label="Guest ${i+1}" name="g${i}" required maxlength="60" value="Guest ${i+1}">`)],
        ...quote.lines.map((l,j)=>[h(l.name)+"<small>#"+h(l.order)+" · "+money(l.amount)+"</small>",l.qty,...guests.map(i=>`<input type="number" min="0" max="${l.qty}" required name="q${i}_${j}" aria-label="${h(l.name)} guest ${i+1}" value="${i?0:l.qty}">`)])])}
      <div class="op-row">${btn("refresh","Back")}<button type="submit">Save guest checks</button></div></form>`);
  }
  function submit(form){
    const f=new FormData(form),read=k=>String(f.get(k)||"").trim(),kind=form.dataset.form;
    if(kind==="period"){period={from:read("from"),to:read("to")};return reload();}
    if(kind==="quote"){
      return run(()=>api("checks?"+new URLSearchParams({order:read("order"),family:read("family")})),q=>{
        quote={...q,count:Number(read("guests"))};render();
      });
    }
    const entry={kind,id:form.dataset.request||(form.dataset.request=crypto.randomUUID())};
    if(kind==="move"){
      const a=data.tables.find(t=>t.code===read("from")),b=data.tables.find(t=>t.code===read("to"));
      if(a===b)return message("Choose two different tables.",true);
      if(!confirm((b.order?"Merge #"+a.order+" into #"+b.order:"Move #"+a.order)+" · "+a.code+" → "+b.code+"?"))return;
      Object.assign(entry,{from:a.code,to:b.code,source:a.order,target:b.order,stamp:a.version.slice(0,32)+b.version.slice(0,32)});
    }else if(kind==="split"){
      const guests=Array.from({length:quote.count},(_,i)=>({name:read("g"+i),items:quote.lines.map((_,j)=>Number(read("q"+i+"_"+j)))}));
      Object.assign(entry,{guests,order:quote.order,family:quote.family,stamp:quote.stamp});
    }else{
      entry.kind=formKind;
      const value=el=>el.dataset.scale?Math.round(Number(el.value)*Number(el.dataset.scale)):el.value.trim();
      for(const el of form.querySelectorAll("input,select")) if(!el.closest("[data-line]"))entry[el.name]=value(el);
      if(formKind==="recipe") {
        entry.lines=Array.from(form.querySelectorAll("[data-line]"),row=>({stock:row.querySelector("select").value,qty:value(row.querySelector("input"))}));
        if(!entry.lines.length&&!editing)return message("Add at least one ingredient.",true);
      }
      if(["void","edit"].includes(formKind))entry.entry=editing.id;
      if(!confirm("Save "+label[formKind].toLowerCase()+(entry.amount?" · "+money(entry.amount):"")+
        (entry.lines?.length===0?" and stop future stock deductions for this dish":"")+"?"))return;
    }
    run(async()=>{
      const result=await api(path(),entry);
      if(kind==="split")return result;
      try{return await api(path());}
      catch{return null;}
    },result=>{
      if(kind==="move")loadStaffOrders({silent:true}).catch(()=>{});
      if(!result){content.replaceChildren();return message("Saved. Refresh to view updated records.",true);}
      if(kind==="split")saved={...result.saved,at:new Date(),fresh:true};
      else{data=result;formKind=editing=null;}
      render();message(kind==="move"?"Seating updated.":kind==="split"?"Guest checks saved. No payment recorded.":"Saved.");
    });
  }
  dialog.addEventListener("submit",e=>{e.preventDefault();if(!busy)submit(e.target);});
  dialog.addEventListener("click",e=>{
    const button=e.target.closest("[data-op]");if(!button||busy)return;
    const {op,id}=button.dataset;message();
    if(op==="close")return clear();
    if(op==="refresh")return reload();
    if(op==="tab"){tab=id;account=editing=formKind=null;}
    if(op==="new"){formKind=id;editing=null;}
    if(op==="cancel")formKind=editing=null;
    if(op==="ingredient")return document.getElementById("opLines").insertAdjacentHTML("beforeend",ingredient());
    if(op==="remove")return button.closest("[data-line]").remove();
    if(op==="edit"){editing=[...data.accounts,...data.stock].find(r=>r.id===id);formKind="edit";}
    if(op==="reverse"){editing=data.logs.find(r=>r.id===id);formKind="void";}
    if(op==="ledger"){account=id;formKind=null;}
    if(op==="recipe"){editing=data.recipes.find(r=>r.code===id);formKind="recipe";}
    if(op==="view"){const x=data.history[id];saved={...x.details,at:x.recorded_at};}
    if(op==="print")return window.print();
    if(op==="csv")return csv();
    if(op==="collect"){
      const s=saved;
      return run(()=>api("checks?order="+s.order+"&family="+Number(s.family)),r=>{
        if(r.stamp!==s.stamp)return message("The order changed. Create updated guest checks.",true);
        const parts=new Map();
        s.checks.forEach((g,i)=>{
          const key=content.querySelector('[name="guestMethod'+i+'"]').value;
          if(key)parts.set(key,(parts.get(key)||0)+g.total);
        });
        const plan={stamp:r.cashierStamp,parts:[...parts].map(([method,amount])=>({method,amount}))};
        if(plan.parts.reduce((a,p)=>a+p.amount,0)!==r.total)return message("Select a payment method for each guest.",true);
        clear();window.cashierDesk.payment(s.order,s.family?"mark-family-paid":"mark-paid",plan);
      });
    }
    render();dialog.scrollTop=0;
  });
  dialog.oncancel=e=>{e.preventDefault();if(!busy)clear();};
  document.querySelectorAll("[data-ops]").forEach(b=>b.addEventListener("click",()=>open(b.dataset.ops)));
  window.operationsDesk={clear};
})();
