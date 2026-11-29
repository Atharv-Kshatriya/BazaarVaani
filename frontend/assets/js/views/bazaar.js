// The customer side of BazaarVaani: browse nearby shops, order, pick a 3-hour
// delivery slot and track it. Shops are the fulfilment points.
import { esc, icon, rs, when, toast } from "../ui.js";
import { productPic, scenePic } from "../images.js";
import { productCard, badgesFor } from "../cards.js";
import { openVoiceSearch } from "../voicesearch.js";

const CATS = ["Ethnic wear", "Western & daily wear", "Jewellery", "Footwear", "Home decor", "Kids"];
const TINT = { "Ethnic wear": "ethnic", "Western & daily wear": "western", Jewellery: "jewellery", Footwear: "footwear", "Home decor": "home", Kids: "kids" };
const view = { q: "", category: "", maxPrice: null, minOff: 0, sort: "", studio: false, said: "", data: null, item: null, size: null, slot: null, pay: "upi", via: "app" };
let ac = null;

/** Set the search or category before opening the storefront (used by the home page). */
export function presetBazaar({ q = "", category = "", maxPrice = null, minOff = 0, sort = "", studio = false, said = "" } = {}) {
  Object.assign(view, { q, category, maxPrice, minOff, sort, studio, said });
}

export const bazaarTitle = (sub) => ({ cart: "Your cart", orders: "My orders", wishlist: "Wishlist" })[sub?.split("/")[0]] || "BazaarVaani";

export async function renderBazaar(root, ctx, arg = "") {
  const [sub, id] = String(arg || "").split("/");
  const { state } = ctx;
  state.cart ||= { shopId: null, lines: [] };
  ac?.abort();
  ac = new AbortController();
  const signal = ac.signal;
  const shell = (inner) => `<div class="page bazaar">${inner}</div>`;
  try {
    if (sub === "cart") { root.innerHTML = shell(await cart(ctx)); }
    else if (sub === "wishlist") { root.innerHTML = shell(await wishlist(ctx)); }
    else if (sub === "orders") { root.innerHTML = shell(await orders(ctx)); }
    else if (sub === "item") { root.innerHTML = shell(await item(ctx, id)); }
    else if (sub === "shop") { view.via = "shop-qr"; root.innerHTML = shell(await shopPage(ctx, id)); }
    else { root.innerHTML = shell(await home(ctx)); }
  } catch (e) { root.innerHTML = shell(`<div class="empty">${icon("alert")}<strong>${esc(e.message)}</strong></div>`); return; }
  bind(root, ctx, sub, id, signal);
}

const TINT_OF = (c) => TINT[c] || "ethnic";
const wished = (ctx, id) => !!ctx.state.wish?.has(id);
const cards = (ctx, items, ranked = false) => items.map((i, k) => productCard(i, { rank: ranked ? k : 99, wished: wished(ctx, i.id) })).join("");
const offOf = (i) => i.discountPct || (i.mrp > i.price ? Math.round(100 - (100 * i.price) / i.mrp) : 0);

function applyFilters(items) {
  let out = items;
  if (view.maxPrice) out = out.filter((i) => i.price <= view.maxPrice);
  if (view.minOff) out = out.filter((i) => offOf(i) >= view.minOff);
  if (view.studio) out = out.filter((i) => i.studio || i.photo);
  if (view.sort === "new") out = [...out].sort((a, b) => String(b.listedAt || "").localeCompare(String(a.listedAt || "")));
  return out;
}

