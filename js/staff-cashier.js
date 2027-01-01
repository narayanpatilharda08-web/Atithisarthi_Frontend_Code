"use strict";
(() => {
  const dlg=document.querySelector("#cashDesk");
  const body=dlg.querySelector("#cashBody"), status=dlg.querySelector("#cashStatus");
  const esc=v=>escapeHTML(String(v??""));
  const money=n=>new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(n/100);
  const method={cash:"Cash",upi:"UPI",card:"Card",bank:"Bank transfer",online:"Razorpay",other:"Other / verify"};
  const types={combined:"Hotel + restaurant",rooms:"Hotel",food:"Restaurant"};
  const dec=n=>(n/100).toFixed(2);
  const read=input=>{
    if (!/^-?\d{1,9}(?:\.\d{1,2})?$/.test(input.value.trim())) throw Error("Enter amounts with up to two decimal places.");
    return Math.round(Number(input.value)*100);
  };
  let generation=0,busy=false,timezone="Asia/Kolkata",session=null;
  const time=v=>new Date(v).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:timezone});
  const stat=(label,value)=>`<div><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`;
  const metrics=items=>`<div class="cd-metrics">${items.map(row=>stat(...row)).join("")}</div>`;
  const action=(name,label,primary=false)=>`<button type="button" data-act="${name}" class="${primary?"cd-primary":""}">${esc(label)}</button>`;
  const submit=title=>`<button class="cd-primary" type="submit">${esc(title)}</button>`;
  const note=label=>`<label>${esc(label)}<textarea rows="2" name="note" maxlength="400" placeholder="Explain any differences or exceptions"></textarea></label>`;
  const field=(name,label,value="",signed=false)=>`<label>${esc(label)}<input required name="${name}" inputmode="decimal"
    type="number" ${signed?'min="-999999999.99"':'min="0"'} max="999999999.99" step=".01" placeholder="0.00" value="${value}"></label>`;
  const api=(path,value)=>staffFetchJson(STAFF_API_BASE+path,{cache:"no-store",signal:AbortSignal.timeout(20000),
    ...(value?{method:path.startsWith("/orders/")?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(value)}:{})});
  function message(value,error=false) {
    status.textContent=value;
    status.classList.toggle("cd-error",error);
  }
  function clear() {
    generation++;
    session=null;
    busy=false;
    if (dlg.open) dlg.close();
    body.replaceChildren();
    body.inert=false;
    body.onclick=body.onsubmit=body.oninput=null;
    dlg.removeAttribute("aria-busy");
    message("");
  }
  dlg.oncancel=e=>{if(busy) e.preventDefault();else clear();};
  dlg.querySelector('[data-act="exit"]').onclick=()=>{if (!busy) clear();};
  function open(title) {
    clear();
    setStaffProfileMenuExpanded(false);
    session=STAFF_STATE.staffUser;
    dlg.querySelector("h2").textContent=title;
    dlg.showModal();
  }
  function show(html,click,send,update) {
    body.innerHTML=html;
    body.scrollTop=0;
    body.onclick=e=>{
      const btn=e.target.closest("[data-act]");
      if (!busy && btn) click(btn.dataset.act,btn);
    };
    body.oninput=update||null;
    body.onsubmit=e=>{
      e.preventDefault();
      if (!busy) {
        try { send(e.target); } catch(err) {message(err.message,true);}
      }
    };
  }
  async function run(request,done,writing=false) {
    if (busy) return;
    const n=generation;
    busy=true;
    message(writing?"Saving…":"Loading…");
    dlg.setAttribute("aria-busy","true");
    body.inert=true;
    try {
      const data=await request();
      if (n!==generation || session!==STAFF_STATE.staffUser) return;
      message("");
      done(data);
    } catch(e) {
      if (n===generation) message(e.name==="TimeoutError"?"Request timed out. Reopen and check records before retrying.":e.message,true);
    } finally {
      if (n===generation) {
        busy=false;
        body.inert=false;
        dlg.removeAttribute("aria-busy");
      }
    }
  }
  function payment(id,actionName,guestPlan=null) {
    const family=actionName==="mark-family-paid";
    open((family?"Table payment":"Record payment")+" · #"+id);
    run(()=>api("/cashier/quote/"+encodeURIComponent(id)+"?family="+Number(family)),q=>{
      if (guestPlan && guestPlan.stamp!==q.stamp) {
        message("Order or shift changed. Review the guest checks again.",true);
        return;
      }
      const receipt=crypto.randomUUID();
      if(q.complimentary){
        return show('<form><h3>Complimentary order</h3><p>₹0.00 due. Close the billed order without a payment.</p>'+
          '<footer>'+action("cancel","Cancel")+submit("Close at ₹0.00")+'</footer></form>',clear,()=>{
          if(!confirm("Close complimentary order #"+id+" with no collection?"))return;
          run(()=>api("/orders/"+encodeURIComponent(id)+"/"+actionName,{receipt,stamp:q.stamp,complimentary:true}),result=>{
            applyStaffOrderMutationResult(result,id);
            STAFF_STATE.businessReportLoaded=false;
            setStaffOrdersActionStatus("Complimentary order closed. No payment collected.","success");
            clear();
          },true);
        });
      }
      const intro=`<section class="cd-banner"><small>Amount due</small><strong>${money(q.total)}</strong>
          <p>${q.due.map(o=>"#"+esc(o.id)+" · "+money(o.amount)).join(" &nbsp; + &nbsp; ")}</p></section>
        <p>${q.shift?"Opening cash and collections are tracked in your active shift.":"No open shift. This receipt will appear outside a shift. To start one, close this panel and open Cashier shifts."}</p>`;
      allocationEditor(q,guestPlan?.parts||[{method:"cash",amount:q.total}],intro,
        "<p>Confirm the amount received for each method. No money will be transferred. Never enter card details or PINs.</p>",
        "Record "+money(q.total),clear,items=>{
        if (!window.confirm("Confirm receipt for "+q.due.map(o=>"#"+o.id).join(", ")+"?\n"+
          items.map(p=>method[p.method]+"  "+money(p.amount)).join("\n"))) return;
        run(()=>api("/orders/"+encodeURIComponent(id)+"/"+actionName,{receipt,stamp:q.stamp,parts:items}),result=>{
          applyStaffOrderMutationResult(result,id);
          STAFF_STATE.businessReportLoaded=false;
          setStaffOrdersActionStatus(money(q.total)+" recorded · "+items.map(p=>method[p.method]+" "+money(p.amount)).join(" + "),"success");
          clear();
        },true);
      });
    });
  }

  function allocationEditor(q,initial,intro,approval,label,cancel,send) {
    const methods=["cash","upi","card","bank"];
    const row=(key,amount,reference="")=>`<div class="cd-line">
      <label>Method<select name="method">${methods.map(k=>`<option value="${k}" ${key===k?"selected":""}>${method[k]}</option>`).join("")}</select></label>
      ${field("amount","Received (₹)",dec(amount))}
      <label>Reference<input name="reference" value="${esc(reference)}" maxlength="50" placeholder="Optional" autocomplete="off"></label>
      ${action("remove","Remove")}</div>`;
    const lines=()=>Array.from(body.querySelectorAll(".cd-line"));
    const parts=()=>lines().map(l=>({method:l.querySelector("select").value,
      amount:read(l.querySelector('[name="amount"]')),reference:l.querySelector('[name="reference"]').value.trim()}));
    function update() {
      const list=lines();
      list[0].querySelector("button").hidden=list.length===1;
      body.querySelector('[data-act="add"]').hidden=list.length===4;
      let text="Enter valid amounts",ok=false;
      try {
        const items=parts(),left=q.total-items.reduce((v,p)=>v+p.amount,0);
        text=left>0?money(left)+" remaining":left<0?money(-left)+" over":"Fully allocated";
        if (items.some(p=>p.amount<=0)) text="Every amount must be positive";
        else if (new Set(items.map(p=>p.method)).size!==items.length) text="Select each method once";
        else ok=left===0;
      } catch {}
      body.querySelector("output").textContent=text;
      body.querySelector("button[type=submit]").disabled=!ok;
    }
    show(`${intro}<form><div class="cd-lines">${initial.map(p=>row(p.method,p.amount,p.reference)).join("")}</div>
        <div class="cd-actions">${action("add","+ Split payment")}<output aria-live="polite"></output></div>
        ${approval}
        <footer>${action("cancel","Cancel")}${submit(label)}</footer>
      </form>`,(act,btn)=>{
      if (act==="cancel") return cancel();
      if (act==="remove") btn.closest(".cd-line").remove();
      if (act==="add") {
        let left=q.total;
        const used=lines().map(l=>l.querySelector("select").value);
        for (const l of lines()) left-=Math.round(100*Number(l.querySelector('[name="amount"]').value||0));
        body.querySelector(".cd-lines").insertAdjacentHTML("beforeend",row(methods.find(k=>!used.includes(k)),Math.max(0,left)));
        lines().at(-1).querySelector('[name="amount"]').focus();
      }
      update();
    },form=>send(parts(),form),update);
    update();
  }

  function shiftCard(s,summary=false) {
    const sums=Object.entries(s.sums).map(([k,v])=>[method[k],money(v)]);
    return `<section><h3>${esc(s.cashier)}${s.mine?" · You":""}</h3>
      <p>${time(s.opened)} — ${s.closed?time(s.closed):"Open"} · ${s.orders} orders</p>
      ${metrics([["Opening float",money(s.opening)],...sums,["Expected cash",money(s.expected)]])}
      ${s.closed?`${metrics([["Counted",money(s.counted)],["Difference",money(s.variance)]])}
        <p>Closed by ${esc(s.closedBy)} · ${esc(s.note)}</p>
        ${s.currentSums && Object.keys(s.sums).some(k=>s.sums[k]!==s.currentSums[k])?
          `<h3>After corrections</h3>${metrics(Object.entries(s.currentSums).map(([k,v])=>[method[k],money(v)]))}
          <p>Cash adjustment ${money(s.cashAdjustment)} · Revised difference ${money(s.variance-s.cashAdjustment)}</p>`:""}`:
        summary?"":`<form data-shift="${s.id}">${field("counted","Counted cash including float (₹)")}
          <output aria-live="polite"></output>${note("Handover note")}
          <footer>${submit("Close shift")}</footer></form>`}</section>`;
  }
  function shiftList(success="") {
    run(()=>api("/cashier/shifts"),data=>{
      timezone=data.timezone;
      const active=data.shifts.filter(s=>!s.closed),closed=data.shifts.filter(s=>s.closed);
      const id=crypto.randomUUID();
      const find=f=>active.find(s=>s.id===f.dataset.shift);
      show(`<p>POS only · ${esc(timezone)}. Count cash in this drawer, including the opening float. Room payments and gateway receipts are reconciled separately.</p>
        ${active.some(s=>s.mine)?"":`<form class="cd-open">${field("opening","Opening cash (₹)","0.00")}${submit("Open shift")}</form>`}
        ${active.map(s=>shiftCard(s)).join("")}
        <div class="cd-actions"><h3>Recent handovers</h3>${action("refresh","Refresh")}</div>
        ${closed.map(s=>`<details><summary>${esc(s.cashier)} · ${time(s.closed)} · Difference ${money(s.variance)}</summary>${shiftCard(s)}</details>`).join("")||"<p>No closed shifts yet.</p>"}`,
      ()=>shiftList(),f=>{
        const s=find(f);
        if (s?.mine && window.OfflinePOS?.pending()) throw Error("Sync this device’s offline POS tickets before closing your shift.");
        const payload=s?{action:"close",id:s.id,stamp:s.stamp,counted:read(f.elements.counted),note:f.elements.note.value.trim()}:
          {action:"open",id,opening:read(f.elements.opening)};
        if (s && (!s.mine||payload.counted!==s.expected) && !payload.note) throw Error("Enter a note for variance or another cashier’s shift.");
        if (!window.confirm(s?"Close "+s.cashier+"’s shift with "+money(payload.counted)+" counted?":"Open your shift with "+money(payload.opening)+"?")) return;
        run(()=>api("/cashier/shifts",payload),({shift})=>{
          window.OfflinePOS?.refresh();
          show(shiftCard(shift,true)+action("back","View shifts"),()=>shiftList());
          message(s?"Shift closed. Handover saved.":"Shift opened. POS collections will be linked automatically.");
        },true);
      },e=>{
        const f=e.target.form,s=f && find(f);
        if (!s) return;
        try { f.querySelector("output").textContent="Cash difference "+money(read(f.elements.counted)-s.expected); }
        catch { f.querySelector("output").textContent=""; }
      });
      message(success);
    });
  }
  const tenderGrid=net=>metrics(Object.entries(method).map(([k,v])=>[v,money(net[k])]));
  function auditCard(s,signed) {
    return !s?"":`<section><h3>Night audit · rooms</h3>
      ${metrics([["Occupied at midnight",s.occupied],[signed?"Rooms at signing":"Active rooms now",s.rooms],[signed?"Balance at signing":"In-house balance now",money(s.inHouseDue)],
        ["Arrivals due",s.scheduledArrivals],["Checked in",s.arrivals],["No-shows",s.noShows],
        ["Departures due",s.scheduledDepartures],["Checked out",s.departures]])}
      <p>Actual check-ins and departures use their recorded time. Review pending stays in Rooms. Signing preserves the figures without modifying stays, rates or invoices.</p></section>`;
  }
  function download(d) {
    const rows=[["Date",d.date,"Time zone",d.timezone,"Scope",d.type],
      ["Source","Order or booking","Local time","Method","Net INR","Reference","Shift"],
      ...d.result.entries.map(e=>[e.source,e.id,time(e.at),method[e.key],dec(e.value),e.reference,e.shift]),
      ["Method","Expected INR",...d.history.filter(h=>h.stage==="daily").map(h=>"Counted v"+h.revision)],
      ...Object.entries(d.result.net).map(([k,v])=>[method[k],dec(v),...d.history.filter(h=>h.stage==="daily").map(h=>dec(h.details.actual[k]))]),
      ["Exceptions"],...d.result.issues.map(issue=>[issue]),["Close","Revision","Signed by","Time","Notes"],
      ...d.history.map(h=>[h.stage,h.revision,h.by,time(h.at),h.details.note])];
    const csv=rows.map(row=>row.map(cell=>{
      let v=String(cell??"");
      if (/^[\s]*[=+@-]/.test(v) && !/^-\d+\.\d{2}$/.test(v)) v="'"+v;
      return '"'+v.replaceAll('"','""')+'"';
    }).join(",")).join("\r\n");
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));
    link.download="Cashier-"+d.type+"-"+d.date+".csv";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  function signForm(d) {
    if (!d.owner) return "<p>Only the owner can sign this report.</p>";
    if (!d.stage) return '<section class="cd-banner">All required checks signed.</section>';
    if (d.blocked) return "<p>"+esc(d.blocked)+"</p>";
    const daily=d.stage==="daily";
    return `<form><h3>${daily?"Verify daily collections":"Complete hotel night audit"}</h3>
      ${daily?`<p>Enter actual net amounts from cash handovers and payment statements. Exclude opening cash and TEST entries. Use negative amounts for net refunds.</p>
        <div class="cd-grid">${Object.entries(method).map(([k,v])=>field(k,v+" (₹)",d.result.net[k]===0?"0.00":"",true)).join("")}</div>
        <output aria-live="polite"></output>`:"<p>Confirm that you reviewed arrivals, departures, balances and the daily close.</p>"}
      ${note(d.result.issues.length || d.stale?"Review note · required":"Review note")}
      <footer>${submit(daily?"Sign daily close":"Sign night audit")}</footer></form>`;
  }
  function dayView(type,date,success="") {
    const f=getStaffFeatureConfig();
    const options=[f.canUseCombinedReports&&"combined",f.canUseRoomReports&&"rooms",f.canUseFoodReports&&"food"].filter(Boolean);
    type=type||options[0];
    run(()=>api("/cashier/day?type="+type+(date?"&date="+encodeURIComponent(date):"")),d=>{
      timezone=d.timezone;
      const r=d.result;
      const panes=`<div class="cd-open">
        <label>Business date<input name="date" type="date" min="2000-01-01" max="${d.today}" value="${d.date}"></label>
        <label>Scope<select name="type">${options.map(k=>`<option value="${k}" ${type===k?"selected":""}>${types[k]}</option>`).join("")}</select></label>
        ${action("refresh","Load day",true)}${action("csv","Export CSV")}</div>
        <p>${esc(types[d.type])} · ${d.date} · ${esc(d.timezone)} · Collection date</p>
        ${d.stale?"<p class='cd-error'>Records changed after signing. Review and sign a new revision.</p>":""}
        ${metrics([["Received",money(r.gross)],["Refunds",money(r.refunds)],
          ...(r.corrections?[["Receipt corrections",money(r.corrections)]]:[]),["Net receipts",money(r.total)]])}
        <section><h3>Expected by method</h3>${tenderGrid(r.net)}
          <p>Outside POS shifts ${money(r.offShift)} · Outstanding orders ${money(r.unpaid)}${r.unverified?` (includes ${money(r.unverified)} with missing payment status)`:""} · TEST net excluded ${money(r.test)}</p>
          <details><summary>Payment details · ${r.entries.length}</summary>
          ${r.entries.map(e=>`<p>${time(e.at)} · ${esc(e.source)} #${esc(e.id)} · ${esc(method[e.key])} <b>${money(e.value)}</b> ${esc(e.reference)}</p>`).join("")}</details>
        </section>
        ${r.shifts.length?`<details><summary>POS handovers · ${r.shifts.length}</summary>
        ${r.shifts.map(s=>`<p>${esc(s.cashier)} · ${time(s.opened)} · ${s.closed?"Expected "+money(s.expected)+" · Counted "+money(s.counted)+" · Difference "+money(s.variance)+" · "+esc(s.note):"Open"}
          ${s.cashAdjustment?" · Later cash adjustment "+money(s.cashAdjustment)+" · Revised difference "+money(s.variance-s.cashAdjustment):""}</p>`).join("")}</details>`:""}
        ${auditCard(r.stay,r.signedNight)}
        ${r.issues.length?`<details open><summary>Needs review · ${r.issues.length}</summary><ul>${r.issues.map(i=>"<li>"+esc(i)+"</li>").join("")}</ul></details>`:""}
        ${signForm(d)}
        <h3>Signed records</h3>${d.history.map(h=>`<details><summary>${h.stage==="night"?"Night audit":"Daily close"} · v${h.revision} · ${time(h.at)}</summary>
        <p>${esc(h.by)} · ${esc(h.details.note)}</p><b>Signed totals</b>${tenderGrid(h.net)}
        ${h.stay?`<p>At signing · ${h.stay.occupied} occupied · ${h.stay.arrivals} checked in · ${h.stay.departures} checked out · Balance ${money(h.stay.inHouseDue)}</p>`:""}
        ${(h.issues||[]).map(issue=>"<p>"+esc(issue)+"</p>").join("")}
        ${h.details.actual?"<b>Verified</b>"+tenderGrid(h.details.actual)+"<b>Difference</b>"+tenderGrid(h.details.diff):"Daily close v"+h.details.dailyRevision}</details>`).join("")||"<p>No saved close for this day.</p>"}`;
      const actual=form=>Object.fromEntries(Object.keys(method).map(k=>[k,read(form.elements[k])]));
      show(panes,act=>{
        if (act==="csv") return download(d);
        dayView(body.querySelector('[name="type"]').value,body.querySelector('[name="date"]').value);
      },form=>{
        if (d.date!==body.querySelector('[name="date"]').value||type!==body.querySelector('[name="type"]').value) throw Error("Load the selected day before signing.");
        const payload={stage:d.stage,type,date:d.date,stamp:d.stamp,note:form.elements.note.value.trim()};
        if (d.stage==="daily") payload.actual=actual(form);
        if (!window.confirm("Sign "+(d.stage==="daily"?"daily close":"night audit")+" for "+types[type]+" · "+d.date+"? This record will be retained.")) return;
        run(()=>api("/cashier/day",payload),()=>{
          show(action("reload","View signed records",true),()=>dayView(type,d.date));
          message(d.stage==="daily"?"Daily close saved.":"Night audit saved.");
        },true);
      },e=>{
        const form=e.target.form;
        if (d.stage!=="daily" || !form) return;
        const output=form.querySelector("output");
        try {
          const values=actual(form);
          output.textContent=Object.keys(method).filter(k=>values[k]!==r.net[k]).map(k=>method[k]+" difference "+money(values[k]-r.net[k])).join(" · ")||"All methods match";
        } catch {output.textContent="Enter all verified amounts.";}
      });
      message(success);
    });
  }

  document.querySelectorAll("[data-desk]").forEach(btn=>btn.addEventListener("click",()=>{
    open(btn.textContent);
    if (btn.dataset.desk==="shift") shiftList(); else dayView();
  }));
  function allocationLabel(parts) {
    return parts.map(p=>method[p.method]+" "+money(p.amount)+(p.reference?" · "+p.reference:"")).join(" + ");
  }
  function displayReceipt(id,r,success="") {
    if (!r) return show("<p>No POS allocation for this order. Check the original payment, room or gateway record.</p>");
    const owner=isStaffOwnerSession() && Array.isArray(r.history);
    const history=owner ? r.history : [];
    const undo=history[0]?.action==="correct";
    message(success);
    show(`<section class="cd-banner"><small>Received · ${time(r.paid_at)}</small>
      <strong>${money(r.parts.reduce((s,p)=>s+p.amount,0))}</strong>
      <p>${r.tracked?"Recorded in shift":"Outside a shift"}${r.revision?" · Revised v"+r.revision:""}</p></section>
      ${r.parts.map(p=>`<section><h3>${esc(method[p.method])} · ${money(p.amount)}</h3><p>${esc(p.reference)}</p></section>`).join("")}
      ${owner?`<div class="cd-actions">${action("correct","Correct allocation",true)}
        ${undo?action("reverse","Reverse last correction"):""}</div>
        <p>Only the method, split and reference can change. The receipt total and invoice stay the same.</p>`:""}
      ${history.length?`<h3>Correction history</h3>
        ${history.map(h=>`<details><summary>v${h.revision} · ${h.action==="reverse"?"Reversed":"Corrected"} · ${time(h.at)}</summary>
          <p>${esc(h.by)} · ${esc(h.reason)}</p>
          <p>From ${esc(allocationLabel(h.before))}</p><p>To ${esc(allocationLabel(h.after))}</p></details>`).join("")}
        <p>Original allocation · ${esc(allocationLabel(r.original))}</p>`:""}`,
      act=>editReceipt(id,r,act));
  }
  function editReceipt(id,r,act) {
    const reverse=act==="reverse";
    const requestId=crypto.randomUUID();
    const title=reverse?"Reverse last correction":"Save correction";
    const intro=`<section class="cd-banner"><small>${reverse?"Reverse correction":"Correct allocation"} · #${esc(id)}</small>
      <strong>${money(r.total)}</strong><p>Current · ${esc(allocationLabel(r.parts))}</p></section>
      <p>No money moves. This updates the original collection date. Review any affected signed daily close.
      ${r.closed?"The closed shift keeps its signed count and shows a separate adjustment.":""}</p>`;
    const approval=`<label>Reason<textarea name="reason" minlength="4" maxlength="300" required rows="2" placeholder="Explain the correction without sensitive details"></textarea></label>
      <label>Confirm owner PIN<input name="currentPin" type="password" autocomplete="off" required inputmode="numeric" minlength="4" maxlength="12" pattern="[0-9]{4,12}"></label>
      <p>Never include a PIN or card details in a reference or reason.</p>`;
    const cancel=()=>displayReceipt(id,r);
    function save(items,form) {
      const reason=form.elements.reason.value.trim();
      if (reason.length<4) throw Error("Enter a clear reason with at least four characters.");
      const currentPin=form.elements.currentPin.value;
      form.elements.currentPin.value="";
      if (!window.confirm(title+" for #"+id+"?\n"+allocationLabel(items)+"\nThe total stays "+money(r.total)+". No refund is issued.")) return;
      const payload={action:act,requestId,revision:r.revision,currentPin,reason,...(reverse?{}:{parts:items})};
      run(()=>api("/cashier/receipt/"+encodeURIComponent(id)+"/correct",payload),data=>{
        STAFF_STATE.businessReportLoaded=false;
        displayReceipt(id,data.receipt,"Saved. Review the collection date in Reports.");
      },true);
    }
    message("");
    if (!reverse) return allocationEditor(r,r.parts,intro,approval,title,cancel,save);
    const restore=r.history[0].before;
    show(intro+`<form><section><h3>Restore previous allocation</h3><p>${esc(allocationLabel(restore))}</p></section>
      ${approval}<footer>${action("cancel","Cancel")}${submit(title)}</footer></form>`,cancel,form=>save(restore,form));
  }
  document.addEventListener("click",e=>{
    const id=e.target.closest("[data-pos-receipt]")?.dataset.posReceipt;
    if (!id || !staffCan("collect")) return;
    open("POS receipt · #"+id);
    run(()=>api("/cashier/receipt/"+encodeURIComponent(id)),data=>{
      timezone=data.timezone;
      displayReceipt(id,data.receipt);
    });
  });
  function reviewHistoricalTables() {
    open("Release older paid tables");
    run(()=>api("/cashier/legacy-tables"),({orders})=>{
      if (!orders.length) return show("<p>No eligible historical table orders.</p>");
      const requestId=crypto.randomUUID();
      show(`<form id="legacyRelease">
        <p>Paid staff orders over 30 days old without a final billing snapshot. Release only tables that are no longer in service.</p>
        <section>${orders.map(o=>`<label class="cd-choice"><input type="checkbox" name="order" value="${esc(o.id)}">
          <span><strong>#${esc(o.id)} · ${esc(o.table)} · ${money(o.amount)}</strong>
          <small>Paid ${esc(time(o.paidAt))} · Kitchen: ${esc(o.kitchen)}</small></span></label>`).join("")}</section>
        <p>Closing is permanent. No payment, invoice or kitchen ticket will be created. Prior records stay unchanged.</p>
        <label>Reason for release<input name="reason" required minlength="8" maxlength="300" autocomplete="off"></label>
        <label class="cd-choice"><input name="verified" type="checkbox" required>
          <span>I checked the selected orders and confirm service has ended.</span></label>
        <label>Owner PIN<input name="currentPin" type="password" autocomplete="off" required inputmode="numeric"
          maxlength="12" pattern="[0-9]{4,12}"></label>
        <footer>${action("cancel","Cancel")}${submit("Confirm table release")}</footer>
      </form>`,clear,form=>{
        const selected=new FormData(form).getAll("order");
        const items=orders.filter(o=>selected.includes(o.id)).map(({id,stamp})=>({id,stamp}));
        const currentPin=form.elements.currentPin.value;
        form.elements.currentPin.value="";
        const reason=form.elements.reason.value.trim();
        if (!items.length) throw Error("Select at least one table to release.");
        if (reason.length<8) throw Error("Explain the reason in at least eight characters.");
        run(()=>api("/cashier/legacy-tables",{items,requestId,currentPin,reason}),data=>{
          if(data.closed.includes(String(STAFF_STATE.selectedTableOrderId))) closeStaffTableOrderDetail({restoreFocus:false});
          show(`<section><h3>Tables released</h3><p>Closed ${data.closed.map(id=>"#"+esc(id)).join(", ")}.
            No payment or invoice created.</p>${action("done","Done",true)}</section>`,clear);
          Promise.allSettled([loadStaffTableActivity({silent:true}),loadStaffOrders({silent:true})]);
        },true);
      });
    });
  }
  document.addEventListener("click",e=>{
    if (e.target.closest("[data-legacy-tables]") && isStaffOwnerSession() && !busy) reviewHistoricalTables();
  });
  window.cashierDesk={clear,payment};
})();
