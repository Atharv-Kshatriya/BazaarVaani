// The shop's billing counter. Every walk-in sale is billed here (or by voice on
// WhatsApp), online orders get their bill automatically, and the stock moves
// with the bills. Products that run low after a bill are reordered by themselves.
import { esc, icon, rs, inr, when, toast, drawer } from "../ui.js";
import { productPic } from "../images.js";
import { rupeesInWords } from "../engine/billing.js";
import { buildBill, PAYMENTS } from "../engine/retail.js";

// The bill being made stays put while the shopkeeper moves between tabs.
export const counter = { shopId: null, lines: [], payment: "cash", customer: { name: "", phone: "" }, q: "", cat: "all", filter: "all" };
const COUNTER_PAY = ["cash", "upi", "card", "credit"];
const pic = (l, cls) => productPic(l, { cls, w: 220, h: 220, label: "" });
const time = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const dayLabel = (iso) => {
  const d = new Date(iso), t = new Date();
  return d.toDateString() === t.toDateString() ? `Today, ${time(iso)}` : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + `, ${time(iso)}`;
};

function preview(ctx, d) {
  const byId = Object.fromEntries(d.listings.map((l) => [l.id, l]));
  const catalog = Object.fromEntries(ctx.state.catalog.map((s) => [s.id, s]));
  counter.lines = counter.lines.filter((ln) => byId[ln.listingId]);
  return buildBill(d.home.shop, counter.lines, byId, catalog, { payment: counter.payment, customer: counter.customer });
}

