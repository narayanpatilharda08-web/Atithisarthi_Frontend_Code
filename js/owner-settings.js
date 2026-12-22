"use strict";
(()=>{
  const get=id=>document.getElementById(id),dialog=get("ownerDialog"),body=get("ownerBody"),
    tabs=get("ownerSections"),status=get("ownerStatus"),endpoint=STAFF_API_BASE+"/owner";
  const labels={profile:"Profile",hours:"Hours",hotel:"Hotel",restaurant:"Restaurant",website:"Website",billing:"GST & billing"};
  const sections={
    profile:[
      ["name","Display name","text",120],["phone","Contact number","tel"],["email","Business email","email"],
      ["whatsapp","WhatsApp number","tel"],["address","Street address","text",320],["city","City"],["state","State"],
      ["map","Google Maps link","url"],["instagram","Instagram","url"],["facebook","Facebook","url"],
      ["youtube","YouTube","url"],["description","Website description","textarea",1200],["logo","Logo","file"]
    ],
    hours:[["closed","Temporarily closed","checkbox"],["zone","Business time zone","zone"]],
    hotel:[["checkIn","Check-in","time"],["checkOut","Check-out","time"],["contact","Hotel contact","tel"],
      ["policies","Hotel policies","textarea",3000],["cancellation","Cancellation policy","textarea",2000],
      ["instructions","Guest instructions","textarea",2000]],
    restaurant:[["accepting","Accept guest orders","checkbox"],["delivery","Delivery available","checkbox"],
      ["open","Restaurant opens","time"],["close","Restaurant closes","time"],["contact","Restaurant contact","tel"],
      ["minimum","Minimum food subtotal (₹)","number"],["charge","Delivery charge (₹)","number"],
      ["areas","Delivery PIN codes, separated by commas","text",800],
      ...Object.entries({water:"Water",clean:"Clean table",help:"Call waiter",tissue:"Tissues",fork:"Cutlery",bill:"Request bill",
        delay:"Order timing",change:"Change request",cancel:"Cancellation request",payment:"Payment or refund help",complaint:"Complaint"})
        .map(([k,label])=>["service_"+k,label,"checkbox"])],
    website:[["brand","Wordmark","text",120],["headline","Headline","text",160],["tagline","Tagline","text",160],
      ["layout","Hero layout",["default","split","stacked"]],["font","Typography",["default","system"]],
      ["container","Width",["default","compact","wide"]],["buttons","Buttons",["default","solid","crisp"]],
      ...["primary","primaryLight","primaryDark","background","backgroundAlt","text","textMuted"].map(key=>
        [key,key[0].toUpperCase()+key.slice(1).replace(/[A-Z]/g,c=>" "+c.toLowerCase()),"color"]),
      ["banner","Website banner","file"]]
  };
  let model,section,busy=false,generation=0,dirty=false;
  function node(tag,copy,cls){
    const e=document.createElement(tag);if(copy!=null)e.textContent=copy;if(cls)e.className=cls;return e;
  }
  function button(copy,fn,cls){
    const b=node("button",copy,cls);b.type="button";b.onclick=fn;return b;
  }
  function note(copy,error=false){
    status.textContent=copy;status.classList.toggle("os-error",error);
    if(error)status.scrollIntoView({block:"nearest"});
  }
  const post=data=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const api=(path,options)=>staffFetchJson(endpoint+path,{signal:AbortSignal.timeout(30000),...options});
  function discard(){return !busy&&(!dirty||confirm("Discard unsaved changes?"));}
  function close(){if(discard())dialog.close();}
  get("ownerClose").onclick=close;
  dialog.oncancel=e=>{if(!discard())e.preventDefault();};
  dialog.onclose=()=>{generation++;model=null;dirty=false;busy=false;body.replaceChildren();tabs.replaceChildren();note("");};
  function start(title){
    setStaffProfileMenuExpanded(false);
    get("ownerHeading").textContent=title;
    body.replaceChildren();tabs.replaceChildren();note("");
    if(!dialog.open)dialog.showModal();
    return ++generation;
  }
  async function submit(form,action){
    if(busy)return;
    const current=generation;busy=true;
    const fieldset=form.querySelector("fieldset");fieldset.disabled=true;
    note("Saving…");
    try{await action(current);}catch(e){if(generation===current)note(e.name==="TimeoutError"?"Request timed out. Reopen to check the saved state.":e.message,true);}
    finally{if(current===generation){busy=false;fieldset.disabled=false;}}
  }
  function field(parent,key,label,type="text",value="",max=100){
    const wrap=node("label"),title=node("span",label);
    if(type==="zone")type=[...new Set([value,"Asia/Kolkata",...(Intl.supportedValuesOf?.("timeZone")||[])])];
    const input=node(Array.isArray(type)?"select":type==="textarea"?"textarea":"input");
    input.name=key;
    if(Array.isArray(type))for(const v of type)input.add(new Option(v,v));
    else if(type!=="textarea")input.type=type;
    if(type==="checkbox"){
      wrap.className="os-check";input.checked=!!value;wrap.append(input,title);
    }else{
      if(type==="number")Object.assign(input,{min:0,max:100000,step:0.01,required:true});
      if(type==="tel")Object.assign(input,{pattern:"\\+?[1-9][0-9]{6,14}",placeholder:"+91 followed by number",maxLength:16});
      if(type==="url")Object.assign(input,{placeholder:"https://",maxLength:1000});
      if(type==="email")input.maxLength=254;
      if(["text","textarea"].includes(type))input.maxLength=max;
      if(type==="textarea")wrap.className="os-wide";
      if(key==="name"){input.required=true;input.minLength=2;}
      if(type==="time")input.required=true;
      if(type!=="file")input.value=Array.isArray(value)?value.join(", "):value;
      if(type==="color"&&!value)input.value=({primary:"#bd8c52",primaryLight:"#e8cfad",primaryDark:"#704121",background:"#ffffff",backgroundAlt:"#f8f6f2",text:"#282523",textMuted:"#6c6259"})[key];
      wrap.append(title,input);
    }
    parent.append(wrap);return input;
  }
  function actions(parent,save,cancel){
    const row=node("div",null,"os-actions"),submit=node("button",save,"os-primary");
    submit.type="submit";row.append(button("Cancel",cancel),submit);parent.append(row);
  }
  function addPhoto(parent,key,label,url){
    const box=node("div",null,"os-wide os-image");
    const input=field(box,key,label,"file");input.accept="image/jpeg,image/png,image/webp";
    const image=node("img");image.alt=label+" preview";
    image.hidden=!url;if(url)image.src=url;
    const remove=button("Remove",()=>{input.value="";input.dataset.remove="true";dirty=true;image.hidden=remove.hidden=true;});
    remove.hidden=!url;
    input.onchange=()=>{
      const file=input.files[0];if(!file)return;
      if(file.size>5242880){note("Choose an image up to 5 MB.",true);input.value="";return;}
      delete input.dataset.remove;
      const src=URL.createObjectURL(file);
      image.onload=image.onerror=()=>URL.revokeObjectURL(src);
      image.src=src;image.hidden=remove.hidden=false;
    };
    box.append(image,remove,node("small","JPEG, PNG or WebP up to 5 MB"));parent.append(box);
  }
  function weekly(parent,week){
    const calendar=node("div",null,"os-wide");
    for(const [i,day] of ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].entries()){
      const row=node("div",null,"os-day");
      const toggle=field(row,"off"+i,day,"checkbox",!week[i].closed);
      toggle.setAttribute("aria-label",day+" open");
      const open=field(row,"open"+i,"Opens","time",week[i].open),end=field(row,"close"+i,"Closes","time",week[i].close);
      open.setAttribute("aria-label",day+" opens");end.setAttribute("aria-label",day+" closes");
      toggle.onchange=()=>{open.disabled=end.disabled=!toggle.checked;};toggle.onchange();
      calendar.append(row);
    }
    parent.append(calendar);
  }
  function jump(key){
    dialog.close();
    if(key==="gst"||key==="advance"){
      document.querySelector("button.staff-view-tab[data-staff-view=rooms]")?.click();
      showProfessionalRoomView(key==="gst"?"configuration":"booking");
      if(key==="gst")document.querySelector('[data-room-config-view="tax"]')?.click();
      else get("staffRoomAdvancePolicyPanel")?.scrollIntoView({block:"center"});
    }else get(key).click();
  }
  function billing(){
    const {billing,access}=model;
    const box=node("div",null,"os-billing");
    box.append(node("p","Existing invoices keep their saved details. Confirm changes to tax identity with your accountant."));
    if(access.rooms){
      box.append(node("h3","Room GST"),node("p",!billing.roomGST?.configured?"Setup required":billing.roomGST.enabled?"Enabled · "+billing.roomGST.mode:"Disabled"));
      if(access.billing)box.append(button("Room GST settings",()=>jump("gst")),button("Room invoice format",()=>jump("staffRoomBillFormatBtn")));
      if(access.advance)box.append(button("Booking advance policy",()=>jump("advance")));
    }
    if(access.food){
      box.append(node("h3","Food GST"),node("p",Number(billing.foodGST??5)+"%"));
      if(access.billing)box.append(button("Food bill format",()=>jump("staffFoodBillFormatBtn")));
    }
    if(!access.billing)box.append(node("p","The SaaS administrator has restricted billing changes."));
    body.append(box);
  }
  function render(key){
    dirty=false;section=key;body.replaceChildren();tabs.replaceChildren();note("");
    for(const [k,label] of Object.entries(labels)){
      if(!model.data[k]&&k!=="billing")continue;
      const tab=button(label,()=>{if(section!==k&&discard())render(k);});
      tab.setAttribute("aria-pressed",String(k===key));tabs.append(tab);
    }
    dialog.scrollTop=0;
    if(key==="billing")return billing();
    const saved=model.data[key],form=node("form"),fields=node("fieldset"),grid=node("div",null,"os-grid");
    const hints={
      profile:"These contact details can appear on the guest website. They do not change the legal owner or recovery contact.",
      hours:"Tick open days. Matching times mean 24 hours. A closing time before opening runs into the next day. Temporary closure pauses new guest orders, reservations and room requests.",
      hotel:"These details inform guests. Room availability and prices stay unchanged.",
      restaurant:"Guest orders follow the business schedule and these hours. Matching times mean all day. Leave delivery PIN codes blank to serve all areas."+
        (saved.channelEnabled?"":" Guest checkout is currently disabled by the platform."),
      website:"Edit the homepage here. Find logo, description, contacts and social links in Profile. Saving does not publish a private website."
    };
    fields.append(node("p",hints[key]),grid);
    const initial={};
    for(const [k,label,type,max] of sections[key]){
      if(type==="file"){addPhoto(grid,k,label,saved[k]);continue;}
      if(k==="service_water"||k==="service_delay"){
        const group=node("div");
        group.style.gridColumn="1 / -1";
        group.append(node("h3",k==="service_water"?"QR table service":"Website order help"),
          node("p",k==="service_water"?"These options appear after a table order. Staff handle requests in Support.":
            "Guests can ask staff for help. Requests never change orders or issue refunds automatically."));
        grid.append(group);
      }
      const input=field(grid,k,label,type,saved[k],max);
      initial[k]=input.value;
    }
    if(key==="hours")weekly(grid,saved.week);
    actions(fields,"Save changes",()=>{if(!busy)render(key);});
    form.append(fields);body.append(form);
    form.oninput=()=>{dirty=true;};
    form.onsubmit=async event=>{
      event.preventDefault();
      const changes={};let file;
      const control=k=>form.elements.namedItem(k);
      for(const [k,,type] of sections[key]){
        const input=control(k);
        if(type==="file"){
          if(input.files[0])file=input.files[0];
          else if(input.dataset.remove)changes[k]="";
          continue;
        }
        const value=type==="checkbox"?input.checked:type==="number"?input.valueAsNumber:
          k==="areas"?input.value.split(/[,\s]+/).filter(Boolean):input.value.trim();
        if(type==="color"&&input.value===initial[k])continue;
        if(JSON.stringify(saved[k])!==JSON.stringify(value))changes[k]=value;
      }
      if(key==="hours"){
        const week=saved.week.map((_,i)=>({open:control("open"+i).value,close:control("close"+i).value,closed:!control("off"+i).checked}));
        if(week.some((row,i)=>Object.keys(row).some(k=>row[k]!==saved.week[i][k])))changes.week=week;
      }
      if(!file&&!Object.keys(changes).length){note("No changes to save.");return;}
      if((Object.keys(changes).some(k=>k.startsWith("service_"))||changes.closed!==undefined||changes.accepting!==undefined||changes.delivery!==undefined||changes.whatsapp!==undefined)
        &&!confirm("Apply these changes to guest service or contact details?"))return;
      const entry={section:key,stamp:model.stamp,changes};
      let options=post(entry);options.method="PATCH";
      if(file){
        const data=new FormData();data.append("entry",JSON.stringify(entry));data.append("photo",file);
        options={method:"PATCH",body:data};
      }
      await submit(form,async current=>{
        const result=await api("/settings",options);if(current!==generation)return;
        model=result;render(key);note(labels[key]+" saved.");
      });
    };
  }
  get("ownerSettingsBtn").onclick=async()=>{
    const current=start("Business settings");note("Loading settings…");
    try{
      const data=await api("/settings");if(current!==generation)return;
      model=data;render(Object.keys(data.data)[0]||"billing");
      if(!Object.keys(data.data).length)note("Ask your SaaS administrator to allow business settings in Permissions.");
    }catch(e){if(current===generation)note(e.message,true);}
  };
  function signedOut(message){
    dialog.close();stopStaffRealtimeUpdates();clearStaffToken();get("staffPinInput").value="";
    showStaffLoginView(message);
  }
  function pinForm(recovery){
    const form=node("form"),fields=node("fieldset"),grid=node("div",null,"os-grid");
    fields.append(node("p",recovery?
      "Contact your SaaS administrator through your usual trusted channel. After verifying your identity they can give you a one-time code valid for 10 minutes.":
      "Changing your PIN signs you out on every device and cancels outstanding recovery codes."),grid);
    const current=field(grid,recovery?"code":"currentPin",recovery?"One-time recovery code":"Current PIN","password");
    current.autocomplete=recovery?"one-time-code":"current-password";
    current.required=true;current.maxLength=recovery?32:12;
    if(!recovery)current.inputMode="numeric";
    current.parentElement.classList.add("os-wide");
    const pin=field(grid,"newPin","New PIN","password"),again=field(grid,"repeatPin","Confirm PIN","password");
    for(const input of [pin,again])Object.assign(input,{autocomplete:"new-password",inputMode:"numeric",required:true,pattern:"[0-9]{6,12}",maxLength:12});
    fields.append(node("small","Use 6–12 digits with at least four different numbers. Avoid repeated and consecutive patterns."));
    actions(fields,recovery?"Reset PIN":"Change PIN",close);
    form.append(fields);body.append(form);
    form.onsubmit=e=>{
      e.preventDefault();
      if(pin.value!==again.value){note("The two new PINs must match.",true);return;}
      if(!confirm(recovery?"Use this code and reset the owner PIN?":"Change PIN and sign out everywhere?"))return;
      const data={[current.name]:current.value.trim(),newPin:pin.value};
      form.reset();
      submit(form,async id=>{
        await api(recovery?"/recover":"/pin",post(data));
        if(id===generation)signedOut("PIN updated. Sign in with your new PIN.");
      });
    };
  }
  async function devices(current,initial=false){
    const box=node("div",null,"os-billing");body.append(box);
    box.append(node("h3","Active sessions"),node("p","Loading sessions…"));
    try{
      const {sessions,sessionsOnly}=await api("/sessions");if(generation!==current)return;
      const active=sessions.filter(v=>v.active);
      box.lastChild.remove();
      if(initial&&!sessionsOnly){pinForm(false);body.append(box);}
      const stamp=value=>new Date(value).toLocaleString(undefined,{
        day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",second:"2-digit",timeZoneName:"short"
      });
      async function revoke(action,session){
        if(busy)return;
        const prompt=action==="all"?"Sign out on all devices, including this one?":
          "Sign out the session started "+stamp(session.started)+"? Other sessions will stay signed in.";
        if(!confirm(prompt))return;
        busy=true;note("Signing out…");
        try{
          await api("/sessions",post({action,id:session?.id}));if(generation!==current)return;
          if(action==="all")return signedOut("Signed out on all devices.");
          box.remove();note("Selected session signed out.");await devices(current);
        }catch(e){
          if(current!==generation)return;
          if(e.status===404){box.remove();await devices(current);}
          if(current===generation)note(e.message,true);
        }finally{if(generation===current)busy=false;}
      }
      for(const [index,session] of active.entries()){
        const row=node("div",null,"os-session"),copy=node("div");
        copy.id="ownerSession"+index;
        copy.append(node("strong",session.current?"This session":"Other session"),node("small","Signed in "+stamp(session.started)),
          node("small","Last active "+stamp(session.lastSeen||session.started)));
        const action=session.current?button("Sign out",()=>{if(!busy){dialog.close();get("staffLogoutBtn").click();}}):
          button(sessionsOnly?"Sign out":"Revoke",()=>revoke("revoke",session));
        action.setAttribute("aria-describedby",copy.id);
        row.append(copy,action);box.append(row);
      }
      if(sessionsOnly)return;
      box.append(button("Sign out all devices",()=>revoke("all")));
      const details=node("details");details.append(node("summary","Recent sign-ins"));
      for(const s of sessions.slice(0,15))details.append(node("p",stamp(s.started)+" · "+(s.active?"Active":"Ended")));
      box.append(details);
    }catch(e){
      if(current!==generation)return;
      box.replaceChildren(node("h3","Active sessions"),node("p",e.message),button("Retry",()=>{
        if(!busy){box.remove();devices(current,initial);}
      }));
    }
  }
  get("ownerSecurityBtn").onclick=()=>devices(start("Account security"),true);
  // The branded login replaces the fallback form during startup.
  function attachRecovery(){
    let forgot=get("forgotOwnerPin");
    if(!forgot){
      forgot=button("Forgot owner PIN",null);
      forgot.id="forgotOwnerPin";
      get("staffLoginStatus")?.before(forgot);
    }
    forgot.onclick=()=>{start("Recover owner PIN");pinForm(true);};
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",attachRecovery);
  else attachRecovery();
})();
