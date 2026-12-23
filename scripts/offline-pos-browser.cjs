"use strict";
// Invoke via the sibling backend's disposable offline-pos PostgreSQL test.
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
module.exports=async({catalogue,post,ctx,db})=>{
  const root=path.resolve(__dirname,"..");
  const express=require(path.resolve(root,"../backend/node_modules/express"));
  const app=express();
  app.use(express.json());
  let sent=0, replay=0, reachable=true;
  app.get("/js/offline-worker.js",(req,res)=>res.set("Service-Worker-Allowed","/staff-orders").sendFile(path.join(root,"js/offline-worker.js")));
  for(const dir of ["css","js"])app.use("/"+dir,express.static(path.join(root,dir)));
  app.get("/staff-orders",(req,res)=>res.send(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/css/offline-pos.css">
    <div id="till-bar"><span id="till-banner"></span><button id="till-open" hidden>Offline POS</button></div>
    <button id="till-float" hidden></button>
    <script src="/js/offline-pos.js"></script><script>
    OfflinePOS.start({slug:"test-inn",api:async body=>{
      const r=await fetch("/api/staff/orders/offline",body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{});
      const d=await r.json();if(!r.ok)throw Object.assign(Error(d.message),{status:r.status,responseData:d});return d;
    }});</script>`));
  app.get("/api/staff/orders/offline",async(req,res)=>reachable ? res.json({success:true,...await catalogue(db,ctx)}) : res.sendStatus(503));
  app.post("/api/staff/orders/offline",async(req,res)=>{
    sent++;
    try{
      const x=await post(req.body.ticket,ctx,{acceptPeriod:req.body.acceptPeriod});
      if(x.replay)replay++;
      if(sent===1)return res.sendStatus(503); // commit succeeded, reply lost
      res.status(x.review?409:200).json(x);
    } catch(e) {res.status(e.cashierStatus || 500).json({message:e.message});}
  });
  const server=app.listen(0,"127.0.0.1");await require("node:events").once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port+"/staff-orders?hotel=test-inn";
  const browser=await chromium.launch({headless:true,channel:"chrome"});
  const errors=[],prints=[];
  const c=await browser.newContext({viewport:{width:375,height:760}});
  const p=await c.newPage();p.setDefaultTimeout(14000);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("dialog",d=>d.accept());
  await p.exposeFunction("paper",body=>prints.push(body));
  await p.addInitScript(()=>{
    if(!localStorage.hotel_platform_staff_token)localStorage.hotel_platform_staff_token="test."+btoa(JSON.stringify({sid:"test",exp:Date.now()/1000+3600}))+".fake";
    window.print=()=>window.paper(document.querySelector("#till-paper").textContent);
  });
  const click=name=>p.getByRole("button",{name,exact:true}).first().click();
  const place=async table=>{
    await click("+ New order");
    await p.locator("#till-table").fill(table);
    await p.locator("#till-menu button").first().click();
    await click("Save KOT");
    await p.getByText("Table "+table,{exact:false}).first().waitFor();
  };
  try {
    await p.goto(base);
    await p.waitForFunction(()=>navigator.serviceWorker.controller && document.getElementById("till-banner").textContent.includes("Ready"));
    reachable=false; // Wi-Fi remains up while the backend is unreachable
    await p.evaluate(()=>{const now=Date.now();Date.now=()=>now+5400000;});
    await p.locator("#till-open").click();
    await place("B1");
    await p.waitForFunction(()=>document.querySelector("#till-banner").textContent.includes("Waiting to retry"));
    await c.setOffline(true);
    reachable=true;
    await click("Add dishes");
    await p.locator("#till-menu button").first().click();
    await click("Save add-on KOT");
    await click("Preparing");await click("Served");
    await click("Print bill");await click("Cash received");
    await p.getByText("served · Cash received",{exact:false}).first().waitFor();
    assert.equal(sent,0);
    await p.reload({waitUntil:"domcontentloaded"});
    await p.locator("body[data-offline-shell] #till article").waitFor();
    assert.match(await p.locator("#till").innerText(),/22\.05/);
    assert.equal(prints.length,4);
    assert.ok(!prints[0].includes("₹") && prints[1].includes("Add-on") && prints[3].includes("Cash received"));
    for(const width of [320,390,768,1366]){
      await p.setViewportSize({width,height:760});
      assert.ok(await p.locator("#till").evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    }
    await c.setOffline(false);
    await p.waitForFunction(()=>!document.body.hasAttribute("data-offline-shell") && window.OfflinePOS?.pending()===1);
    await p.waitForFunction(()=>window.OfflinePOS.pending()===0);
    await p.locator("#till-open").click();
    await p.getByText("Synced · Order #",{exact:false}).first().waitFor();
    assert.equal(sent,2);assert.equal(replay,1);
    const rows=(await db.query("select * from orders where table_number='B1'")).rows;
    assert.equal(rows.length,1);assert.equal(rows[0].status,"completed");assert.equal(rows[0].payment_status,"paid");
    assert.equal(rows[0].billing_status,"billed");
    assert.equal((await db.query("select amount_minor from pos_collections where order_id=$1",[rows[0].id])).rows[0].amount_minor,"2205");
    await c.setOffline(true);await place("B2");
    await db.query("update menu_items set price=55");
    await c.setOffline(false);await p.getByText(/price changed/).first().waitFor();
    assert.equal((await db.query("select from orders where table_number='B2'")).rowCount,0);
    await db.query("update menu_items set price=10.50");
    await click("Sync now");await p.waitForFunction(()=>!window.OfflinePOS.pending());
    await c.setOffline(true);
    await p.evaluate(()=>{localStorage.hotel_platform_staff_token="different";});
    await p.reload({waitUntil:"domcontentloaded"});
    await p.waitForFunction(()=>document.querySelector("#till-banner")?.textContent.includes("signed-in"));
    assert.equal(await p.locator("#till article").count(),0);
    assert.deepEqual(errors,[]);
    console.log("Chrome offline, reload, add-on, print, cash, reconnect, lost response, blocked price, session lock passed",sent,"requests");
  } catch(e){
    console.error(await p.evaluate(async()=>[location.pathname,document.querySelector("#till-banner")?.innerText,!!navigator.serviceWorker.controller,(await navigator.serviceWorker.getRegistrations()).length]).catch(()=>[]));
    console.error(errors,await p.locator("body").innerText({timeout:1000}).catch(()=>""),{sent,prints:prints.length});throw e;
  } finally { await browser.close();server.close();server.closeAllConnections(); }
};