export function billingView(ctx, d) {
  if (counter.shopId !== d.home.shop.id) Object.assign(counter, { shopId: d.home.shop.id, lines: [], customer: { name: "", phone: "" }, q: "", cat: "all" });
  const b = d.billing, s = b.summary, shop = d.home.shop;
  const sellable = d.listings.filter((l) => l.status !== "draft");
  const cats = [...new Set(sellable.map((l) => l.category))];
  const q = counter.q.trim().toLowerCase();
  const shown = sellable.filter((l) => (counter.cat === "all" || l.category === counter.cat) && (!q || l.title.toLowerCase().includes(q)))
    .sort((a, c) => (c.stock > 0) - (a.stock > 0) || a.title.localeCompare(c.title));
  const inBill = Object.fromEntries(counter.lines.map((ln) => [ln.listingId, (ln.qty || 0)]));
  const bills = b.bills.filter((x) => counter.filter === "all" || (counter.filter === "online" ? x.channel === "online" : x.channel !== "online"));
  return `
  <div class="kpis billkpis">
    <div class="kpi"><span>Bills in the shop today</span><b>${s["walk-in"].count}</b><small>${rs(s["walk-in"].value)} · made at this counter or by voice</small></div>
    <div class="kpi"><span>Online bills today</span><b>${s.online.count}</b><small>${rs(s.online.value)} · made by themselves for BazaarVaani orders</small></div>
    <div class="kpi ${s.due ? "kpi--alert" : ""}"><span>Still to collect</span><b>${rs(s.due)}</b><small>${s.due ? "Cash on delivery and udhaar bills from today" : "Every bill from today is paid"}</small></div>
    <div class="kpi kpi--switch">
      <span>Auto-restock</span>
      <label class="switch"><input type="checkbox" data-autorestock ${b.autoRestock ? "checked" : ""}><i aria-hidden="true"></i><b>${b.autoRestock ? "On" : "Off"}</b></label>
      <small>${b.autoRestock ? `When a bill leaves a product low, Rangrez gets an order for it. ${b.restockPending.length ? `${b.restockPending.length} on the way.` : ""}` : "Low stock only shows in the reorder list."}</small>
    </div>
  </div>

  <div class="pos">
    <section class="panel pos__pick">
      <div class="panel__head"><h2>Add products</h2>
        <label class="pos__search">${icon("search")}<span class="sr-only">Search your products</span><input class="input" type="search" placeholder="Search your products" value="${esc(counter.q)}" data-posq></label></div>
      <div class="pos__cats" role="group" aria-label="Category">
        ${[["all", "All"], ...cats.map((c) => [c, c])].map(([v, l]) => `<button type="button" class="fchip ${counter.cat === v ? "is-on" : ""}" data-poscat="${esc(v)}" aria-pressed="${counter.cat === v}">${esc(l)}</button>`).join("")}
      </div>
      <div class="posgrid">
        ${shown.map((l) => {
          const left = Number(l.stock || 0) - (inBill[l.id] || 0);
          return `<button type="button" class="posp ${l.stock > 0 ? "" : "is-out"}" data-posadd="${l.id}" ${l.stock > 0 ? "" : "disabled"} aria-label="Add ${esc(l.title)} to the bill">
            ${pic(l, "posp__pic")}
            ${inBill[l.id] ? `<span class="posp__n">${inBill[l.id]}</span>` : ""}
            <span class="posp__t">${esc(l.title)}</span>
            <span class="posp__m"><b>${rs(l.price)}</b><small class="${left <= 2 ? "low" : ""}">${l.stock > 0 ? `${Math.max(0, left)} left` : "Out of stock"}</small></span>
            ${l.restockPending ? `<span class="posp__re">${icon("truck")}Restock coming</span>` : ""}
          </button>`;
        }).join("") || `<div class="empty small">${icon("search")}<strong>No product matches “${esc(counter.q)}”</strong></div>`}
      </div>
    </section>

    <aside class="panel pos__bill" id="posBill">${billPanel(ctx, d)}</aside>
  </div>
  <div class="posbar" id="posBar">${posBar(ctx, d)}</div>

  <section class="panel">
    <div class="panel__head"><h2>Bills</h2>
      <div class="segs" role="group" aria-label="Show bills">
        ${[["all", "All"], ["walk-in", "In the shop"], ["online", "Online"]].map(([v, l]) => `<button type="button" class="seg" data-billfilter="${v}" aria-pressed="${counter.filter === v}">${l}</button>`).join("")}
      </div></div>
    ${bills.length ? `<div class="ledger__scroll"><table class="table billtable">
      <thead><tr><th>Bill</th><th>When</th><th>Customer</th><th>Items</th><th class="num">Total</th><th>Paid by</th><th></th></tr></thead>
      <tbody>${bills.map((x) => `<tr class="${x.status === "void" ? "row--void" : ""}">
        <td><b class="mono">${esc(x.number)}</b><small class="muted">${x.channel === "online" ? `${icon("bag")}Online · made by itself` : x.by === "voice" ? `${icon("mic")}In the shop · by voice` : `${icon("store")}In the shop`}</small></td>
        <td>${esc(dayLabel(x.createdAt))}</td>
        <td>${esc(x.customer?.name || "—")}${x.customer?.phone ? `<small class="muted">${esc(x.customer.phone)}</small>` : ""}</td>
        <td>${x.lines.map((ln) => `${ln.qty} × ${esc(ln.title)}`).slice(0, 2).join("<br>")}${x.lines.length > 2 ? `<small class="muted">+${x.lines.length - 2} more</small>` : ""}</td>
        <td class="num"><b>${rs(x.totals.grandTotal)}</b></td>
        <td>${esc(PAYMENTS[x.payment] || x.payment)} ${x.status === "void" ? `<span class="chip chip--failed">Cancelled</span>` : x.status === "due" ? `<span class="chip chip--review">Due</span>` : `<span class="chip chip--billed">Paid</span>`}</td>
        <td class="rowact"><button class="btn btn--sm" data-billview="${x.id}">${icon("text")}View</button></td>
      </tr>`).join("")}</tbody></table></div>`
      : `<div class="empty small">${icon("text")}<strong>No bills here yet</strong><span>Make one above. Online orders add their own bill.</span></div>`}
  </section>

  ${b.restockPending.length ? `<section class="panel">
    <div class="panel__head"><h2>Restock on the way</h2><span class="muted small">Ordered by themselves after a bill. Stock goes up when Rangrez confirms the bill.</span></div>
    <ul class="repending">${b.restockPending.map((p) => `<li>${icon("truck")}<b>${p.qty} × ${esc(p.title)}</b><time>${esc(when(p.at))}</time><a class="btn btn--sm btn--quiet" href="#/orders/${esc(p.orderId)}">See order</a></li>`).join("")}</ul>
  </section>` : ""}
  <p class="hint">Prices on your shelf include GST. ${shop.gstin ? `Bills from ${esc(shop.name)} are tax invoices with CGST and SGST (GSTIN ${esc(shop.gstin)}).` : `${esc(shop.name)} has no GSTIN, so its bills are bills of supply.`}</p>`;
}

