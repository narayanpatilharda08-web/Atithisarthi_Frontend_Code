"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname,"../js/main.js"),"utf8");

test("cash-only QR checkout keeps the guest on the status prompt even with an owner WhatsApp link", async () => {
  for (const enabled of [false,true]) {
    const links=[], statuses=[];
    const form={reset(){}};
    const ctx = {
      paymentGatewayBusy:false, isCustomerOrderingEnabled:()=>true, CART:[{id:"tea",qty:1,price:10}],
      normalizeCartItems:items=>items, getActiveHotelName:()=>"Cafe", calculatePayableAmounts:()=>({}),
      getActiveOrderContext:()=>({secureQr:true,opaqueQrToken:"qr",qrCsrfToken:"csrf",qrSessionVersion:1}),
      document:{getElementById:id=>({value:id==="orderName"?"Test Guest":"9000000000"}),querySelector:()=>null},
      getEffectiveCustomerAddress:()=>"Table 1", hasDineInOrderContext:()=>true, getSelectedPaymentMethod:()=>"COD",
      USER_LOCATION:null, buildOrderSummaryText:()=>"Tea", orderPreview:null, hasActiveOrderAddonContext:()=>false,
      getSecureQrClientRequestId:()=>"fixture-request-id", clearSecureQrClientRequestId(){},
      postJSON:async (url, body, options)=>{
        assert.equal(url,"/api/public/qr/qr/orders");
        assert.equal(options.credentials,"include");
        assert.equal(options.headers["X-QR-CSRF-Token"],"csrf");
        return {order:{publicReference:"receipt"}, ownerWhatsappLink:"https://wa.me/fixture"};
      },
      isWhatsAppOrderingEnabled:()=>enabled, saveCart(){}, updateCartUI(){}, renderMenu(){}, MENU_STATE:{},
      clearCheckoutAddressState(){}, closeCartDrawer(){}, updatePaymentUI(){}, showToast(){},
      openWhatsAppSafely:url=>links.push(url), showSecureQrOrderStatusPrompt:ref=>statuses.push(ref)
    };
    vm.runInNewContext(source.slice(source.indexOf("async function handleCheckoutSubmit("),
      source.indexOf("function bindCheckoutForm(")),ctx);
    await ctx.handleCheckoutSubmit({target:form, preventDefault(){}});
    assert.deepEqual(links, enabled ? ["https://wa.me/fixture"] : []);
    assert.deepEqual(statuses,["receipt"]);
  }
});

test("guest data loader retains approved payment methods and defaults missing flags to disabled",()=>{
  const loader=fs.readFileSync(path.join(__dirname,"../js/data-loader.js"),"utf8");
  const ctx={isPlainObject:o=>!!o && typeof o==="object",normalizeThemeString:s=>s,normalizeOrderingLink:s=>s};
  vm.runInNewContext(loader.slice(loader.indexOf("function normalizeHotelOrdering("),
    loader.indexOf("function normalizeLoadingScreenConfig(")),ctx);
  for(const cash of [true,false])for(const live of [true,false])for(const upi of [true,false]){
    const input={cashOnDeliveryEnabled:cash,secureOnlinePaymentEnabled:live,manualUpiPaymentEnabled:upi,whatsappOrderingEnabled:false};
    const output=ctx.normalizeHotelOrdering(input);
    for(const key of Object.keys(input))assert.equal(output[key],input[key]);
  }
  for(const raw of [null,{}, {secureOnlinePaymentEnabled:"true"}]){
    const result=ctx.normalizeHotelOrdering(raw);
    assert(!result.secureOnlinePaymentEnabled && !result.manualUpiPaymentEnabled && !result.cashOnDeliveryEnabled);
  }
});

function checkout(postJSON) {
  const ctx = { postJSON, crypto: require("node:crypto"), console, getActiveHotelSlug: () => "fixture",
    getActiveHotelName: () => "Example", showToast() {} };
  const section = (a,b) => source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
  vm.runInNewContext(section("let paymentGatewayIdempotencyKey", "const MENU_ASSISTANT_STATE") +
    section("async function initPaymentGatewayDraft(", "function loadPaymentGatewayScript(") +
    section("function openPaymentGatewayCheckout(", "async function handlePaymentGatewayCheckout("), ctx);
  return ctx;
}

