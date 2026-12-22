"use strict";
window.GuestOrder=(()=>{
const $=id=>document.getElementById(id);
const paths={
water:'M5 3h14l-2 18H7L5 3ZM6 10c4-3 8 3 12 0M9 14l.4 3.8',
clean:'M3 12h13l5 5H8l-5-5ZM8 17v4m12-4v4M3 12v5l5 4M13 2l1.4 4.6L19 8l-4.6 1.4L13 14l-1.4-4.6L7 8l4.6-1.4L13 2ZM4 3v4M2 5h4m14-3v3m-1.5-1.5h3',
call:'M2 18h20M4 15a8 8 0 0 1 16 0v1H4v-1Zm8-8V4m-2 0h4M4 21h16M2 7l2 1M20 8l2-1',
tissue:'M3 11h18v10H3zM7 11c-1-3 1-5 4-6l3-2c0 4 4 4 3 8M9 11c0-1 1-3 3-4M7 16h10',
fork:'M4 3v6a3 3 0 0 0 6 0V3M7 3v6m0 3v9M19 3c-3 2-4 5-4 10h4m0-10v18',
bill:'M5 3l2 1.5L9.5 3l2.5 1.5L14.5 3 17 4.5 19 3v18l-2-1.5-2.5 1.5-2.5-1.5L9.5 21 7 19.5 5 21V3Zm4 5h6m-6 4h6m-6 4h3',
check:'M5 12l4.5 4.5L19 7',down:'M6 9l6 6 6-6',table:'M3 6h18v4H3zM6 10l-2 10m14-10 2 10M6 15h12',
bag:'M5 7h14l2 14H3L5 7Zm4 2V6a3 3 0 0 1 6 0v3',clock:'M12 21a9 9 0 1 0 0-18 9 9 0 1 0 0 18ZM12 7v5l3 2',card:'M3 5h18v14H3zM3 10h18m-14 5h3'};
function icon(key){return '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>'}

const menu={
  water:["Water","water"],clean:["Clean table","clean"],help:["Call waiter","call"],
  tissue:["Tissues","tissue"],fork:["Cutlery","fork"],bill:["Request bill","bill"],
  delay:["Order timing","clock"],change:["Ask for a change","fork"],cancel:["Ask to cancel","bag"],
  payment:["Payment or refund","card"],complaint:["Report a problem","call"]
};
const stages={new:0,received:0,pending:0,accepted:1,confirmed:1,preparing:2,delayed:2,ready:3,served:4,completed:4};
const text=(id,value)=>{const el=$(id);if(el&&el.textContent!==value)el.textContent=value};
const human=value=>String(value||"").replaceAll("_"," ").replace(/^./,c=>c.toUpperCase());
const money=value=>Number(value).toLocaleString("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:2});
const isOpen=entry=>["new","acknowledged"].includes(entry.status);
let state,chosen,busy=false,previous="",pendingId;
function progress(stage,table){
  const list=$("trackingTimeline"),n=stages[stage];
  list.hidden=!Number.isInteger(n);
  if(list.hidden)return;
  const names=["Received","Confirmed","Preparing","Ready",table?"Served":"Completed"];
  const key=String(n)+names[4];
  if(list.dataset.key===key)return;
  list.dataset.key=key;
  list.innerHTML=names.map((name,i)=>'<li class="'+(i<n?'done':i===n?'active':'')+'" '+(i===n?'aria-current="step"':'')+'><span class="circle" aria-hidden="true">'+(i<n?icon("check"):i===n?"":i+1)+'</span>'+name+'</li>').join("");
}
function paymentText(order){
  const label=human(order.paymentStatus);
  if(order.status==="payment_pending")return "Payment is being verified. Please do not pay again";
  if(order.status==="payment_failed")return "Payment was not confirmed. Check with the restaurant before retrying";
  if(label==="Paid")return "Payment received";
  if(label==="Unpaid" && order.status==="cancelled")return "No payment recorded";
  return label || "Check with the restaurant";
}
function refundText(service){
  const list=service.refunds||[];
  if(!list.length)return "No refund is recorded here. If you were charged, ask staff to check before paying again.";
  return list.map(r=>(r.mode==="TEST"?"Test refund · ":"Refund · ")+money(r.amountMinor/100)+" · "+human(r.status)).join(". ")+".";
}
function help(order,stage,description,table,service){
  const settled=["cancelled","completed","served","payment_failed"].includes(stage);
  const options=service.options||[];
  const questions=[
    [settled?"What is the final status?":stage==="ready"?"Where is my food?":"How long will it take?",
      description+(!settled&&stage!=="ready"&&options.includes("delay")?" Ask for an update under Order timing.":"")],
    ["Did my payment go through?",paymentText(order)+". Total for this "+(order.roundSequence?"round":"order")+" is "+money(order.totals?.total??order.totals?.normalTotal??0)+"."],
    ["How do I get my bill?",order.billNumber?"Bill "+order.billNumber+" is available in the order details.":
      options.includes("bill")?"Choose Request bill above. Your waiter will see your table number.":"Ask the restaurant for your receipt using the order number above."]
  ];
  if(!settled&&!["payment_pending"].includes(stage)){
    questions.splice(1,0,["Can I change or cancel my order?",order.editable?
      "Use Edit order while the kitchen has not accepted these items, for up to 10 minutes. Ask a waiter to cancel a whole round.":
      options.includes("change")||options.includes("cancel")?"Ask the team below. Only staff can confirm a change or cancellation.":"Contact the restaurant team. Changes depend on kitchen progress."]);
  }
  if(!table || service.refunds?.length)questions.push(["What is my refund status?",refundText(service)]);
  const faq=$("guestQuestions");
  const signature=JSON.stringify(questions);
  if(previous!==signature){
    const old=faq.querySelector("details[open] summary")?.textContent;
    previous=signature;faq.replaceChildren();
    for(const [q,a] of questions){
      const d=document.createElement("details"),s=document.createElement("summary"),p=document.createElement("p");
      s.textContent=q;s.insertAdjacentHTML("beforeend",icon("down"));p.textContent=a;d.open=old===q;
      d.append(s,p);faq.append(d);
    }
  }
  const phone=$("guestPhone");phone.hidden=!/^\+?\d{7,15}$/.test(service.phone||"");
  if(!phone.hidden)phone.href="tel:"+service.phone;
  else phone.removeAttribute("href");
  $("guestHelp").hidden=false;
}
function updateControls(){
  if(!state)return;
  const {service,table,order}=state;
  const requests=(service.requests||[]).filter(x=>Object.hasOwn(menu,x.service));
  const keys=(service.options||[]).filter(k=>Object.hasOwn(menu,k));
  const box=$("guestService"),area=$("guestActions");
  box.hidden=keys.length+requests.length===0;
  text("guestServiceTitle",table?"Table service":"Contact the team");
  text("guestDestination",table?"Table "+order.tableNumber:"Order #"+order.id);
  area.classList.toggle("web",!table);
  area.hidden=!keys.length;
  if(area.dataset.keys!==keys.join("|")){
    area.dataset.keys=keys.join("|");
    area.innerHTML=keys.map(k=>'<button type="button" class="action" data-service="'+k+'" aria-haspopup="dialog">'+icon(menu[k][1])+menu[k][0]+'</button>').join("");
  }
  for(const b of area.children)b.disabled=busy||requests.some(r=>r.service===b.dataset.service&&isOpen(r));
  const list=$("guestRequests");
  const html=requests.map(r=>{
    const status={new:"Requested",acknowledged:table?"Waiter on the way":"Staff acknowledged",resolved:"Resolved",closed:"Closed"}[r.status]||"Sent";
    return '<div class="request">'+icon(isOpen(r)?"clock":"check")+'<span>'+menu[r.service][0]+' · '+status+'</span></div>';
  }).join("");
  if(list.innerHTML!==html)list.innerHTML=html;
  if($("guestDialog").open&&!keys.includes(chosen))$("guestDialog").close();
}
$("guestActions").onclick=e=>{
  const b=e.target.closest("button");
  if(!b || b.disabled || busy || !state)return;
  chosen=b.dataset.service;
  text("guestAsk",menu[chosen][0]+"?");
  text("guestExplain",state.table?"Send this request to staff for Table "+state.order.tableNumber+"?":
    "Send a request to the restaurant for order #"+state.order.id+"? The team must confirm any changes, cancellations or refunds.");
  $("guestNote").value="";$("guestNote").required=chosen==="complaint"||chosen==="change";
  $("guestNoteLabel").querySelector("span").textContent=$("guestNote").required?"(required)":"(optional)";
  $("guestDialog").showModal();
};
$("guestNo").onclick=()=>$("guestDialog").close();
$("guestForm").onsubmit=async e=>{
  e.preventDefault();
  if(!state||busy)return;
  const note=$("guestNote").value.trim(),key=chosen;
  if((!note&&$("guestNote").required)||/[<>]/.test(note)){
    $("guestNote").setCustomValidity("Enter a short description without angle brackets.");$("guestNote").reportValidity();return;
  }
  $("guestDialog").close();
  const panel=$("guestResult");panel.hidden=false;panel.dataset.state="info";
  text("guestResult","Sending request…");busy=true;updateControls();
  const payload=JSON.stringify([key,note]);
  try{
    if(!pendingId||pendingId.payload!==payload)pendingId={payload,id:crypto.randomUUID()};
    const result=await state.send({service:key,note,requestId:pendingId.id});
    if(result?.success!==true||result.service!==key)throw Error("Could not verify the request. Refresh before trying again.");
    pendingId=null;
    if(!state)return;
    state.service.requests=[{service:key,status:result.status},...(state.service.requests||[]).filter(r=>r.service!==key)];
    panel.hidden=true;
    updateControls();
    state.resume?.();
  }catch(err){
    panel.dataset.state="error";text("guestResult",err.message||"Could not send the request. Please contact staff.");
  }finally{busy=false;updateControls()}
};
$("guestNote").oninput=()=>$("guestNote").setCustomValidity("");
$("guestDialog").onclose=()=>$("guestNote").setCustomValidity("");
function render({order,stage,table,qr=false,send,resume}){
  const service=order.service||{};
  if(busy&&state)service.requests=state.service.requests;
  state={order,table,service,send,resume};
  $("guestDetails").hidden=false;
  text("trackingHotelName",order.hotelName||order.hotelSlug||"Your restaurant");
  text("trackingOrderId",order.orderId||order.id?"Order #"+(order.orderId||order.id):"Table order");
  const created=new Date(order.createdAt);
  text("trackingCreatedAt",Number.isNaN(created.valueOf())?"":" · "+created.toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"}));
  const type=$("guestType");type.hidden=false;
  type.innerHTML=icon(table?"table":"bag");
  type.append(document.createTextNode(table&&order.tableNumber?"Table "+order.tableNumber:table?"Dine-in":"Website"));
  const labels={
    new:["Order received","We’re waiting for the restaurant to confirm your order."],
    confirmed:["Order confirmed","Your order is in the kitchen queue."],
    preparing:["In the kitchen",table?"We’ll bring your food to your table.":"The kitchen is preparing your food."],
    delayed:["Taking a little longer","The kitchen has reported a delay. Please ask the team for an update."],
    ready:[table?"Ready to serve":"Your food is ready",table?"A waiter will bring it to your table.":"Check with the restaurant for handoff details."],
    served:["Food served","Enjoy your meal."],completed:["Order completed","Thank you for your order."],
    cancelled:["Order cancelled","Contact the restaurant if you have questions about this order."],
    payment_pending:["Checking payment","Please don’t place another order while we check your payment."],
    payment_failed:["Payment not confirmed","Contact the restaurant before trying again."]
  };
  const key=({received:"new",pending:"new",accepted:"confirmed"})[stage]||stage;
  const [title,description]=labels[key]||["Order update","Check with the restaurant for more information."];
  text(qr?"qrStatusTitle":"trackingTitle",title);
  text(qr?"qrStatusBadge":"trackingStatusBadge",key==="new"?"Received":human(key));
  text("trackingStatusDescription",description);
  progress(stage,table);
  updateControls();help(order,stage,description,table,service);
  if(!table && $("guestHelp").nextElementSibling!==$("guestService"))$("guestHelp").after($("guestService"));
}
function unavailable(qr){
  state=null;
  $("guestDialog").close();
  for(const id of ["guestDetails","guestHelp","guestService","trackingTimeline","guestType","trackingTableActions","addMoreItemsLink"])if($(id))$(id).hidden=true;
  text("trackingHotelName","Your order");text("trackingOrderId","");text("trackingCreatedAt","");
  text(qr?"qrStatusTitle":"trackingTitle","Order unavailable");
  text(qr?"qrStatusBadge":"trackingStatusBadge","Unable to verify");
  text("trackingStatusDescription",qr?"Reopen your order on the device you used at the table.":"Check your private tracking link.");
  text("trackingUpdatedHint","Check your connection or try again.");
}
return {render,unavailable,money,human,paymentText,busy:()=>busy,active:()=>state?.service.requests?.some(isOpen)};
})();
