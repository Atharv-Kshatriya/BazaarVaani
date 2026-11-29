// The shopkeeper's side of BazaarVaani: today's sales and online orders, stock
// that updates itself, Cloud Studio listings, credit and deliveries.
import { esc, icon, rs, inr, when, toast, drawer } from "../ui.js";
import { productPic } from "../images.js";
import { artSvg, shopPhoto } from "../art.js";
// The QR encoder loads on demand; if it's missing the shop link is shown instead.
let qrSvg = null;
import("../vendor/qrcode.js").then((m) => { qrSvg = m.qrSvg; }).catch(() => {});
import { compressImage } from "../media.js";
import { billingView, bindBilling, openReceipt } from "./billing.js";

const TITLES = { today: "Today", billing: "Billing", stock: "Stock", studio: "Cloud Studio", money: "Money", deliveries: "Deliveries" };
let data = null, loadingFor = null, ac = null;

export const shopTitle = (sub) => TITLES[sub] || "Today";

export async function renderShop(root, ctx, sub = "today") {
  sub = TITLES[sub] ? sub : "today";
  const { state } = ctx;
  const shop = ctx.retailer(state.shopId) || state.retailers[0];
  state.shopId = shop.id;
  if (!data || data.home.shop.id !== shop.id) root.innerHTML = `<div class="page"><div class="empty">${icon("refresh")}<strong>Opening ${esc(shop.name)}…</strong></div></div>`;
  const load = async () => {
    loadingFor = shop.id;
    const [home, billing] = await Promise.all([state.api.shopHome(shop.id), sub === "billing" ? state.api.shopBills(shop.id) : null]);
    data = { ...home, billing };
    return data;
  };
  try { await load(); } catch (e) { root.innerHTML = `<div class="page"><div class="empty">${icon("alert")}<strong>${esc(e.message)}</strong></div></div>`; return; }
  const draw = () => {
    const h = data.home;
    const keepY = window.scrollY;
    root.innerHTML = `<div class="page shop">${header(ctx, h)}${({ today, billing: billingView, stock, studio, money, deliveries })[sub](ctx, data)}</div>`;
    ac?.abort();
    ac = new AbortController();
    const reload = async () => { await load(); if (document.contains(root) && location.hash.startsWith("#/shop")) { draw(); window.scrollTo(0, keepY); } };
    bind(root, ctx, sub, reload, ac.signal);
    if (sub === "billing") bindBilling(root, ctx, data, reload, ac.signal, () => { const y = window.scrollY; draw(); window.scrollTo(0, y); });
  };
  draw();
}

