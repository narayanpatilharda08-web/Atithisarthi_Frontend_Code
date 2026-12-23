"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
global.MenuFiles=require("../js/menu-files");
const {preview,autoMatch,newPrice}=require("../js/menu-bulk");
const model={categories:[{name:"Drinks",key:"d",active:true}],rows:[{name:"Masala Tea",code:"T001",category:"d",price:20.01}],resources:{items:{effective:3,used:1},categories:{effective:2,used:1,allowed:true}}};
const row={line:2,code:"T002",category:"Drinks",name:"Tea",price:2005,description:"",tag:"veg",available:"yes"};
test("Excel price preview and exact paise adjustments stay within limits",()=>{
  assert.equal(newPrice(1005,"percentUp",1000),1106);
  assert.equal(newPrice(15000,"percentDown",1000),13500);
  assert.equal(newPrice(1005,"add",100),1105);
  assert.equal(newPrice(1005,"fixedDown",100),905);
  assert.equal(newPrice(1005,"fixedDown",2000),null);
  assert.equal(newPrice(1005,"set",999),999);
  assert.equal(newPrice(1000000000,"add",1),null);
  assert.equal(MenuFiles.paise("0.011"),null);
  assert.equal(MenuFiles.paise("-1"),null);
  assert.equal(MenuFiles.paise("30.01"),3001);
  assert.equal(preview([{...row,name:"Masala Tea",code:"T001"}],model,true).edits[0].after,2005);
  assert(preview([row],model,true).errors.length);
});
test("menu preview checks permissions, category and duplicate names",()=>{
  assert.deepEqual(preview([row],model,false).errors,[]);
  assert(preview([row,row],model,false).errors.length>=2);
  assert(preview([{...row,code:"t001"}],model,false).errors.length);
  assert(preview([{...row,name:"MASALA   tea"}],model,false).errors.length);
  const noAccess=structuredClone(model);noAccess.resources.categories.allowed=false;
  assert(preview([{...row,category:"Snacks"}],noAccess,false).errors.length);
  const full=structuredClone(model);full.resources.items.effective=1;
  assert(preview([row],full,false).errors.length);
});
test("automatic matching skips ambiguous names and selects exact item codes",()=>{
  const rows=[{id:"1",name:"Tea",code:"T1"},{id:"2",name:"Tea",code:"T2"},{id:"3",name:"पनीर टिक्का",code:"P1"}];
  assert.equal(autoMatch("t2.WebP",rows),"2");assert.equal(autoMatch("Tea.png",rows),"");
  assert.equal(autoMatch("पनीर-टिक्का.JPG",rows),"3");assert.equal(autoMatch("unknown.jpg",rows),"");
});
test("CSV retains multiline Hindi, commas, escaped quotes and rejects formulas in prices",()=>{
  const csv=MenuFiles.csv;
  assert.deepEqual(csv('A,"पनीर, ""हॉट""\nFresh"\r\n'),[["A",'पनीर, "हॉट"\nFresh']]);
  assert.equal(MenuFiles.paise("=10+2"),null);assert.throws(()=>csv('x,"unclosed'));
});