test("reconciliation updating a failed order is never a successful checkout", () => {
  const ctx = checkout();
  for (const status of ["failed","authorized","pending"]) {
    assert.equal(ctx.isPaidGatewayOrderResult({success:true,orderUpdated:true,
      payment:{status,captured:false}}), false);
  }
  assert.equal(ctx.isPaidGatewayOrderResult({success:true,orderUpdated:true}), false);
  for (const orderUpdateReason of ["already_paid_same_payment","captured_and_bound"]) {
    assert.equal(ctx.isPaidGatewayOrderResult({success:true,orderUpdated:false,orderUpdateReason,
      payment:{status:"captured",captured:true}}), true);
  }
});

test("only an unchanged website order reuses its initiation key", async () => {
  const ctx = checkout(async (_,body,opts) => opts.headers["Idempotency-Key"]);
  const order = {items:[{id:"tea",qty:1}]};
  const a = await ctx.initPaymentGatewayDraft(order);
  assert.equal(await ctx.initPaymentGatewayDraft({...order}), a);
  order.items[0].qty++;
  assert.notEqual(await ctx.initPaymentGatewayDraft(order), a);
});

test("dismissing checkout after a provider failure rejects the payment", async () => {
  const ctx = checkout(async () => ({success:true,orderUpdated:true,payment:{captured:false,status:"failed"}}));
  class Modal {
    constructor(options) { this.options=options; }
    on() {}
    open() { void this.options.modal.ondismiss(); }
  }
  await assert.rejects(ctx.openPaymentGatewayCheckout({ RazorpayCheckout:Modal,
    payment:{keyId:"test",gatewayOrderId:"order_1"}, order:{id:1} }), /cancelled|failed/i);
});

test("only a confirmed create rejection releases the website retry key", async () => {
  const attempts=[];
  const ctx=checkout(async (_,body,opts)=>{
    attempts.push(opts.headers["Idempotency-Key"]);
    if(attempts.length===1) throw new Error("network");
    if(attempts.length===2) return { pending:true };
    if(attempts.length===3) throw Object.assign(new Error("declined"),{response:{code:"PAYMENT_INIT_REJECTED"}});
    return { orderLinked:true };
  });
  const send=()=>ctx.initPaymentGatewayDraft({items:[{id:"tea",qty:1}]});
  await assert.rejects(send(),/network/);
  assert.equal((await send()).pending,true);
  await assert.rejects(send(),/declined/);
  assert.equal((await send()).orderLinked,true);
  assert.equal(new Set(attempts.slice(0,3)).size,1);
  assert.notEqual(attempts[3],attempts[0]);
});

test("website guest sees kitchen progress without overriding payment or terminal states", () => {
  const src=fs.readFileSync(path.join(__dirname,"../js/order-tracking.js"),"utf8");
  const ctx={};
  vm.runInNewContext(src.slice(src.indexOf("function guestProgress("),src.indexOf("function updateTimeline(")),ctx);
  for(const [kitchenStatus, expected] of [["accepted","confirmed"],["preparing","preparing"],["ready","ready"]]) {
    const order=Object.freeze({orderSource:"website",status:"new",kitchenStatus});
    assert.equal(ctx.guestProgress(order).status,expected);
    for(const status of ["payment_pending","payment_failed","cancelled","completed"]) {
      assert.equal(ctx.guestProgress({...order,status}).status,status);
    }
    assert.equal(ctx.guestProgress({...order,orderSource:"qr"}).status,"new");
  }
});

test("failure and dismissal share one provider check and ignore browser payment IDs", async () => {
  for (const status of ["failed","authorized","pending","captured"]) {
    const calls = [];
    const ctx = checkout(async (url,body) => {
      calls.push([url,body.gatewayOrderId,body.gatewayPaymentId]);
      return {success:true,orderUpdateReason:"captured_and_bound",payment:{status,captured:status==="captured"}};
    });
    class Modal {
      constructor(options) {this.options=options;}
      on(name,fn) {this.failed=fn;}
      open() {
        this.failed({error:{metadata:{order_id:"other",payment_id:"fake"}}});
        void this.options.modal.ondismiss();
      }
    }
    const run=ctx.openPaymentGatewayCheckout({RazorpayCheckout:Modal,
      payment:{keyId:"test",gatewayOrderId:"order_1"},order:{id:1}});
    if(status==="captured") assert.equal((await run).verifyResult.payment.captured,true);
    else await assert.rejects(run,status==="failed"?/failed/i:/unconfirmed/i);
    assert.deepEqual(calls,[["/api/payments/reconcile","order_1",undefined]]);
  }
});
