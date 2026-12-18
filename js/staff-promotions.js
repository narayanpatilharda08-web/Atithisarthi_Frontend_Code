"use strict";
(() => {
  const byId=id=>document.getElementById(id), dialog=byId("offersDialog");
  const form=byId("offerForm"), message=byId("offersNotice"), list=byId("offersList");
  const api=STAFF_API_BASE+"/promotions";
  const input=key=>form.elements.namedItem(key);
  let generation=0, current, busy=false;
  const stampLocal=s=>{
    if (!s) return "";
    const d=new Date(s);
    return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  };
  function button(label,action) {
    const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=action;return b;
  }
  function edit(offer) {
    current=offer;
    form.reset();
    if (offer) {
      for (const name of ["title","description","imageUrl","ctaText","ctaLink","displayMode","priority"]) input(name).value=offer[name]??"";
      for (const name of ["startAt","endAt"]) input(name).value=stampLocal(offer[name]);
      input("active").checked=offer.active;
    }
    message.textContent=offer?"Edit website offer":"New website offer";
    form.hidden=false;list.hidden=true;
    input("title").focus();
  }
  async function reload(note) {
    const seq=++generation;
    current=null;form.reset();form.hidden=true;list.hidden=true;list.replaceChildren();
    message.textContent="Checking website permission…";
    try {
      const {items}=await staffFetchJson(api);
      if (generation!==seq || !dialog.open) return;
      message.textContent=note || "Website popups only. No messages are sent to customers.";
      list.hidden=false;
      list.append(button("New offer",()=>edit(null)));
      for (const item of items) {
        const row=document.createElement("div"), name=document.createElement("strong");
        const status=!item.active?"Inactive":item.endAt && Date.parse(item.endAt)<Date.now()?"Ended":
          item.startAt && Date.parse(item.startAt)>Date.now()?"Scheduled":"Enabled";
        name.textContent=item.title+" · "+status;
        row.append(name,button("Edit",()=>edit(item)));
        if (!item.active) row.append(button("Delete",()=>{
          if (window.confirm("Delete this inactive website offer?")) save("DELETE",item,{stamp:item.stamp});
        }));
        list.append(row);
      }
    } catch (error) {
      if (generation===seq) message.textContent=error.message||"Website promotion permission is required.";
    }
  }
  async function save(method,item,data) {
    if (busy) return;
    busy=true; const seq=generation;
    message.textContent="Saving…";
    const controls=dialog.querySelectorAll("button");
    controls.forEach(b=>b.disabled=true);
    try {
      await staffFetchJson(api+(item?"/"+item.id:""),{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
      if (seq===generation && dialog.open) await reload(method==="DELETE"?"Offer deleted.":"Offer saved.");
    } catch (error) {
      if (seq===generation) message.textContent=error.message||"Unable to save. Reload and try again.";
    } finally {
      busy=false;controls.forEach(b=>b.disabled=false);
    }
  }
  form.onsubmit=event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(form));
    data.active=input("active").checked;data.priority=Number(data.priority);
    for (const name of ["startAt","endAt"]) data[name]=data[name]?new Date(data[name]).toISOString():null;
    if (current) data.stamp=current.stamp;
    save(current?"PATCH":"POST",current,data);
  };
  byId("offersBtn").onclick=()=>{
    setStaffProfileMenuExpanded(false);
    dialog.showModal();reload();
  };
  byId("offerCancel").onclick=()=>reload();
  byId("offersClose").onclick=()=>dialog.close();
  dialog.onclose=()=>{generation++;current=null;form.reset();list.replaceChildren();message.textContent="";};
  new MutationObserver(()=>{if (byId("offersBtn").hidden && dialog.open) dialog.close();})
    .observe(byId("offersBtn"),{attributes:true,attributeFilter:["hidden"]});
})();