async function home(ctx) {
  const d = (view.data = await ctx.state.api.market({ q: view.q || undefined, category: view.category || undefined }));
  const slot = d.slots[0];
  const items = applyFilters(d.items);
  const filtered = view.q || view.category || view.maxPrice || view.minOff || view.sort || view.studio;
  const chips = [
    view.said ? ["said", `${icon("mic")}You said “${esc(view.said)}”`] : null,
    view.q && !view.said ? ["q", `“${esc(view.q)}”`] : null,
    view.category ? ["category", esc(view.category)] : null,
    view.maxPrice ? ["maxPrice", `Under ${rs(view.maxPrice)}`] : null,
    view.minOff ? ["minOff", view.minOff > 1 ? `${view.minOff}% off or more` : "On sale"] : null,
    view.sort === "new" ? ["sort", "Newest first"] : null,
    view.studio ? ["studio", "From Cloud Studio"] : null,
  ].filter(Boolean);
  return `
  <section class="vbanner">
    <div class="vbanner__copy">
      <h2>Say it, don't type it.</h2>
      <p>Tap the mic and ask in Hindi, Hinglish or English. ${slot ? `Order now for <b>${esc(slot.day.toLowerCase())}, ${esc(slot.label)}</b>.` : ""}</p>
      <div class="vbanner__tries">${d.trending.slice(0, 5).map((t) => `<button class="chip" data-term="${esc(t.term)}">${icon("search")}${esc(t.term)}<small>+${Math.round((100 * (t.count - t.prev)) / Math.max(1, t.prev))}%</small></button>`).join("")}</div>
    </div>
    <button class="vbanner__mic" data-voice aria-label="Search by voice">${icon("mic")}<span>Tap to speak</span></button>
  </section>
  <nav class="cats" aria-label="Categories">${["", ...CATS].map((c) => `<button data-cat="${esc(c)}" aria-pressed="${view.category === c && !view.q}">${c ? scenePic(TINT_OF(c), { cls: "cats__pic", w: 180, h: 180 }) : `<span class="cats__pic cats__pic--all">${icon("grid")}</span>`}${esc(c === "Western & daily wear" ? "Western" : c || "All")}</button>`).join("")}</nav>
  ${chips.length ? `<div class="fchips">${chips.map(([k, label]) => `<button class="fchip" data-clear="${k}">${label}${icon("x")}</button>`).join("")}<button class="fchip fchip--reset" data-clear="all">Clear all</button></div>` : ""}
  ${!filtered ? `<div class="secthead"><h3>Shops near you</h3><span class="muted">Every order is packed by the shop itself</span></div><div class="shoprow">${d.shops.map((s, k) => `<a class="shopchip" href="#/bazaar/shop/${s.id}"><span style="background:${["#0f9d96", "#f47a1f", "#ef5a3c", "#2f55a4", "#7a4bb3", "#16794f", "#c98208"][k % 7]}">${esc(s.name.slice(0, 1))}</span><b>${esc(s.name)}</b><small>${esc(s.area)}</small></a>`).join("")}</div>` : ""}
  <div class="secthead"><h3>${view.q ? `Results for “${esc(view.q)}”` : view.category ? esc(view.category) : view.sort === "new" ? "New arrivals" : view.maxPrice || view.minOff ? "Deals" : "Selling fast in Indore"}</h3><span class="muted">${items.length} items</span></div>
  ${items.length ? `<div class="pgrid">${cards(ctx, items, !filtered)}</div>` : `<div class="empty">${icon("box")}<strong>Nothing found</strong><span>Try another word, like “kurti” or “jhumka”, or clear the filters.</span></div>`}`;
}

async function wishlist(ctx) {
  const ids = [...(ctx.state.wish || [])];
  if (!ids.length) return `<div class="empty">${icon("heart")}<strong>Your wishlist is empty</strong><span>Tap the heart on any product to save it here.</span><a class="btn btn--primary" href="#/bazaar">Browse products</a></div>`;
  const d = await ctx.state.api.market({});
  const items = d.items.filter((i) => ctx.state.wish.has(i.id));
  return `<div class="secthead"><h2>Your wishlist</h2><span class="muted">${items.length} saved</span></div><div class="pgrid">${cards(ctx, items)}</div>`;
}

async function shopPage(ctx, id) {
  const d = await ctx.state.api.market({ shop: id });
  const s = d.shops.find((x) => x.id === id);
  if (!s) throw new Error("This shop is not on BazaarVaani yet.");
  return `<section class="shopbanner"><span class="shopbanner__mark">${esc(s.name.slice(0, 1))}</span><div><h2>${esc(s.name)}</h2><p>${esc(s.area)}, ${esc(d.network.city)} · ${esc((s.categories || []).join(", "))}</p>
    <p class="muted small">You came from the shop's QR. Orders reach ${esc(s.owner?.split(" ")[0] || "the owner")} on WhatsApp; a BazaarVaani rider delivers in your slot.</p></div></section>
    <div class="pgrid">${cards(ctx, d.items)}</div>`;
}

