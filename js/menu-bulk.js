"use strict";
const MenuBulk=(()=>{
  const {norm,paise,read,download,pictures}=MenuFiles;
  const money=v=>"₹"+(v/100).toFixed(2);
  const code=x=>norm(x.code);
  const bad=message=>{throw Error(message);};
  function preview(records,model,prices){
    const {resources,rows,categories}=model;
    const existing=new Map(rows.map(x=>[code(x),x]));
    const cat=new Map();
    for(const c of categories)if(!cat.has(norm(c.name))||c.active)cat.set(norm(c.name),c);
    const known=new Set(rows.map(x=>x.category+":"+norm(x.name)));
    const codes=new Set(),pairs=new Set(),created=new Map(),edits=[],errors=[];
    records.forEach(r=>{
      const key=code(r),k=norm(r.category),c=cat.get(k),current=existing.get(key);
      const pair=k+":"+norm(r.name);
      const check=(ok,message)=>{if(!ok)errors.push("Row "+r.line+" · "+message);};
      check(key&&!codes.has(key),"Missing or duplicate item code");
      check(r.price!==null,"Enter a price with up to two decimals");
      codes.add(key);
      if(prices){
        check(current,"Unknown item code "+r.code);
        if(current){
          check(!r.name||norm(r.name)===norm(current.name),"Name does not match item code");
          check(!r.category||c?.key===current.category,"Category does not match item code");
          if(r.price!==Math.round(current.price*100))edits.push({...current,after:r.price});
        }
        return;
      }
      check(!current,"Code already exists. Use Update prices for existing dishes");
      check(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(r.code),"Use a short code like M001");
      check(r.name.length>=2&&r.name.length<=150&&r.category.length>=2&&r.category.length<=120,"Check dish or category name");
      check(!pairs.has(pair)&&!known.has(c?.key+":"+norm(r.name)),"Duplicate name in this category");
      check(r.description.length<=2000&&r.tag.length<=100&&![r.description,r.tag,r.name,r.category].some(x=>/[<>\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(x)),"Check text or special characters");
      check(["yes","no","true","false","0","1"].includes(r.available),"Available must be Yes or No");
      const active=["yes","true","1"].includes(r.available);
      check(!active||!c||c.active,"Category is inactive");
      if(!c)created.set(k,r.category);
      pairs.add(pair);
      const {line,available,...dish}=r;
      edits.push({...dish,active});
    });
    const {items,categories:limits}=resources;
    if(!prices&&items.used+records.length>items.effective)errors.push("Only "+Math.max(0,items.effective-items.used)+" menu slots left.");
    if(created.size&&(!limits?.allowed||limits.used+created.size>limits.effective))errors.push("New categories need permission and enough free slots.");
    return {edits,errors,newCategories:[...created.values()]};
  }
  const slug=x=>norm(x).replace(/[^\p{L}\p{N}\p{M}]+/gu,"");
  function autoMatch(name,rows){
    const base=norm(name.replace(/\.[^.]+$/,""));
    const direct=rows.filter(x=>code(x)===base);
    const matches=direct.length?direct:rows.filter(x=>slug(base)&&slug(x.name)===slug(base));
    return matches.length===1?matches[0].id:"";
  }
  function newPrice(before,mode,amount){
    if(amount===null||mode.startsWith("percent")&&amount>1000000)return null;
    const delta=mode.startsWith("percent")?Math.round(before*amount/10000):amount;
    const next=mode==="set"?amount:before+(mode.endsWith("Down")?-delta:delta);
    return next<0||next>1000000000?null:next;
  }
  function open({action,node,button,field,area,dialog,note,url,back,lock,valid}){
    const endpoint=url+"/bulk";
    const panel=node("div",null,"mb"),head=node("div",null,"mb-head"),body=node("div",null,"mb-body");
    const titles={scan:"AI menu scanner",import:"Import menu",prices:"Update prices",photos:"Match photos",history:"Price history",export:"Export menu"};
    head.append(node("h3",titles[action]),button("Back to menu",()=>back()));
    panel.append(head,body);area.replaceChildren(panel);dialog.scrollTop=0;
    const live=()=>valid()&&panel.isConnected;
    const request=(suffix="",opts={})=>staffFetchJson(endpoint+suffix,{...opts,signal:AbortSignal.timeout(60000)});
    const submit=async payload=>{
      const data=JSON.stringify({request:crypto.randomUUID(),...payload});
      if(new Blob([data]).size>980000)bad("Batch is over 950 KB. Split into smaller files.");
      return request("",{method:"POST",headers:{"Content-Type":"application/json"},body:data});
    };
    let model;
    const cat=x=>model.categories.find(c=>x.category===c.key)?.name||x.category;
    const box=(cls="mb-row")=>node("div",null,cls);
    const help=s=>node("small",s);
    function table(columns,list){
      const wrap=box("mb-scroll"),t=node("table"),tr=node("tr"),thead=node("thead"),tbody=node("tbody");
      columns.forEach(k=>tr.append(node("th",k)));
      thead.append(tr);
      for(const row of list){
        const line=node("tr");
        for(const item of row){
          const td=node("td");
          if(item instanceof Node)td.append(item);else td.textContent=item??"";
          line.append(td);
        }
        tbody.append(line);
      }
      t.append(thead,tbody);wrap.append(t);return wrap;
    }
    function errors(out,list){
      const section=box("mb-errors");section.setAttribute("role","alert");
      section.append(node("strong",list.length+" checks need attention"));
      for(const msg of list)section.append(node("div",msg));
      out.replaceChildren(section);
    }
    let busy=false;
    async function run(label,fn){
      if(!live()||busy)return;
      busy=true;lock(true);panel.inert=true;note(label);
      try{await fn();}
      catch(e){if(live()){note(e.message||"Please try again.",true);dialog.scrollTop=0;}}
      finally{busy=false;panel.inert=false;lock(false);}
    }
    function confirmButton(label,question,fn){
      return button(label,()=>{if(window.confirm(question))run("Saving…",fn);},"catalogue-primary");
    }
    const changeTable=list=>table(["Dish","Current","New price"],list.map(r=>[r.name,money(r.before),money(r.after)]));
    function reviewPrices(out,edits){
      if(!edits.length)return errors(out,["No changed prices."]);
      if(edits.length>500||edits.some(x=>x.after===null))return errors(out,["Choose up to 500 changes. Prices must be ₹0 to ₹1,00,00,000."]);
      const changes=edits.map(({id,stamp,name,price,after})=>({id,stamp,name,before:Math.round(price*100),after}));
      const total=k=>money(changes.reduce((n,x)=>n+x[k],0));
      out.replaceChildren(node("strong",edits.length+" prices · "+total("before")+" → "+total("after")),changeTable(changes),
        confirmButton("Apply prices","Update "+edits.length+" menu prices? Existing invoices stay unchanged.",async()=>{
          await submit({operation:"prices",rows:changes.map(({name,...r})=>r)});
          if(live())back("Updated "+changes.length+" prices. Undo is available in Price history.");
        }));
    }
    function fileForm(prices=false){
      const row=box(),out=box("mb-review");
      if(!prices){
        row.append(button("Excel template",()=>download([],"xlsx","menu-template")),button("CSV template",()=>download([],"csv","menu-template")));
        body.append(row,help("One dish per row. Use a unique code such as M001, category, name and price in rupees. Type and description are optional. Available defaults to Yes. Add photos by code after import."));
      }else body.append(help("Edit Price in your exported file. Item Code identifies the dish. All other fields stay unchanged."));
      const f=field(body,"Excel or CSV · up to 500 rows","sheet","","file",{accept:".csv,.xlsx"});
      body.append(out);
      f.onchange=()=>{
        out.replaceChildren();
        const file=f.files[0];if(!file)return;
        run("Reading file…",async()=>{
          const records=await read(file,prices);
          if(!live())return;
          const result=preview(records,model,prices);
          if(result.errors.length){note("Correct the file and choose it again.",true);errors(out,result.errors);}
          else if(prices){note("Review prices before saving.");reviewPrices(out,result.edits);}
          else{
            const {edits,newCategories}=result;
            note(edits.length+" new dishes · "+newCategories.length+" new categories");
            if(newCategories.length)out.append(help("New categories are staff-only until you enable website or QR · "+newCategories.join(", ")));
            out.append(table(["Code","Category","Dish","Price","Type","Available"],edits.map(r=>[r.code,r.category,r.name,money(r.price),r.tag,r.active?"Yes":"No"])),
              confirmButton("Import "+edits.length+(edits.length===1?" dish":" dishes"),"Add "+edits.length+(edits.length===1?" new dish":" new dishes")+"? Existing categories keep their current channel settings.",async()=>{
                const result=await submit({operation:"import",newCategories,rows:edits});
                if(live())back("Imported "+result.count+" dishes. Use Match photos to add images.");
              }));
          }
        }).finally(()=>{f.value="";});
      };
    }
    function prices(){
      const top=box(),selectors=box("mb-grid"),controls=box("mb-grid"),tools=box(),selection=box("mb-select"),out=box("mb-review");
      body.append(top,selectors,tools,selection,controls,out);
      top.append(button("Use Excel / CSV",()=>{body.replaceChildren();fileForm(true);}),help("Filter, then select the dishes to change."));
      const category=field(selectors,"Category","category","",[["","All categories"],...model.categories.map(x=>[x.key,x.name])]);
      const search=field(selectors,"Search","find","","search",{placeholder:"Name or code"});
      const mode=field(controls,"Adjustment","mode","percentUp",[["percentUp","Increase by %"],["percentDown","Decrease by %"],["add","Add ₹"],["fixedDown","Subtract ₹"],["set","Set price ₹"]]);
      const amount=field(controls,"Value","amount","","number",{min:0,step:0.01,placeholder:"0.00"});
      const picked=new Set(),count=node("strong");
      const reset=()=>{out.replaceChildren();count.textContent=picked.size+" selected";};
      const matches=()=>model.rows.filter(x=>(!category.value||category.value===x.category)&&norm(x.code+" "+x.name).includes(norm(search.value)));
      const show=()=>{
        selection.replaceChildren();
        for(const x of matches()){
          const label=node("label",null,"mb-pick"),check=node("input");
          check.type="checkbox";check.checked=picked.has(x.id);check.value=x.id;
          check.onchange=()=>{if(check.checked)picked.add(x.id);else picked.delete(x.id);reset();};
          label.append(check,node("span",x.name+" · "+x.code),node("b",money(Math.round(x.price*100))));
          selection.append(label);
        }
        reset();
      };
      category.onchange=search.oninput=show;
      tools.append(button("Select filtered",()=>{for(const x of matches())picked.add(x.id);show();}),button("Clear",()=>{picked.clear();show();}),count);
      mode.onchange=amount.oninput=reset;
      body.insertBefore(button("Preview prices",()=>{
        const n=paise(amount.value);
        if(n===null||!picked.size)return errors(out,["Select dishes and enter a value with up to two decimal places."]);
        const edits=model.rows.filter(x=>picked.has(x.id)).map(x=>({...x,after:newPrice(Math.round(x.price*100),mode.value,n)}));
        reviewPrices(out,edits.filter(x=>x.after!==Math.round(x.price*100)));
        out.scrollIntoView({block:"nearest"});
      }),out);
      show();
    }
    function photos(){
      body.append(help("Choose JPEG, PNG or WebP files (5 MB each), or a ZIP. Match by item code or exact dish name, e.g. M001.jpg or Paneer-Tikka.webp. Review replacements before saving."));
      const picker=field(body,"Photos or ZIP","photos","","file",{accept:".png,.jpg,.jpeg,.webp,.zip",multiple:true});
      const out=box("mb-review");body.append(out);
      picker.onchange=()=>{
        const files=Array.from(picker.files);out.replaceChildren();if(!files.length)return;
        run("Matching photos…",async()=>{
          const pics=await pictures(files);
          if(!live())return;
          const entries=pics.map(p=>({...p,id:autoMatch(p.name,model.rows)}));
          const info=node("strong"),options=box(),rows=box(),buttons=box();
          out.append(info,options,rows,buttons);
          let page=0;
          const replace=field(options,"Allow replacing existing photos","replace",false,"checkbox");
          const save=button("Upload matched photos",async()=>{
            const selected=entries.filter(x=>x.id&&!x.done);
            if(!selected.length||save.disabled||!confirm("Upload "+selected.length+" photos? Unmatched files will be skipped."))return;
            await run("Preparing photos…",async()=>{
              let saved=0;
              for(let i=0;i<selected.length;i+=5){
                if(!live())return;
                const slice=selected.slice(i,i+5),form=new FormData();
                const targets=slice.map(x=>model.rows.find(r=>r.id===x.id));
                form.append("entry",JSON.stringify({operation:"photos",request:crypto.randomUUID(),rows:targets.map(({id,stamp})=>({id,stamp}))}));
                note("Uploading "+(i+1)+"–"+(i+slice.length)+" of "+selected.length+"…");
                try{
                  for(const x of slice)form.append("photo",await x.load(),x.name);
                  await request("",{method:"POST",body:form});
                }catch(e){
                  draw();bad(saved+" saved in this run. Check the next group before retrying. "+e.message);
                }
                for(const x of slice)x.done=true;
                saved+=slice.length;
              }
              if(live()){draw();note(entries.filter(e=>e.done).length+" photos saved.");dialog.scrollTop=0;}
            });
          },"catalogue-primary");
          function update(){
            const assigned=entries.filter(x=>x.id),active=assigned.filter(x=>!x.done),ids=new Set(assigned.map(x=>x.id));
            const duplicates=ids.size!==assigned.length;
            const replacing=active.filter(x=>model.rows.find(r=>r.id===x.id)?.image).length;
            info.textContent=active.length+" matched · "+(entries.length-assigned.length)+" skipped · "+replacing+" replacements · "+
              (assigned.length-active.length)+" saved"+(duplicates?" · Choose only one photo per dish":"");
            save.disabled=!active.length||duplicates||!!(replacing&&!replace.checked);
          }
          replace.onchange=update;
          function draw(){
            const previews=[];
            const fields=entries.slice(page*15,page*15+15).map(x=>{
              if(x.done)return [x.name,"Saved"];
              const select=node("select");select.setAttribute("aria-label","Match "+x.name);
              select.add(new Option("Skip / choose dish",""));
              for(const r of model.rows)select.add(new Option(r.name+" · "+r.code+(r.image?" · Replace":""),r.id));
              select.value=x.id;select.onchange=()=>{x.id=select.value;update();};
              const cell=box("mb-photo"),thumb=node("canvas");
              thumb.width=thumb.height=52;
              thumb.setAttribute("aria-hidden","true");
              cell.append(thumb,node("span",x.name));previews.push({thumb,x});
              return [cell,select];
            });
            rows.replaceChildren(table(["Photo","Menu item"],fields));
            // Render just the visible page. Release each decoded file immediately.
            (async()=>{
              for(const {thumb,x} of previews){
                if(!thumb.isConnected)return;
                try{
                  const bitmap=await createImageBitmap(await x.load(),{resizeWidth:104,resizeHeight:104,resizeQuality:"medium"});
                  thumb.getContext("2d").drawImage(bitmap,0,0,52,52);bitmap.close();
                }catch{thumb.hidden=true;}
              }
            })();
            buttons.replaceChildren();
            if(page)buttons.append(button("Previous",()=>{page--;draw();}));
            if((page+1)*15<entries.length)buttons.append(button("Next",()=>{page++;draw();}));
            buttons.append(save);update();
          }
          draw();note("Check the file and dish pairs.");
        }).finally(()=>{picker.value="";});
      };
    }
    async function history(page=1){
      const result=await request("?history="+page);
      if(!live())return;
      note("Undo restores every price in a batch if the dishes are still unchanged.");
      body.replaceChildren();
      const review=box("mb-review"),nav=box();
      const list=result.history.map(h=>{
        const canUndo=h.operation==="prices"&&!h.undone;
        const view=button("Review",()=>run("Loading details…",async()=>{
          const {batch}=await request("?detail="+h.id);
          if(!live())return;
          note("Review the original change below.");
          review.replaceChildren(node("strong",new Date(h.at).toLocaleString()),table(["Dish","Before","After"],batch.changes.map(r=>[r.name,money(r.before),money(r.after)])));
          if(canUndo)review.append(confirmButton("Undo price change","Restore the previous prices for "+h.count+" dishes?",async()=>{
            await submit({operation:"undo",original:h.id});
            if(live())back("Previous prices restored.");
          }));
          review.scrollIntoView({block:"nearest"});
        }));
        return [new Date(h.at).toLocaleString(),h.operation==="undo"?"Restored":h.undone?"Undone":"Changed",h.count,view];
      });
      if(page>1)nav.append(button("Previous",()=>run("Loading…",()=>history(page-1))));
      if(result.more)nav.append(button("Next",()=>run("Loading…",()=>history(page+1))));
      body.append(list.length?table(["Date","Batch","Dishes",""],list):help("No bulk price changes yet."),nav,review);
    }
    function exportMenu(){
      body.append(help("Export single dishes with their current codes. Edit Price and choose Update prices → Use Excel / CSV to apply changes."));
      const list=model.rows.map(x=>[x.code,cat(x),x.name,x.price,x.tag||"",x.description||"",x.active?"Yes":"No"]);
      const row=box();body.append(row);
      for(const [type,label] of [["xlsx","Excel"],["csv","CSV"]])row.append(button("Export "+label,()=>download(list,type,"menu")));
    }
    run("Loading menu…",async()=>{
      if(action==="history")return history();
      if(action==="scan"){
        const [menu,tools]=await Promise.all([request(),import("/js/menu-scanner.js?v=1")]);
        if(!live())return;
        model=menu;
        note("Scan up to 500 dishes. New categories need owner permission.");
        return tools.scanner({model,body,panel,live,dialog,note,node,field,button,box,help,errors,preview,confirmButton,submit,back});
      }
      model=await request();
      if(!live())return;
      note(model.rows.length+" dishes · "+model.categories.length+" categories");
      if(action!=="import"&&!model.rows.length){body.append(help("Add or import dishes first."));return;}
      ({import:fileForm,photos,prices,export:exportMenu})[action]();
    });
  }
  return {open,preview,autoMatch,newPrice};
})();
if(typeof module!=="undefined")module.exports=MenuBulk;