function posBar(ctx, d) {
  const [bill] = preview(ctx, d), t = bill.totals;
  return t.pieces ? `<span><b>${t.pieces} piece${t.pieces === 1 ? "" : "s"}</b> · ${rs(t.grandTotal)}</span><a class="btn btn--primary btn--sm" href="#posBill" data-tobill>See bill</a>` : "";
}

function billPanel(ctx, d) {
  const [bill, errors] = preview(ctx, d);
  const byId = Object.fromEntries(d.listings.map((l) => [l.id, l]));
  const t = bill.totals, has = counter.lines.length > 0;
  return `
    <div class="panel__head"><h2>New bill</h2><span class="chip">${bill.kind === "tax-invoice" ? "Tax invoice" : "Bill of supply"}</span></div>
    ${has ? `<ul class="blines">${counter.lines.map((ln, i) => {
      const l = byId[ln.listingId], line = bill.lines.find((x) => x.listingId === ln.listingId && (x.variant || null) === (ln.variant || null));
      return `<li class="bline">
        ${pic(l, "bline__pic")}
        <div class="bline__main"><b>${esc(l.title)}</b>
          <div class="bline__opts">
            ${l.sizes?.length ? `<label class="sr-only" for="bv${i}">Size</label><select class="select select--sm" id="bv${i}" data-bvar="${i}"><option value="">Size</option>${l.sizes.map((z) => `<option ${ln.variant === z ? "selected" : ""}>${esc(z)}</option>`).join("")}</select>` : ""}
            <label class="bline__price">₹<input class="input input--num" type="number" min="1" value="${ln.price ?? l.price}" data-bprice="${i}" aria-label="Price of ${esc(l.title)}"></label>
          </div></div>
        <div class="stepper" role="group" aria-label="Quantity of ${esc(l.title)}">
          <button type="button" data-bqty="${i}" data-d="-1" aria-label="One less">−</button><span>${ln.qty}</span><button type="button" data-bqty="${i}" data-d="1" aria-label="One more" ${ln.qty >= l.stock ? "disabled" : ""}>+</button>
        </div>
        <span class="bline__amt num">${line ? rs(line.amount) : "—"}</span>
        <button type="button" class="iconbtn" data-bdel="${i}" aria-label="Remove ${esc(l.title)}">${icon("x")}</button>
      </li>`;
    }).join("")}</ul>` : `<div class="empty small bempty">${icon("bag")}<strong>Tap a product to start the bill</strong><span>Saving the bill takes the pieces out of stock.</span></div>`}
    ${errors.length && has ? `<p class="formerr">${icon("alert")}${esc(errors.join(". "))}</p>` : ""}
    <div class="bcust">
      <label class="field"><span>Customer name</span><input class="input" data-bcust="name" value="${esc(counter.customer.name)}" placeholder="Walk-in customer" autocomplete="off"></label>
      <label class="field"><span>Phone, for the WhatsApp bill</span><input class="input" data-bcust="phone" value="${esc(counter.customer.phone)}" inputmode="tel" placeholder="98xxxxxxxx" autocomplete="off"></label>
    </div>
    <div class="paysel" role="radiogroup" aria-label="Paid by">
      ${COUNTER_PAY.map((p) => `<button type="button" role="radio" aria-checked="${counter.payment === p}" class="paysel__b ${counter.payment === p ? "is-on" : ""}" data-bpay="${p}">${esc(PAYMENTS[p])}</button>`).join("")}
    </div>
    <dl class="btotals">
      <div><dt>Items (${t.pieces} piece${t.pieces === 1 ? "" : "s"})</dt><dd>${rs(t.items, true)}</dd></div>
      ${t.savings > 0 ? `<div class="btotals__save"><dt>Customer saves on MRP</dt><dd>${rs(t.savings)}</dd></div>` : ""}
      ${bill.kind === "tax-invoice" && has ? `<div class="btotals__tax"><dt>Taxable value</dt><dd>${rs(t.taxable, true)}</dd></div>
        <div class="btotals__tax"><dt>CGST</dt><dd>${rs(t.cgst, true)}</dd></div><div class="btotals__tax"><dt>SGST</dt><dd>${rs(t.sgst, true)}</dd></div>` : ""}
      ${t.roundOff ? `<div class="btotals__tax"><dt>Round off</dt><dd>${t.roundOff > 0 ? "+" : "−"}₹${Math.abs(t.roundOff).toFixed(2)}</dd></div>` : ""}
      <div class="btotals__grand"><dt>Total</dt><dd>${rs(t.grandTotal)}</dd></div>
    </dl>
    <div class="bactions">
      <button type="button" class="btn btn--primary btn--lg" data-bsave ${has && !errors.length ? "" : "disabled"}>${icon("check")}Save bill${has ? ` · ${rs(t.grandTotal)}` : ""}</button>
      ${has ? `<button type="button" class="btn btn--quiet" data-bclear>Clear</button>` : ""}
    </div>`;
}

