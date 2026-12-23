"use strict";
(() => {
  const $=s=>document.querySelector(s);
  const shell=document.body.hasAttribute("data-offline-shell");
  const token=()=>localStorage.getItem("hotel_platform_staff_token") || "";
  const enc=new TextEncoder();
  const escape=v=>String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money=n=>"₹"+(n/100).toFixed(2);
  const when=iso=>new Date(iso).toLocaleString("en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"});
  const short=t=>"KOT "+t.request.slice(0,8).toUpperCase();
  const period=8*3600000;
  let database, gen=0, session, menu, vault, queue=[], dialog, cart=[], source, channel, timer, retry=0;
  let working=false, draining=false, workerReady=false, retryAt=0, errorText="", lastSession="", panel="orders";
  function claims() {
    try { return JSON.parse(atob(token().split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))); }
    catch { return {}; }
  }
  function valid() {
    const c=claims();
    // This cached grant only unlocks device records. The API still requires a fresh authenticated session.
    return session && c.sid && c.sid===session.sid && Date.now()<Date.parse(menu?.offlineUntil) &&
      menu && Date.now()<Date.parse(menu.asOf)+period && Date.now()>=Date.parse(menu.asOf)-300000;
  }
  async function digest(value) {
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(value))),n=>n.toString(16).padStart(2,"0")).join("");
  }
  // Resolve a write only after IndexedDB commits it. Serialise readers and writers across tabs.
  function db() {
    return database ||= new Promise((resolve,reject)=>{
      const open=indexedDB.open("serve-till",1);
      open.onupgradeneeded=()=>open.result.createObjectStore("local");
      open.onsuccess=()=>resolve(open.result);
      open.onerror=()=>reject(open.error);
    });
  }
  async function data(key,value) {
    const store=await db();
    return new Promise((resolve,reject)=>{
      const tx=store.transaction("local",value===undefined?"readonly":"readwrite");
      const os=tx.objectStore("local");
      const req=value===undefined?os.get(key):value===null?os.delete(key):os.put(value,key);
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error || Error("Device storage unavailable."));
    });
  }
  async function seal(v,key,obj) {
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(key)},v.key,enc.encode(JSON.stringify(obj)));
    return {iv,bytes};
  }
  async function read(v,key,fallback) {
    const item=await data(key);
    if(!item)return fallback;
    const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:item.iv,additionalData:enc.encode(key)},v.key,item.bytes);
    return JSON.parse(new TextDecoder().decode(raw));
  }
  const pending=()=>queue.filter(r=>!r.done);
  const allowed=right=>menu.rights.includes(right);
  const message=text=>{ if($("#till-message"))$("#till-message").textContent=text; };
  function banner(text) {
    const status=$("#till-banner"),btn=$("#till-open");
    if(!status || !btn)return;
    btn.hidden=!valid();
    if($("#till-bar"))$("#till-bar").hidden=false;
    status.textContent=text || (valid() ? (navigator.onLine?"Offline POS":"Offline")+" · "+pending().length+
      " pending on this device"+(errorText?" · "+errorText:!workerReady?" · Keep this tab open":" · Ready") :
      "Reconnect and sign in to prepare offline POS.");
    if($("#till-float")) {
      $("#till-float").hidden=!valid() || (navigator.onLine && !pending().length);
      $("#till-float").textContent="Offline POS · "+pending().length+" pending";
    }
  }
  async function update(change) {
    const v=vault;
    if(!valid() || !v)throw Error("Reconnect and sign in to resume.");
    const name="tickets:"+v.account;
    return navigator.locks.request(name,async()=>{
      const all=await read(v,name,[]);
      if(v!==vault || !valid()) throw Error("Session changed.");
      const result=change?.(all);
      if(change) {
        const keep=all.filter(r=>!r.done || Date.now()-r.at<7*86400000);
        await data(name,await seal(v,name,keep));
        if(v!==vault)return;
        channel?.postMessage("update");
        queue=keep;
      } else queue=all;
      banner();
      if(dialog?.open && panel==="orders") tickets();
      return result;
    });
  }
  function forget() {
    const key=lastSession;
    stop();
    if(key)data(key,null).catch(()=>{});
  }
  function stop() {
    gen++;
    clearInterval(timer);
    channel?.close();
    channel=null;
    dialog?.close();
    dialog?.remove();
    $("#till-paper")?.remove();
    dialog=null;
    session=menu=vault=source=null;
    round=null;cart=[];queue=[];lastSession="";errorText="";retryAt=retry=0;
    if($("#till-bar"))$("#till-bar").hidden=true;
    if($("#till-float"))$("#till-float").hidden=true;
    if(shell)banner();
  }
  async function sync(manual=false) {
    if(!valid() || !navigator.onLine || working || draining || !pending().length || (!manual && Date.now()<retryAt))return;
    if(!session.api) return reconnect();
    const v=vault;
    draining=true;
    try {
      // Wi-Fi can stay connected during a WAN outage. Never freeze an editable KOT on that signal alone.
      if(!pending().some(r=>(manual || !r.blocked) && round?.request!==r.ticket.request))return;
      const probe=await session.api(null,true);
      if(v!==vault || !probe?.success || probe.account!==v.account)throw Error("POS connection not verified.");
      // Freeze before sending. An ambiguous network result can only retry the same UUID and contents.
      for(const row of pending()) {
        if(!valid() || v!==vault || !navigator.onLine)break;
        if(round?.request===row.ticket.request || (row.blocked && !manual)) continue;
        const id=row.ticket.request;
        const next=await update(all=>{
          const r=all.find(x=>x.ticket.request===id);
          if(!r || r.done || (r.blocked && !manual))return;
          r.frozen=true;
          return {ticket:r.ticket,...(r.acceptPeriod?{acceptPeriod:r.acceptPeriod}:{})};
        });
        if(!next || v!==vault)continue;
        let saved;
        try {
          const result=await session.api(next);
          if(!result.success || result.request!==id || result.account!==v.account || !result.orderId ||
            (next.ticket.bill && !result.billNumber) || (next.ticket.cash && !result.paid))throw Error("Unverified receipt");
          saved={done:true,order:result.orderId,bill:result.billNumber,at:Date.now(),blocked:"",review:null};
          retryAt=retry=0;errorText="";
        } catch(e) {
          if(v!==vault)return;
          if(![400,403,404,409,422].includes(e.status))throw e;
          saved={blocked:e.message || "Check this ticket before retrying.",review:e.responseData?.review || null};
        }
        if(v!==vault)return;
        await update(all=>{
          const r=all.find(x=>x.ticket.request===id);
          if(r && !r.done)Object.assign(r,saved);
        });
        if(saved.done)session?.refresh?.();
      }
    } catch {
      if(v===vault){
        retryAt=Date.now()+Math.min(120000,3000*2**Math.min(6,retry++));
        errorText="Waiting to retry. Do not re-enter tickets.";
      }
    } finally {
      draining=false;
      if(v===vault){banner();if(dialog?.open && panel==="orders")tickets();}
    }
  }
  async function refresh() {
    const s=session;
    if(!s?.api || !navigator.onLine || (vault && (draining || working)))return;
    const snap=await s.api();
    if(s!==session || claims().sid!==s.sid)return;
    if(!snap?.success || !snap.account || snap.slug!==s.slug || (vault && vault.account!==snap.account))throw Error("Account changed.");
    const keyName="device:"+snap.account;
    const key=await navigator.locks.request(keyName,async()=>{
      let k=await data(keyName);
      if(!k) {
        k=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
        await data(keyName,k);
      }
      return k;
    });
    if(s!==session)return;
    const v={key,account:snap.account};
    const name="session:"+await digest(s.sid);
    await data(name,{account:v.account,menu:await seal(v,name,snap)});
    if(s!==session)return;
    if(lastSession && lastSession!==name)await data(lastSession,null);
    lastSession=name;
    // A draft must retain the prices that the cashier reviewed.
    if(menu && (cart.length || round))return;
    menu=snap;
    vault ||= v;
    await update();
  }
  async function recover() {
    const s=session;
    const name="session:"+await digest(s.sid);
    const saved=await data(name);
    if(!saved)return false;
    const v={account:saved.account,key:await data("device:"+saved.account)};
    const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:saved.menu.iv,additionalData:enc.encode(name)},v.key,saved.menu.bytes);
    const snap=JSON.parse(new TextDecoder().decode(raw));
    const hotel=new URLSearchParams(location.search).get("hotel");
    if(s!==session || claims().sid!==s.sid || snap.account!==v.account || (hotel && hotel!==snap.slug) || (session.slug && snap.slug!==session.slug))return false;
    lastSession=name;
    vault=v;menu=snap;
    if(!valid())return false;
    await update();
    return true;
  }
  async function reconnect() {
    if(session?.api || !navigator.onLine || cart.length || working || Date.now()<retryAt)return;
    retryAt=Date.now()+15000;
    try {
      const res=await fetch(location.href,{method:"HEAD",cache:"no-store",signal:AbortSignal.timeout(6000)});
      if(res.ok && session?.check)await session.check();
      if(res.ok && !cart.length && !working && session && !session.api)location.reload();
    } catch { /* still disconnected */ }
  }
  async function start(opts={}) {
    stop();
    const version=gen;
    if(!window.isSecureContext || !navigator.locks || !window.indexedDB || !crypto.subtle || !claims().sid) {
      banner("Offline POS needs a signed-in session and secure browser storage.");
      return;
    }
    session={...opts,sid:claims().sid};
    $("#till-open").onclick=()=>open();
    if($("#till-float"))$("#till-float").onclick=()=>open();
    workerReady=shell || !!navigator.serviceWorker?.controller;
    if(!shell && navigator.serviceWorker) {
      navigator.serviceWorker.register("/js/offline-worker.js",{scope:"/staff-orders",updateViaCache:"none"})
        .then(()=>navigator.serviceWorker.ready).then(()=>{workerReady=true;if(version===gen)banner();}).catch(()=>{});
    }
    banner("Preparing this device…");
    try {
      if(opts.api && navigator.onLine) {
        try { await refresh(); }
        catch(e) {
          if(e.status && e.status<500){
            if([401,403].includes(e.status))await data("session:"+await digest(session.sid),null);
            throw e;
          }
          if(version!==gen || !await recover())throw e;
        }
      } else await recover();
      if(version!==gen)return;
      if(!valid())throw Error("No valid snapshot.");
      if(window.BroadcastChannel) {
        channel=new BroadcastChannel("till:"+vault.account);
        channel.onmessage=()=>update().catch(()=>banner("Reopen offline POS to check local storage."));
      }
      timer=setInterval(()=>{
        if(!valid()){forget();banner();return;}
        if(!session.api)return reconnect();
        if(!document.hidden || pending().length)sync();
        if(!document.hidden && !cart.length && !dialog?.open && Date.now()-Date.parse(menu.asOf)>900000 && Date.now()>retryAt){
          retryAt=Date.now()+60000;
          refresh().then(()=>{retryAt=0;}).catch(e=>{if([401,403].includes(e.status))forget();});
        }
      },5000);
      if(shell || !opts.api)open();
      sync();
    } catch(e) {
      if(version!==gen)return;
      stop();
      banner(e.status===403?"Offline POS is unavailable for this account.":"Offline POS not ready. Reconnect and reopen Take Order.");
    }
  }

  function totals(lines,gst) {
    const base=lines.reduce((sum,i)=>sum+i.price*i.qty,0);
    if(!Number.isSafeInteger(base) || base>99999999999)throw Error("Ticket amount too large.");
    const tax=Number((BigInt(base)*BigInt(gst)+500000n)/1000000n);
    return {base,tax,total:base+tax};
  }
  const btn=(action,label,primary=false)=>`<button type="button" data-op="${action}" class="${primary?"primary":""}">${escape(label)}</button>`;
  const itemName=i=>escape(i.name)+(i.parts?" ("+escape(i.parts)+")":"")+(i.note?" · "+escape(i.note):"");
  function tickets() {
    panel="orders";
    const list=[...pending(),...queue.filter(r=>r.done).reverse().slice(0,20)];
    $("#till-content").innerHTML=`<div class="til-row"><h3>Tickets · ${pending().length} pending</h3>
      ${btn("retry",draining?"Syncing…":"Sync now")}${btn("new","+ New order",true)}</div>
      <p>For new dine-in orders on this device. Give printed KOTs to the kitchen. Check the order list after sync.</p>
      ${list.length?"":"<p>No local tickets yet.</p>"}
      <div class="til-list">${list.map(r=>{
        const t=r.ticket,editable=!r.done && !r.frozen;
        return `<article data-id="${escape(t.request)}">
          <div class="til-row"><strong>${short(t)} · Table ${escape(t.table)}</strong><span>${money(t.total)}</span></div>
          <small>${when(t.capturedAt)} · ${escape(t.stage)} · ${t.cash?"Cash received":t.bill?"Bill issued locally":"Unpaid"}</small>
          <p>${t.lines.map(i=>i.qty+" × "+itemName(i)).join(", ")} ${escape(t.note)}</p>
          <b class="${r.done?"til-ok":"til-warn"}">${r.done?"Synced · Order #"+escape(r.order)+(r.bill?" · "+escape(r.bill):""):
            escape(r.blocked || (r.frozen?"Awaiting confirmation · do not re-enter":"On this device"))}</b>
          <div class="til-row">
          ${btn("kot","Print KOT")}
          ${t.bill?btn("copy","Local bill copy"):""}
          ${editable && !t.bill && t.stage!=="served"?btn("more","Add dishes"):""}
          ${editable && allowed("prepare") && t.stage==="new"?btn("prep","Preparing"):""}
          ${editable && allowed("prepare") && allowed("serve") && t.stage!=="served"?btn("serve","Served"):""}
          ${editable && allowed("bill") && !t.bill?btn("bill","Print bill"):""}
          ${editable && allowed("bill") && allowed("collect") && !t.cash?btn("cash","Cash received",true):""}
          ${r.review && !r.done?btn("review","Review posting"):""}
          </div></article>`;
      }).join("")}</div>`;
    $("#till-network").textContent=navigator.onLine?(session.api?"Online · automatic sync":"Reconnecting"):"Offline · this device only";
  }
  let round=null;
  function order(input) {
    panel="new";round=input?.round || null;source=input?.clear;
    cart=input?.entries?.map(i=>({id:String(i.id),name:i.name,price:Math.round(i.price*100),parts:menu.items.find(m=>m.id===String(i.id))?.parts || "",qty:i.qty,note:i.note || ""})) || [];
    const table=round?.table || input?.table || "";
    $("#till-content").innerHTML=`<div class="til-row">${btn("back","← Tickets")}<h3>${round?"Add dishes · "+short(round):"New table order"}</h3></div>
      <p>Menu from ${when(menu.asOf)} · Scheduled combos need internet. Use a free table on one device.</p>
      <div class="til-grid"><section>
      <label>Find a dish<input id="till-find" type="search" autocomplete="off" placeholder="Dish or category"></label>
      <div id="till-menu"></div></section>
      <section><label>Table ${menu.enforce?`<select id="till-table"><option value="">Choose table</option>
        ${menu.tables.map(t=>`<option>${escape(t.code)}</option>`).join("")}</select>`:
        `<input id="till-table" autocomplete="off" maxlength="40" list="till-tables"><datalist id="till-tables">
        ${menu.tables.map(t=>`<option>${escape(t.code)}</option>`).join("")}</datalist>`}</label>
        <div id="till-cart"></div><label>Kitchen note<input id="till-note" maxlength="400" placeholder="Optional"></label>
        <div id="till-sum"></div><div class="til-row">${btn("save",round?"Save add-on KOT":"Save KOT",true)}
        ${!round && allowed("bill") && allowed("collect")?btn("quick","Cash & bill"):""}</div></section></div>`;
    $("#till-table").value=table;
    $("#till-table").disabled=!!round;
    $("#till-note").value=round?.note || input?.note || "";
    $("#till-find").oninput=renderMenu;
    renderMenu();renderCart();
  }
  function renderMenu() {
    const q=$("#till-find").value.trim().toLowerCase();
    $("#till-menu").innerHTML=menu.items.map((i,n)=>(i.name+" "+i.category).toLowerCase().includes(q)?
      `<button type="button" data-op="item" data-n="${n}"><span>${escape(i.name)}<small>${escape(i.category)}</small></span> ${money(i.price)} ＋</button>`:"").join("") || "<p>No matching offline items</p>";
  }
  function renderCart() {
    $("#till-cart").innerHTML=cart.map((i,n)=>`<div class="til-row" data-n="${n}"><span>${itemName(i)}</span>
      ${btn("minus","−")}<b>${i.qty}</b>${btn("plus","+")}<strong>${money(i.price*i.qty)}</strong></div>`).join("") || "<p>Select dishes to begin.</p>";
    const {base,tax,total}=totals([...(round?.lines || []),...cart],menu.gst);
    $("#till-sum").innerHTML=`<small>Subtotal ${money(base)} · GST ${money(tax)}</small><strong> Total ${money(total)}</strong>`;
  }
  function print(t,bill,lines=t.lines) {
    const {base,tax,total}=totals(t.lines,t.gst);
    $("#till-paper").innerHTML=`<strong>${escape(menu.hotel)}</strong><h2>${bill?"Provisional bill":lines===t.lines?"Kitchen ticket":"Add-on KOT"}</h2>
      ${short(t)} · Table ${escape(t.table)}<br>${when(t.capturedAt)}<hr>
      ${lines.map(i=>`<div>${i.qty} × ${itemName(i)} ${bill?" @ "+money(i.price)+" = "+money(i.price*i.qty):""}</div>`).join("")}<hr>
      ${bill?`Subtotal ${money(base)}<br>GST ${t.gst/10000}% ${money(tax)}<br><b>Total ${money(total)}</b><p>${t.cash?"Cash received":"Payment due"}</p>
        Provisional receipt only. Tax invoice available after sync.`:escape(t.note)+"<p>Offline KOT · match this code before preparing. Do not prepare twice.</p>"}
      <br><small>${escape(t.request)}</small>`;
    dialog.classList.add("printing");
    try {window.print();} finally {dialog.classList.remove("printing");}
  }
  async function save(cash) {
    const raw=$("#till-table").value.trim(), note=$("#till-note").value.trim();
    const selected=menu.tables.find(t=>t.code.toLowerCase()===raw.toLowerCase());
    if(!/^[^\x00-\x1f\x7f]+$/.test(raw) || note.length>400)throw Error("Check table and kitchen note (400 characters max).");
    if(!raw || raw.length>40 || (menu.enforce && !selected))throw Error("Choose an available table.");
    const lines=[...(round?.lines || []),...cart];
    const {total}=totals(lines,menu.gst);
    if(!cart.length || lines.length>100 || total<=0 || total>99999999999 || lines.some(l=>!Number.isInteger(l.qty) ||
        l.qty<1 || l.qty>100 || l.note.length>500 || !menu.items.some(m=>m.id===l.id && m.name===l.name && m.price===l.price && (m.parts || "")===(l.parts || ""))))
      throw Error("Check items, quantities and current prices. Scheduled combos need an online order.");
    if(cash && (!allowed("collect") || !allowed("bill") || !confirm("Confirm "+money(total)+" received in cash for table "+raw+"?")))return;
    const t=round?{...round,lines,total,note,stage:"new"}:{request:crypto.randomUUID(),account:menu.account,shift:menu.shift,
      table:selected?.code || raw,tableId:selected?.id || null,capturedAt:new Date().toISOString(),gst:menu.gst,
      lines,total,note,stage:"new",cash,bill:cash};
    await update(all=>{
      if(round) {
        const r=all.find(x=>x.ticket.request===round.request);
        if(!r || r.frozen || JSON.stringify(r.ticket)!==JSON.stringify(round))throw Error("Ticket changed. Check Tickets.");
        r.ticket=t;
      } else {
        if(all.some(r=>!r.done && !(r.ticket.cash && r.ticket.stage==="served") && r.ticket.table.toLowerCase()===t.table.toLowerCase()))
          throw Error("Pending table ticket found. Use Add dishes or review Tickets.");
        all.push({ticket:t});
      }
    });
    const added=round?cart:t.lines;
    cart=[];round=null;
    source?.();source=null;
    tickets();message(short(t)+" saved on this device. Hand the KOT to the kitchen.");
    print(t,false,added);
    if(cash)print(t,true);
  }
  async function click(e) {
    const b=e.target.closest("[data-op]");
    if(!b || working || !valid())return;
    const op=b.dataset.op;
    message("");
    if(op==="new")return order();
    if(op==="back") {
      if(cart.length && !confirm("Discard this unsaved cart?"))return;
      cart=[];source=round=null;tickets();return;
    }
    if(op==="retry") {
      if(!navigator.onLine)return message("Offline. Saved tickets will sync when the connection returns.");
      if(!session.api)return reconnect();
      return sync(true);
    }
    if(["item","plus","minus"].includes(op)) {
      const n=Number(b.closest("[data-n]").dataset.n);
      if(op==="item") {
        const {id,name,price,parts=""}=menu.items[n],line=cart.find(l=>l.id===id && !l.note);
        if(line)line.qty=Math.min(100,line.qty+1);
        else cart.push({id,name,price,parts,qty:1,note:""});
      } else if(op==="minus" && cart[n].qty===1)cart.splice(n,1);
      else cart[n].qty=Math.min(100,cart[n].qty+(op==="plus"?1:-1));
      return renderCart();
    }
    if(["save","quick"].includes(op))return save(op==="quick");
    const id=b.closest("article")?.dataset.id,r=queue.find(row=>row.ticket.request===id);
    if(!r)return;
    const t=r.ticket;
    if(op==="kot" || op==="copy")return print(t,op==="copy");
    if(op==="review"){
      if(!navigator.onLine || !confirm("Post "+money(t.total)+" from "+when(t.capturedAt)+" to the current day and shift?"))return;
      await update(all=>{
        const x=all.find(a=>a.ticket.request===id);
        if(x && !x.done && x.review===r.review){x.acceptPeriod=r.review;x.blocked="";}
      });
      return;
    }
    if(r.frozen || r.done)return;
    if(op==="more" && !t.bill)return order({round:t});
    if(op==="cash" && (!allowed("collect") || !allowed("bill") || t.cash ||
      !confirm("Confirm "+money(t.total)+" received in cash for table "+t.table+"?")))return;
    const next=await update(all=>{
      const x=all.find(a=>a.ticket.request===id);
      if(!x || x.frozen || JSON.stringify(x.ticket)!==JSON.stringify(t))throw Error("Ticket changed. Check Tickets.");
      if(op==="serve" && allowed("prepare") && allowed("serve"))x.ticket.stage="served";
      if(op==="prep" && allowed("prepare"))x.ticket.stage="preparing";
      if(op==="cash")x.ticket.cash=x.ticket.bill=true;
      if(op==="bill" && allowed("bill"))x.ticket.bill=true;
      return x.ticket;
    });
    if(op==="bill" || op==="cash")print(next,true);
  }
  function open(input) {
    if(!valid())return false;
    if(!dialog) {
      dialog=document.createElement("dialog");
      dialog.id="till";dialog.setAttribute("aria-labelledby","till-title");
      dialog.innerHTML=`<div id="till-body"><div class="til-row"><h2 id="till-title">Offline POS</h2><b id="till-network"></b>
        <button type="button" id="till-close">Close</button></div><small>${escape(menu.hotel)} · Keep browser data until all tickets sync.</small>
        <p id="till-message" role="status"></p><div id="till-content"></div></div><div id="till-paper"></div>`;
      document.body.append(dialog);
      $("#till-close").onclick=()=>{if(!working)dialog.close();};
      dialog.oncancel=e=>{if(working)e.preventDefault();};
      dialog.onclick=async e=>{
        if(working || !e.target.closest("[data-op]"))return;
        if(e.target.closest("[data-op='new']"))navigator.storage?.persist?.().catch(()=>{});
        const task=click(e);working=true;
        try {await task;}catch(err){message(err.message || "Could not save. Check device storage.");}
        finally {working=false;if(navigator.onLine)sync();}
      };
    }
    if(!dialog.open)dialog.showModal();
    if(input)order(input);
    else if(panel!=="new" || !$("#till-table"))tickets();
    return true;
  }
  window.OfflinePOS={start,stop,forget,open,pending:()=>pending().length,refresh:()=>refresh().catch(()=>{})};
  addEventListener("online",()=>{if(!session)return;retryAt=0;banner();if(!session?.api && session)reconnect();else sync();});
  addEventListener("offline",()=>{if(valid()){banner();if(dialog?.open && panel==="orders")tickets();}});
  addEventListener("storage",e=>{if(session && (!e.key || e.key==="hotel_platform_staff_token") && !valid())stop();});
  addEventListener("pageshow",()=>{if(menu && !valid())stop();else sync();});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden && menu){if(!valid())stop();else sync();}});
  if(shell)start();
})();
