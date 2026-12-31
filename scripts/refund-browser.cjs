"use strict";
// Playwright component test using the actual review markup and controller.
// Every request stays in the fixture, including the simulated LIVE path.
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const read=name=>fs.readFileSync(path.resolve(__dirname,"..",name),"utf8");
const html=read("staff-orders.html"),js=read("js/staff-orders.js");
const panel=html.match(/<section id="staffPaymentReview"[\s\S]*?<\/section>/)[0];
const css=Array.from(html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g),m=>m[1]).join("\n")+read("css/staff-responsive.css");
const controller=js.slice(js.indexOf("function resetPaymentReview("),js.indexOf("function bindStaffPaymentGatewayControls("));
async function check(browser,mode,width) {
  const page=await browser.newPage({viewport:{width,height:810}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>r.request().url()==="https://fixture.invalid/"?
    r.fulfill({contentType:"text/html",body:'<!doctype html><style>'+css+'</style><main id="staffGatewayPanel">'+panel+'</main>'}):r.abort());
  await page.goto("https://fixture.invalid/");
  await page.evaluate(mode=>{
    window.$=s=>document.querySelector(s);
    window.STAFF_API_BASE="/fixture";
    window.STAFF_STATE={staffUser:{}};
    window.getStaffToken=()=>true;
    window.isStaffOwnerSession=()=>true;
    window.requests=[];
    const payment={intentId:crypto.randomUUID(),order:42,amountMinor:3150,refundedMinor:300,status:"PAID",
      feeMinor:75,canRefund:true,createdAt:new Date().toISOString(),refunds:[]};
    window.fixture={mode,liveAllowed:true,liveRefundAllowed:mode==="LIVE",conflicts:[],payments:[payment]};
    window.staffFetchJson=async (url,options)=>{
      if(url.endsWith("/reconcile"))return {message:"Original TEST request",resumeTest:window.original};
      if(url.endsWith("/refund")){
        const body=JSON.parse(options.body);
        delete body.currentPin;
        requests.push(body);
        payment.refundedMinor+=body.amountMinor;
        payment.canRefund=payment.refundedMinor<payment.amountMinor;
        payment.refunds.push({amountMinor:body.amountMinor,status:"processed",reason:body.reason,at:new Date().toISOString()});
        return {message:mode+" refund processed"};
      }
      if(!url.includes("/review?"))throw Error("Unexpected endpoint");
      return structuredClone(fixture);
    };
  },mode);
  await page.addScriptTag({content:controller+"\nbindPaymentReview();"});
  page.setDefaultTimeout(3500);
  const start=page.getByRole("button",{name:mode+" refund",exact:true});
  const form=page.locator("#staffRefundForm");
  const submit=form.locator("button[type=submit]");
  const valid=()=>form.evaluate(f=>f.checkValidity());
  await page.click("#staffReviewLoad");await start.click();
  await page.fill("#staffRefundPin","385621");await page.click("#staffRefundCancel");
  assert(await form.isHidden());
  await start.click();assert.equal(await page.inputValue("#staffRefundPin"),"");
  assert.equal(await page.isVisible("#staffRefundApproval"),mode==="LIVE");
  const dialogs=[];
  page.on("dialog",async d=>{dialogs.push(d.message());await d.accept();});
  for(const [type,value] of [["partial","1.00"],["full","27.50"]]){
    if(type==="full"){
      await page.evaluate(()=>{fixture.payments[0].needsFundsCheck=true;});
      await page.click("#staffReviewLoad");
      await start.click();
    }
    await page.selectOption("#staffRefundType",type);
    await page.fill("#staffRefundPin","385621");
    await page.selectOption("#staffRefundReason","customer_request");
    if(type==="partial"){
      for(const bad of ["0","0.99","1.001","1e1","28","29"]){
        await page.fill("#staffRefundAmount",bad);assert.equal(await valid(),false);
      }
      await page.fill("#staffRefundAmount",value);
      assert.match(await page.textContent("#staffRefundFee"),/₹0.75.*₹30.75/);
      await page.fill("#staffRefundAvailable","0.25");
      assert.match(await page.textContent("#staffRefundFundsResult"),/Short by ₹0.75/);
      assert(!await valid());
      await page.fill("#staffRefundAvailable","");
    } else {
      assert.equal(await page.inputValue("#staffRefundAmount"),value);
      assert(await page.locator("#staffRefundAmount").evaluate(el=>el.readOnly));
      assert(!await valid());
      for(const input of ["26.75","1e3","-5","27.501"]){
        await page.fill("#staffRefundAvailable",input);
        assert(!await valid());
      }
      await page.fill("#staffRefundAvailable","60.50");
    }
    if(mode==="LIVE"){
      assert.equal(await valid(),false);
      await page.check("#staffRefundLive");
    }
    assert(await valid());
    assert(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1));
    await submit.click();
    assert(await form.isHidden());
    assert.equal(await page.inputValue("#staffRefundPin"),"");
    assert.equal(await page.inputValue("#staffRefundAvailable"),"");
    assert(dialogs.at(-1).includes(mode+" "+type+" refund of ₹"+value+" for order #42?"));
  }
  const calls=await page.evaluate(()=>requests);
  assert.equal(calls[0].fundsChecked,undefined);
  assert.equal(calls[1].fundsChecked,true);
  assert.doesNotMatch(JSON.stringify(calls),/60\.50|6050|[Bb]alance|[Aa]vailable/);
  assert.deepEqual(calls.map(r=>[r.orderId,r.refundType,r.refundedMinor,r.amountMinor]),[["42","partial",300,100],["42","full",400,2750]]);
  for(const r of calls){
    assert.equal(r[mode==="LIVE"?"confirmLive":"confirmTest"],true);
    assert.equal(r[mode==="LIVE"?"confirmTest":"confirmLive"],undefined);
  }
  assert.notEqual(calls[0].requestId,calls[1].requestId);
  assert.equal(await start.count(),0);
  assert.match(await page.textContent("#staffReviewList"),/Fully refunded/);
  await page.evaluate(()=>{fixture.mode="LIVE";fixture.liveRefundAllowed=false;fixture.payments[0].canRefund=true;});
  await page.click("#staffReviewLoad");
  assert.equal(await page.getByRole("button",{name:"LIVE refund",exact:true}).count(),0);
  if(mode==="TEST"){
    const key=await page.evaluate(()=>{
      const p=fixture.payments[0];
      fixture.mode="TEST";p.needsFundsCheck=false;
      Object.assign(p,{refundedMinor:300,canCheck:true,canRefund:false,refunds:[{amountMinor:100,status:"unknown",reason:"customer_request",at:new Date().toISOString()}]});
      window.original={requestId:crypto.randomUUID(),intentId:p.intentId,amountMinor:100,reason:"customer_request"};
      return original.requestId;
    });
    await page.click("#staffReviewLoad");
    await page.getByRole("button",{name:"Check status",exact:true}).click();
    await page.getByRole("button",{name:"Resume TEST refund",exact:true}).click();
    assert.equal(await page.inputValue("#staffRefundAmount"),"1.00");
    assert(await page.isDisabled("#staffRefundReason"));
    assert(await page.isDisabled("#staffRefundType"));
    await page.fill("#staffRefundPin","385621");
    await submit.click();
    const last=await page.evaluate(()=>requests.at(-1));
    assert.equal(last.resumeTest,true);assert.equal(last.requestId,key);
    assert.equal(last.amountMinor,100);assert.equal(last.confirmTest,true);
    assert.match(dialogs.at(-1),/Resume the original TEST/);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("Refund UI OK",mode,width);
}
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{for(const width of [320,768,1440])for(const mode of ["TEST","LIVE"])await check(browser,mode,width);}
  finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
