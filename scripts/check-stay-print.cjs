// Optional Chromium PDF regression check. Supply playwright-core and pdfjs-dist via NODE_PATH.
"use strict";
const assert=require("node:assert/strict"),fs=require("fs"),path=require("path");
const {chromium}=require("playwright-core"),pdfjs=require("pdfjs-dist/legacy/build/pdf.mjs");
const root=path.resolve(__dirname,"..");
(async()=>{
  const b=await chromium.launch({channel:"chrome",headless:true});
  try{
    const p=await b.newPage();
    await p.route("**/*",r=>r.abort());
    const markup=fs.readFileSync(path.join(root,"staff-orders.html"),"utf8");
    await p.setContent(markup.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,""));
    for(const [,css] of markup.matchAll(/href="(css\/[^"]+\.css)"/g))await p.addStyleTag({path:path.join(root,css)});
    await p.emulateMedia({media:"print"});
    for(const [desk,n] of [["stay",1],["stay",115],["ops",4]]){
      const result=await p.evaluate(([name,n])=>{
        const dialog=document.getElementById(name+"Desk");
        document.getElementById(name+"Content").innerHTML='<nav>PRIVATE_NAV</nav><section class="op-panel"><h3>PUBLIC_TITLE</h3><div class="op-scroll"><table><thead><tr><th>Booking</th><th>Paid</th></tr></thead><tbody>'+Array.from({length:n},(_,i)=>'<tr><td>Line_'+(1001+i)+'</td><td>50.01</td></tr>').join("")+'</tbody></table></div><strong>PUBLIC_TOTAL</strong><button>PRIVATE_BUTTON</button></section><div class="op-no-print">PRIVATE_ACTIONS</div>';
        dialog.showModal();return [dialog.parentNode.tagName,getComputedStyle(dialog.querySelector("h3")).visibility,getComputedStyle(dialog).position]
      },[desk,n]);
      assert.equal(result[1],"visible");
      const raw=await p.pdf({format:"A4"});const doc=await pdfjs.getDocument({data:new Uint8Array(raw),useSystemFonts:true}).promise;
      let str="";
      for(let j=1;j<=doc.numPages;j++)str+=" "+(await(await doc.getPage(j)).getTextContent()).items.map(x=>x.str).join(" ");
      console.log(desk,n,result,doc.numPages,"pages",str.slice(0,75),str.slice(-85));await doc.destroy();
      assert(str.includes("PUBLIC_TITLE")&&str.includes("PUBLIC_TOTAL")&&!str.includes("PRIVATE_")&&!str.includes("Hotel Access"));
      if(desk==="stay")assert(!str.includes("Management report"));
      assert.equal((str.match(/Line_\d+/g)||[]).length,n);
      await p.evaluate(name=>document.getElementById(name+"Desk").close(),desk);
    }
    await p.evaluate(()=>{
      document.body.className="folio-print";
      document.body.innerHTML='<section class="folio">REPORT_BODY</section>';
      for(const link of document.querySelectorAll("style"))if(!link.textContent.includes("Management report"))link.remove();
    });
    const report=await pdfjs.getDocument({data:new Uint8Array(await p.pdf({format:"A4"})),useSystemFonts:true}).promise;
    const reportText=(await(await report.getPage(1)).getTextContent()).items.map(x=>x.str).join(" ");
    assert(reportText.includes("Management report")&&reportText.includes("REPORT_BODY"));
    await report.destroy();
    console.log("Management report footer retained");
  }finally{await b.close()}
})().catch(e=>{console.log(e.message.slice(0,190));process.exitCode=1});
