"use strict";
// Exercised from a loopback server with a disposable catalogue and synthetic cards.
const {chromium}=require("playwright-core");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
module.exports=async(app,base)=>{
  const root=path.resolve(__dirname,"..");
  const markup=fs.readFileSync(path.join(root,"staff-orders.html"),"utf8").match(/<dialog id="catalogueDialog"[\s\S]*?<\/dialog>/)[0];
  const express=require(path.resolve(root,"../backend/node_modules/express"));
  for(const dir of ["css","js","vendor"])app.use("/"+dir,express.static(path.join(root,dir)));
  app.get("/",(req,res)=>res.send(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/css/staff-team.css"><style>body{font:15px Arial}</style>
    <button id="catalogueBtn">Menu &amp; gallery</button>${markup}
    <script>const STAFF_API_BASE="/api/staff";function setStaffProfileMenuExpanded(){}
    async function staffFetchJson(url,opts){const r=await fetch(url,opts);const d=await r.json();if(!r.ok)throw Error(d.message);return d;}
    </script><script src="/js/menu-files.js"></script><script src="/js/menu-bulk.js"></script><script src="/js/staff-catalogue.js"></script>`));
  const browser=await chromium.launch({headless:true,channel:"chrome"});
  const errors=[],writes=[],external=[];
  let p;
  try{
    p=await browser.newPage({viewport:{width:1300,height:900}});p.setDefaultTimeout(20000);
    p.on("pageerror",e=>errors.push(e.message));
    p.on("request",r=>{
      if(r.method()==="POST")writes.push(r.postDataJSON());
      if(/^https?:/.test(r.url())&&!r.url().startsWith(base+"/"))external.push(new URL(r.url()).hostname);
    });
    const button=name=>p.getByRole("button",{name,exact:true}).first();
    const click=name=>button(name).click();
    const card=await browser.newPage({viewport:{width:940,height:1070}});
    const css='<style>body{font:34px Arial;padding:64px;color:#18271d;background:#fffbf4}h1{font-size:53px}h2{font-size:37px;color:#b0430d;margin:52px 0 12px}p{display:flex;justify-content:space-between;margin:24px 0}</style>';
    const items='<h1>Orchid Cafe</h1><h2>STARTERS</h2><p>Paneer Tikka<b>220</b></p><p>Veg Cutlet<b>125</b></p><p>Tomato Soup<b>90</b></p><h2>MAIN COURSE</h2><p>Dal Makhani<b>180</b></p><p>Jeera Rice<b>120</b></p><p>Butter Naan<b>45</b></p>';
    await card.setContent(css+items);
    const paper={width:"940px",height:"1070px",printBackground:true};
    const jpg=await card.screenshot({type:"jpeg",quality:91}),pdf=await card.pdf(paper);
    await card.setContent('<style>body{margin:0}img{display:block;width:900px}</style><img src="data:image/jpeg;base64,'+jpg.toString("base64")+'">');
    const scanned=await card.pdf(paper);
    await card.setContent(css+items.replace("Paneer Tikka","पनीर टिक्का").replace("STARTERS","नाश्ता").replace("Tomato Soup","टमाटर सूप").replace("Jeera Rice","जीरा राइस"));
    const hindi=await card.screenshot();
    const many=Array.from({length:10},(_,i)=>'<section><h2>Category '+String.fromCharCode(65+i)+'</h2>'+Array.from({length:20},(_,n)=>'<p>Recipe '+String.fromCharCode(65+i)+String.fromCharCode(65+n)+'<b>'+(100+i*20+n)+'</b></p>').join("")+'</section>');
    await card.setContent('<style>body{font:22px Arial}section{break-after:page}h2{margin:0}p{display:flex;justify-content:space-between;margin:10px 0}</style>'+many.join(""));
    const large=await card.pdf(paper);
    await card.setContent('<style>body{font:20px Arial}section{break-after:page}</style>'+
      Array.from({length:16},(_,i)=>'<section><h2>Snacks | नाश्ता | Timing 8 am to 10 am</h2><p>Snack '+String.fromCharCode(65+i)+' | नाश्ता | 90</p></section>').join(""));
    const extended=await card.pdf(paper);
    await p.goto(base);
    await click("Menu & gallery");await click("Menu items");await click("Scan menu");
    const file=p.locator('[name="scanFile"]');
    const upload=async(name,buffer,lang="eng")=>{
      await p.selectOption('[name="language"]',lang);
      const start=Date.now();
      await file.setInputFiles({name,mimeType:name.endsWith("pdf")?"application/pdf":"image/"+(lang==="hin"?"png":"jpeg"),buffer});
      await p.locator(".scan-review").waitFor();
      console.log(name,"preview",Date.now()-start,"ms");
    };
    await file.setInputFiles({name:"invalid.pdf",mimeType:"application/pdf",buffer:Buffer.from("invalid pdf")});
    await p.getByText(/Scan failed/).waitFor();assert(await file.isEnabled());
    await file.setInputFiles({name:"a.jpg",mimeType:"image/jpeg",buffer:jpg});
    await click("Cancel scan");await p.getByText(/Scan cancelled/).waitFor();assert(await file.isEnabled());
    await p.locator('[name="force"]').check();
    await file.setInputFiles({name:"extended.pdf",mimeType:"application/pdf",buffer:extended});
    await p.getByText(/Image mode supports up to 12 pages/).waitFor();
    await p.locator('[name="force"]').uncheck();
    await upload("extended.pdf",extended);
    await p.getByText(/16 selected · 1 category/).waitFor();
    await click("Next");
    assert.equal(await p.locator('.scan-fields [name="price"]').first().inputValue(),"90.00");
    assert.equal(await p.locator('.scan-fields [name="category"]').first().inputValue(),"Snacks");
    await click("Back to menu");await click("Scan menu");
    await upload("large.pdf",large);
    await p.getByText(/200 selected · 10 categories/).waitFor();
    await click("Next");await click("Previous");await click("Review import");await button("Import 200 dishes").waitFor();
    assert.equal(writes.length,0);
    for(const [name,data,lang] of [["digital.pdf",pdf],["photo.jpg",jpg],["scanned.pdf",scanned],["hindi.png",hindi,"hin"]]){
      await click("Back to menu");await click("Scan menu");await upload(name,data,lang);
      const vals=key=>p.locator('.scan-fields [name="'+key+'"]').evaluateAll(rows=>rows.map(el=>el.value));
      assert.deepEqual(await vals("price"),["220.00","125.00","90.00","180.00","120.00","45.00"]);
      assert.equal((await vals("category"))[0],lang?"नाश्ता":"STARTERS");
      assert.equal((await vals("name"))[0],lang?"पनीर टिक्का":"Paneer Tikka");
    }
    for(const width of [320,390,768,1366]){
      await p.setViewportSize({width,height:820});
      const diff=await p.locator("#catalogueDialog").evaluate(e=>Math.max(...[e,...e.querySelectorAll(".scan-entries,.scan-dish,.scan-fields")].map(x=>x.scrollWidth-x.clientWidth)));
      assert(diff<2,"Layout overflow at "+width+" by "+diff);
      if(process.env.SCAN_EVIDENCE&&[390,1366].includes(width))await p.screenshot({path:path.join(process.env.SCAN_EVIDENCE,"scanner-"+width+".png")});
    }
    await p.locator('.scan-fields [name="price"]').first().fill("wrong");
    await click("Review import");await p.locator(".mb-errors").waitFor();
    await p.locator('.scan-fields [name="price"]').first().fill("215.50");
    await p.locator('[name="keep"]').last().uncheck();
    await click("Review import");
    p.once("dialog",d=>d.dismiss());await click("Import 5 dishes");assert.equal(writes.length,0);
    p.once("dialog",d=>d.accept());await click("Import 5 dishes");
    await p.getByText(/Imported 5 dishes/).waitFor();
    assert.equal(writes.length,1);assert.equal(writes[0].rows.length,5);
    assert(writes[0].rows.every(x=>!x.active));assert.equal(writes[0].rows[0].price,21550);
    await click("Scan menu");await upload("hindi.png",hindi,"hin");await click("Review import");
    await p.locator(".mb-errors").waitFor();assert.equal(writes.length,1);
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    console.log("200 dishes, 10 pages, bilingual OCR, 4 widths, edit/skip, duplicate, cancellation and one confirmed save OK");
  }catch(e){
    if(p)console.log("Scanner",await p.locator("#catalogueStatus").innerText({timeout:1000}).catch(()=>""),errors);
    throw e;
  }finally{await browser.close();}
};
if(require.main===module){
  // Standalone browser regression. No live accounts or outside endpoints.
  const express=require(path.resolve(__dirname,"../../backend/node_modules/express"));
  const app=express(),rows=[],categories=[];
  const resources={items:{allowed:true,used:0,effective:500},categories:{allowed:true,used:0,effective:20}};
  app.use(express.json());
  app.get("/api/staff/catalogue",(req,res)=>res.json({resources}));
  app.get("/api/staff/catalogue/:kind",(req,res)=>res.json({resources,categories,rows:req.params.kind==="categories"?categories:rows}));
  app.post("/api/staff/catalogue/bulk",(req,res)=>{
    if(req.body.operation!=="import")return res.sendStatus(400);
    for(const name of req.body.newCategories)categories.push({key:name,active:true,name});
    rows.push(...req.body.rows.map(r=>({...r,price:r.price/100})));
    res.json({success:true,count:req.body.rows.length});
  });
  const server=app.listen(0,"127.0.0.1",async()=>{
    try{await module.exports(app,"http://127.0.0.1:"+server.address().port);}
    catch(error){console.error(error);process.exitCode=1;}
    finally{server.close();}
  });
}
