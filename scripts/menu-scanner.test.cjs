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
test("bilingual text layers keep the primary name, timed headings and independently priced cells",async()=>{
  const {extract}=await parser;
  const {rows}=extract([page(["Breakfast | नाश्ता | Timing / समय 8 am to 10 am","Morning Combo | थाली | 200",
    "2 Vada, chutney, coffee","Dosa | डोसा | 80","Extras | अतिरिक्त","Tea 20 | Bun 25 | Curd 35","5% GST Extra","9876-123-123, 9876-123-124"])]);
  assert.deepEqual(rows.map(x=>[x.category,x.name,x.price]),[
    ["Breakfast","Morning Combo","200.00"],["Breakfast","Dosa","80.00"],
    ["Extras","Tea","20.00"],["Extras","Bun","25.00"],["Extras","Curd","35.00"]]);
  assert.match(rows[1].source,/डोसा/);
});
test("inline portion names use their printed order and names containing a number stay intact",async()=>{
  const {extract}=await parser;
  const {rows}=extract([page(["Breads","Naan (Plain/Butter) | नान | 35/40","Rice (Full / Half) 150/90","3 Flavour Kulfi 60","Tea / Coffee 25"])]);
  assert.deepEqual(rows.map(x=>x.name),["Naan · Plain","Naan · Butter","Rice · Full","Rice · Half","3 Flavour Kulfi","Tea / Coffee"]);
  assert.deepEqual(rows.map(x=>x.price),["35.00","40.00","150.00","90.00","60.00","25.00"]);
});
test("numbered menus strip the serial and price headers, files do not inherit categories",async()=>{
  const {extract}=await parser;
  const {rows}=extract([page(["S.NO SNACKS PRICE","1 Dhokla 70","2 Bhel 40","3 Kathi Roll 100"]),{...page(["Pongal 80"]),first:true}]);
  assert.deepEqual(rows.map(x=>x.category),["SNACKS","SNACKS","SNACKS",""]);
  assert.equal(rows[1].name,"Bhel");assert(rows.at(-1).check);
});
test("illegible OCR cannot introduce prices into a mixed draft",async()=>{
  const {extract}=await parser;
  const bad=page(["words 5","letters 4","artefact 50"]);
  bad.ocr=true;bad.words.forEach(x=>x.confidence=20);
  const result=extract([bad,page(["Tea 25"])]);
  assert.equal(result.rows.length,1);assert.match(result.warnings[0],/Page 1 skipped/);
});
test("an isolated rupee label after a description is flagged and stays with its dish",async()=>{
  const {extract}=await parser;
  const {rows}=extract([page(["Snacks","Idli 50","Soft rice cakes, steamed and served warm","Ghee Idli","Rice cakes with hot ghee and fresh coconut chutney.","Rs 80"])]);
  assert.deepEqual(rows.map(x=>[x.name,x.category,x.price]),[["Idli","Snacks","50.00"],["Ghee Idli","Snacks","80.00"]]);
  assert(rows[1].check);
});