// ------------------------------------------------------------------ receipt
export function receiptHtml(b) {
  const t = b.totals, tax = b.kind === "tax-invoice";
  return `<article class="receipt">
    <header class="receipt__head">
      <b class="receipt__shop">${esc(b.shopName)}</b>
      <span>${esc([b.shopArea, b.shopCity].filter(Boolean).join(", "))}${b.shopPhone ? ` · ${esc(b.shopPhone)}` : ""}</span>
      ${b.shopGstin ? `<span>GSTIN ${esc(b.shopGstin)}</span>` : ""}
      <strong class="receipt__kind">${tax ? "Tax invoice" : "Bill of supply"}</strong>
    </header>
    <div class="receipt__meta"><span>Bill <b>${esc(b.number)}</b></span><span>${esc(new Date(b.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }))}</span>
      <span>${esc(b.customer?.name || "Walk-in customer")}${b.customer?.phone ? ` · ${esc(b.customer.phone)}` : ""}</span>
      <span>${b.channel === "online" ? `Online order ${esc((b.orderId || "").slice(-5))}` : "Sold in the shop"}</span></div>
    <table class="receipt__lines"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
      <tbody>${b.lines.map((ln) => `<tr><td>${esc(ln.title)}${ln.variant ? ` (${esc(ln.variant)})` : ""}${tax ? `<small>HSN ${esc(ln.hsn || "—")} · GST ${ln.gstRate}%</small>` : ""}</td><td class="num">${ln.qty}</td><td class="num">${inr(ln.price)}</td><td class="num">${inr(ln.amount, true)}</td></tr>`).join("")}</tbody></table>
    <dl class="receipt__tot">
      ${tax ? `<div><dt>Taxable value</dt><dd>${inr(t.taxable, true)}</dd></div><div><dt>CGST</dt><dd>${inr(t.cgst, true)}</dd></div><div><dt>SGST</dt><dd>${inr(t.sgst, true)}</dd></div>` : ""}
      ${t.roundOff ? `<div><dt>Round off</dt><dd>${t.roundOff > 0 ? "" : "−"}${Math.abs(t.roundOff).toFixed(2)}</dd></div>` : ""}
      <div class="receipt__grand"><dt>Total</dt><dd>₹${inr(t.grandTotal)}</dd></div>
    </dl>
    <p class="receipt__words">${esc(rupeesInWords(t.grandTotal))}</p>
    <p class="receipt__foot">${esc(PAYMENTS[b.payment] || b.payment)} · ${b.status === "void" ? "Cancelled" : b.status === "due" ? "To be paid" : "Paid"}${t.savings > 0 ? ` · You saved ₹${inr(t.savings)} on MRP` : ""}<br>Thank you! Shop again on BazaarVaani.</p>
  </article>`;
}

function receiptText(b) {
  const rows = b.lines.map((ln) => `${ln.qty} × ${ln.title}${ln.variant ? ` (${ln.variant})` : ""} — ₹${inr(ln.amount)}`).join("\n");
  return `🧾 ${b.shopName}\nBill ${b.number}\n${rows}\n*Total ₹${inr(b.totals.grandTotal)}* (${PAYMENTS[b.payment] || b.payment}${b.status === "due" ? ", to be paid" : ""})\nThank you! Shop with us online on BazaarVaani.`;
}

