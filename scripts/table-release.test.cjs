"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const src=fs.readFileSync(require.resolve("../js/staff-orders.js"),"utf8");
function workspace(owner=true) {
  function section(start,end) {
    const at=src.indexOf(start),stop=src.indexOf(end,at);
    assert.ok(at>=0 && stop>at,start);
    return src.slice(at,stop);
  }
  const ctx={STAFF_STATE:{selectedTableOrderId:"44",selectedTableNumber:"T01"},staffSelectedTableOrderRequestController:null,
    URLSearchParams,AbortController,STAFF_API_BASE:"/api/staff",renderStaffTableOrderDetail:()=>{},
    getStaffSelectedTableOrderRenderSignature:JSON.stringify,setStaffTableOrderDetailNotice:s=>ctx.detail=s,
    staffFetchJson:async()=>({order:{id:"44",status:"preparing",kitchenStatus:"preparing"}}),
    escapeHTML:String,getStaffRecordStatusLabel:String,normalizeStatus:String,staffCan:k=>k==="cancel",
    isStaffOwnerSession:()=>owner,isStaffGatewayControlledOrderStatus:s=>s==="payment_pending"};
  vm.runInNewContext([section("const ROOM_SERVICE_NEXT_STATUS","function buildStaffOrderCard("),
    section("function buildStaffRecordStatusOptions(","function clearStaffRecordSummary("),
    section("function staffConflictMessage(","function closeStaffTableOrderDetail(")].join("\n"),ctx);
  return ctx;
}
test("Owner sees only valid next steps including Ready, never cancellation after collection",()=>{
  const ctx=workspace();
  const choices=(kitchenStatus,extra={})=>{
    const html=ctx.buildStaffRecordStatusControls("order",{id:44,status:"preparing",kitchenStatus,version:4,...extra});
    if(html) assert.match(html,/data-order-version="4"/);
    return Array.from(html.matchAll(/option value="(\w+)"/g),m=>m[1]);
  };
  assert.deepEqual(choices("accepted"),["confirmed","preparing","cancelled"]);
  assert.deepEqual(choices("preparing"),["preparing","ready","cancelled"]);
  assert.deepEqual(choices("preparing",{paymentStatus:"paid"}),["preparing","ready"]);
  assert.deepEqual(choices("ready"),["ready","completed"]);
  assert.deepEqual(choices("served"),[]);
  assert.deepEqual(choices("accepted",{status:"legacy_closed"}),[]);
  assert.deepEqual(choices("accepted",{legacyBillingReview:true}),[]);
  const staff=workspace(false);
  assert.equal(staff.buildStaffRecordStatusControls("order",{id:44,status:"confirmed",paymentStatus:"paid"}),"");
  assert.doesNotMatch(staff.buildStaffRecordStatusControls("order",{id:44,status:"preparing"}),/value="ready"/);
});
test("Selected table reloads on 409 with the actual reason, without blaming another user",async()=>{
  const ctx=workspace();
  for(const [code,text] of [["ORDER_STATE_FINALITY_CONFLICT",/kitchen stage/],["ORDER_BILLING_SNAPSHOT_UNAVAILABLE",/billing snapshot/],
    ["ORDER_BILLING_APPROVAL_MISMATCH",/approved adjustment/],
      ["ORDER_VERSION_CONFLICT",/order changed/],["BILLING_LOCKED",/Already billed/]]) {
    await ctx.loadSelectedStaffTableOrder({conflict:{status:409,responseData:{code,message:"Already billed"}}});
    assert.match(ctx.detail,text);
    assert.match(ctx.detail,/Latest details loaded/);
    assert.doesNotMatch(ctx.detail,/another staff/);
    assert.equal(ctx.STAFF_STATE.selectedTableOrder.id,"44");
  }
});