function header(ctx, h) {
  const s = h.shop, m = s.market || {};
  const comm = h.commission;
  return `<header class="shophead">
    <div class="shophead__who">
      <span class="shophead__mark" aria-hidden="true">${esc(s.name.slice(0, 1))}</span>
      <div>
        <label class="sr-only" for="shopPick">Shop</label>
        <select class="select shophead__pick" id="shopPick">${ctx.state.retailers.map((r) => `<option value="${r.id}" ${r.id === s.id ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>
        <p class="muted small">${esc(s.owner)} · ${esc(s.area)} · ${esc((s.categories || []).join(", "))}</p>
      </div>
    </div>
    <div class="shophead__status">
      ${m.live ? `<span class="chip chip--ready">On BazaarVaani since ${esc(fmtDate(m.since))}</span>
        <span class="chip ${comm.pct ? "" : "chip--billed"}">${comm.pct ? `${comm.pct}% commission` : `0% commission until ${esc(fmtDate(comm.freeUntil))}`}</span>`
        : `<span class="chip">Not on the marketplace yet</span><button class="btn btn--sm btn--primary" data-join>${icon("plus")}Join BazaarVaani</button>`}
    </div>
  </header>`;
}

const fmtDate = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");
const thumb = (l, cls = "thumb") => productPic(l, { cls, w: 160, h: 160, label: "" });
const slotName = (o, ctx) => { const h = (ctx.state.network?.slotHours || [[10, 13], [13, 16], [16, 19], [19, 22]])[o.slot?.index ?? 0]; return h ? `${fmtH(h[0])}–${fmtH(h[1])}` : ""; };
const dayWord = (d) => {
  const t = new Date().toLocaleDateString("en-CA"), tm = new Date(Date.now() + 864e5).toLocaleDateString("en-CA");
  return d === t ? "today" : d === tm ? "tomorrow" : fmtDate(d);
};
const fmtH = (h) => `${((h - 1) % 12) + 1}${h < 12 ? "am" : "pm"}`;
const statusChip = (s) => `<span class="chip ${({ placed: "chip--review", packed: "chip--ready", out: "chip--working", delivered: "chip--billed" })[s] || ""}">${esc(({ placed: "To pack", packed: "Packed", out: "With rider", delivered: "Delivered" })[s] || s)}</span>`;

// ------------------------------------------------------------------ today
function today(ctx, d) {
  const h = d.home, k = h.kpis, t = h.today;
  const change = k.sales30Prev ? Math.round((100 * (k.sales30 - k.sales30Prev)) / k.sales30Prev) : 0;
  const toPack = d.orders.filter((o) => o.status === "placed");
  const upcoming = d.orders.filter((o) => o.status === "packed" || o.status === "out");
  const max = Math.max(1, ...h.weekly.map((w) => w.walkin + w.online));
  const weeks = [...h.weekly].reverse();
  return `
  <div class="kpis">
    <div class="kpi"><span>Sold in the shop today</span><b>${rs(t.walkinValue)}</b><small>${t.walkinUnits} piece${t.walkinUnits === 1 ? "" : "s"}, logged by voice or tap</small></div>
    <div class="kpi"><span>Online orders today</span><b>${t.onlineOrders}</b><small>${rs(t.onlineValue)} through BazaarVaani</small></div>
    <div class="kpi ${t.toPack ? "kpi--alert" : ""}"><span>Waiting to be packed</span><b>${t.toPack}</b><small>${t.toPack ? "Pack them before the rider comes" : "Nothing waiting"}</small></div>
    <div class="kpi"><span>Last 30 days</span><b>${rs(k.sales30)}</b><small>${change >= 0 ? "▲" : "▼"} ${Math.abs(change)}% vs the 30 days before · ${k.onlineShare}% online</small></div>
  </div>
  <div class="grid grid--2 shop-today">
    <section class="panel">
      <div class="panel__head"><h2>Pack these orders</h2><a href="#/shop/deliveries" class="small">Rider trips</a></div>
      ${toPack.length ? toPack.map((o) => orderCard(o, ctx, true)).join("") : `<div class="empty small">${icon("check")}<strong>No online orders waiting</strong><span>New BazaarVaani orders show up here and on WhatsApp.</span></div>`}
      ${upcoming.length ? `<h3 class="subhead">Packed, waiting for the rider</h3>${upcoming.slice(0, 4).map((o) => orderCard(o, ctx, false)).join("")}` : ""}
    </section>
    <section class="panel">
      <div class="panel__head"><h2>Quick bill</h2><a href="#/shop/billing" class="small">Billing counter</a></div>
      <form class="logsale" data-logsale>
        <label class="field"><span>Product</span><select class="select" name="listingId" required>${d.listings.filter((l) => l.stock > 0).map((l) => `<option value="${l.id}">${esc(l.title)} · ${rs(l.price)} · ${l.stock} left</option>`).join("")}</select></label>
        <label class="field field--qty"><span>Qty</span><input class="input" name="qty" type="number" min="1" value="1" inputmode="numeric"></label>
        <button class="btn btn--primary" type="submit">${icon("check")}Make bill</button>
      </form>
      <p class="hint">Or say it on WhatsApp: <q>do rayon kurti 599 wali bik gayi</q>. BazaarVaani makes the bill and lowers the stock. ${h.bills ? `Today: ${h.bills["walk-in"].count} bill${h.bills["walk-in"].count === 1 ? "" : "s"} in the shop, ${h.bills.online.count} online.` : ""}</p>
      <h3 class="subhead">Sales, last 8 weeks</h3>
      <div class="wbars" role="img" aria-label="Weekly sales in the shop and online">
        ${weeks.map((w, i) => `<div class="wbar" title="${w.week === 0 ? "This week" : `${w.week} weeks ago`}: ${rs(w.walkin)} in shop, ${rs(w.online)} online">
          <div class="wbar__stack" style="height:${Math.round(((w.walkin + w.online) / max) * 100)}%"><i class="wbar__on" style="flex:${w.online}"></i><i class="wbar__in" style="flex:${w.walkin}"></i></div>
          <span>${i === weeks.length - 1 ? "Now" : `−${w.week}w`}</span></div>`).join("")}
      </div>
      <p class="legend"><i class="wbar__in"></i>In the shop <i class="wbar__on"></i>Online</p>
    </section>
  </div>
  <div class="grid grid--3 nudges">
    ${h.dead.length ? `<a class="nudge" href="#/shop/stock">${icon("alert")}<b>${rs(k.deadValue)} stuck in stock</b><span>${h.dead.length} products haven't sold in 60+ days. Put them on sale.</span></a>` : ""}
    ${h.reorder.length ? `<a class="nudge" href="#/shop/stock">${icon("truck")}<b>Reorder ${h.reorder.length} products</b><span>${h.festival ? `${esc(h.festival.name)} demand is up. ` : ""}One tap sends the order to Rangrez.</span></a>` : ""}
    ${h.credit.eligible ? `<a class="nudge" href="#/shop/money">${icon("rupee")}<b>${rs(h.credit.limit)} credit available</b><span>${h.credit.days} days interest-free, based on your sales.</span></a>` : ""}
    ${h.trending.filter((x) => !x.stocked)[0] ? (() => { const x = h.trending.find((y) => !y.stocked); return `<a class="nudge" href="#/shop/stock">${icon("sparkle")}<b>“${esc(x.term)}” searches +${x.growthPct}%</b><span>Shoppers in Indore want it and you don't stock it yet.</span></a>`; })() : ""}
  </div>
  <section class="panel">
    <div class="panel__head"><h2>What happened</h2><span class="muted small">Everything you sent on WhatsApp</span></div>
    ${activity(d)}
  </section>`;
}

function orderCard(o, ctx, packable) {
  return `<article class="ocard">
    <div class="ocard__top"><b>${esc(o.customerName || "Customer")}</b><span class="muted small">${esc(o.customerArea || "")} · ${o.via === "shop-qr" ? "via your QR" : "BazaarVaani app"}</span>${statusChip(o.status)}</div>
    <ul class="ocard__lines">${o.lines.map((l) => `<li>${l.qty} × ${esc(l.title)}${l.variant ? ` <span class="variant">${esc(l.variant)}</span>` : ""}<span class="num">${rs(l.price * l.qty)}</span></li>`).join("")}</ul>
    <div class="ocard__foot"><span class="muted small">${icon("truck")} Slot ${esc(slotName(o, ctx))} · ${esc(dayWord(o.slot?.date))}</span>
      ${packable ? `<button class="btn btn--sm btn--primary" data-packed="${o.id}">${icon("check")}Mark packed</button>` : ""}</div>
  </article>`;
}

function activity(d) {
  const rows = d.activity.slice(0, 12).map((o) => {
    if (o.kind === "sale") return [icon("rupee"), o.billNumber ? `Bill ${o.billNumber} made by voice` : `Sale said by voice`, (o.sales || []).map((s) => `${s.qty} × ${s.title}`).join(", ") || "Couldn't tell which product", o.createdAt];
    if (o.channel === "auto-restock") return [icon("refresh"), o.status === "billed" ? "Auto-restock billed by Rangrez" : "Auto-restock sent after a bill",
      o.status === "billed" && o.stockIn ? `Stock added: ${o.stockIn.map((c) => `+${c.added} ${c.title}`).join(", ")}` : o.input?.text || "", o.billedAt || o.createdAt];
    if (o.kind === "listing") return [icon("sparkle"), `Cloud Studio listing`, `${o.listingTitle} at ${rs(o.listingPrice)}. Set stock and publish in Studio.`, o.createdAt];
    if (o.kind === "ready") return [icon("check"), `Orders packed`, `${(o.packed || []).length} order(s) handed to the rider`, o.createdAt];
    if (o.kind === "question") return [icon("question"), `Asked the wholesaler`, o.question || "", o.createdAt];
    if (o.status === "billed") return [icon("truck"), `Restock billed by Rangrez`, o.stockIn ? `Stock added: ${o.stockIn.map((c) => `+${c.added} ${c.title}`).join(", ")}` : `${o.lines?.length || 0} items, ${rs(o.totals?.grandTotal || 0)}`, o.billedAt || o.createdAt];
    return [icon("inbox"), `Restock order sent`, `${o.lines?.length || 0} items · waiting for the wholesaler to confirm`, o.createdAt];
  });
  return rows.length ? `<ol class="feed">${rows.map(([ic, a, b, at]) => `<li>${ic}<div><b>${esc(a)}</b><span>${esc(b)}</span></div><time>${esc(when(at))}</time></li>`).join("")}</ol>`
    : `<div class="empty small">Nothing yet. Try a sample on the shop's WhatsApp.</div>`;
}

// ------------------------------------------------------------------ stock
const stockFilter = { v: "all" };
function stock(ctx, d) {
  const h = d.home;
  const byId = Object.fromEntries(d.listings.map((l) => [l.id, l]));
  const dead = new Set(h.dead.map((x) => x.listingId));
  const re = new Set(h.reorder.map((x) => x.listingId));
  let rows = d.listings;
  if (stockFilter.v === "reorder") rows = rows.filter((l) => re.has(l.id));
  if (stockFilter.v === "dead") rows = rows.filter((l) => dead.has(l.id));
  if (stockFilter.v === "draft") rows = rows.filter((l) => l.status === "draft");
  const drafts = d.listings.filter((l) => l.status === "draft").length;
  return `
  <div class="grid grid--2">
    <section class="panel">
      <div class="panel__head"><h2>Reorder before it runs out</h2>${h.festival ? `<span class="chip chip--review">${esc(h.festival.name)} · demand ×${h.festival.boost}</span>` : ""}</div>
      ${h.reorder.length ? `<form data-restock>
        <div class="ledger__scroll"><table class="table table--tight reordertable"><thead><tr><th></th><th>Product</th><th class="num">In stock</th><th class="num">Next 2 weeks</th><th class="num">Order</th></tr></thead><tbody>
        ${h.reorder.map((r) => `<tr><td><input type="checkbox" ${byId[r.listingId]?.restockPending ? "" : "checked"} data-sku="${esc(r.skuId)}" aria-label="Include ${esc(r.title)}"></td><td>${esc(r.title)}<br><small class="muted">${byId[r.listingId]?.restockPending ? "Already ordered after a bill" : r.daysCover != null ? `lasts about ${Math.round(r.daysCover)} days` : ""}</small></td><td class="num">${r.stock}</td><td class="num">${r.forecast14}</td><td class="num"><input class="input input--num" type="number" min="1" value="${r.suggest}" data-qty="${esc(r.skuId)}" aria-label="Quantity of ${esc(r.title)}"></td></tr>`).join("")}
        </tbody></table></div>
        <button class="btn btn--primary" type="submit">${icon("send")}Send restock order to Rangrez</button>
        <p class="hint">Goes to the wholesaler as a normal WhatsApp order. When they confirm the bill, your stock goes up by itself.</p></form>`
        + (h.autoRestock ? `<p class="hint">${icon("refresh")} Auto-restock is on: when a bill leaves a product low, it is reordered by itself. <a href="#/shop/billing">Billing settings</a></p>` : "")
        : `<div class="empty small">${icon("check")}<strong>Stock looks fine for the next two weeks</strong></div>`}
    </section>
    <section class="panel">
      <div class="panel__head"><h2>What Indore is searching for</h2><span class="muted small">BazaarVaani searches, last 14 days</span></div>
      <ul class="trend">${h.trending.map((x) => `<li><b>${esc(x.term)}</b><span class="trend__bar"><i style="width:${Math.min(100, x.count / 1.5)}%"></i></span><span class="num ${x.growthPct >= 0 ? "up" : "down"}">${x.growthPct >= 0 ? "+" : ""}${x.growthPct}%</span>
        ${x.stocked ? `<span class="chip chip--billed">You stock it</span>` : x.skuId ? `<button class="btn btn--sm" data-addtrend="${esc(x.skuId)}">${icon("plus")}Order some</button>` : `<span class="chip">Not in catalogue</span>`}</li>`).join("") || `<li class="muted">No searches in your categories yet.</li>`}</ul>
    </section>
  </div>
  <section class="panel">
    <div class="panel__head"><h2>Your products</h2>
      <div class="segs" role="group" aria-label="Filter products">
        ${[["all", `All ${d.listings.length}`], ["reorder", `Reorder ${re.size}`], ["dead", `Not selling ${dead.size}`], ["draft", `Drafts ${drafts}`]].map(([v, l]) => `<button type="button" class="seg" data-filter="${v}" aria-pressed="${stockFilter.v === v}">${l}</button>`).join("")}
      </div></div>
    ${h.dead.length && stockFilter.v !== "draft" ? `<p class="hint">${rs(h.kpis.deadValue)} is stuck in products that haven't sold for 60+ days. A 20% sale puts them at the top of BazaarVaani for nearby shoppers.</p>` : ""}
    <div class="ledger__scroll"><table class="table stocktable">
      <thead><tr><th>Product</th><th class="num">Price</th><th class="num">Stock</th><th class="num">Sold 30d</th><th>Last sale</th><th>Online</th><th></th></tr></thead>
      <tbody>${rows.map((l) => stockRow(l, h, dead.has(l.id))).join("") || `<tr><td colspan="7" class="muted">Nothing here.</td></tr>`}</tbody>
    </table></div>
  </section>`;
}

function stockRow(l, h, isDead) {
  const st = h.fast.find((x) => x.listingId === l.id) || h.dead.find((x) => x.listingId === l.id) || h.reorder.find((x) => x.listingId === l.id);
  return `<tr class="${isDead ? "row--dead" : ""}" data-row="${l.id}">
    <td><div class="prodcell">${thumb(l)}<div><b>${esc(l.title)}</b><small class="muted">${esc(l.category)}${l.sizes?.length ? ` · ${esc(l.sizes.join(" "))}` : ""}</small></div></div></td>
    <td class="num"><input class="input input--num" type="number" min="1" value="${l.price}" data-edit="price" aria-label="Price">${l.discountPct ? `<small class="free">−${l.discountPct}% sale</small>` : ""}</td>
    <td class="num"><input class="input input--num" type="number" min="0" value="${l.stock}" data-edit="stock" aria-label="Stock">${l.restockPending ? `<small class="free">+${l.restockQty || ""} coming</small>` : ""}</td>
    <td class="num">${st ? st.sold30 : "—"}</td>
    <td>${isDead ? `<span class="chip chip--failed">${st?.daysSinceSale ?? "60+"} days ago</span>` : st ? (st.daysSinceSale === 0 ? "Today" : `${st.daysSinceSale} days ago`) : "—"}</td>
    <td>${l.status === "live" ? `<span class="chip chip--ready">Live</span>` : l.status === "draft" ? `<span class="chip chip--review">Draft</span>` : `<span class="chip">Offline</span>`}</td>
    <td class="rowact">${l.status === "draft" ? `<a class="btn btn--sm" href="#/shop/studio">Finish</a>` : isDead && !l.discountPct ? `<button class="btn btn--sm" data-sale="${l.id}">20% off</button>` : l.status === "live" ? `<button class="btn btn--sm btn--quiet" data-status="offline" data-id="${l.id}">Hide</button>` : `<button class="btn btn--sm" data-status="live" data-id="${l.id}">Go live</button>`}</td>
  </tr>`;
}

// ------------------------------------------------------------------ studio
const studioState = { result: null };
function studio(ctx, d) {
  const drafts = d.listings.filter((l) => l.status === "draft");
  const made = d.listings.filter((l) => l.studio && l.status !== "draft").slice(-6).reverse();
  const r = studioState.result;
  return `
  <div class="grid grid--2 studio">
    <section class="panel">
      <div class="panel__head"><h2>Photo to listing</h2></div>
      <p class="hint">Take a photo on the counter. Amazon Bedrock writes the listing in English and Hindi, and Amazon Nova Canvas removes the background.</p>
      <form data-studio class="studio__form">
        <label class="drop">${icon("camera")}<b>Choose or take a photo</b><span class="muted small">JPEG or PNG, up to 6 MB</span><input type="file" accept="image/*" capture="environment" name="photo"></label>
        <label class="field"><span>Note (optional)</span><input class="input" name="caption" placeholder="e.g. naya Anarkali, 749 rupaye"></label>
        <div class="studio__actions"><button class="btn btn--primary" type="submit">${icon("sparkle")}Make the listing</button><button class="btn" type="button" data-sample-photo>Try the sample photo</button></div>
      </form>
      <div id="studioBusy" class="processing" hidden><span class="typing"><i></i><i></i><i></i></span><span>Reading the photo… removing the background…</span></div>
    </section>
    <section class="panel">
      <div class="panel__head"><h2>${r ? "Check and publish" : drafts.length ? "Drafts to publish" : "Published from Studio"}</h2></div>
      ${r ? studioResult(r, ctx) : drafts.length ? drafts.map((l) => draftCard(l)).join("") : made.length ? `<div class="mini-grid">${made.map((l) => `<figure>${thumb(l, "thumb thumb--lg")}<figcaption>${esc(l.title)}<b>${rs(l.price)}</b></figcaption></figure>`).join("")}</div>` : `<div class="empty small">${icon("photo")}<strong>No listings yet</strong><span>Your first photo becomes a listing in under a minute.</span></div>`}
    </section>
  </div>`;
}

function draftCard(l) {
  return `<article class="draft" data-draft="${l.id}">${thumb(l, "thumb thumb--lg")}<div><b>${esc(l.title)}</b><span class="muted small">${l.stock ? `${l.stock} in stock` : "Add stock to publish"} · ${rs(l.price)}</span>
    <button class="btn btn--sm btn--primary" data-open-draft="${l.id}">Check and publish</button></div></article>`;
}

function studioResult(l, ctx) {
  const before = l.photo?.orig ? `<img src="${esc(l.photo.orig)}" alt="Original photo">` : l.art ? `<span class="artphoto">${artSvg(l.art, { backdrop: "shop" })}</span>` : "";
  const after = l.photo?.studio ? `<img src="${esc(l.photo.studio)}" alt="Studio photo">` : l.art && !l.photo?.orig ? artSvg(l.art) : l.photo?.orig ? `<img src="${esc(l.photo.orig)}" alt="">` : "";
  const meta = l.studioMeta || {};
  return `<div class="beforeafter"><figure><div class="ba ba--before">${before}</div><figcaption>Phone photo</figcaption></figure>
      <figure><div class="ba ba--after ${l.photo?.studio ? "ba--cut" : ""}">${after}</div><figcaption>${meta.backgroundRemoved ? "Studio photo" : meta.preview ? "Studio backdrop (background removal runs on AWS)" : "Background kept (Nova Canvas unavailable)"}</figcaption></figure></div>
    <form class="publish" data-publish="${l.id}">
      <label class="field"><span>Title</span><input class="input" name="title" value="${esc(l.title)}" maxlength="60"></label>
      <div class="grid grid--3"><label class="field"><span>Price ₹</span><input class="input" name="price" type="number" min="1" value="${l.price}"></label>
      <label class="field"><span>Stock</span><input class="input" name="stock" type="number" min="1" value="${l.stock || ""}" placeholder="How many?" required></label>
      <label class="field"><span>Category</span><input class="input" value="${esc(l.category)}" disabled></label></div>
      ${l.description ? `<p class="desc">${esc(l.description)}</p>` : ""}${l.descriptionHi ? `<p class="desc" lang="hi">${esc(l.descriptionHi)}</p>` : ""}
      <p class="muted small">${meta.engine === "bedrock" ? `Written by Amazon Bedrock (${esc(meta.model || "Nova")})` : "Written from your note and the catalogue"}${l.sizes?.length ? ` · Sizes ${esc(l.sizes.join(", "))}` : ""}</p>
      <div class="studio__actions"><button class="btn btn--primary" type="submit">${icon("check")}Publish on BazaarVaani</button><button class="btn btn--quiet" type="button" data-discard>Not now</button></div>
    </form>`;
}

// ------------------------------------------------------------------ money
function money(ctx, d) {
  const h = d.home, c = h.credit, s = h.shop;
  const link = `${location.origin}${location.pathname}#/bazaar/shop/${s.id}`;
  const online30 = h.weekly.slice(0, 4).reduce((a, w) => a + w.online, 0);
  const app = s.creditApplication;
  return `
  <div class="grid grid--2">
    <section class="panel credit">
      <div class="panel__head"><h2>Working capital</h2><span class="muted small">${esc(c.partner || "")}</span></div>
      ${c.eligible ? `<p class="credit__big">${rs(c.limit)}<small>for ${c.days} days, interest-free</small></p>
        <p>Fee ${c.feePct}% (${rs(c.fee)}), paid only if you use it. Buy stock for the season now and repay from sales.</p>
        ${app ? `<p class="chip chip--ready">Application ${esc(app.status)} · ${rs(app.amount)}</p>` : `<button class="btn btn--primary" data-apply="${c.limit}">${icon("rupee")}Apply for ${rs(c.limit)}</button>`}`
        : `<p class="credit__big credit__big--no">Not yet<small>Sell every week and pay the wholesaler on time to unlock credit.</small></p>`}
      <h3 class="subhead">Why this amount</h3>
      <ul class="factors">${c.factors.map((f) => `<li class="f--${f.grade}"><i aria-hidden="true"></i><b>${esc(f.label)}</b><span>${esc(f.detail)}</span></li>`).join("")}</ul>
      <p class="hint">Indicative offer from your BazaarVaani sales and wholesale bills. The lending partner decides and carries the risk; BazaarVaani earns a facilitation fee and never lends from its own money.</p>
    </section>
    <section class="panel">
      <div class="panel__head"><h2>Your shop's QR</h2></div>
      ${s.market?.live ? `<div class="qr"><div class="qr__code">${qrSvg ? qrSvg(link, { size: 180 }) : `<a class="qr__link" href="#/bazaar/shop/${s.id}">${esc(link)}</a>`}</div><div><p>Put this on the counter. Customers who scan it see your products on BazaarVaani and order for same-day delivery.</p>
        <p class="muted small">Orders through your QR are counted as yours${h.commission.pct ? "" : " and, until " + fmtDate(h.commission.freeUntil) + ", carry no commission"}.</p>
        <a class="btn btn--sm" href="#/bazaar/shop/${s.id}">${icon("box")}See your shop as a customer</a></div></div>`
        : `<div class="empty small"><strong>Join the marketplace to get your QR</strong></div>`}
      <h3 class="subhead">Online, last 30 days</h3>
      <dl class="facts"><div><dt>Online sales</dt><dd>${rs(online30)}</dd></div><div><dt>Commission</dt><dd>${h.commission.pct ? `${h.commission.pct}% · ${rs(online30 * h.commission.pct / 100)}` : `0% until ${esc(fmtDate(h.commission.freeUntil))}`}</dd></div>
      <div><dt>Delivery</dt><dd>BazaarVaani riders, ₹0 to you</dd></div><div><dt>Platform fee</dt><dd>₹${ctx.state.network?.platformFee ?? 15} per order, paid by the customer</dd></div></dl>
      <h3 class="subhead">Wholesaler khata</h3>
      <dl class="facts"><div><dt>Owed to Rangrez</dt><dd>${rs(s.outstanding)}</dd></div><div><dt>Credit line</dt><dd>${rs(s.creditLimit)}</dd></div></dl>
    </section>
  </div>`;
}

// ------------------------------------------------------------------ deliveries
function deliveries(ctx, d) {
  return `<section class="panel"><div class="panel__head"><h2>Today's rider trips in Indore</h2><span class="muted small">3-hour slots · up to ${ctx.state.network?.tripSize ?? 6} drops per trip</span></div><div id="trips"><div class="empty small">Loading trips…</div></div></section>`;
}

async function drawTrips(root, ctx) {
  const el = root.querySelector("#trips");
  if (!el) return;
  const { slots } = await ctx.state.api.batches();
  if (!slots.length) { el.innerHTML = `<div class="empty small">No deliveries today yet.</div>`; return; }
  el.innerHTML = slots.map((s) => `<div class="slot"><h3>${esc(s.label)} <span class="muted small">${s.orders} orders · ${s.trips.length} trip${s.trips.length > 1 ? "s" : ""}</span></h3>
    ${s.trips.map((t) => `<article class="trip trip--${t.status}"><div class="trip__head"><b>${icon("truck")} ${esc(t.rider)}</b><span class="chip ${t.status === "ready" ? "chip--ready" : t.status === "out" ? "chip--working" : t.status === "done" ? "chip--billed" : "chip--review"}">${({ waiting: "Waiting for packing", ready: "Ready to go", out: "On the road", done: "Done" })[t.status]}</span>
      <span class="trip__km">${t.km} km <small>vs ${t.soloKm} km one by one · saves ${Math.max(0, Math.round(100 - (100 * t.km) / t.soloKm))}%</small></span></div>
      <ol class="route">${t.stops.map((st) => `<li class="route__${st.type}">${st.type === "pickup" ? `Pick up at <b>${esc(st.shop)}</b>` : `Drop for <b>${esc(st.customer)}</b>`}<span class="muted">${esc(st.area)}</span>${st.type === "drop" ? (() => { const dr = t.drops.find((x) => x.orderId === st.orderId); return `${statusChip(dr.status)}${dr.status !== "delivered" ? `<button class="btn btn--sm btn--quiet" data-advance="${st.orderId}" title="Demo: move this order to its next step">Next step</button>` : ""}`; })() : ""}</li>`).join("")}</ol></article>`).join("")}</div>`).join("");
}

// ------------------------------------------------------------------ events
function bind(root, ctx, sub, reload, signal) {
  const { state } = ctx;
  const api = state.api, rid = state.shopId;
  root.querySelector("#shopPick")?.addEventListener("change", (e) => { state.shopId = e.target.value; state.phoneRetailer = e.target.value; studioState.result = null; data = null; ctx.rerender(); });
  root.querySelector("[data-join]")?.addEventListener("click", async () => { await api.joinMarket(rid); await ctx.refreshMaster(); toast("Welcome to BazaarVaani. Your products are live."); reload(); });
  root.addEventListener("click", async (e) => {
    if (!location.hash.startsWith("#/shop")) return;
    const b = e.target.closest("button,a"); if (!b || !root.contains(b)) return;
    try {
      if (b.dataset.packed) { await api.packed(rid, b.dataset.packed); toast("Marked packed. The rider will pick it up in the slot."); return reload(); }
      if (b.dataset.filter) { stockFilter.v = b.dataset.filter; return reload(); }
      if (b.dataset.sale) { await api.updateListing(rid, b.dataset.sale, { discountPct: 20, status: "live" }); toast("20% sale is live on BazaarVaani"); return reload(); }
      if (b.dataset.status) { await api.updateListing(rid, b.dataset.id, { status: b.dataset.status }); return reload(); }
      if (b.dataset.addtrend) {
        const sku = ctx.sku(b.dataset.addtrend);
        const res = await api.restock(rid, { items: [{ skuId: sku.id, qty: sku.caseSize || 5 }] });
        toast(`Order for ${sku.caseSize || 5} × ${sku.name} sent to Rangrez`);
        return ctx.go(`#/orders/${res.order.id}`);
      }
      if (b.dataset.apply) { await api.creditApply(rid, Number(b.dataset.apply)); toast("Sent to the lending partner. They usually reply within a day."); return reload(); }
      if (b.dataset.advance) { await api.advanceOrder(b.dataset.advance); return drawTrips(root, ctx); }
      if (b.dataset.openDraft) { studioState.result = data.listings.find((l) => l.id === b.dataset.openDraft); return reload(); }
      if (b.hasAttribute("data-discard")) { studioState.result = null; return reload(); }
      if (b.hasAttribute("data-sample-photo")) {
        const sample = state.samples.find((s) => s.kind === "product");
        return makeListing(root, ctx, reload, { photo: state.api.mode === "live" ? await shopPhoto(sample.art) : null, caption: sample.text, art: sample.art });
      }
    } catch (err) { toast(err.message, true); }
  }, { signal });
  root.querySelector("[data-logsale]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const { bill, restock, listing } = await api.shopSale(rid, { listingId: f.get("listingId"), qty: Number(f.get("qty")) });
      toast(`Bill ${bill.number} saved. ${listing.title}: ${listing.stock} left`);
      await reload();
      if (restock) openReceipt(ctx, bill, { restock });
    } catch (err) { toast(err.message, true); }
  });
  root.querySelector("[data-restock]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const items = [...e.target.querySelectorAll("[data-sku]")].filter((c) => c.checked).map((c) => ({ skuId: c.dataset.sku, qty: Number(e.target.querySelector(`[data-qty="${c.dataset.sku}"]`).value) }));
    if (!items.length) return toast("Pick at least one product.", true);
    try { const res = await api.restock(rid, { items }); toast("Restock order sent to Rangrez"); ctx.go(`#/orders/${res.order.id}`); } catch (err) { toast(err.message, true); }
  });
  root.querySelectorAll("[data-edit]").forEach((inp) => inp.addEventListener("change", async () => {
    const id = inp.closest("[data-row]").dataset.row;
    try { await api.updateListing(rid, id, { [inp.dataset.edit]: Number(inp.value) }); toast("Saved"); } catch (err) { toast(err.message, true); }
  }));
  root.querySelector("[data-studio]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target.photo.files[0];
    if (!f) return toast("Choose a photo first, or try the sample photo.", true);
    try { const img = await compressImage(f); makeListing(root, ctx, reload, { photo: `data:${img.mime};base64,${img.base64}`, caption: e.target.caption.value }); } catch (err) { toast(err.message, true); }
  });
  root.querySelector("[data-publish]")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api.updateListing(rid, e.target.dataset.publish, { title: f.get("title"), price: Number(f.get("price")), stock: Number(f.get("stock")), status: "live" });
      studioState.result = null; toast("Published. It's live for shoppers nearby."); reload();
    } catch (err) { toast(err.message, true); }
  });
  if (sub === "deliveries") drawTrips(root, ctx).catch((err) => toast(err.message, true));
}

async function makeListing(root, ctx, reload, payload) {
  const busy = root.querySelector("#studioBusy");
  if (busy) busy.hidden = false;
  try {
    const { listing } = await ctx.state.api.studio(ctx.state.shopId, payload);
    studioState.result = listing;
    toast("Listing ready. Check it and publish.");
    reload();
  } catch (err) { if (busy) busy.hidden = true; toast(err.message, true); }
}
