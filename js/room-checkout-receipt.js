"use strict";

(function installRoomCheckoutReceipt(global) {
  function escapeHTML(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function normalizePaperWidth(value) {
    return ["A4", "58"].includes(String(value)) ? String(value) : "80";
  }

  function currencySymbol(code) {
    return String(code || "INR").toUpperCase() === "INR" ? "₹" : `${code || ""} `;
  }

  function formatMoney(value, currency = "INR") {
    const number = Number(value || 0);
    const safe = Number.isFinite(number) ? number : 0;
    return `${currencySymbol(currency)}${safe.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }

  function formatDate(value, withTime = false, timeZone = "") {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    const options = {
      day: "2-digit",
      month: "short",
      year: "numeric",
      ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {})
    };
    if (timeZone) options.timeZone = timeZone;
    try {
      return new Intl.DateTimeFormat("en-IN", options).format(date);
    } catch {
      delete options.timeZone;
      return new Intl.DateTimeFormat("en-IN", options).format(date);
    }
  }

  function hasRecordedTime(value = "") {
    return /[T\s]\d{2}:\d{2}/.test(String(value));
  }

  function labelStatus(value) {
    return String(value || "")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function lineDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short"
    }).format(date);
  }

  function totalRow(label, value, bill, className = "", negative = false) {
    const display = negative && Number(value) > 0
      ? `-${formatMoney(value, bill.currency)}`
      : formatMoney(value, bill.currency);
    return `
      <div class="room-receipt-total-row ${className}">
        <span>${escapeHTML(label)}</span>
        <strong>${escapeHTML(display)}</strong>
      </div>
    `;
  }

  function buildReceiptMarkup(bill = {}, options = {}) {
    const format = bill.format || {};
    const labels = format.labels || {};
    const privacy = format.privacy || {};
    const display = format.display || {};
    const messages = format.messages || {};
    const paperWidth = normalizePaperWidth(options.paperWidth || format.paperWidth);
    const print = format.print || {};
    const hotel = bill.hotel || {};
    const guest = bill.guest || {};
    const stay = bill.stay || {};
    const totals = bill.totals || {};
    const payments = Array.isArray(bill.payment?.methods) ? bill.payment.methods : [];
    const lines = Array.isArray(bill.lines) ? bill.lines : [];
    const taxes = Array.isArray(totals.taxes) ? totals.taxes : [];
    const food = totals.foodBreakdown;
    const combined = Boolean(food || Number(totals.foodSubtotal));
    const address = [...new Set(Array.isArray(hotel.addressLines) ? hotel.addressLines.filter(Boolean) : [])];
    const tax = bill.documentType === "tax_invoice" && !bill.provisional;
    const test = tax && /^(?:\d{2})(?:TEST|DUMMY)/i.test(hotel.gstin || "");
    const title = tax ? "TAX INVOICE" : bill.provisional ? "Provisional folio" : format.billTitle || "GUEST FOLIO";
    const supply = hotel.placeOfSupply || guest.placeOfSupply || hotel.stateCode;
    const place = [supply === hotel.stateCode ? hotel.stateName : "", supply].filter(Boolean).join(" · ");
    const legalNote = tax && messages.legalNote === "This is a computer-generated guest folio." ? "" : messages.legalNote;
    const stamp = value => formatDate(value, hasRecordedTime(value), stay.timeZone);
    const booked = [stay.bookedArrival, stay.bookedDeparture].filter(Boolean).map(d => formatDate(d, false, "UTC")).join(" – ");
    const receiptClass = [
      "room-receipt-paper",
      combined ? "has-food" : "",
      lines.length > 7 ? "many-items" : "",
      paperWidth === "A4" ? "is-a4" : `is-${paperWidth}mm`,
      bill.provisional ? "is-provisional" : "is-issued",
      Number(bill.reprintCount || 0) > 0 ? "is-reprint" : ""
    ].join(" ");
    const style = [
      `--receipt-margin:${Math.max(0, Math.min(8, Number(print.marginMm ?? 2)))}mm`,
      `--receipt-font-scale:${Number(print.fontScale || 1)}`,
      `--receipt-line-height:${Number(print.lineSpacing || 1.15)}`,
      `--receipt-logo-width:${Number(print.logoWidthMm || 22)}mm`,
      `--receipt-separator-style:${escapeHTML(print.separatorStyle || "dashed")}`
    ].join(";");

    const logo = display.showHotelLogo !== false && hotel.logoUrl
      ? `<img class="room-receipt-logo" src="${escapeHTML(hotel.logoUrl)}" alt="${escapeHTML(hotel.logoAltText || `${hotel.name || "Hotel"} logo`)}" onerror="this.hidden=true">`
      : "";
    const legalIds = [
      hotel.gstin ? `GSTIN: ${hotel.gstin}` : hotel.taxId ? `Tax ID: ${hotel.taxId}` : "",
      hotel.stateCode ? `State: ${[hotel.stateName, hotel.stateCode].filter(Boolean).join(" ")}` : "",
      hotel.accommodationSac ? `SAC: ${hotel.accommodationSac}` : "",
      hotel.licenceNumber ? `Licence: ${hotel.licenceNumber}` : "",
      hotel.registrationNumber ? `Reg: ${hotel.registrationNumber}` : ""
    ].filter(Boolean).map(value => `<span class="receipt-id">${escapeHTML(value)}</span>`).join(" ");

    function chargeLines(items) {
      if (!items.length) return "";
      return `<table class="room-receipt-lines">
        <thead><tr><th>Description</th><th>${paperWidth === "58" ? "Amount" : `Amount (${escapeHTML(bill.currency || "INR")})`}</th></tr></thead>
        <tbody>${items.map(line => {
          const room = line.category === "room";
          const detail = room ? [line.description, stay.nights ? `${stay.nights} night${Number(stay.nights) === 1 ? "" : "s"}` : ""]
            : [line.orderId ? `Order #${line.orderId}` : "", `${line.quantity || 1} × ${formatMoney(line.rate, bill.currency)}`];
          return `<tr><td>${escapeHTML(room ? "Room accommodation" : line.description || "Charge")}
            <small>${escapeHTML([lineDate(line.date), ...detail].filter(Boolean).join(" · "))}</small></td>
            <td>${escapeHTML(formatMoney(line.amount, bill.currency))}</td></tr>`;
        }).join("")}</tbody></table>`;
    }
    const roomLines = chargeLines(lines.filter(line => !combined || line.category === "room"));
    const foodLines = combined ? chargeLines(lines.filter(line => line.category !== "room")) : "";
    const roomRows = [
      totalRow(totals.taxMode === "inclusive" ? "Room subtotal (incl. tax)" : "Room subtotal", totals.roomSubtotal, bill),
      (tax || display.showDiscount !== false) && Number(totals.discount)
        ? totalRow("Discount", totals.discount, bill, "", true) : "",
      (tax || taxes.length) && totals.taxableAmount != null ? totalRow(combined ? "Room taxable value" : "Taxable value", totals.taxableAmount, bill) : "",
      ...taxes.map(item => totalRow(item.rate && !String(item.label).includes("%")
        ? `${item.label || "GST"} @ ${item.rate}%` : item.label || "Tax", item.amount, bill)),
      Number(totals.roundingAdjustment) ? totalRow("Rounding", totals.roundingAdjustment, bill) : "",
      combined ? totalRow("Room total", totals.roomTotal ?? (totals.grandTotal - totals.foodSubtotal), bill, "is-section-total") : ""
    ].join("");
    const foodTaxes = Array.isArray(food?.taxes) ? food.taxes : [];
    const mixedRates = new Set(foodTaxes.map(item => item.rate)).size > 1;
    const foodRows = combined ? [
      food ? totalRow(food.complete ? "Food taxable value" : "Food subtotal", food.taxableAmount, bill) : "",
      ...foodTaxes.map(item => totalRow(mixedRates
        ? `${item.label} on ${formatMoney(item.base, bill.currency)}` : item.label, item.amount, bill)),
      food && !food.complete ? "<small>Some original orders have no tax breakdown.</small>" : "",
      Number(food?.adjustment) ? totalRow("Other food charges / credits", food.adjustment, bill) : "",
      totalRow("Food total", totals.foodSubtotal, bill, "is-section-total")
    ].join("") : "";
    const totalsRows = [
      Number(totals.additionalCharges) ? totalRow("Additional charges", totals.additionalCharges, bill) : "",
      Number(totals.serviceCharge) ? totalRow("Service charge", totals.serviceCharge, bill) : "",
      totals.combinedTax != null ? totalRow("Total tax included", totals.combinedTax, bill) : "",
      totalRow(tax ? (combined ? "Combined total" : "Invoice total") : labels.grandTotal || "Grand total", totals.grandTotal, bill, "is-grand")
    ].join("");
    const chargeSections = combined ? `
      <div class="receipt-charges">
        <section>
          <h3 class="receipt-section">Room charges</h3>
          ${roomLines}
          <div class="receipt-breakdown">${roomRows}</div>
        </section>
        <section>
          <h3 class="receipt-section">Room service</h3>
          ${foodLines}
          <div class="receipt-breakdown">${foodRows}</div>
        </section>
      </div>` : roomLines;
    const settlement = [
      display.showAdvance !== false ? totalRow(totals.refund ? "Net advance" : "Advance paid", totals.advancePaid, bill) : "",
      Number(totals.priorFoodPaid) ? totalRow("Food paid earlier", totals.priorFoodPaid, bill) : "",
      !bill.provisional && totals.checkoutPaid != null ? totalRow("Paid at checkout", totals.checkoutPaid, bill) : "",
      Number(totals.refund) ? totalRow("Refund already deducted", totals.refund, bill) : "",
      totalRow(labels.paid && labels.paid !== "Paid" ? labels.paid : "Total paid", totals.paid, bill, "is-net"),
      display.showBalance !== false ? totalRow(labels.balance || "Balance", totals.balance, bill,
        Number(totals.balance) > 0 ? "is-balance-due" : "") : ""
    ].join("");

    const paymentRows = display.showPaymentBreakdown !== false && payments.length
      ? payments.map((payment) => `
          <div class="room-receipt-payment-row">
            <span>${payment.kind ? escapeHTML(payment.kind) + " · " : ""}${escapeHTML(labelStatus(payment.method || "Payment"))}${payment.maskedReference ? ` ${escapeHTML(payment.maskedReference)}` : ""}</span>
            <strong>${escapeHTML(formatMoney(payment.amount, bill.currency))}</strong>
          </div>
        `).join("")
      : "";

    const qr = display.showQrCode !== false && format.qr?.enabled && format.qrDataUrl
      ? `
        <figure class="room-receipt-qr is-${escapeHTML(format.qr.alignment || "center")}">
          <img src="${escapeHTML(format.qrDataUrl)}" alt="${escapeHTML(format.qr.caption || "Receipt QR code")}">
          ${format.qr.caption ? `<figcaption>${escapeHTML(format.qr.caption)}</figcaption>` : ""}
        </figure>
      `
      : "";

    return `
      <article class="${receiptClass}" data-room-receipt data-paper-width="${paperWidth}" style="${style}">
        ${bill.provisional ? '<div class="room-receipt-watermark">PROVISIONAL</div>' : ""}
        ${Number(bill.reprintCount || 0) > 0 ? `<div class="room-receipt-reprint">REPRINT · COPY ${escapeHTML(bill.reprintCount)}</div>` : ""}
        ${test ? '<div class="room-receipt-watermark">TEST ONLY · Not for tax credit</div>' : ""}
        <div class="receipt-identity">
        <header class="room-receipt-header">
          ${logo}
          <h1>${escapeHTML((tax && hotel.legalBusinessName) || hotel.name || "Hotel")}</h1>
          ${tax && hotel.name && hotel.legalBusinessName && hotel.name !== hotel.legalBusinessName ? `<p>${escapeHTML(hotel.name)}</p>` : ""}
          ${hotel.propertySubtitle ? `<p class="room-receipt-subtitle">${escapeHTML(hotel.propertySubtitle)}</p>` : ""}
          ${address.map((line) => `<p>${escapeHTML(line)}</p>`).join("")}
          ${hotel.phone ? `<p>Phone: ${escapeHTML(hotel.phone)}${hotel.alternatePhone ? ` | ${escapeHTML(hotel.alternatePhone)}` : ""}</p>` : ""}
          ${hotel.email ? `<p>Email: ${escapeHTML(hotel.email)}</p>` : ""}
          ${hotel.websiteUrl ? `<p class="room-receipt-break">${escapeHTML(hotel.websiteUrl)}</p>` : ""}
          ${legalIds ? `<p class="room-receipt-break">${legalIds}</p>` : ""}
        </header>
        <div class="receipt-number">
          <h2 class="room-receipt-title">${escapeHTML(title)}</h2>
          <strong>${escapeHTML(bill.invoiceNumber || (bill.provisional ? "Not issued" : bill.folioNumber))}</strong>
          <p>${tax ? "Invoice date" : "Date"} <time>${escapeHTML(stamp(bill.issuedAt))}</time></p>
          <p>${escapeHTML([labelStatus(bill.paymentStatus), bill.currency || "INR"].filter(Boolean).join(" · "))}</p>
        </div>
        </div>
        <div class="room-receipt-separator"></div>
        <section class="room-receipt-meta room-receipt-meta-grid">
          <p><strong>${escapeHTML(labels.folio || "Folio No.")}</strong> ${escapeHTML(bill.folioNumber || "Pending")}</p>
          <p><strong>${escapeHTML(labels.bookingReference || "Booking Ref.")}</strong> ${escapeHTML(bill.bookingReference || "")}</p>
          ${tax ? `<p><strong>Place of supply</strong> ${escapeHTML(place)}</p><p><strong>Reverse charge</strong> No</p>` : ""}
          ${tax && bill.receiptNumber ? `<p><strong>${escapeHTML(labels.invoice || "Receipt No.")}</strong> ${escapeHTML(bill.receiptNumber)}</p>` : ""}
        </section>
        <div class="room-receipt-separator is-light"></div>
        <div class="receipt-parties">
        <section class="room-receipt-meta">
          <h3 class="receipt-section">Bill to</h3>
          ${guest.name ? `<p><strong>Name:</strong> ${escapeHTML(guest.name)}</p>` : ""}
          ${guest.companyName ? `<p><strong>Company:</strong> ${escapeHTML(guest.companyName)}</p>` : ""}
          ${guest.gstin ? `<p><strong>Guest GSTIN:</strong> ${escapeHTML(guest.gstin)}</p>` : ""}
          ${guest.billingAddress ? `<p>${escapeHTML(guest.billingAddress)}</p>` : ""}
          ${!tax && guest.placeOfSupply ? `<p><strong>Place of supply</strong> ${escapeHTML(guest.placeOfSupply)}</p>` : ""}
          ${guest.phone ? `<p><strong>Phone:</strong> ${escapeHTML(guest.phone)}</p>` : ""}
          ${guest.email ? `<p><strong>Email:</strong> ${escapeHTML(guest.email)}</p>` : ""}
          ${guest.maskedId ? `<p><strong>Guest ID:</strong> ${escapeHTML(guest.maskedId)}</p>` : ""}
          ${privacy.showGuestCount !== false ? `<p><strong>Guests:</strong> ${escapeHTML(`${guest.adults || 0} adult${guest.adults === 1 ? "" : "s"}, ${guest.children || 0} ${guest.children === 1 ? "child" : "children"}`)}</p>` : ""}
        </section>

        <section class="room-receipt-meta room-receipt-stay">
          <h3 class="receipt-section">Stay details</h3>
          ${booked ? `<p><strong>Booked</strong> ${escapeHTML(booked)}</p>` : ""}
          <p><strong>${escapeHTML(labels.room || "Room")}</strong> ${escapeHTML(stay.roomNumber || "")}</p>
          ${display.showRoomType !== false && stay.roomType ? `<p><strong>${escapeHTML(labels.roomType || "Type")}</strong> ${escapeHTML(stay.roomType)}</p>` : ""}
          ${hasRecordedTime(stay.checkIn) || !booked ? `<p><strong>${escapeHTML(labels.checkIn || "Check-in")}</strong> ${escapeHTML(stamp(stay.checkIn))}</p>` : ""}
          ${hasRecordedTime(stay.checkOut) || !booked ? `<p><strong>${escapeHTML(labels.checkOut || "Check-out")}</strong> ${escapeHTML(stamp(stay.checkOut))}</p>` : ""}
          <p><strong>Billable nights</strong> ${escapeHTML(stay.nights || 0)}</p>
        </section>
        </div>
        ${chargeSections}
        <section class="room-receipt-totals">${combined ? "" : roomRows}${totalsRows}</section>
        <div class="receipt-closing">
        <section class="receipt-settlement">
          <h3 class="receipt-section">Settlement</h3>
          <div>${settlement}</div>
          ${display.showPaymentMethod !== false && paymentRows ? `<section class="room-receipt-payments"><strong>Payment methods</strong>${paymentRows}</section>` : ""}
        </section>
        ${display.showCashier !== false && bill.cashier ? `<p class="room-receipt-cashier">Cashier: ${escapeHTML(bill.cashier)}</p>` : ""}
        ${tax || privacy.showSignatureLines !== false ? `
          <section class="room-receipt-signatures">
            ${privacy.showSignatureLines !== false ? "<span>Guest signature</span>" : ""}
            <span>${tax ? "Authorised signatory" : "Cashier"}</span>
          </section>
        ` : ""}
        <p class="room-receipt-status"><strong>Checkout Status:</strong> ${escapeHTML(labelStatus(bill.checkoutStatus || ""))}</p>
        ${bill.companyCredit?`<p class="room-receipt-status"><strong>Transferred to company at checkout</strong> ${escapeHTML(formatMoney(bill.companyCredit.amount,bill.currency))} · ${escapeHTML(bill.companyCredit.accounts.map(x=>x.name+" · "+x.statement).join(", "))}</p>`:""}
        <div class="room-receipt-separator is-light"></div>
        <footer class="room-receipt-footer">
          ${messages.thankYou ? `<strong>${escapeHTML(messages.thankYou)}</strong>` : ""}
          ${messages.feedback ? `<p>${escapeHTML(messages.feedback)}</p>` : ""}
          ${messages.support ? `<p>${escapeHTML(messages.support)}</p>` : ""}
          ${qr}
          ${messages.footer ? `<p>${escapeHTML(messages.footer)}</p>` : ""}
          ${legalNote ? `<p class="room-receipt-legal">${escapeHTML(legalNote)}</p>` : ""}
        </footer>
        </div>
      </article>
    `;
  }

  function buildCheckoutPanel({ bill = {}, finalizeButton = "", bookingId = "" } = {}) {
    return `
      <section class="room-receipt-preview-shell" aria-label="Checkout Summary">
        <div class="room-receipt-preview-head">
          <div>
            <span class="room-receipt-eyebrow">${bill.provisional ? "Bill preview" : bill.documentType === "tax_invoice" ? "Issued tax invoice" : "Issued guest folio"}</span>
            <h3>Checkout Summary</h3>
            <p>${bill.provisional ? "Totals come from the current backend checkout summary." : "This issued bill is an immutable historical snapshot."}</p>
          </div>
          <span class="room-receipt-state ${bill.provisional ? "is-pending" : "is-issued"}">
            ${bill.provisional ? "Provisional" : "Issued"}
          </span>
        </div>
        <div class="room-receipt-preview-layout">
          <div class="room-receipt-preview-canvas">
            ${buildReceiptMarkup(bill)}
          </div>
          <aside class="room-receipt-actions" aria-label="Receipt actions">
            <label>Print format
              <select class="staff-input" data-print-width>
                ${["A4","80","58"].map(w => `<option value="${w}" ${normalizePaperWidth(bill.format?.paperWidth) === w ? "selected" : ""}>${w === "A4" ? "A4" : w + "mm"}</option>`).join("")}
              </select>
            </label>
            <button type="button" class="staff-btn secondary status-btn" data-staff-room-checkout-print data-print-room-checkout-summary data-booking-id="${escapeHTML(bookingId)}" data-id="${escapeHTML(bookingId)}">Print / Download PDF</button>
            ${bill.provisional ? finalizeButton : `<button type="button" class="staff-btn secondary status-btn" data-room-checkout-reprint data-booking-id="${escapeHTML(bookingId)}" data-id="${escapeHTML(bookingId)}">Reprint Original</button>`}
            <p>${bill.provisional ? "The final snapshot is issued only after verified checkout." : `Original snapshot · Reprints: ${escapeHTML(bill.reprintCount || 0)}`}</p>
          </aside>
        </div>
      </section>
    `;
  }

  function printStyles(bill = {}) {
    const width = normalizePaperWidth(bill.format?.paperWidth);
    return `
      @page { size: ${width === "A4" ? "A4" : width + "mm 300mm"}; margin: ${width === "A4" ? "12mm" : "0"}; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: #f1f4f3; }
      body { color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .room-receipt-print-actions { display: flex; padding: 12px; justify-content: center; }
      .room-receipt-print-actions button { border: none; border-radius: 6px; background: #154943; color: #fff; padding: 10px 18px; cursor: pointer; }
      body.room-receipt-print-document [data-room-receipt] { width: ${width === "A4" ? "186mm" : width + "mm"} !important; }
      @media print {
        html,body { background: white; }
        .room-receipt-print-actions { display: none !important; }
        body.room-receipt-print-document [data-room-receipt] { position: static !important; overflow: visible; }
      }
    `;
  }

  function buildPrintDocument(bill = {}) {
    // Reuse the exact stylesheet already loaded by the staff page. A blank
    // popup may finish before a second stylesheet request can complete.
    const link = global.document?.querySelector?.('link[href*="room-checkout-receipt"]');
    let styles = `<link rel="stylesheet" href="${escapeHTML(link?.href || "css/room-checkout-receipt.css")}">`;
    try {
      const css = Array.from(link?.sheet?.cssRules || [], rule => rule.cssText).join("\n");
      if (css && !/<\/style/i.test(css)) styles = `<style>${css}</style>`;
    } catch { /* cross-origin stylesheets load from the original URL */ }
    return `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width,initial-scale=1">
          <title>${escapeHTML((bill.invoiceNumber || bill.folioNumber || "Room Checkout Bill").replaceAll("/", "-"))}</title>
          ${styles}
          <style>${printStyles(bill)}</style>
          <style id="roll-length"></style>
        </head>
        <body class="room-receipt-print-document">
          <div class="room-receipt-print-actions">
            <button type="button" id="print-bill">Print / Save PDF</button>
          </div>
          ${buildReceiptMarkup(bill)}
        </body>
      </html>`;
  }

  function openPrintWindow(bill = {}, selectedWidth) {
    const width = normalizePaperWidth(selectedWidth || bill.format?.paperWidth);
    const printWindow = global.open("", "_blank", width === "A4" ? "width=900,height=960" : "width=520,height=920");
    if (!printWindow) return false;
    const doc = printWindow.document;
    doc.open();
    doc.write(buildPrintDocument({ ...bill, format: { ...bill.format, paperWidth: width } }));
    // Chrome rejects "80mm auto". Measure the rendered roll after fonts
    // and images load, then request two physical lengths from the driver.
    const fitRoll = () => {
      if (width === "A4" || printWindow.closed) return;
      const height = Math.ceil(doc.querySelector("[data-room-receipt]").getBoundingClientRect().height * 25.4 / 96) + 2;
      doc.getElementById("roll-length").textContent = `@page { size: ${width}mm ${Math.min(height, 2000)}mm; margin: 0; }`;
    };
    printWindow.addEventListener("load", fitRoll);
    printWindow.addEventListener("beforeprint", fitRoll);
    doc.getElementById("print-bill").addEventListener("click", async () => {
      await doc.fonts.ready;
      fitRoll();
      printWindow.print();
    });
    doc.close();
    printWindow.focus();
    return true;
  }

  global.RoomCheckoutReceipt = Object.freeze({
    buildCheckoutPanel,
    buildPrintDocument,
    buildReceiptMarkup,
    escapeHTML,
    formatMoney,
    openPrintWindow
  });
})(window);
