"use strict";
const ClientSheets=(()=>{
  const headers={
    rooms:["Room number","Title","Floor","Room type","Adults","Nightly rate INR"],
    stays:["Source reference","Room number","Arrival","Departure","Advance INR"]
  };
  const clean=v=>String(v??"").trim();
  function read(table,kind){
    const columns=headers[kind];
    if(!columns||columns.map(MenuFiles.norm).join("|")!==Array.from(table[0]||[],MenuFiles.norm).join("|"))
      throw Error("Download the template and keep its headings in the same order.");
    const rows=[],lines=[],details=[];
    table.slice(1).forEach((row,i)=>{
      if(!row.some(clean))return;
      const cells=columns.map((_,j)=>clean(row[j]));
      const [a,b,c,d,e,f]=cells,amount=MenuFiles.paise(kind==="rooms"?f:e);
      const fail=reason=>{throw Error("Row "+(i+2)+" · "+reason);};
      if(row.slice(columns.length).some(clean)||cells.some(x=>/^[=+@-]|[<>\u0000-\u001f]/.test(x)))fail("Check fields and remove extra columns.");
      if(!a||amount===null)fail("Check required fields. Enter the amount in rupees with up to two decimals.");
      if(kind==="rooms"){
        if(!/^[1-9]\d{0,2}$/.test(e)||Number(e)>100||!amount)fail("Enter 1–100 adults and a positive nightly rate.");
        rows.push({number:a,title:b,floor:c,type:d,adults:Number(e),rate:amount});
      }else{
        if(!b||![c,d].every(x=>/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x)||c>=d)
          fail("Use a room number and two valid YYYY-MM-DD text dates. Departure must follow arrival.");
        rows.push({reference:a,number:b,arrival:c,departure:d,advance:amount});
      }
      lines.push(i+2);details.push(cells);
    });
    const max=kind==="rooms"?100:200;
    if(!rows.length||rows.length>max)throw Error("Select 1–"+max+" records.");
    return {rows,details,lines};
  }
  function reminder(term){
    if(!term?.end||!["trialing","complimentary","paid_active"].includes(term.status))return "";
    const days=Math.ceil((Date.parse(term.end)-Date.parse(term.asOf))/86400000);
    if(!Number.isFinite(days)||days>7)return "";
    const date=x=>new Date(x).toLocaleString("en-IN",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"})+" IST";
    const label={trialing:"Trial",complimentary:"Complimentary access",paid_active:"Subscription"}[term.status];
    if(days<=0)return label+" ended on "+date(term.end)+". "+(Date.parse(term.grace)>Date.parse(term.asOf)?"Grace ends "+date(term.grace)+". ":"")+"Contact ServeHotels for renewal.";
    return label+" ends "+(days===1?"within 24 hours":days<=3?"within 3 days":"within 7 days")+" · "+date(term.end)+". Contact ServeHotels to renew.";
  }
  return {read,headers,reminder};
})();
if(typeof module!=="undefined")module.exports=ClientSheets;
if(typeof window!=="undefined"&&typeof document!=="undefined")window.ServeClientHandover=(()=>{
  const byId=id=>document.getElementById(id), banner=byId("ownerTermReminder");
  const controls=["roomSheetOpen","roomSheetConfig"].map(byId).filter(Boolean);
  let modal,timer,version=0;
  const node=(tag,value,cls)=>{const n=document.createElement(tag);if(value)n.textContent=value;if(cls)n.className=cls;return n;};
  const button=(text,handler,primary=false)=>{
    const n=node("button",text,primary?"staff-btn":"staff-btn secondary");
    n.type="button";n.addEventListener("click",handler);return n;
  };
  function reset(){
    version++;clearTimeout(timer);
    if(banner){banner.hidden=true;banner.textContent="";}
    if(modal?.open)modal.close();
    for(const entry of controls)entry.hidden=true;
  }
  function start(user){
    reset();
    if(!banner||!isStaffOwnerSession(user))return;
    const current=version;
    async function refresh(){
      if(current!==version||STAFF_STATE.staffUser!==user)return;
      try{
        const {term}=await staffFetchJson(STAFF_API_BASE+"/owner/term");
        if(current!==version||STAFF_STATE.staffUser!==user)return;
        banner.textContent=ClientSheets.reminder(term);banner.hidden=!banner.textContent;
      }catch(e){if([401,403].includes(e.status))return;}
      if(current===version)timer=setTimeout(refresh,900000);
    }
    timer=setTimeout(refresh,800);
  }
  function open(){
    if(!isStaffOwnerSession()||!canStaffAccessView("rooms")||modal?.open)return;
    const user=STAFF_STATE.staffUser;
    const box=modal=node("dialog",null,"room-sheet");
    const title=node("h3","Room setup · "+(user.hotelSlug||"Current property"));
    title.id="room-sheet-title";box.setAttribute("aria-labelledby",title.id);
    const select=node("select",null,"staff-select");
    select.setAttribute("aria-label","Spreadsheet action");
    select.add(new Option("Add rooms","rooms"));select.add(new Option("Review existing bookings","stays"));
    const copy=node("p"),file=node("input"),notice=node("p"),grid=node("div",null,"room-sheet-scroll"),bar=node("div",null,"room-sheet-bar");
    notice.setAttribute("role","status");file.type="file";file.accept=".xlsx,.csv";file.setAttribute("aria-label","Excel or CSV file");
    const close=button("Close",()=>box.close()),template=button("Excel template",()=>download("xlsx")),csv=button("CSV template",()=>download("csv"));
    const submit=button("Import rooms",()=>submitRows(),true);
    const download=fmt=>MenuFiles.download([],fmt,select.value==="rooms"?"Room-inventory":"Booking-handover",ClientSheets.headers[select.value]);
    let current=0,preview=null,busy=false;
    const active=seq=>seq===current&&box.open&&user===STAFF_STATE.staffUser&&isStaffOwnerSession();
    function clear(){
      current++;preview=null;grid.replaceChildren();notice.textContent="";submit.hidden=true;
    }
    function change(){
      clear();file.value="";
      copy.textContent=select.value==="rooms"?
        "Add up to 100 rooms. Use an existing floor name or code and room type, or leave them blank. Keep leading zeros as text. Rates are in ₹.":
        "Review only · Up to 200 stays. Use a booking reference, no guest details. Dates as YYYY-MM-DD text. Enter 0 if no advance. Verify against the original register before opening each booking. Never collect an advance twice.";
    }
    function draw(values,data){
      const table=node("table"),head=node("tr");
      const labels=["Row",...ClientSheets.headers[select.value],"Review"];
      for(const col of labels)head.append(node("th",col));
      table.append(head);
      values.details.forEach((cells,i)=>{
        const tr=node("tr"),issues=data.issues[i];
        if(issues.length)tr.className="has-error";
        [String(values.lines[i]),...cells,issues.join(" · ")||"Clear"].forEach((value,j)=>{
          const td=node("td",value||"—");td.dataset.label=labels[j];tr.append(td);
        });
        table.append(tr);
      });
      grid.replaceChildren(table);
    }
    async function check(){
      clear();const seq=current,kind=select.value,chosen=file.files[0];
      if(!chosen)return;
      try{
        notice.textContent="Checking rows…";
        const values=ClientSheets.read(await MenuFiles.sheet(chosen),kind);
        if(!active(seq))return;
        const result=await staffFetchJson(STAFF_API_BASE+"/owner/"+(kind==="rooms"?"room-import":"booking-review"),professionalRoomJsonOptions("POST",{rows:values.rows}));
        if(!active(seq))return;
        draw(values,result);
        const blocked=result.issues.filter(x=>x.length).length;
        notice.textContent=values.rows.length+(values.rows.length===1?" row":" rows")+" · "+blocked+" to review. ";
        if(kind==="stays"){
          notice.textContent+="Sheet advances ₹"+(result.advanceMinor/100).toFixed(2)+" including flagged rows. Match receipts separately. No bookings or payments saved.";
        }else if(result.preview&&!blocked){
          preview={rows:values.rows,preview:result.preview};submit.hidden=false;
          submit.textContent="Import "+values.rows.length+(values.rows.length===1?" room":" rooms");
        }else notice.textContent+="Correct the sheet and select it again.";
      }catch(e){if(active(seq))notice.textContent=e.message||"Could not preview this file.";}
      finally{if(active(seq))file.value="";}
    }
    async function submitRows(){
      if(!active(current)||!preview||busy||!confirm("Add "+preview.rows.length+(preview.rows.length===1?" room":" rooms")+" to "+(user.hotelSlug||"this property")+"? Existing rooms will be preserved."))return;
      const seq=current;
      busy=true;submit.disabled=file.disabled=select.disabled=close.disabled=true;
      notice.textContent="Saving rooms…";
      try{
        const result=await staffFetchJson(STAFF_API_BASE+"/owner/room-import",professionalRoomJsonOptions("POST",preview));
        if(!active(seq))return;
        notice.textContent=result.created+(result.created===1?" room":" rooms")+" added. Verify rates and availability in inventory.";
        grid.replaceChildren();
        const reload=[updateOwnerRoomCapacity(),loadProfessionalRoomConfiguration(),loadProfessionalRoomDaily(),loadStaffRooms()];
        if(PROFESSIONAL_ROOM_STATE.view==="inventory")reload.push(loadProfessionalRoomInventory());
        void Promise.allSettled(reload);
      }catch(e){if(active(seq))notice.textContent=(e.message||"Save not confirmed.")+" Check inventory before retrying.";}
      finally{busy=false;submit.disabled=file.disabled=select.disabled=close.disabled=false;submit.hidden=true;preview=null;}
    }
    select.onchange=change;file.onchange=check;
    box.oncancel=e=>{if(busy)e.preventDefault();};box.onclose=()=>{clear();box.remove();};
    bar.append(template,csv,file);
    const actions=node("div",null,"room-sheet-bar");actions.append(close,submit);
    box.append(title,select,copy,bar,notice,grid,actions);document.body.append(box);change();box.showModal();
  }
  controls.forEach(btn=>btn.addEventListener("click",open));
  return {start,reset};
})();
