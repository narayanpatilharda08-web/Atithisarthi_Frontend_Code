// All decoding is local. Only the reviewed catalogue rows can leave this page.
const base=new URL("/vendor/menu-scan-v1/",location.origin).href;
const fileError=s=>{throw Error(s);};
const MB=1024*1024;
const maxPages=12;
function workSurface(w,h){
  if(!Number.isFinite(w+h)||Math.min(w,h)<1||Math.max(w,h)/Math.min(w,h)>15)fileError("Crop an unusually narrow page before scanning.");
  const node=document.createElement("canvas");
  const scale=Math.min(2700/Math.max(w,h),Math.sqrt(4400000/(w*h)),3);
  node.width=Math.round(w*scale);node.height=Math.round(h*scale);
  const ctx=node.getContext("2d",{alpha:false,willReadFrequently:true});
  ctx.fillStyle="white";ctx.fillRect(0,0,node.width,node.height);
  return {node,ctx,scale};
}
function parseTsv(data){
  const words=[];
  for(const line of data.split("\n")){
    const cols=line.split("\t");
    if(cols[0]!=="5"||!cols[11]?.trim())continue;
    const [x,top,w,h,confidence]=cols.slice(6,11).map(Number);
    words.push({text:cols.slice(11).join(" ").trim(),x,w,h,y:top+h/2,confidence});
  }
  return words;
}
async function digitalText(page,lib,viewport){
  const items=await page.getTextContent({includeMarkedContent:false});
  if(items.items.length>15000)fileError("Page is too complex. Try a smaller PDF.");
  return items.items.filter(o=>o.str?.trim()).map(o=>{
    const m=lib.Util.transform(viewport.transform,o.transform);
    const h=Math.max(1,Math.hypot(m[2],m[3]));
    return {text:o.str.trim(),x:m[4],w:o.width,h,y:m[5]-h/2};
  });
}
export async function scan(files,{lang,force,signal,progress}){
  if(!files.length||files.length>maxPages||files.some(f=>!/\.(png|jpe?g|webp|pdf)$/i.test(f.name)||f.size>20*MB)||
    files.reduce((n,f)=>n+f.size,0)>50*MB)fileError("Select up to 12 pages of JPG, PNG, WebP or PDF. Limit 20 MB per file and 50 MB total.");
  let engine,task,render,finished=false,current="",timeout;
  const pages=[];
  const cleanup=()=>{
    if(finished)return;
    finished=true;
    render?.cancel();
    task?.destroy().catch(()=>{});
    engine?.terminate().catch(()=>{});
  };
  function bounded(promise){
    return new Promise((resolve,reject)=>{
      const stop=()=>reject(new Error("Scan cancelled."));
      signal.addEventListener("abort",stop,{once:true});
      timeout=setTimeout(()=>reject(Error("Scan timed out. Try one smaller page.")),120000);
      promise.then(resolve,reject).finally(()=>signal.removeEventListener("abort",stop));
    }).finally(()=>clearTimeout(timeout));
  }
  async function recognize(node){
    if(!engine){
      progress(current+" · Loading recognition model…");
      await import(base+"tesseract.min.js");
      signal.throwIfAborted();
      engine=await window.Tesseract.createWorker(lang==="hin"?["hin","eng"]:"eng",1,{
        workerPath:base+"worker.min.js",workerBlobURL:false,langPath:base.slice(0,-1),corePath:base,
        cachePath:"servehotels-menu-v1",errorHandler:()=>{},
        logger:e=>{if(!finished&&e.status==="recognizing text")progress(current+" · Reading text "+Math.round(e.progress*100)+"%");}
      });
      if(finished){await engine.terminate();signal.throwIfAborted();return;}
    }else if(lang==="hin")await engine.reinitialize(["hin","eng"],1);
    const readWords=async()=>{
      await engine.setParameters({tessedit_pageseg_mode:"6",user_defined_dpi:"250"});
      const result=await engine.recognize(node,{rotateAuto:true},{tsv:true,text:true});
      return parseTsv(result.data.tsv||"");
    };
    const words=await readWords();
    // In bilingual cards the Hindi model can omit a leading 1 in Latin prices.
    // Compare only numeric tokens at the same position, never translate names.
    if(lang==="hin"){
      progress(current+" · Checking printed digits…");
      await engine.reinitialize("eng",1);
      const numeric=/^\d{1,7}(?:\.\d{1,2})?$/;
      const numbers=(await readWords()).filter(w=>numeric.test(w.text));
      for(const word of words){
        if(!numeric.test(word.text))continue;
        const match=numbers.find(w=>Math.abs(w.y-word.y)<word.h*0.5&&Math.abs(w.x+w.w-word.x-word.w)<word.h*0.5);
        if(!match||match.text===word.text)continue;
        if(match.text.endsWith(word.text)&&match.confidence>=65)word.text=match.text;
        word.confidence=0;
      }
    }
    return {width:node.width,words,ocr:true};
  }
  async function picture(file){
    const bitmap=await createImageBitmap(file,{imageOrientation:"from-image"});
    let node;
    try{
      const c=workSurface(bitmap.width,bitmap.height);node=c.node;
      c.ctx.drawImage(bitmap,0,0,node.width,node.height);
      bitmap.close();
      return await recognize(node);
    }finally{bitmap.close();if(node)node.width=node.height=1;}
  }
  async function pdfPage(page,lib){
    const vp=page.getViewport({scale:1});
    if(!force){
      const words=await digitalText(page,lib,vp);
      const text=words.map(w=>w.text).join(" ");
      if(/\p{L}{2}/u.test(text)&&/[0-9०-९]{2}/u.test(text)&&!text.includes("\ufffd"))
        return {width:vp.width,words,ocr:false};
    }
    const {node,ctx,scale}=workSurface(vp.width,vp.height);
    try{
      render=page.render({canvasContext:ctx,viewport:page.getViewport({scale}),annotationMode:0});
      await render.promise;render=null;
      return await recognize(node);
    }finally{node.width=node.height=1;}
  }
  function next(){
    signal.throwIfAborted();
    if(pages.length>=maxPages)fileError("Choose no more than 12 pages per scan.");
    current="Page "+(pages.length+1);progress(current+" · Reading menu…");
  }
  try{
    for(const file of files){
      next();
      if(/\.pdf$/i.test(file.name)){
        const lib=await bounded(import(base+"pdf.min.mjs"));
        lib.GlobalWorkerOptions.workerSrc=base+"pdf.worker.min.mjs";
        task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,
          maxImageSize:32000000,wasmUrl:base,standardFontDataUrl:base,useSystemFonts:true,enableXfa:false});
        const doc=await bounded(task.promise);
        if(doc.numPages+pages.length>maxPages)fileError("Split the PDF into batches of 12 pages or fewer.");
        for(let i=1;i<=doc.numPages;i++){
          next();
          const page=await bounded(doc.getPage(i));
          pages.push(await bounded(pdfPage(page,lib)));page.cleanup();
        }
        await task.destroy();task=null;
      }else pages.push(await bounded(picture(file)));
      signal.throwIfAborted();
    }
    if(pages.reduce((n,p)=>n+p.words.length,0)>30000)fileError("Too much text. Scan fewer pages at a time.");
    return pages;
  }catch(e){
    if(e?.name==="PasswordException")fileError("Choose an unlocked PDF.");
    if(e?.name==="InvalidPDFException"||e?.name==="InvalidStateError")fileError("This file could not be read. Choose a clear image or a valid PDF.");
    throw e;
  }finally{cleanup();}
}
