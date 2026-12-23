"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const parser=import("../js/menu-parser.js");
function page(texts){
  return {width:1000,words:texts.map((text,i)=>({text,x:15,y:i*24,h:15,w:150}))};
}
test("scanner reads priced lines with leaders, paise, rupee suffix and a numbered dish",async()=>{
  const {extract}=await parser;
  const {rows}=extract([page(["MENU","Starters","1. Soup......₹ 95.50","Paneer Tikka (Veg) 220/-","Kababs Rs. 1,200","GST 5% extra","Contact 9876543210"])]);
  assert.deepEqual(rows.map(x=>[x.category,x.name,x.price]),[["Starters","Soup","95.50"],["Starters","Paneer Tikka","220.00"],["Starters","Kababs","1200.00"]]);
  assert.equal(rows[1].tag,"veg");
});
test("half and full prices, unlabelled alternatives and numeric dish names",async()=>{
  const {extract}=await parser;
  const {rows}=extract([page(["Curries","Half / Full","Dal 90 160","Rice","Plain 60/100","Chicken 65 125"])]);
  assert.deepEqual(rows.map(x=>x.name),["Dal · Half","Dal · Full","Plain · Option 1","Plain · Option 2","Chicken 65"]);
  assert(rows[2].check);assert.equal(rows[4].price,"125.00");
});
test("coordinates reconstruct both columns, Hindi digits and category continuation",async()=>{
  const {extract}=await parser;
  const a=page(["Snacks","Idli","Dosa"]),b=page(["Drinks","Tea","Coffee"]);
  const coords={width:1000,words:[...a.words,...b.words.map(x=>({...x,x:600})),
    ...[["75",400,24],["90",400,48],["20",930,24],["40",930,48]].map(([text,x,y])=>({text,x,y,w:40,h:15}))]};
  const {rows}=extract([coords,page(["Lassi 55","नाश्ता","समोसा ३०"])]);
  assert.deepEqual(rows.map(x=>x.category),["Snacks","Snacks","Drinks","Drinks","Drinks","नाश्ता"]);
  assert.equal(rows[5].price,"30.00");
});
test("group headings share a line with portion labels and descriptions stay separate",async()=>{
  const {extract}=await parser;
  const {rows}=extract([page(["Biryanis Half / Full","Veg Biryani 120 180","Served with curd","Chicken Biryani 150 260"])]);
  assert.deepEqual(rows.map(x=>x.category),Array(4).fill("Biryanis"));
  assert.equal(rows[3].name,"Chicken Biryani · Full");
});
test("invalid, uncertain and oversized drafts stay reviewable or fail closed",async()=>{
  const {extract}=await parser;
  const p=page(["Soup 65","Tea","120","Salad 0"]);
  assert(extract([p]).rows.every(r=>r.check));
  assert.throws(()=>extract([page(Array(501).fill("Rice 200"))]),/500/);
  assert.equal(extract([page(["Menu","Opening hours","Thank you"])]).rows.length,0);
});
