"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
global.MenuFiles=require("../js/menu-files");
const {read,headers,reminder}=require("../js/client-handover");
test("room sheets retain leading zeros and exact paise without pricing formulas",()=>{
  const row=["003","Standard","North","AC","2","1599.09"];
  const parse=r=>read([headers.rooms,r],"rooms").rows[0];
  assert.equal(parse(row).number,"003");assert.equal(parse(row).rate,159909);
  for(const rate of ["1e4","2.567","-1","0","=1+1",""])assert.throws(()=>parse([...row.slice(0,-1),rate]));
  assert.throws(()=>parse(["@link",...row.slice(1)]));
  assert.throws(()=>read([headers.rooms,...Array(101).fill(row)],"rooms"));
});
test("booking handover validates calendar and advance without guest data",()=>{
  const readStay=(from,to,amount="0")=>read([headers.stays,["B150","101",from,to,amount]],"stays").rows[0];
  assert.equal(readStay("2027-01-01","2027-01-02","0.49").advance,49);
  assert.throws(()=>readStay("2027-02-29","2027-03-03"));
  assert.throws(()=>readStay("2027-02-02","2027-02-02"));
  assert.throws(()=>readStay("2027-02-02","2027-02-03",""));
});
test("renewal messages use server time at 7, 3, 1 days and grace",()=>{
  const base=Date.UTC(2026,11,24),date=n=>new Date(base+n*86400000).toISOString();
  const show=n=>reminder({asOf:date(0),end:date(n),status:"paid_active",grace:date(2)});
  assert.equal(show(7.001),"");assert.match(show(7),/7 days/);assert.match(show(3),/3 days/);
  assert.match(show(1),/24 hours/);assert.match(show(0),/Grace ends/);
  assert.equal(reminder(null),"");assert.equal(reminder({status:"cancelled",end:date(1),asOf:date(0)}),"");
});
