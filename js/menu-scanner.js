"use strict";
import {scan} from "./menu-reader.js?v=2";
import {extract,pageLines} from "./menu-parser.js?v=2";

export function scanner({model,body,panel,live,dialog,note,node,field,button,box,help,errors,preview,confirmButton,submit,back}){
  const {norm,paise}=MenuFiles;
  const controls=box("mb-grid"),out=box("scan-stage");
  const intro=box("scan-intro");
  intro.append(node("strong","Scan a printed menu"),help("Choose clear, upright photos or an unlocked PDF. Files are read on this device. Review each price before importing."));
  const lang=field(controls,"Language","language","eng",[["eng","English"],["hin","Hindi + English"]]);
  const layout=field(controls,"Menu layout","layout","auto",[["auto","Detect columns"],["one","Single column"],["two","Two equal columns"]]);
  const picker=field(intro,"Up to 24 pages · max 12 photos or scans","scanFile","","file",{multiple:true,accept:"image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"});
  const force=field(controls,"Read PDF as an image","force",false,"checkbox");
  const setup=box("scan-setup");
  const heading=intro.firstElementChild,description=intro.children[1];
  setup.append(heading,description,controls,intro);
  body.append(setup,out);
  const mapping=new Map(model.categories.map(x=>[norm(x.name),x.name]));
  const taken=new Set(model.rows.map(x=>norm(x.code)));
  let serial=0,controller;
  function newCode(){
    let code;
    do{code="M"+String(++serial).padStart(3,"0");}while(taken.has(norm(code)));
    return code;
  }
  const observer=new MutationObserver(()=>{
    if(!live()){controller?.abort();observer.disconnect();}
  });
  observer.observe(panel.parentNode,{childList:true});
  const filesChosen=()=>Array.from(picker.files||[]);
  const begin=async()=>{
    if(controller||!filesChosen().length)return;
    if(out.querySelector(".scan-review")&&!window.confirm("Replace the current draft with a new scan?")){picker.value="";return;}
    const job=new AbortController();controller=job;
    const status=node("strong","Starting…"),bar=node("progress"),stop=button("Cancel scan",()=>job.abort());
    status.setAttribute("role","status");bar.setAttribute("aria-label","Reading menu");
    const progress=text=>{if(live()&&!job.signal.aborted)status.textContent=text;};
    picker.disabled=true;controls.inert=true;
    note("Scanning locally. No items have been added.");out.replaceChildren(status,bar,stop);
    try{
      const pages=await scan(filesChosen(),{lang:lang.value,force:force.checked,signal:job.signal,progress});
      if(!live())return;
      const result=extract(pages,layout.value);
      const filenames=filesChosen().map(f=>f.name).join(", ");
      serial=0;draft(result,pages,filenames);
      if(result.rows.length){
        setup.hidden=true;
        out.scrollIntoView({block:"start"});
      }
    }catch(e){
      if(!live())return;
      out.replaceChildren();
      const cancelled=job.signal.aborted;
      note(cancelled?"Scan cancelled. No changes saved.":"Scan failed. Check the file or scan fewer pages.",!cancelled);
      if(!cancelled)out.append(help((e?.message||"Please try a clear photo.").slice(0,180)));
    }finally{
      controller=null;picker.disabled=false;controls.inert=false;picker.value="";
    }
  };
  picker.onchange=begin;
  function draft(result,pages,filenames){
    const list=result.rows.map(x=>({...x,code:newCode(),include:true,category:mapping.get(norm(x.category))||x.category}));
    const wrap=box("scan-review"),tools=box(),entries=box("scan-entries"),nav=box(),feedback=box("mb-review");
    const source=node("details"),stats=node("strong"),total=node("strong"),settings=box("mb-grid");
    const pagesLabel=pages.length+(pages.length===1?" page":" pages");
    source.append(node("summary","Source text · "+pagesLabel),help(filenames));
    pages.forEach((p,i)=>{
      const lines=pageLines(p.words,p.width,layout.value).flat().map(w=>w.text).join("\n");
      source.append(node("b","Page "+(i+1)+(p.ocr?" · OCR":" · PDF text")),node("p",lines));
    });
    let page=0;
    const per=15;
    const selected=()=>list.filter(x=>x.include);
    const available=field(settings,"Make imported dishes available","active",false,"checkbox");
    const labels=node("datalist");labels.id="scanCategoryOptions";
    function update(){
      feedback.replaceChildren();
      const use=selected(),marked=use.filter(r=>r.check||!r.category.trim()||paise(r.price)===null).length;
      const count=new Set(use.map(r=>norm(r.category)).filter(Boolean)).size;
      total.textContent=use.length+" selected · "+count+(count===1?" category":" categories");
      const missing=use.filter(r=>!r.category.trim()).length;
      stats.textContent=marked?marked+" flagged for review"+(missing?" · "+missing+" need a category":""):"Check all names and prices";
      review.disabled=!use.length;
    }
    function render(){
      const names=[...new Set([...mapping.values(),...list.map(r=>r.category)].filter(Boolean))];
      labels.replaceChildren(...names.map(x=>new Option(x,x)));
      const first=page*per,shown=list.slice(first,first+per);
      nav.replaceChildren(node("strong",list.length?(first+1)+"–"+(first+shown.length)+" of "+list.length:"No priced dishes found"));
      if(page)nav.append(button("Previous",()=>{page--;render();}));
      if(first+per<list.length)nav.append(button("Next",()=>{page++;render();}));
      entries.replaceChildren();
      for(const [offset,r] of shown.entries()){
        const item=box("scan-dish"),row=box("scan-fields"),line=box("scan-label");
        if(r.check)item.classList.add("scan-flag");
        const idx=first+offset+1;
        const keep=field(line,"#"+idx+" · "+r.code,"keep",r.include,"checkbox");
        const context=node("small",(r.check?"Check · ":"")+"Page "+r.page+" · "+r.source);
        if(r.check)context.className="scan-warn";
        line.append(context);
        const input=(key,title,props={})=>{
          const el=field(row,title,key,r[key],"text",props);
          el.setAttribute("aria-label",title+" "+idx);
          el.oninput=()=>{r[key]=el.value;update();};return el;
        };
        input("name","Dish",{maxLength:150});
        const c=input("category","Category",{maxLength:120});
        c.setAttribute("list",labels.id);
        input("price","Price ₹",{inputMode:"decimal"});
        input("tag","Type",{maxLength:100,placeholder:"Optional"});
        const toggle=()=>{r.include=keep.checked;row.hidden=!r.include;update();};
        keep.onchange=toggle;row.hidden=!r.include;
        const repeat=button("Apply category to group",()=>{
          if(!c.value.trim())return c.focus();
          for(const x of list)if(x.original===r.original)x.category=c.value.trim();
          render();
        });
        repeat.title="Update all dishes from the same detected category";
        line.append(repeat);
        item.append(line,row);entries.append(item);
      }
      update();
    }
    const review=button("Review import",()=>{
      const items=selected(),records=items.map(r=>({line:list.indexOf(r)+1,code:r.code,name:r.name.trim(),category:r.category.trim(),
        price:paise(r.price),tag:r.tag.trim(),description:"",available:available.checked?"yes":"no"}));
      const {edits,errors:issues,newCategories}=preview(records,model,false);
      if(issues.length)errors(feedback,issues);
      else{
        const channels=newCategories.length?" New staff-only categories · "+newCategories.join(", "):"";
        const publish=available.checked?"Available in existing category channels.":"Unavailable until enabled.";
        const label="Import "+edits.length+(edits.length===1?" dish":" dishes");
        feedback.replaceChildren(node("strong",label+" · "+newCategories.length+" new categories"),help(publish+channels),
          confirmButton(label,"Have you checked all names, categories and prices? "+publish+" Add these dishes to the menu?",async()=>{
            const result=await submit({operation:"import",newCategories,rows:edits});
            if(live())back("Imported "+result.count+" dishes. Use Match photos to add images.");
          }));
      }
      feedback.scrollIntoView({block:"nearest"});
    },"catalogue-primary");
    for(const r of list)r.original=norm(r.category);
    const add=button("Add missing dish",()=>{
      if(list.length>=500)return note("Limit 500 dishes. Split the menu into smaller scans.",true);
      list.push({code:newCode(),name:"",category:"",original:"manual"+list.length,price:"",tag:"",include:true,page:pages.length,source:"Manual entry"});
      page=Math.floor((list.length-1)/per);render();entries.lastChild.querySelector('[name="name"]').focus();
    });
    available.onchange=update;
    const all=button("Select all",()=>{list.forEach(x=>x.include=true);render();});
    const none=button("Clear selection",()=>{list.forEach(x=>x.include=false);render();});
    const again=button("Scan another file",()=>{
      setup.hidden=false;setup.scrollIntoView({block:"nearest"});lang.focus();
    });
    tools.append(add,all,none,again);
    const overview=box("scan-overview");
    overview.append(total,stats);
    for(const warning of result.warnings){
      const message=help(warning);message.classList.add("scan-warn");message.setAttribute("role","alert");wrap.append(message);
    }
    wrap.append(overview,source,help("Untick unwanted dishes. Edit a category and apply it to its group. Check the source for missing dishes."),tools,
      labels,nav,entries,settings,review,feedback);
    out.replaceChildren(wrap);render();
    note(list.length?"Draft only · "+pagesLabel+" read. Verify prices before importing.":"No prices recognised. Check source text, try a clearer photo or use image mode.",!list.length);
    if(!list.length)source.open=true;
  }
}
