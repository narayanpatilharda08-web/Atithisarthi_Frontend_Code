"use strict";

// Each statement owns its column definitions. Screen, print, CSV and workbook
// all consume the same ordered rows, with numeric amounts kept as numbers.
const StaffReports = (() => {
  const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits:2, maximumFractionDigits:2 });
  const count = new Intl.NumberFormat("en-IN", { maximumFractionDigits:2 });
  const days = new Intl.DateTimeFormat("en-GB",{ day:"2-digit",month:"short",year:"numeric",timeZone:"UTC" });
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const title = v => String(v||"").replace(/_/g," ").replace(/^[a-z]/,s=>s.toUpperCase());
  const date = v => v && !isNaN(+new Date(v)) ? days.format(new Date(v)) : "";
  const amt = v => Math.round(Number(v||0)*100)/100;
  const sum = (rows,k) => rows.reduce((a,r)=>a+Math.round(Number(r[k]||0)*100),0)/100;
  const col = (key,label,kind="text",total=false) => ({key,label,kind,total});
  const m = (key,label,total=true) => col(key,label,"money",total);
  const n = (key,label,total=true) => col(key,label,"count",total);
  const pct = (key,label) => col(key,label,"percent");
  const dt = (key,label) => col(key,label,"date");
  const numeric = c => ["money","count","percent"].includes(c.kind);
  const text = (v,c) => {
    if (v == null || v==="") return "—";
    if (c.kind==="date") return date(v) || "—";
    if (c.kind==="status") return title(v);
    if (!numeric(c)) return String(v);
    if (!Number.isFinite(Number(v))) return "—";
    if (c.kind==="percent") return money.format(v)+"%";
    return (c.kind==="money"?money:count).format(v);
  };
  const label = (key,name) => col(key,name,"status");
  const section = (name,columns,rows=[],note="") => ({name,columns,rows:rows||[],note});
  const day = dt("date","Date");
  const order = col("orderId","Order #");
  const bill = col("bill","Bill no.");
  const source = col("source","Source");
  const booking = col("bookingId","Booking #");
  const room = col("roomNumber","Room");
  const guest = col("guestName","Guest");
  const status = label("status","Status");
  const checkIn = dt("checkInDate","Arrival");
  const checkOut = dt("checkOutDate","Departure");
  const net = m("net","Net sales");
  const gross = m("gross","Gross");
  const tax = m("tax","Tax");
  const paid = m("paid","Paid");
  const due = m("due","Due");
  const refund = m("refund","Refund");
  const discount = m("discount","Discount");
  const itemCols = [col("itemName","Item"),n("orderCount","Orders",false),n("quantitySold","Quantity"),m("revenue","Item value")];
  const op = [booking,room,guest,col("phoneMasked","Phone"),checkIn,checkOut,status,label("paymentStatus","Payment")];
  const itemNote = "Line values exclude order-level adjustments. Partially refunded orders retain their original quantities.";
  const taxNote = "Recorded tax and discount amounts before refund adjustments. For internal review, not a tax return.";
  const method = (obj,department) => section(department+" collections by payment date",
    [col("label","Method"),n("orders","Entries"),m("revenue","Net collected")],obj.payments?.byMethod,
    "Includes split tenders and posted refunds. Entries count payment movements.");
  const ledger = (obj,name) => section(name+" cashbook",
    [day,m("receipts","Receipts"),m("refunds","Refunds"),
      ...(obj.payments?.daily?.some(d=>d.corrections)?[m("corrections","Corrections")]:[]),
      m("cash","Cash"),m("upi","UPI"),m("card","Card"),
      m("bank","Bank"),m("online","Online"),m("other","Other"),m("total","Net")],obj.payments?.daily,
    "Method totals deduct refunds and receipt corrections. Room food paid at checkout belongs to Food.");
  const groups = (name,rows,isRooms=false) => section(name,
    [label("label","Group"),n("orders",isRooms?"Bookings":"Orders"),n("cancellations","Cancelled"),m("revenue",isRooms?"Gross":"Net sales")],rows);
  const statuses = (name,rows,isRooms=false) => section(name,[label("label","Status"),n("orders",isRooms?"Bookings":"Orders"),m("revenue",isRooms?"Gross":"Net sales")],rows);
  const roomDaily = r => section("Daily occupancy and room revenue",
    [day,n("rooms","Capacity"),n("sold","Booked"),n("inHouse","Stay nights"),pct("occupancy","Booked %"),m("net","Net room"),m("adr","ADR",false),m("revpar","RevPAR",false)],r.dailyRooms,
    "Booked includes pending and confirmed stays. Stay nights use checked-in and checked-out bookings. Capacity uses the current sellable room count.");
  const sales = f => section("Daily food sales",[day,n("orders","Orders"),n("cancelled","Cancelled"),gross,discount,tax,refund,net,paid,due],f.dailySales,
    "Gross is the recorded order total before refunds. Tax and discounts are already reflected in gross.");
  function statement(name,entries) {
    return section(name,[col("metric","Particulars"),col("unit","Unit"),m("value","Value",false)],
      entries.map(([metric,value,unit="INR"])=>({metric,value,unit})));
  }
  function periods(p) {
    if (!p.from || !p.to || p.range==="all") return p.label || "All time";
    const first=date(p.from.slice(0,10)), last=date(Date.parse(p.to.slice(0,10))-86400000);
    return first===last ? first : first+" – "+last;
  }
  function book(report) {
    const type=report.reportType||"food", p=report.period||{}, lists=[];
    const f=type==="combined" ? report.food||{} : type==="food"?report:{};
    const r=type==="combined" ? report.rooms||{} : type==="rooms"?report:{};
    const s=report.summary||{}, a=f.summary||{}, b=r.summary||{};
    const orders=(f.register||[]).map(o=>o.paymentUnverified?{...o,payment:"Verify status"}:o);
    const stays=r.guestStays||[], credits=r.payments||{};
    const unknown=orders.filter(o=>o.paymentUnverified && o.due>0);
    const verification=unknown.length?[["Included in food due • verify payment status",sum(unknown,"due")]]:[];
    const returned=b.returnedAdvances?[["Excess payments returned • excluded from revenue deductions",b.returnedAdvances]]:[];
    const dueNote=unknown.length?"Verify status means no payment status was recorded. Check the original receipt before collecting.":"";
    const receipt=o=>sum(o.payments?.byMethod||[],"revenue");
    const timeZone=p.timeZone||"Asia/Kolkata";
    const local=new Intl.DateTimeFormat("sv-SE",{timeZone});
    const localDay=value=>value && Number.isFinite(+new Date(value)) ? local.format(new Date(value)) : "";
    const heading={food:"Restaurant",rooms:"Rooms",combined:"Consolidated"}[type];
    const notices=[];
    const add=(id,name,...sections)=>lists.push({id,name,sections});
    if (f.basis?.truncated || r.basis?.truncated) notices.push("Partial data • The source row limit was reached. Choose a shorter date range before using totals.");
    if (f.payments?.excludedTest) notices.push("TEST payments excluded from collections • INR "+money.format(f.payments.excludedTest)+" net. Order sales retain the original order history.");
    if (f.payments?.reviewCount || credits.reviewCount) notices.push("Some payment records require review. Check daily reconciliation before closing.");
    if (r.dailyRooms===null) notices.push("Select a period of up to ten years to see daily room figures.");
    const hasFood=type!=="rooms", hasRooms=type!=="food";
    if (type==="food") {
      add("summary","Restaurant trading statement",statement("Sales and settlement",[
        ["Orders received",a.totalOrders,"Orders"],["Cancelled",a.cancelledOrders,"Orders"],
        ["Gross order value",a.grossRevenue],["Less refunds",a.refunds],["Net sales",a.netRevenue??a.totalRevenue],
        ["Paid sales",a.paidRevenue],["Outstanding",a.unpaidAmount],...verification,["Room service included",a.roomServiceRevenue],
        ["Discounts included",a.discounts],["Tax included",a.taxes],["Average order",a.averageOrderValue],
        ["Highest net order",a.highestOrderValue],["Net collections by payment date",receipt(f)]
      ]),method(f,"Food"),groups("Order sources",f.orderSources));
      add("daily","Daily sales",sales(f));
      add("orders","Order and bill register",section("Orders by creation date",[day,order,bill,source,status,label("payment","Payment"),gross,refund,net,due],orders,
        "A blank bill number means no bill number was recorded. Cancelled orders contribute zero sales."));
      add("dues","Outstanding orders",section("Orders to review",[day,order,bill,source,col("table","Table"),status,label("payment","Payment"),due],orders.filter(o=>o.due>0),dueNote));
      add("tax","Tax and discount register",
        section("Recorded components",[col("label","Tax"),n("count","Entries",false),m("amount","Tax recorded")],f.taxSummary,"Uses the tax breakdown stored with each order."),
        section("Food tax and discounts",[day,order,bill,gross,discount,tax,refund,net],orders.filter(o=>o.status!=="cancelled"),taxNote));
      add("refunds","Refunds and cancellations",
        section("Refunds against selected orders",[day,order,bill,source,gross,refund,net],orders.filter(x=>x.refund>0)),
        section("Cancelled order value",[dt("createdAt","Ordered"),order,source,m("amount","Voided value"),col("reason","Order note")],f.cancellations?.map(row=>({...row,createdAt:localDay(row.createdAt)}))));
      add("items","Item sales register",section("Menu items",itemCols,f.itemRows||f.items?.topItems,itemNote));
      add("mix","Categories and combos",
        section("Food categories",[col("categoryName","Category"),...itemCols.slice(1)],f.categories,itemNote),
        section("Top combos",itemCols,f.combos?.topCombos),section("Low-selling combos",itemCols,f.combos?.lowCombos));
      add("ranking","Top and low-selling items",section("Top sellers",itemCols,f.items?.topItems,itemNote),
        section("Low sellers",itemCols,f.items?.lowItems,"Items with recorded sales only."));
      add("channels","Source, table and status",groups("Order sources",f.orderSources),
        section("Table performance",[col("label","Table"),n("orders","Orders"),m("revenue","Net sales"),m("averageValue","Per order",false)],f.tables),
        statuses("Order status",f.orderStatuses),statuses("Payment status",f.payments?.byStatus));
      add("staff","Staff sales",section("Sales by order taker",[col("staffName","Staff member"),label("role","Role"),n("ordersTaken","Orders"),
        n("tableOrders","Table orders"),n("cancelledOrders","Cancelled"),m("totalSales","Net sales"),m("averageOrderValue","Per order",false)],f.staffPerformance));
      add("customers","Customer activity",statement("Known customers",[
        ["Unique customers",f.customers?.totalKnownCustomers,"Guests"],["One order",f.customers?.newCustomers,"Guests"],
        ["Repeat customers",f.customers?.repeatCustomers,"Guests"]]),
        section("Top customers",[col("customerName","Customer"),col("phoneMasked","Phone"),n("totalOrders","Orders"),
          m("totalSpend","Net sales"),dt("lastOrderAt","Last order")],f.customers?.topCustomers?.map(row=>({...row,lastOrderAt:localDay(row.lastOrderAt)}))));
      add("service","Room service sales",section("Room service in food sales",[day,order,bill,status,net,paid,due],orders.filter(x=>x.source==="Room Service")));
      if (f.recommendations?.length) add("notes","Management notes",section("Observations",[col("note","Notes")],f.recommendations.map(note=>({note}))));
    } else if (type==="rooms") {
      add("summary","Room trading statement",statement("Room revenue and occupancy",[
        ["Bookings",b.totalBookings,"Bookings"],["Available room nights",b.availableRoomNights,"Nights"],
        ["Booked room nights",b.roomNightsSold,"Nights"],["Booked occupancy",b.occupancyRate,"%"],
        ["Average daily rate",b.adr],["Revenue per available room",b.revpar],["Average booking",b.averageBookingValue],
        ["Gross stay revenue",b.grossRoomRevenue],["Less refunds",b.refunds],["Net room revenue",b.netRoomRevenue],...returned,
        ["Paid against stays",b.paidAmount],["Outstanding",b.unpaidAmount],["Advances included",b.advances],
        ["Discounts included",b.discounts],["Tax included",b.taxes],["Net collections by payment date",receipt(r)]
      ]),method(r,"Rooms & services"),statuses("Booking status",r.bookingStatuses,true));
      add("occupancy","Occupancy, ADR and RevPAR",roomDaily(r));
      add("arrivals","Arrival list",section("Scheduled arrivals",op,r.arrivals));
      add("departures","Departure list",section("Scheduled departures",op,r.departures));
      add("stays","Guest stay register",section("Stays overlapping the period",op,stays));
      add("inhouse","In-house guests",section("Checked in at report time",[...op,m("balance","Booking due")],stays.filter(x=>x.status==="checked_in"),
        "Current checked-in status for the selected stays. Balance covers the complete booking."));
      add("ledger","Room revenue register",section("Stay allocation",[booking,room,n("periodNights","Nights"),gross,refund,m("net","Net room"),paid,due],stays.filter(x=>x.periodNights)));
      add("balances","Advances and outstanding",
        section("Advance allocation",[booking,room,guest,checkIn,m("advance","Advance"),due],stays.filter(x=>x.advance>0)),
        section("Outstanding for selected nights",[booking,room,guest,checkOut,m("net","Net room"),paid,due],stays.filter(x=>x.due>0)));
      add("tax","Room tax and discounts",section("Allocated tax and discounts",[booking,room,checkIn,gross,tax,discount,refund,m("net","Net room")],stays.filter(x=>x.periodNights),taxNote));
      add("exceptions","Cancellations, no-shows and refunds",
        section("Cancellations and no-shows",[booking,room,guest,checkIn,checkOut,status,m("bookingTotal","Booking value")],stays.filter(x=>["cancelled","no_show"].includes(x.status))),
        section("Refunds allocated to stays",[booking,room,guest,gross,refund,m("net","Net room")],stays.filter(x=>x.refund>0)),
        ...(returned.length?[section("Excess payments returned",[booking,room,checkIn,m("returnedAdvance","Returned")],
          stays.filter(x=>x.returnedAdvance>0),"These returns offset receipts above the booking value. The cashbook shows the refund by payment date.")]:[]));
      add("rooms","Room and room type performance",
        section("Room performance",[room,col("roomType","Type"),n("bookings","Bookings"),n("nightsSold","Nights"),pct("occupancyRate","Booked %"),m("revenue","Gross"),m("averageRate","Rate",false)],r.roomPerformance),
        section("By room type",[col("roomType","Type"),n("totalRooms","Rooms"),n("bookings","Bookings"),n("nightsSold","Nights"),pct("occupancyRate","Booked %"),m("revenue","Gross"),m("adr","Gross ADR",false)],r.roomTypePerformance));
      add("sources","Booking sources",groups("Channels",r.bookingSourceGroups,true),groups("Booking sources",r.bookingSources,true));
      add("maintenance","Room availability and maintenance",statement("Current inventory",[
        ["Active rooms",b.totalRooms,"Rooms"],["Sellable rooms",b.availableRooms,"Rooms"],["Unavailable",b.maintenanceRooms,"Rooms"]]),
        section("Maintenance now",[room,status],r.maintenance));
    } else {
      const services=r.payments?.services||{gross:0,tax:0,received:0,daily:[]};
      add("summary","Consolidated trading statement",statement("Hotel and restaurant",[
        ["Food sales",s.foodRevenue],["Room service included in food",s.roomServiceRevenue],
        ["Room revenue",s.roomRevenue],["Laundry, minibar & events",services.gross],["Combined net revenue",s.combinedRevenue],
        ["Food orders",s.foodOrders,"Orders"],["Room bookings",s.roomBookings,"Bookings"],
        ["Outstanding food",s.pendingFoodAmount],...verification,["Outstanding rooms",s.pendingRoomAmount],...returned,
        ["Net collections by payment date",receipt(f)+receipt(r)]
      ]),method(f,"Food"),method(r,"Rooms & services"));
      const mix = [
        {dept:"Food",gross:a.grossRevenue,discount:a.discounts,tax:a.taxes,refund:a.refunds,net:a.netRevenue,due:a.unpaidAmount,received:receipt(f)},
        {dept:"Rooms",gross:b.grossRoomRevenue,discount:b.discounts,tax:b.taxes,refund:b.refunds,net:b.netRoomRevenue,due:b.unpaidAmount,received:amt(receipt(r)-services.received)},
        {dept:"Hotel services",gross:services.gross,discount:0,tax:services.tax,refund:0,net:services.gross,received:services.received}
      ];
      add("departments","Department comparison",section("Revenue, tax and balances",[col("dept","Department"),gross,discount,tax,refund,m("net","Net"),due,m("received","Collected")],mix,taxNote));
      const combined = new Map();
      for (const [k,rows] of [["food",f.dailySales],["room",r.dailyRooms],["cashFood",f.payments?.daily],["cashRoom",r.payments?.daily]]) {
        for (const row of rows||[]) {
          const line=combined.get(row.date)||{date:row.date,food:0,room:0,cashFood:0,cashRoom:0};
          // Receipt rows use the posted tender total, even if sales fields
          // are present on the same day. Never turn unpaid sales into cash.
          line[k]=k==="cashFood" || k==="cashRoom" ? row.total : row.net??row.revenue;
          line.net=amt(line.food+line.room);
          line.received=amt(line.cashFood+line.cashRoom);
          combined.set(row.date,line);
        }
      }
      for(const item of services.daily||[]){
        const line=combined.get(item.date)||{date:item.date,food:0,room:0,cashFood:0,cashRoom:0,received:0};
        line.extras=item.gross;line.net=amt(line.food+line.room+item.gross);combined.set(item.date,line);
      }
      if (r.dailyRooms!==null) add("daily","Daily revenue and receipts",section("Day book",[day,m("food","Food"),m("room","Rooms"),m("extras","Services"),m("net","Revenue"),m("cashFood","Food receipts"),m("cashRoom","Hotel receipts"),m("received","Net receipts")],
        [...combined.values()].sort((x,y)=>x.date.localeCompare(y.date))));
      add("sources","Business sources",groups("Order sources",f.orderSources),groups("Booking channels",r.bookingSourceGroups,true),groups("Booking sources",r.bookingSources,true));
      add("dues","Outstanding by department",section("Food due",[day,order,bill,source,label("payment","Payment"),due],orders.filter(o=>o.due>0),dueNote),
        section("Room due",[booking,room,checkOut,due],stays.filter(x=>x.due>0)));
    }
    if(hasRooms&&r.payments?.services?.daily?.length)add("hotelServices","Service sales & tax",
      section("Laundry, minibar & events",[day,m("gross","Incl. tax"),m("tax","Tax"),m("net","Excl. tax"),m("received","Collected")],r.payments.services.daily,
        "Sales follow posting, delivery or event completion. Deposits count as receipts on collection. Credit notes reduce sales on their issue date."));
    add("collections","Collections and cashbook",...(hasFood?[method(f,"Food"),ledger(f,"Food")]:[]),...(hasRooms?[method(r,"Rooms & services"),ledger(r,"Rooms & services")]:[]));
    const property = report.hotelName && report.hotelName!==report.hotelSlug ? report.hotelName :
      String(report.hotelSlug||report.hotelName||"Property").replace(/-/g," ").replace(/\b\w/g,s=>s.toUpperCase());
    const stamp = p.generatedAt && !isNaN(+new Date(p.generatedAt)) ?
      new Date(p.generatedAt).toLocaleString("en-GB",{timeZone,day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}) : "";
    return {type,heading,property,range:periods(p),stamp,timeZone,notices,lists,
      basis:[hasFood?"Food sales use the order date. Collections use the payment date.":"",
        hasRooms?"Stay amounts use overlapping nights. Booked occupancy includes pending stays and uses current capacity.":"",
        type==="combined"?"Room service is included once in food sales.":""].filter(Boolean).join(" ")};
  }

  function operations(data,dates) {
    const s=data.summary||{}, p=data.period||dates;
    const property=String(data.hotelSlug||"Property").replace(/-/g," ").replace(/\b\w/g,c=>c.toUpperCase());
    const timeZone=data.timeZone||"Asia/Kolkata";
    const local=new Intl.DateTimeFormat("sv-SE",{timeZone});
    const localDay=value=>value && Number.isFinite(+new Date(value)) ? local.format(new Date(value)) : "";
    const model={property,heading:"Front desk",timeZone,range:date(p.from)+" – "+date(p.to),
      stamp:new Date().toLocaleString("en-GB",{timeZone,dateStyle:"medium",timeStyle:"short"}),
      notices:data.dataWindow?.truncated?["Source limit reached. Choose a shorter period."]:[],
      basis:"Completed stays use the check-in date and full stay value before tax. Payments, room moves and maintenance use their own activity dates."};
    const selected={name:"Front desk activity",sections:[
      statement("Stay activity",[
        ["Bookings",s.bookings,"Bookings"],["Completed stays",s.completedStays,"Stays"],["Cancelled",s.cancelled,"Bookings"],
        ["No-shows",s.noShows,"Bookings"],["Occupied nights",s.occupiedRoomNights,"Nights"],
        ["Room moves",s.roomShifts,"Moves"],["Maintenance events",s.maintenanceEvents,"Events"]
      ]),
      statement("Completed stays and payments",[
        ["Room charges",s.roomSubtotal],["Discounts",s.discounts],["Net room revenue before tax",s.netRoomRevenue],
        ["Room GST",s.roomTax],...Object.entries(s.gstComponents||{}).map(([k,v])=>["Included "+k.toUpperCase(),v]),
        ["Average daily rate before tax",s.adr],["Payments",s.payments],["Refunds",s.refunds],["Net payments",s.netPayments]
      ]),
      section("Room moves",[dt("effective_at","Date"),col("booking_id","Booking #"),label("shift_kind","Move"),m("rate_difference","Rate change")],data.shifts?.map(x=>({...x,effective_at:localDay(x.effective_at)}))),
      section("Maintenance",[col("room_id","Room ID"),dt("start_at","Started"),dt("end_at","Ended"),status,m("cost","Cost")],data.maintenance?.map(x=>({...x,start_at:localDay(x.start_at),end_at:localDay(x.end_at)})))
    ]};
    return {model,selected};
  }

  function rowsFor(sec) {
    const rows=sec.rows.map(r=>sec.columns.map(c=>r[c.key]));
    if (!rows.length || !sec.columns.some(c=>c.total)) return {rows};
    const totals=sec.columns.map((c,i)=>!i?"Total":c.total?sum(sec.rows,c.key):"");
    return {rows,totals};
  }
  const pageSize=50;
  function table(sec, page, printing) {
    const {rows,totals}=rowsFor(sec), columns=sec.columns;
    const first=page*pageSize, displayed=printing ? rows : rows.slice(first,first+pageSize);
    const cell=(v,i,footer=false,unit="")=>{
      const c=columns[i];
      const val=footer && (!i || v==="")?v:text(v,unit && unit!=="INR" && unit!=="%" && i===2 ? {...c,kind:"count"} : c);
      return '<td data-label="'+esc(c.label)+'" data-unit="'+esc(unit||"")+'" class="'+(numeric(c)?"figure":"")+'">'+esc(val)+'</td>';
    };
    const header=columns.map(c=>'<th scope="col" class="'+(numeric(c)?"figure":"")+'">'+esc(c.label)+'</th>').join("");
    const html=displayed.map(row=>'<tr>'+row.map((v,i)=>cell(v,i,false,columns[0].key==="metric"?row[1]:"")).join("")+'</tr>').join("");
    const foot=totals?'<tfoot class="folio-total"><tr>'+totals.map((v,i)=>cell(v,i,true)).join("")+'</tr></tfoot>':"";
    const meta = rows.length > pageSize && !printing ? '<small>'+ (first+1)+'–'+(first+displayed.length)+' of '+rows.length+'</small>' : "";
    return '<section class="folio-part"><h4>'+esc(sec.name)+meta+'</h4>'+
      (sec.note?'<p class="folio-note">'+esc(sec.note)+'</p>':"")+
      (rows.length?'<div class="folio-scroll" tabindex="0" aria-label="'+esc(sec.name)+'"><table class="'+(columns[0].key==="metric"?"folio-pairs":columns.length>4?"folio-wide":"folio-mini")+'"><thead><tr>'+header+
        '</tr></thead><tbody>'+html+'</tbody>'+foot+'</table></div>':'<p class="folio-empty">No entries for this period.</p>')+'</section>';
  }
  function render(model,selected,page=0,printing=false) {
    const {heading,property,range,stamp,timeZone,notices}=model;
    const masthead='<header class="folio-head"><div><p class="folio-brand">'+esc(property)+'</p><h2>'+esc(selected.name)+'</h2></div>'+
      '<div class="folio-date"><p>'+esc(heading)+' &nbsp; / &nbsp; INR</p><strong>'+esc(range)+'</strong></div></header>';
    const stampLine='<div class="folio-meta"><span>'+esc(stamp?"Generated "+stamp+" · "+timeZone:timeZone)+'</span><span>All amounts in INR</span></div>';
    const notes=notices.map(s=>'<p class="folio-warning">'+esc(s)+'</p>').join("");
    const sections=selected.sections.map(sec=>table(sec,Math.min(page,Math.max(0,Math.ceil(sec.rows.length/pageSize)-1)),printing)).join("");
    return masthead+stampLine+notes+sections+'<footer class="folio-end"><p>'+esc(model.basis)+'</p>'+
      '<div class="folio-sign"><span>Prepared by</span><span>Checked by</span><span>Authorised by</span></div></footer>';
  }
  function printDocument(model,selected,css) {
    const rules=document.getElementById("staffReportStyle")?.sheet?.cssRules;
    const style=rules?.length ? "<style>"+Array.from(rules,r=>r.cssText).join("\n")+"</style>" :
      '<link rel="stylesheet" href="'+esc(css)+'">';
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>'+esc(model.property+" • "+selected.name+" • "+model.range)+
      '</title>'+style+'</head><body class="folio-print">'+
      '<div class="folio-tools"><button type="button" id="printStatement">Print / Save PDF</button></div>'+
      '<article class="folio">'+render(model,selected,0,true)+'</article></body></html>';
  }

  function sheetData(model,selected) {
    const records=[];
    const line=(style,...cells)=>records.push({style,cells});
    line(1,model.property);
    line(2,selected.name+"  •  "+model.heading);
    line(0,model.range,"INR",model.stamp,model.timeZone);
    for (const note of model.notices) line(2,note);
    for (const sec of selected.sections) {
      const {rows,totals}=rowsFor(sec);
      line(0); line(2,sec.name);
      if (sec.note) line(0,sec.note);
      line(3,...sec.columns.map(c=>c.label));
      for (const row of rows) line(0,...row.map((v,i)=>{
        if (v==null || v==="") return "";
        const c=sec.columns[i];
        return numeric(c) && Number.isFinite(+v) ? amt(v) : text(v,c);
      }));
      if (!rows.length) line(0,"No entries for this period.");
      if (totals) line(4,...totals);
    }
    line(0); line(0,model.basis);
    return records;
  }
  function csv(model,selected) {
    return sheetData(model,selected).map(({cells})=>cells.map(v=>{
      let value=String(v);
      if (typeof v!=="number" && /^[\s\u0000-\u001f]*[=+@-]/.test(value)) value="'"+value;
      return '"'+value.replaceAll('"','""')+'"';
    }).join(",")).join("\r\n");
  }

  // A single standard Open XML worksheet. Inline string cells cannot execute
  // user input as formulas. Numeric cells remain usable for reconciliation.
  function workbook(model,selected) {
    return makeWorkbook(sheetData(model,selected),Math.max(4,...selected.sections.map(sec=>sec.columns.length)));
  }
  function tableWorkbook(table){
    return makeWorkbook(table.map((cells,i)=>({style:i?0:3,cells})),table[0].length);
  }
  function makeWorkbook(records,width){
    const merges=[];
    const xml=v=>esc(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"");
    const rows=records.map(({style,cells},i)=>{
      const merged=cells.length===1;
      if (merged) merges.push('<mergeCell ref="A'+(i+1)+':'+String.fromCharCode(64+width)+(i+1)+'"/>');
      return '<row r="'+(i+1)+'" ht="'+(merged ? 34:22)+'" customHeight="1">'+cells.map((v,j)=>{
        const ref=String.fromCharCode(65+j)+(i+1);
        return typeof v==="number" ? '<c r="'+ref+'" s="'+(style===4?6:5)+'"><v>'+v+'</v></c>' :
          '<c r="'+ref+'" t="inlineStr" s="'+style+'"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
      }).join("")+'</row>';
    }).join("");
    const base="http://schemas.openxmlformats.org/", ns=base+"spreadsheetml/2006/main";
    const rel=base+"officeDocument/2006/relationships", mime="application/vnd.openxmlformats-officedocument.spreadsheetml.";
    const rels=items=>'<Relationships xmlns="'+base+'package/2006/relationships">'+items.map(([type,to],i)=>
      '<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+type+'" Target="'+to+'"/>').join("")+'</Relationships>';
    const fonts=[["26201C",11],["83462E",16],["442A20",12],["FFFFFF",11]].map(([color,size],i)=>
      '<font>'+(i?"<b/>":"")+'<sz val="'+size+'"/><color rgb="FF'+color+'"/><name val="Calibri"/></font>').join("");
    const styles=[[0,0,0],[1,0,0],[2,0,0],[3,2,0],[2,3,0],[0,0,4],[2,3,4]].map(([font,fill,num])=>
      '<xf fontId="'+font+'" fillId="'+fill+'" numFmtId="'+num+'" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" shrinkToFit="1"/></xf>').join("");
    return zip({
      "[Content_Types].xml":'<Types xmlns="'+base+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
        [["workbook","sheet.main"],["styles","styles"],["worksheets/sheet1","worksheet"]].map(([path,type])=>'<Override PartName="/xl/'+path+'.xml" ContentType="'+mime+type+'+xml"/>').join("")+'</Types>',
      "_rels/.rels":rels([["officeDocument","xl/workbook.xml"]]),
      "xl/workbook.xml":'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Statement" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":rels([["worksheet","worksheets/sheet1.xml"],["styles","styles.xml"]]),
      "xl/styles.xml":'<styleSheet xmlns="'+ns+'"><fonts count="4">'+fonts+'</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF644333"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2E8DC"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7">'+styles+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
      "xl/worksheets/sheet1.xml":'<worksheet xmlns="'+ns+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols><col min="1" max="1" width="35" customWidth="1"/><col min="2" max="'+width+'" width="21" customWidth="1"/></cols><sheetData>'+rows+'</sheetData><mergeCells count="'+merges.length+'">'+merges.join("")+'</mergeCells><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>'
    });
  }
  // Stored ZIP entries, UTF-8 data and fixed ASCII paths. No external export service.
  function zip(files) {
    const encoder=new TextEncoder(), parts=[], directory=[];
    const u16=i=>[i&255,(i>>>8)&255], u32=i=>[...u16(i),...u16(i>>>16)];
    const crcTable=Array.from({length:256},(_,c)=>{
      for(let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0);
      return c;
    });
    let start=0, size=0;
    for (const [path,xml] of Object.entries(files)) {
      const name=encoder.encode(path), data=encoder.encode(xml);
      let crc=-1;
      for (const b of data) crc=(crc>>>8)^crcTable[(crc^b)&255];
      const meta=[20,0,0,0,0,0,0,0,33,0,...u32(~crc),...u32(data.length),...u32(data.length),...u16(name.length),0,0];
      const head=Uint8Array.of(80,75,3,4,...meta,...name);
      const record=Uint8Array.of(80,75,1,2,20,0,...meta,0,0,0,0,0,0,0,0,0,0,...u32(start),...name);
      parts.push(head,data); directory.push(record); size+=record.length; start+=head.length+data.length;
    }
    const num=directory.length;
    return new Blob([...parts,...directory,Uint8Array.of(80,75,5,6,0,0,0,0,...u16(num),...u16(num),...u32(size),...u32(start),0,0)],
      {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  return {book,operations,render,printDocument,csv,workbook,tableWorkbook,pageSize};
})();
if (typeof module!=="undefined") module.exports=StaffReports;
