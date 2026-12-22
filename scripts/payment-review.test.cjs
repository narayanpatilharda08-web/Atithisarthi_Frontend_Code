"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const reports=require("../js/staff-reports");
const food={register:[{orderId:"91",payment:"unpaid",due:12.45,paymentUnverified:true},
  {orderId:"92",payment:"unpaid",due:10},{orderId:"93",payment:"unpaid",due:0,paymentUnverified:true}],
  summary:{unpaidAmount:22.45},payments:{byMethod:[]}};
const rooms={guestStays:[{bookingId:"15",returnedAdvance:2,gross:11.2,net:11.2,refund:0}],
  summary:{returnedAdvances:2,netRoomRevenue:11.2},payments:{byMethod:[]}};
test("missing payment evidence is flagged in the order and consolidated registers",()=>{
  for(const report of [{reportType:"food",...food},{reportType:"combined",food,rooms}]) {
    const model=reports.book(report);
    const due=model.lists.find(s=>s.id==="dues");
    const csv=reports.csv(model,due);
    assert.match(csv,/Verify status/);
    assert.equal(due.sections[0].rows.length,2);
    assert.equal(due.sections[0].rows[1].payment,"unpaid");
    assert.match(reports.render(model,model.lists[0]),/12\.45/);
    assert.equal(food.register[0].payment,"unpaid");
  }
});
test("excess returned is shown separately in room and consolidated statements",()=>{
  for(const report of [{reportType:"rooms",...rooms},{reportType:"combined",food,rooms}]) {
    const model=reports.book(report);
    assert.match(reports.csv(model,model.lists[0]),/Excess payments returned/);
    if(report.reportType==="rooms") {
      const exceptions=model.lists.find(s=>s.id==="exceptions");
      assert.equal(exceptions.sections[1].rows.length,0);
      assert.match(reports.render(model,exceptions),/2\.00/);
    }
  }
});
