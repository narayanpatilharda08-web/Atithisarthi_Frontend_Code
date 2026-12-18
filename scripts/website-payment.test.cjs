"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname,"../js/main.js"),"utf8");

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