async function item(ctx, id) {
  const d = view.data && view.data.items.find((x) => x.id === id) ? view.data : await ctx.state.api.market({ shop: id.split("-")[0] });
  const i = d.items.find((x) => x.id === id);
  if (!i) throw new Error("This product is no longer listed.");
  view.item = i;
  view.size = i.sizes.length ? (i.sizes.includes(view.size) ? view.size : i.sizes[Math.min(1, i.sizes.length - 1)]) : null;
  return `<a class="back" href="#/bazaar">${icon("back")}All products</a>
  <div class="pdp">
    <div class="pdp__img">${productPic(i, { w: 1000, h: 1000, eager: true })}
      <span class="pc__badges">${badgesFor(i).map(([k, t]) => `<em class="badge badge--${k}">${esc(t)}</em>`).join("")}</span></div>
    <div class="pdp__info">
      <a class="pdp__shop" href="#/bazaar/shop/${i.shopId}">${esc(i.shopName)} · ${esc(i.area)}</a>
      <h2>${esc(i.title)}</h2>
      <p class="pdp__price"><b>${rs(i.price)}</b>${i.mrp > i.price ? `<s>${rs(i.mrp)}</s><span class="free">${Math.round(100 - (100 * i.price) / i.mrp)}% off</span>` : ""}<small>incl. GST</small></p>
      ${i.sizes.length ? `<fieldset class="sizes"><legend>Size</legend>${i.sizes.map((s) => `<button type="button" data-size="${esc(s)}" aria-pressed="${s === view.size}">${esc(s)}</button>`).join("")}</fieldset>` : ""}
      ${i.colors.length ? `<p class="muted small">Colour: ${esc(i.colors.join(", "))}</p>` : ""}
      ${i.description ? `<p>${esc(i.description)}</p>` : ""}${i.descriptionHi ? `<p lang="hi" class="muted">${esc(i.descriptionHi)}</p>` : ""}
      <p class="stockline">${i.available > 0 ? `${icon("check")} In stock at the shop · delivered ${esc(d.slots[0]?.day.toLowerCase() || "today")} ${esc(d.slots[0]?.label || "")}` : `${icon("alert")} Sold out online`}</p>
      <div class="pdp__buy"><button class="btn btn--primary btn--lg" data-add ${i.available > 0 ? "" : "disabled"}>${icon("bag")}Add to cart</button>
        <button class="btn btn--lg pdp__wish" data-wish="${esc(i.id)}" aria-pressed="${wished(ctx, i.id)}">${icon("heart")}<span>${wished(ctx, i.id) ? "Saved" : "Wishlist"}</span></button></div>
      <p class="hint">Same-day delivery in 3-hour slots. Open-box check at your door; exchange at the shop.</p>
    </div>
  </div>`;
}

