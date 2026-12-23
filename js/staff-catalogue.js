"use strict";
(() => {
  const get=id=>document.getElementById(id);
  const dialog=get("catalogueDialog"), tabs=get("catalogueTabs"), area=get("catalogueBody"),
    notice=get("catalogueStatus"), url=STAFF_API_BASE+"/catalogue";
  const names={categories:"Categories",items:"Menu items",combos:"Combo offers",gallery:"Gallery"};
  const singular={categories:"category",items:"menu item",combos:"combo",gallery:"photo"};
  let kind, data, channels, quotas, page=1, search="", seq=0, saving=false;
  const node=(tag,text,cls)=>{
    const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;
  };
  function button(text,fn,cls="") {
    const b=node("button",text,cls);b.type="button";b.onclick=fn;return b;
  }
  function note(text,bad=false) {
    notice.textContent=text;
    notice.classList.toggle("catalogue-error",bad);
  }
  function field(parent,title,key,value="",type="text",props={}) {
    const label=node("label");
    const input=node(Array.isArray(type)?"select":type==="textarea"?"textarea":"input");
    input.name=key;
    if (Array.isArray(type)) for(const [k,v] of type)input.add(new Option(v,k));
    if(input.tagName==="INPUT")input.type=type;
    if(type==="checkbox"){
      input.checked=!!value;label.className="catalogue-check";label.append(input,document.createTextNode(title));
    }else{
      if(type!=="file")input.value=value??"";
      label.append(node("span",title),input);
    }
    Object.assign(input,props);
    parent.append(label);return input;
  }
  function renderTabs() {
    tabs.replaceChildren();
    for(const [key,label] of Object.entries(names)){
      if(!quotas[key]?.allowed)continue;
      const b=button(label,()=>{if(!saving){kind=key;page=1;search="";reload();}});
      b.dataset.kind=key;b.setAttribute("aria-pressed",String(kind===key));tabs.append(b);
    }
  }
  async function start(){
    const turn=++seq;
    area.replaceChildren();tabs.replaceChildren();note("Checking owner permissions…");
    try {
      const result=await staffFetchJson(url);
      if(turn!==seq||!dialog.open)return;
      quotas=result.resources||{};channels=result.channels||{};
      kind=Object.keys(names).find(k=>quotas[k]?.allowed);page=1;search="";
      if(!kind){note("No catalogue permissions are enabled. Ask the founder to check Business permissions.");return;}
      await reload();
    } catch(e){if(turn===seq)note(e.message,true);}
  }
  async function reload(saved=""){
    const turn=++seq;
    area.replaceChildren();renderTabs();note("Loading "+names[kind].toLowerCase()+"…");
    try{
      const result=await staffFetchJson(url+"/"+kind+"?"+new URLSearchParams({page,search}));
      if(turn!==seq||!dialog.open)return;
      quotas=result.resources;data=result;
      if(!data.rows.length&&page>1){page=1;return reload(saved);}
      renderTabs();
      const r=quotas[kind],full=r.used>=r.effective;
      note((saved?saved+"  ":"")+r.used+" of "+r.effective+" used"+(full?" · Limit reached":""));
      const toolbar=node("form",null,"catalogue-search"), find=node("input");
      find.type="search";find.value=search;find.placeholder="Search "+names[kind].toLowerCase();
      find.setAttribute("aria-label",find.placeholder);
      toolbar.onsubmit=event=>{event.preventDefault();search=find.value.trim();page=1;reload();};
      find.onsearch=()=>{if(!find.value){search="";page=1;reload();}};
      const submit=node("button","Search");submit.type="submit";
      const add=button("Add "+singular[kind],()=>edit(),"catalogue-primary");
      add.id="catalogueAdd";add.disabled=full;
      toolbar.append(find,submit,add);area.append(toolbar);
      if(kind==="items"&&typeof MenuBulk!=="undefined"){
        const tools=node("div",null,"mb-tools");
        for(const [action,label] of Object.entries({scan:"Scan menu",import:"Import menu",photos:"Match photos",prices:"Update prices",history:"History & undo",export:"Export"})){
          tools.append(button(label,()=>{
            if(saving)return;
            const token=++seq;
            MenuBulk.open({action,node,button,field,area,dialog,note,url,
              valid:()=>dialog.open&&token===seq,
              lock:busy=>{saving=busy;get("catalogueClose").disabled=busy;tabs.inert=busy;},
              back:message=>{page=1;search="";reload(message);}
            });
          }));
        }
        area.append(tools);
      }
      if(!data.rows.length)area.append(node("p",search?"No matches. Clear search and try again.":"No "+names[kind].toLowerCase()+" yet.","catalogue-empty"));
      for(const row of data.rows){
        const card=node("article",null,"catalogue-row");
        if(row.image){
          const photo=node("img");photo.alt=row.alt||"";photo.loading="lazy";photo.referrerPolicy="no-referrer";
          photo.src=row.image;photo.onerror=()=>photo.remove();card.append(photo);
        }
        const title=node("div",null,"catalogue-name"),label=row.name||row.alt||"Image";
        title.append(node("strong",label));
        const extra=kind==="gallery"?row.layout:kind==="categories"?[row.staff&&"Staff",row.website&&"Website",row.qr&&"QR"].filter(Boolean).join(", "):
          "₹"+Number(row.price).toFixed(2)+" · "+(data.categories.find(c=>c.key===row.category)?.name||row.category);
        title.append(node("small",[row.active?"Active":"Inactive",extra,row.importCode].filter(Boolean).join(" · ")));
        card.append(title,button("Edit",()=>edit(row)),button("Remove",()=>{
          if(window.confirm("Remove "+label+" from this business? Existing bills stay unchanged."))save("DELETE",row,{stamp:row.stamp});
        }));
        area.append(card);
      }
      if(data.count>32){
        const pager=node("div",null,"catalogue-bar");
        const prev=button("Previous",()=>{page--;reload();}),next=button("Next",()=>{page++;reload();});
        prev.disabled=page===1;next.disabled=page*32>=data.count;
        pager.append(prev,node("span",page+" / "+Math.ceil(data.count/32)),next);area.append(pager);
      }
      dialog.scrollTop=0;
    }catch(e){if(turn===seq){note(e.message,true);area.append(button("Refresh access",start));}}
  }
  function edit(row){
    const old=row||{}, gallery=kind==="gallery", category=kind==="categories", combo=kind==="combos";
    const form=node("form"),grid=node("div",null,"catalogue-grid");
    form.id="catalogueForm";form.autocomplete="off";
    note((row?"Edit ":"New ")+singular[kind]);
    form.append(grid);
    if(!gallery) field(grid,"Name","name",old.name,"text",{required:true,minLength:2,maxLength:category?120:150});
    if(!category&&!gallery){
      const options=[["","Choose category"],...data.categories.map(c=>[c.key,c.name+(c.active?"":" (inactive)")])];
      field(grid,"Category","category",old.category,options,{required:true});
      if(options.length===1)grid.append(node("small","An existing category is required. Ask for category access or create one first."));
      field(grid,"Price (₹)","price",old.price,"number",{min:0,max:10000000,step:"0.01",required:true});
      field(grid,"Badge","badge",old.badge,"text",{maxLength:100,placeholder:"Optional"});
      field(grid,"Tag","tag",old.tag,"text",{maxLength:100,placeholder:"e.g. veg"});
    }
    field(grid,"Display order","position",old.position??0,"number",{required:true,min:0,max:1000000,step:"1"});
    if(gallery)field(grid,"Layout","layout",old.layout||"standard",["standard","wide","large","tall"].map(v=>[v,v[0].toUpperCase()+v.slice(1)]));
    if(!gallery)field(grid,"Description","description",old.description,"textarea",{maxLength:category?1000:2000});
    field(grid,gallery?"Photo description":"Image description","alt",old.alt,"text",{required:gallery,minLength:gallery?2:0,maxLength:300});
    field(grid,"Image link","image",old.image,"text",{maxLength:2000,placeholder:"https://…"});
    const file=field(grid,"Or upload a photo (up to 5 MB)","photo","","file",{accept:"image/png,image/jpeg,image/webp"});
    const flags=node("div",null,"catalogue-flags");
    field(flags,category||gallery?"Active":"Available","active",old.active??true,"checkbox");
    if(category){
      field(flags,"Staff menu","staff",old.staff??true,"checkbox");
      field(flags,"Website","website",old.website??false,"checkbox",{disabled:!channels.website});
      field(flags,"QR","qr",old.qr??false,"checkbox",{disabled:!channels.qr});
    }
    form.append(flags);
    if(combo){
      const parts=node("div",null,"catalogue-parts");
      form.append(node("h3","Included dishes"),node("p","Choose at least two different dishes. Each quantity is per combo."),parts);
      const addPart=(part={})=>{
        const line=node("div",null,"catalogue-part");
        field(line,"Dish","childKey",part.key,[["","Select dish"],...data.items.map(d=>[d.key,d.name+(d.active?"":" (unavailable)")])],{required:true});
        field(line,"Quantity","quantity",part.quantity??1,"number",{min:1,max:100,step:"1",required:true});
        line.append(button("Remove",()=>line.remove()));parts.append(line);
      };
      for(const part of old.children||[{},{}])addPart(part);
      form.append(button("Add dish",()=>addPart()),node("h3","Optional schedule"));
      const schedule=node("div",null,"catalogue-grid");
      for (const [key,label,type] of [["startDate","Start date","date"],["endDate","End date","date"],["startTime","Start time","time"],["endTime","End time","time"]])field(schedule,label,key,old[key],type);
      form.append(schedule);
    }
    const footer=node("div",null,"catalogue-bar"),submit=node("button","Save "+singular[kind],"catalogue-primary");
    submit.type="submit";footer.append(button("Cancel",()=>reload()),submit);form.append(footer);
    form.onsubmit=event=>{
      event.preventDefault();
      const v={},photo=file.files[0];
      for(const input of form.elements){
        if(!input.name || ["photo","childKey","quantity"].includes(input.name))continue;
        v[input.name]=input.type==="number"?Number(input.value):input.type==="checkbox"?input.checked:
          ["date","time"].includes(input.type)?input.value||null:input.value.trim();
      }
      if(row)v.stamp=row.stamp;
      if(combo){
        v.children=Array.from(form.querySelectorAll(".catalogue-part"),part=>({key:part.querySelector("select").value,quantity:Number(part.querySelector("input").value)}));
        if(v.children.length<2 || v.children.length!==new Set(v.children.map(c=>c.key)).size)return reject("Choose at least two different dishes without duplicates.");
      }
      if(gallery&&!photo&&!v.image)return reject("Select a photo or enter an image link.");
      if(photo&&photo.size>5242880)return reject("Choose a photo up to 5 MB.");
      if(photo)v.image="";
      save(row?"PATCH":"POST",row,v,photo);
    };
    area.replaceChildren(form);dialog.scrollTop=0;
    grid.querySelector("input")?.focus();
  }
  function reject(reason){note(reason,true);dialog.scrollTop=0;}
  async function save(method,row,v,file){
    if(saving)return;
    const turn=seq;
    saving=true;
    const controls=[...dialog.querySelectorAll("button:enabled")];
    controls.forEach(b=>b.disabled=true);
    note("Saving…");
    try{
      const options={method};
      if(file){
        const body=new FormData();body.append("entry",JSON.stringify(v));body.append("photo",file);options.body=body;
      }else{
        options.headers={"Content-Type":"application/json"};options.body=JSON.stringify(v);
      }
      await staffFetchJson(url+"/"+kind+(row?"/"+row.id:""),options);
      if(turn!==seq||!dialog.open)return;
      if(method==="POST"){page=1;search="";}
      await reload(method==="DELETE"?"Removed.":"Saved.");
    }catch(e){if(turn===seq)reject(e.message);}
    finally{saving=false;controls.forEach(b=>b.disabled=false);}
  }
  get("catalogueBtn").onclick=()=>{setStaffProfileMenuExpanded(false);dialog.showModal();start();};
  get("catalogueClose").onclick=()=>dialog.close();
  dialog.onclose=()=>{seq++;data=null;quotas=null;area.replaceChildren();tabs.replaceChildren();note("");};
  dialog.oncancel=e=>{if(saving)e.preventDefault();};
  new MutationObserver(()=>{if(get("catalogueBtn").hidden&&dialog.open)dialog.close();})
    .observe(get("catalogueBtn"),{attributes:true,attributeFilter:["hidden"]});
})();
