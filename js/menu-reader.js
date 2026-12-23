// All decoding is local. Only the reviewed catalogue rows can leave this page.
const base=new URL("/vendor/menu-scan-v1/",location.origin).href;
const fileError=s=>{throw Error(s);};
const MB=1024*1024;
const maxPages=24,maxImages=12;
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
// On printed cards, large food photos and decorative borders otherwise
// produce spurious numbers. Count paper pixels in a local window using an
// integral image. Leave unevenly lit photographs on the standard OCR path.
function isolatePrint(node){
  const {width:w,height:h}=node,ctx=node.getContext("2d");
  const image=ctx.getImageData(0,0,w,h),data=image.data,n=w*h;
  const gray=new Uint8Array(n),hist=new Uint32Array(256);
  for(let i=0;i<n;i++){
    const j=i*4;
    gray[i]=(77*data[j]+150*data[j+1]+29*data[j+2])>>8;
    hist[gray[i]]++;
  }
  const bg=hist.indexOf(Math.max(...hist)),dark=bg<130;
  if(Math.min(w,h)<240||hist[bg]<n*.025)return;
  const stride=w+1,table=new Uint32Array(stride*(h+1)),r=Math.round(w*.025);
  for(let y=0;y<h;y++){
    let row=0;
    for(let x=0;x<w;x++){
      if(Math.abs(gray[y*w+x]-bg)<36)row++;
      table[(y+1)*stride+x+1]=row+table[y*stride+x+1];
    }
  }
  // Invert high-contrast panels surrounded by the main paper colour.
  // Two flat horizontal edges indicate a price label or a section bar.
  const panels=[];
  if(bg<248){
    for(let y=0;y<h;y++){
      let begin=0;
      for(let x=0;x<=w;x++){
        if(x<w&&(dark?gray[y*w+x]-bg:bg-gray[y*w+x])>94)continue;
        if(x-begin>w*.09){
          const bar=panels.findLast(p=>p.y>=y-w*.085&&Math.abs(p.x-begin)+Math.abs(p.end-x)<w*.018);
          if(bar)bar.bottom=y;
          else if(panels.length<200)panels.push({x:begin,end:x,y,bottom:y});
        }
        begin=x+1;
      }
    }
  }
  const bands=panels.filter(p=>p.bottom-p.y>w*.023&&p.end-p.x>2.4*(p.bottom-p.y));
  for(let y=0;y<h;y++){
    const bars=bands.filter(p=>y>=p.y-w*.012&&y<=p.bottom+w*.012);
    for(let x=0;x<w;x++){
      const i=y*w+x, x0=Math.max(0,x-r),x1=Math.min(w,x+r),y0=Math.max(0,y-r),y1=Math.min(h,y+r);
      const fraction=(table[y1*stride+x1]-table[y1*stride+x0]-table[y0*stride+x1]+table[y0*stride+x0])/((x1-x0)*(y1-y0));
      const diff=dark?gray[i]-bg:bg-gray[i];
      const bar=bars.length&&bars.find(p=>x>p.x-w*.025&&x<p.end+w*.025);
      const v=bar?(x>bar.x&&x<bar.end&&y>bar.y&&y<bar.bottom&&diff<55?0:255):
        fraction<(bg>245 ? .51 : !dark&&y<h*.23&&x>w*.25&&x<w*.75 ? .16 : .35)?255:Math.max(0,Math.min(255,310-diff*(dark?2.4:1.7)));
      data[i*4]=data[i*4+1]=data[i*4+2]=v;
    }
  }
  node.width+=80;node.height+=80;ctx.fillStyle="white";ctx.fillRect(0,0,w+80,h+80);ctx.putImageData(image,40,40);
}
// A decorative sidebar can generate stray words. Only trim a margin when
// a repeated text alignment and price column both support the same table.
function tableBounds(raw,width){
  const words=raw.filter(x=>x.confidence>=55||!/^([^\p{L}\d₹]+|[A-Za-z]{1,2})$/u.test(x.text));
  if(words.length>3000)return words;
  // A narrow capital I may look like punctuation. Flag the correction.
  const endings=words.filter(x=>/^[A-Z]{3,}!$/.test(x.text));
  if(endings.length>=3&&endings.some(x=>words.some(w=>w.text===x.text.slice(0,-1)+"I"))){
    for(const x of endings){x.text=x.text.slice(0,-1)+"I";x.confidence=0;}
  }
  const prices=words.filter(x=>x.confidence>=65&&/^\d{2,5}$/.test(x.text)&&x.x>width*.5);
  if(prices.length<5)return words;
  const mid=items=>items.sort((a,b)=>a-b)[Math.floor(items.length/2)];
  const right=mid(prices.map(x=>x.x+x.w)),h=mid(prices.map(x=>x.h));
  if(prices.filter(x=>Math.abs(x.x+x.w-right)<h*1.5).length<prices.length*.8)return words;
  // Reject a stray edge mark following an aligned price, e.g. a page fold.
  for(let i=words.length-1;i>0;i--){
    const x=words[i],p=words[i-1];
    if(/^\d$/.test(x.text)&&x.confidence<80&&x.x>width*.95&&x.x>right+h*.4&&
      prices.includes(p)&&Math.abs(p.y-x.y)<h*.5&&Math.abs(p.x+p.w-right)<h){
      p.confidence=0;words.splice(i,1);
    }
  }
  const bins=new Map();
  for(const x of words){
    if(x.confidence<60||!/\p{L}{2}/u.test(x.text))continue;
    const pos=Math.round(x.x/h);
    bins.set(pos,(bins.get(pos)||0)+1);
  }
  const start=[...bins.keys()].filter(x=>bins.get(x)>=prices.length*.55).sort((x,y)=>x-y)[0];
  if(!start||start*h>right*.7)return words;
  const left=start*h-h*2;
  const other=words.filter(x=>x.x+x.w<left&&x.confidence>=65);
  if(other.some(x=>/^\d{2,}/.test(x.text))||other.length>prices.length*.45)return words;
  return words.filter(x=>(x.x+x.w>=left||x.confidence>=85&&/^\d+[.)]?$/.test(x.text))&&
    (x.x<right+h*1.5||x.confidence>=85));
}
// Recover missing spaces in italic text only when a whole word reappears
// elsewhere on the menu and a gap is visible at the case boundary.
function wordSpacing(node,words){
  const bank=new Set(words.map(w=>w.text));
  const ctx=node.getContext("2d");
  for(const w of words){
    const pair=w.text.match(/^([A-Z][a-z]{2,})([A-Z][a-z]{2,})$/);
    if(!pair||w.w*w.h>250000||!bank.has(pair[2])||w.w<2*w.h||w.h<15)continue;
    const {data}=ctx.getImageData(w.x,w.y-w.h/2,w.w,w.h);
    const centre=w.w*pair[1].length/w.text.length;
    const gaps=[];
    for(const slope of [0,.2]){
      let run=0,gap=0;
      for(let x=Math.round(centre-w.w*.1);x<=centre+w.w*.1;x++){
        let ink=false;
        for(let y=0;y<w.h;y++){
          if(data[(y*w.w+Math.round(x+(w.h/2-y)*slope))*4]<140){ink=true;break;}
        }
        run=ink?0:run+1;gap=Math.max(gap,run);
      }
      gaps.push(gap);
    }
    if(gaps[1]>w.h*.18&&gaps[1]>gaps[0]){w.text=pair[1]+" "+pair[2];w.confidence=0;}
  }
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
  if(!files.length||files.length>maxPages||files.filter(f=>!f.name.match(/\.pdf$/i)).length>maxImages||
    files.some(f=>!/\.(png|jpe?g|webp|pdf)$/i.test(f.name)||f.size>20*MB)||
    files.reduce((n,f)=>n+f.size,0)>50*MB)fileError("Choose up to 24 pages including at most 12 photos or scanned pages. Limit 20 MB per file and 50 MB total.");
  let engine,task,render,finished=false,current="",timeout,images=0;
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
  async function checkPrices(node,words){
    const prices=words.filter(w=>w.x>node.width/2&&/^\d{2,5}$/.test(w.text));
    if(prices.length<4||words.length>3000)return;
    const targets=words.filter(w=>w.x>node.width/2&&w.text.length<=5&&w.h>8&&w.w>5&&
      (/^[\da-z]+$/i.test(w.text)||w.confidence<60&&/^["']?\w*\d\w*$/i.test(w.text))&&
      prices.filter(p=>Math.abs(p.x+p.w-w.x-w.w)<w.h&&Math.abs(p.h-w.h)<w.h*.55).length>=4);
    if(!targets.length||targets.length>200||targets.every(w=>/^\d+$/.test(w.text)&&w.confidence>=90))return;
    progress(current+" · Checking price column…");
    const sheet=document.createElement("canvas");
    sheet.width=280;sheet.height=targets.length*68;
    const ctx=sheet.getContext("2d",{alpha:false});
    ctx.fillStyle="white";ctx.fillRect(0,0,sheet.width,sheet.height);
    for(const [i,target] of targets.entries()){
      let w=target;
      // Recover a smudged price from the original pixels at the row baseline.
      if(w.confidence<60&&/\D/.test(w.text)){
        const near=prices.filter(p=>Math.abs(p.x+p.w-w.x-w.w)<w.h&&p.h<w.h*.75)
          .sort((a,b)=>Math.abs(a.y-w.y)-Math.abs(b.y-w.y));
        const label=words.findLast(t=>t.x<w.x&&Math.abs(t.y-w.y)<w.h*.45&&/\p{L}/u.test(t.text));
        if(near.length>=2&&label){
          const box=near[0];
          w={...box,y:label.y,x:box.x-3,w:box.w+6,h:box.h+2};
        }
      }
      const scale=Math.min(38/w.h,195/w.w);
      ctx.drawImage(node,w.x-2,w.y-w.h/2-2,w.w+4,w.h+4,15,i*68+10,(w.w+4)*scale*1.25,(w.h+4)*scale);
    }
    await engine.setParameters({tessedit_char_whitelist:"0123456789"});
    const result=await engine.recognize(sheet,{},{tsv:true,text:true});
    await engine.setParameters({tessedit_char_whitelist:""});
    const cells=parseTsv(result.data.tsv||"");
    for(const cell of cells){
      const original=targets[Math.floor(cell.y/68)];
      if(cells.some(c=>c!==cell&&Math.floor(c.y/68)===Math.floor(cell.y/68)))continue;
      if(!original||original.text===cell.text||!/^\d{2,5}$/.test(cell.text))continue;
      if(cell.confidence>=85&&original.confidence<90&&cell.confidence>original.confidence)original.text=cell.text;
      original.confidence=0;
    }
    sheet.width=sheet.height=1;
  }
  // Display type is often read as just the first line of a centred heading.
  // Recheck a gap only if it could contain another line of comparable height.
  async function checkHeading(node,words){
    const title=words.find(w=>w.confidence>=65&&/^[A-Z]{3,}$/.test(w.text));
    if(!title||title.y>node.height*.25||title.h<node.width*.04||
      Math.abs(title.x+title.w/2-node.width/2)>node.width*.08)return;
    const bottom=Math.min(...words.filter(w=>w.y>title.y+title.h*.6&&/[a-z0-9]/i.test(w.text)).map(w=>w.y-w.h/2));
    const top=Math.ceil(title.y+title.h*.54),height=Math.floor(bottom-top);
    if(!Number.isFinite(height)||height<title.h||height>title.h*2.8)return;
    const crop=document.createElement("canvas");
    crop.width=Math.round(node.width*.6);crop.height=height;
    crop.getContext("2d").drawImage(node,-(node.width-crop.width)/2,-top);
    const result=await engine.recognize(crop,{},{tsv:true,text:true});
    const extra=parseTsv(result.data.tsv||"");
    if(extra.length===1&&extra[0].confidence>=70&&extra[0].h>=title.h*.7&&/^[A-Z]{3,}$/.test(extra[0].text)){
      title.text+=" "+extra[0].text;title.confidence=0;
    }
    crop.width=crop.height=1;
  }
  async function recognize(node,picture=false){
    if(++images>maxImages)fileError("Split photos and image-only PDFs into batches of 12 pages or fewer.");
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
    const enhance=picture&&lang!=="hin";
    if(enhance)isolatePrint(node);
    const raw=await readWords();
    const words=enhance&&raw.filter(w=>w.confidence>=65).length>=raw.length*.4?tableBounds(raw,node.width):raw;
    if(enhance){
      await checkPrices(node,words);
      await checkHeading(node,words);
      wordSpacing(node,words);
    }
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
      return await recognize(node,true);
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
    if(pages.length>=maxPages)fileError("Choose no more than 24 pages per scan.");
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
        if(doc.numPages+pages.length>maxPages)fileError("Split the PDF into batches of 24 pages or fewer.");
        if(force&&doc.numPages+images>maxImages)fileError("Image mode supports up to 12 pages per scan.");
        for(let i=1;i<=doc.numPages;i++){
          next();
          const page=await bounded(doc.getPage(i));
          pages.push({...await bounded(pdfPage(page,lib)),first:i===1});page.cleanup();
        }
        await task.destroy();task=null;
      }else pages.push({...await bounded(picture(file)),first:true});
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