async function cart(ctx) {
  const { state } = ctx;
  const c = state.cart;
  if (!c.lines.length) return `<div class="empty">${icon("bag")}<strong>Your cart is empty</strong><span>Find something you love, or just say it.</span><div style="display:flex;gap:8px;justify-content:center"><a class="btn btn--primary" href="#/bazaar">Browse products</a><button class="btn" data-voice>${icon("mic")}Voice search</button></div></div>`;
  const d = await state.api.market({ shop: c.shopId });
  view.slot = view.slot && d.slots.find((s) => s.date === view.slot.date && s.index === view.slot.index) ? view.slot : d.slots[0];
  const shop = d.shops.find((s) => s.id === c.shopId);
  const items = c.lines.reduce((a, l) => a + l.price * l.qty, 0), fee = d.network.platformFee || 0;
  return `<div class="grid grid--2 cartgrid">
    <section class="panel"><div class="panel__head"><h2>From ${esc(shop?.name || "")}</h2><span class="muted small">${esc(shop?.area || "")}</span></div>
      <ul class="clines">${c.lines.map((l, k) => `<li>${productPic({ skuId: l.skuId, art: l.art, photo: l.photo, title: l.title }, { cls: "thumb", w: 160, h: 160 })}<div><b>${esc(l.title)}</b>${l.variant ? `<small class="muted">Size ${esc(l.variant)}</small>` : ""}</div>
        <div class="qtybox"><button type="button" data-q="${k}" data-d="-1" aria-label="One less">−</button><span>${l.qty}</span><button type="button" data-q="${k}" data-d="1" aria-label="One more">+</button></div><b class="num">${rs(l.price * l.qty)}</b></li>`).join("")}</ul>
    </section>
    <section class="panel"><div class="panel__head"><h2>Delivery slot</h2></div>
      <div class="slots" role="radiogroup" aria-label="Delivery slot">${d.slots.map((s) => `<button type="button" role="radio" aria-checked="${s.date === view.slot?.date && s.index === view.slot?.index}" data-slot="${s.date}|${s.index}"><b>${esc(s.day)}</b>${esc(s.label)}</button>`).join("")}</div>
      <p class="hint">Riders batch nearby orders into one trip, so we deliver in 3-hour slots instead of 10 minutes. That keeps delivery free for the shop.</p>
      <div class="segs" role="group" aria-label="Payment">${[["upi", "UPI on delivery"], ["cod", "Cash on delivery"]].map(([v, l]) => `<button type="button" class="seg" data-pay="${v}" aria-pressed="${view.pay === v}">${l}</button>`).join("")}</div>
      <dl class="sum"><div><dt>Items</dt><dd>${rs(items)}</dd></div><div><dt>Platform fee</dt><dd>${rs(fee)}</dd></div><div><dt>Delivery</dt><dd>Free</dd></div><div class="sum__total"><dt>To pay</dt><dd>${rs(items + fee)}</dd></div></dl>
      <button class="btn btn--primary btn--lg btn--block" data-place>${icon("check")}Place order</button>
    </section></div>`;
}

const dayWord = (d) => {
  if (!d) return "";
  const t = new Date().toLocaleDateString("en-CA"), tm = new Date(Date.now() + 864e5).toLocaleDateString("en-CA");
  return d === t ? "today" : d === tm ? "tomorrow" : new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};
const STEPS = [["placed", "Order placed"], ["packed", "Packed at the shop"], ["out", "With the rider"], ["delivered", "Delivered"]];
async function orders(ctx) {
  const { orders: list } = await ctx.state.api.myOrders(ctx.state.customerId);
  if (!list.length) return `<div class="empty">${icon("truck")}<strong>No orders yet</strong><a class="btn" href="#/bazaar">Start shopping</a></div>`;
  const slotH = ctx.state.network?.slotHours || [[10, 13], [13, 16], [16, 19], [19, 22]];
  const f = (h) => `${((h - 1) % 12) + 1}${h < 12 ? "am" : "pm"}`;
  return `<div class="olist">${list.slice(0, 12).map((o) => {
    const at = STEPS.findIndex(([s]) => s === o.status);
    const h = slotH[o.slot?.index ?? 0];
    return `<article class="panel otrack"><div class="otrack__head"><b>${esc(o.shopName)}</b><span class="muted small">#${esc(o.id.slice(-5))}${o.billNumber ? ` · Bill ${esc(o.billNumber)}` : ""} · ${esc(when(o.createdAt))}</span><b class="num">${rs(o.totals?.grandTotal || 0)}</b></div>
      <p class="small">${o.lines.map((l) => `${l.qty} × ${esc(l.title)}${l.variant ? ` (${esc(l.variant)})` : ""}`).join(", ")}</p>
      <ol class="tracker">${STEPS.map(([s, label], k) => `<li class="${k <= at ? "done" : ""} ${k === at ? "now" : ""}">${label}</li>`).join("")}</ol>
      <p class="muted small">Slot ${esc(dayWord(o.slot?.date))} ${h ? `${f(h[0])}–${f(h[1])}` : ""} · ${o.payment === "cod" ? "Cash" : "UPI"} on delivery
      ${o.status !== "delivered" ? `<button class="btn btn--sm btn--quiet" data-advance="${o.id}" title="Demo: move this order to its next step">Next step (demo)</button>` : ""}</p></article>`;
  }).join("")}</div>`;
}