export function printBill(b) {
  let area = document.getElementById("printArea");
  if (!area) { area = document.createElement("div"); area.id = "printArea"; document.body.appendChild(area); }
  area.innerHTML = receiptHtml(b);
  document.body.classList.add("is-printing");
  const done = () => { document.body.classList.remove("is-printing"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(done, 1500);
}

export function openReceipt(ctx, b, { restock = null, onVoid } = {}) {
  const phone = (b.customer?.phone || "").replace(/\D/g, "").slice(-10);
  const wa = `https://wa.me/${phone.length === 10 ? "91" + phone : ""}?text=${encodeURIComponent(receiptText(b))}`;
  const dlg = drawer(`<div class="modal__head"><h2>${b.status === "void" ? "Cancelled bill" : "Bill saved"}</h2><button class="iconbtn" data-close aria-label="Close">${icon("x")}</button></div>
    ${restock ? `<p class="restocknote">${icon("truck")}<span><b>Auto-restock sent to Rangrez:</b> ${restock.items.map((it) => `${it.qty} × ${esc(it.title)}`).join(", ")}. Stock goes up when they confirm the bill.</span></p>` : ""}
    <div class="receipt__wrap">${receiptHtml(b)}</div>
    <div class="modal__foot">
      <button class="btn btn--primary" data-rprint>${icon("print")}Print</button>
      <a class="btn" href="${wa}" target="_blank" rel="noopener">${icon("whatsapp")}Send on WhatsApp</a>
      ${b.channel !== "online" && b.status !== "void" && onVoid ? `<button class="btn btn--quiet btn--danger" data-rvoid>Cancel bill</button>` : ""}
    </div>`, { modal: true });
  dlg.panel.classList.add("modal--receipt");
  dlg.panel.querySelector("[data-rprint]").addEventListener("click", () => printBill(b));
  dlg.panel.querySelector("[data-rvoid]")?.addEventListener("click", async () => {
    const btn = dlg.panel.querySelector("[data-rvoid]");
    if (!btn.dataset.sure) { btn.dataset.sure = "1"; btn.textContent = "Tap again to cancel and put the stock back"; return; }
    dlg.close(); onVoid();
  });
  return dlg;
}

// ------------------------------------------------------------------ events
export function bindBilling(root, ctx, d, reload, signal, redraw) {
  const api = ctx.state.api, rid = ctx.state.shopId;
  const byId = Object.fromEntries(d.listings.map((l) => [l.id, l]));
  const redrawBill = () => {
    const el = root.querySelector("#posBill"); if (!el) return;
    el.innerHTML = billPanel(ctx, d);
    const bar = root.querySelector("#posBar"); if (bar) bar.innerHTML = posBar(ctx, d);
    const inBill = Object.fromEntries(counter.lines.map((ln) => [ln.listingId, 0]));
    for (const ln of counter.lines) inBill[ln.listingId] += ln.qty;
    root.querySelectorAll("[data-posadd]").forEach((t) => {
      const id = t.dataset.posadd, n = inBill[id] || 0, l = byId[id];
      let badge = t.querySelector(".posp__n");
      if (n && !badge) { badge = document.createElement("span"); badge.className = "posp__n"; t.querySelector(".posp__pic")?.after(badge); }
      if (badge) { if (n) badge.textContent = n; else badge.remove(); }
      const small = t.querySelector(".posp__m small");
      if (small && l.stock > 0) { const left = Math.max(0, l.stock - n); small.textContent = `${left} left`; small.classList.toggle("low", left <= 2); }
    });
  };
  const addOne = (id) => {
    const l = byId[id]; if (!l) return;
    const ln = counter.lines.find((x) => x.listingId === id && !x.variant) || counter.lines.find((x) => x.listingId === id);
    const used = counter.lines.filter((x) => x.listingId === id).reduce((a, x) => a + x.qty, 0);
    if (used >= l.stock) return toast(`Only ${l.stock} ${l.title} in stock`, true);
    if (ln) ln.qty += 1; else counter.lines.push({ listingId: id, qty: 1, price: l.price, variant: "" });
    redrawBill();
  };
  root.addEventListener("click", async (e) => {
    if (e.target.closest("[data-tobill]")) { e.preventDefault(); return root.querySelector("#posBill")?.scrollIntoView({ behavior: "smooth", block: "start" }); }
    const b = e.target.closest("button"); if (!b || !root.contains(b)) return;
    if (b.dataset.posadd) return addOne(b.dataset.posadd);
    if (b.dataset.poscat) { counter.cat = b.dataset.poscat; return redraw(); }
    if (b.dataset.billfilter) { counter.filter = b.dataset.billfilter; return redraw(); }
    if (b.dataset.bqty) {
      const ln = counter.lines[+b.dataset.bqty]; ln.qty += +b.dataset.d;
      if (ln.qty < 1) counter.lines.splice(+b.dataset.bqty, 1);
      return redrawBill();
    }
    if (b.dataset.bdel) { counter.lines.splice(+b.dataset.bdel, 1); return redrawBill(); }
    if (b.dataset.bpay) { counter.payment = b.dataset.bpay; return redrawBill(); }
    if (b.hasAttribute("data-bclear")) { Object.assign(counter, { lines: [], customer: { name: "", phone: "" }, payment: "cash" }); return redrawBill(); }
    if (b.dataset.billview) {
      const bill = d.billing.bills.find((x) => x.id === b.dataset.billview);
      return openReceipt(ctx, bill, { onVoid: () => voidIt(bill) });
    }
    if (b.hasAttribute("data-bsave")) {
      b.disabled = true;
      try {
        const lines = counter.lines.map((ln) => ({ listingId: ln.listingId, qty: ln.qty, price: Number(ln.price) || undefined, variant: ln.variant || null }));
        const { bill, restock } = await api.makeBill(rid, { lines, payment: counter.payment, customer: { ...counter.customer } });
        Object.assign(counter, { lines: [], customer: { name: "", phone: "" }, payment: "cash" });
        await reload();
        openReceipt(ctx, bill, { restock, onVoid: () => voidIt(bill) });
      } catch (err) { b.disabled = false; toast(err.message, true); }
    }
  }, { signal });
  // on phones the bill sits under the products: a bar shows the running total until the bill scrolls into view
  const billEl = root.querySelector("#posBill"), bar = root.querySelector("#posBar");
  if (billEl && bar && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(([en]) => bar.classList.toggle("is-hidden", en.isIntersecting), { threshold: 0.2 });
    io.observe(billEl);
    signal.addEventListener("abort", () => io.disconnect());
  }
  const voidIt = async (bill) => {
    try { await api.voidBill(rid, bill.id); toast(`Bill ${bill.number} cancelled. ${bill.totals.pieces} piece${bill.totals.pieces === 1 ? "" : "s"} back in stock.`); reload(); } catch (err) { toast(err.message, true); }
  };
  root.addEventListener("input", (e) => {
    const el = e.target;
    if (el.matches("[data-posq]")) {
      counter.q = el.value;
      const q = el.value.trim().toLowerCase();
      root.querySelectorAll("[data-posadd]").forEach((t) => { const l = byId[t.dataset.posadd]; t.hidden = !!q && !l.title.toLowerCase().includes(q); });
    }
    if (el.matches("[data-bcust]")) counter.customer[el.dataset.bcust] = el.value;
  }, { signal });
  root.addEventListener("change", async (e) => {
    const el = e.target;
    if (el.matches("[data-bprice]")) { counter.lines[+el.dataset.bprice].price = Math.max(1, Number(el.value) || 1); redrawBill(); }
    if (el.matches("[data-bvar]")) { counter.lines[+el.dataset.bvar].variant = el.value; }
    if (el.matches("[data-autorestock]")) {
      try { const { autoRestock } = await api.setAutoRestock(rid, el.checked); toast(autoRestock ? "Auto-restock is on. Low products are reordered after each bill." : "Auto-restock is off."); reload(); }
      catch (err) { el.checked = !el.checked; toast(err.message, true); }
    }
  }, { signal });
}