function bind(root, ctx, sub, id, signal) {
  const { state } = ctx;
  root.addEventListener("click", async (e) => {
    if (!location.hash.startsWith("#/bazaar")) return;
    const b = e.target.closest("button"); if (!b || !root.contains(b)) return;
    try {
      if (b.dataset.wish) { e.preventDefault(); ctx.toggleWish(b.dataset.wish); const on = state.wish.has(b.dataset.wish);
        root.querySelectorAll(`[data-wish="${b.dataset.wish}"]`).forEach((x) => { x.setAttribute("aria-pressed", String(on)); const sp = x.querySelector("span"); if (sp) sp.textContent = on ? "Saved" : "Wishlist"; });
        if (sub === "wishlist" && !on) ctx.rerender();
        return; }
      if (b.hasAttribute("data-voice")) return openVoiceSearch(ctx);
      if (b.dataset.clear) {
        if (b.dataset.clear === "all") presetBazaar({});
        else { if (b.dataset.clear === "said") { view.said = ""; view.q = ""; } else view[b.dataset.clear] = b.dataset.clear === "maxPrice" ? null : b.dataset.clear === "minOff" ? 0 : b.dataset.clear === "studio" ? false : ""; }
        return ctx.rerender(); }
      if (b.dataset.term) { presetBazaar({ q: b.dataset.term }); return ctx.rerender(); }
      if (b.dataset.cat !== undefined) { presetBazaar({ category: b.dataset.cat }); return ctx.rerender(); }
      if (b.dataset.size) { view.size = b.dataset.size; root.querySelectorAll("[data-size]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); return; }
      if (b.hasAttribute("data-add")) {
        const i = view.item;
        if (state.cart.shopId && state.cart.shopId !== i.shopId && state.cart.lines.length) {
          if (!b.dataset.confirm) { b.dataset.confirm = "1"; b.innerHTML = `${icon("alert")}Your cart has items from another shop. Tap again to replace them`; return; }
          state.cart = { shopId: null, lines: [] };
        }
        state.cart.shopId = i.shopId;
        const ex = state.cart.lines.find((l) => l.listingId === i.id && l.variant === view.size);
        if (ex) ex.qty = Math.min(ex.qty + 1, i.available); else state.cart.lines.push({ listingId: i.id, skuId: i.skuId, title: i.title, price: i.price, qty: 1, variant: view.size, art: i.art, photo: i.photo?.studio || i.photo?.orig || null, available: i.available });
        toast(`Added to cart: ${i.title}`);
        ctx.refreshHeader?.();
        return ctx.go("#/bazaar/cart");
      }
      if (b.dataset.q) {
        const l = state.cart.lines[Number(b.dataset.q)];
        l.qty += Number(b.dataset.d);
        if (l.qty > l.available) { l.qty = l.available; toast(`Only ${l.available} available online`, true); }
        if (l.qty <= 0) state.cart.lines.splice(Number(b.dataset.q), 1);
        if (!state.cart.lines.length) state.cart.shopId = null;
        ctx.refreshHeader?.();
        return ctx.rerender();
      }
      if (b.dataset.slot) { const [date, index] = b.dataset.slot.split("|"); view.slot = { date, index: Number(index) }; root.querySelectorAll("[data-slot]").forEach((x) => x.setAttribute("aria-checked", String(x === b))); return; }
      if (b.dataset.pay) { view.pay = b.dataset.pay; root.querySelectorAll("[data-pay]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); return; }
      if (b.hasAttribute("data-place")) {
        b.disabled = true;
        const { order } = await state.api.placeOrder({ customerId: state.customerId, shopId: state.cart.shopId, via: view.via, payment: view.pay,
          slot: view.slot, lines: state.cart.lines.map((l) => ({ listingId: l.listingId, qty: l.qty, variant: l.variant })) });
        state.cart = { shopId: null, lines: [] };
        ctx.refreshHeader?.();
        toast(`Order placed with ${order.shopName}. The shop got it on WhatsApp.`);
        document.dispatchEvent(new CustomEvent("bazaarvaani:thread", { detail: order.shopId }));
        return ctx.go("#/bazaar/orders");
      }
      if (b.dataset.advance) { await state.api.advanceOrder(b.dataset.advance); return ctx.rerender(); }
    } catch (err) { b.disabled = false; toast(err.message, true); }
  }, { signal });
}
