// Preview (on-device) versions of the shop and marketplace endpoints. Mixed
// into DemoApi; mirrors backend handlers/api.py (shops/*, market/*).
import { Catalog, localParse, normalize } from "./matcher.js";
import { analyze, addToSeries, parseSale, priceOf, todayIso, intentOf } from "./shop.js";
import { slots, batches, buildCustomerOrder, commissionFor, nextStatus, totals } from "./market.js";
import { inr } from "./billing.js";
import { buildBill, billNumber, billSummary, restockCandidates, restockText } from "./retail.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const nowIso = () => new Date().toISOString();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const newId = (p = "") => `${p}${Date.now().toString(36).toUpperCase()}${(n++ % 1296).toString(36).toUpperCase().padStart(2, "0")}`;
const first = (r) => (r.owner || r.name || "").split(" ")[0] || "Bhai";

const NAMED = { Red: "#b3261e", Maroon: "#7b1e2b", Pink: "#e8618c", "Rani pink": "#d81b60", Orange: "#e07a2e", Mustard: "#d4a72c", Yellow: "#f2c94c",
  Green: "#2e8b57", Teal: "#1d6f8c", Blue: "#2b5fa8", Navy: "#1f2a44", Purple: "#7b2fa0", Black: "#222222", White: "#f4f4f4", Grey: "#8a8f98",
  Brown: "#8b5a2b", Tan: "#c98b4a", Beige: "#e3d3b5", Golden: "#d4a72c", Silver: "#a9adb5" };
export function colourName(hex) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r, g, b] = p(hex);
  let best = ["", 1e9];
  for (const [name, h] of Object.entries(NAMED)) { const [x, y, z] = p(h); const d = (r - x) ** 2 + (g - y) ** 2 + (b - z) ** 2; if (d < best[1]) best = [name, d]; }
  return best[0];
}

export function freshMarket(seed, shift, today, retailers) {
  const dayShift = Math.round(shift / 86400000);
  const shiftDate = (d) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + dayShift); return x.toISOString().slice(0, 10); };
  for (const r of retailers) if (r.market?.since) r.market.since = shiftDate(r.market.since);
  const listings = seed.listings.map((l) => ({ ...clone(l), listedAt: new Date(new Date(l.listedAt).getTime() + shift).toISOString(), series: { ...l.series, end: today } }));
  const custs = Object.fromEntries(seed.customers.map((c) => [c.id, c]));
  const shops = Object.fromEntries(retailers.map((r) => [r.id, r]));
  const customerOrders = seed.customerOrders.map((o) => {
    const c = custs[o.customerId] || {}, s = shops[o.shopId] || {};
    const lines = o.lines.map((l) => ({ ...l, gst: l.listingId && /JHUMKA|NECK|BANGLE|PAYAL|TIKKA/.test(listings.find((x) => x.id === l.listingId)?.skuId || "") ? 3 : 5 }));
    return { ...clone(o), lines, createdAt: new Date(new Date(o.createdAt).getTime() + shift).toISOString(), slot: { ...o.slot, date: shiftDate(o.slot.date) },
      customerName: c.name, customerArea: c.area, shopName: s.name, shopArea: s.area, totals: totals(lines, seed.network), seeded: true };
  });
  customerOrders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { network: { ...seed.network }, listings, customers: clone(seed.customers), customerOrders, sales: [], trends: {} };
}

const SHOP_KINDS = new Set(["sale", "listing", "ready"]);
export const isShopKind = (o) => SHOP_KINDS.has(o.kind);

export const shopMethods = {
  _shop(id) { const r = this.db.retailers.find((x) => x.id === id); if (!r) throw new Error("That shop is not on BazaarVaani."); return r; },
  _listing(rid, lid) { const l = this.db.listings.find((x) => x.id === lid && x.shopId === rid); if (!l) throw new Error("That product is not in this shop."); return l; },
  _searches() { return this.seed.searches.map((s) => ({ ...s, count: s.count + (this.db.trends[s.term] || 0) })); },
  _publicListing(l) {
    const shop = this.db.retailers.find((r) => r.id === l.shopId) || {};
    return { id: l.id, shopId: l.shopId, skuId: l.skuId, listedAt: l.listedAt, shopName: shop.name, area: shop.area, title: l.title, category: l.category, price: priceOf(l), mrp: l.mrp,
      discountPct: l.discountPct || 0, sizes: l.sizes || [], colors: l.colors || [], unit: l.unit || "pc", art: l.art, photo: l.photo ? { studio: l.photo.studio, orig: l.photo.orig } : null,
      description: l.description || "", descriptionHi: l.descriptionHi || "", available: Math.max(0, Number(l.stock || 0) - (this.db.network.safetyBuffer ?? 3)), studio: !!l.studio };
  },
  _recordSale(rid, l, qty, price, channel, orderId) {
    addToSeries(l, qty, channel, todayIso());
    l.stock = Math.max(0, Number(l.stock || 0) - qty);
    l.lastSoldAt = nowIso();
    const s = { id: newId("s"), shopId: rid, listingId: l.id, title: l.title, qty, price, amount: price * qty, channel, orderId: orderId || null, at: nowIso() };
    this.db.sales.unshift(s);
    return s;
  },
  _stockIn(r, order) {
    const changes = [];
    for (const line of order.lines || []) {
      const sku = this.db.catalog.find((s) => s.id === line.skuId) || {};
      const qty = Number(line.qty || 0) + Number(line.freeQty || 0);
      let l = this.db.listings.find((x) => x.shopId === r.id && x.skuId === line.skuId);
      if (!l) {
        l = { id: `${r.id}-${newId().slice(-5)}`, shopId: r.id, skuId: sku.id, title: sku.name, category: sku.category, price: Math.round((sku.mrp * 0.9) / 10) * 10 - 1,
          mrp: sku.mrp, stock: 0, sizes: sku.sizes || [], colors: sku.colors || [], unit: sku.unit || "pc", art: sku.art, status: "draft", listedAt: nowIso(),
          studio: false, description: "", discountPct: 0, photo: null, series: {} };
        this.db.listings.push(l);
      }
      l.stock = Number(l.stock || 0) + qty;
      delete l.restockPending; delete l.restockAt; delete l.restockDay; delete l.restockQty;
      changes.push({ listingId: l.id, title: l.title, added: qty, stock: l.stock, new: l.status === "draft" });
    }
    return changes;
  },
  async _shopAction(o, r, want, src) {
    o.kind = want;
    if (want === "sale") {
      const sold = parseSale(src, this.db.listings.filter((l) => l.shopId === r.id), this.db.catalog);
      const lines = sold.filter((x) => Number(x.listing.stock || 0) > 0)
        .map((x) => ({ listingId: x.listing.id, qty: Math.min(x.qty, Math.max(1, Number(x.listing.stock || 0))), price: x.price, variant: x.variant }));
      let bill = null, restock = null;
      if (lines.length) [bill, restock] = this._makeBill(r, lines, { payment: "cash", by: "voice" });
      o.sales = bill ? bill.lines.map((x) => ({ listingId: x.listingId, title: x.title, qty: x.qty, price: x.price, variant: x.variant })) : [];
      o.status = o.sales.length ? "logged" : "review";
      if (bill) Object.assign(o, { billId: bill.id, billNumber: bill.number, restock });
      const body = o.sales.map((x) => `• ${x.title}${x.variant ? ` (${x.variant})` : ""} × ${x.qty} — ₹${inr(x.price * x.qty)}`).join("\n");
      const more = restock ? `\n🔁 Stock kam ho raha tha, isliye wholesaler ko order bhej diya: ${restock.items.map((it) => `${it.qty} × ${it.title}`).join(", ")}` : "";
      this._msg(r.id, "out", "text", o.sales.length ? `🧾 Bill ${bill.number}: ${first(r)} ji, bikri likh li:\n${body}\n*Kul ₹${inr(o.sales.reduce((a, x) => a + x.price * x.qty, 0))}*. Stock bhi kam kar diya.${more}`
        : `${first(r)} ji, samajh nahi aaya kaunsa maal bika. Aise boliye: "do rayon kurti 599 wali bik gayi".`);
    } else if (want === "ready") {
      const packed = this.db.customerOrders.filter((x) => x.shopId === r.id && x.status === "placed");
      for (const x of packed) { x.status = "packed"; x.packedAt = nowIso(); }
      o.status = "logged"; o.packed = packed.map((x) => x.id);
      this._msg(r.id, "out", "text", packed.length ? `👍 ${packed.length} online order packed. Rider apne slot mein pickup karega — app mein trip aur samay dikh raha hai.` : `${first(r)} ji, abhi koi online order pack karne ke liye nahi hai.`);
    } else {
      const l = await this._studio(r, o.input.photo, o.input.text || "", o.input.art, "whatsapp");
      Object.assign(o, { status: "logged", listingId: l.id, listingTitle: l.title, listingPrice: l.price, studio: l.studioMeta });
      this._msg(r.id, "out", "text", `✨ ${first(r)} ji, listing taiyar: *${l.title}* — ₹${inr(l.price)}. Cloud Studio ne photo saaf kar di. App mein stock daal ke 'Publish' dabaiye.`);
    }
  },
  async _studio(r, photo, caption, art, source) {
    const cats = r.categories || [];
    const pool = this.db.catalog.filter((s) => cats.includes(s.category));
    let sku = art ? pool.find((s) => s.art?.kind === art.kind) : null;
    if (!sku) { const m = new Catalog(pool).match(caption || ""); sku = m.length && m[0][1] >= 0.6 ? m[0][0] : null; }
    const price = parseInt((normalize(caption).match(/(\d{2,5})/) || [])[1]) || sku?.mrp || 499;
    const colour = art ? colourName(art.color) : (sku?.colors || [])[0] || "";
    const title = sku ? (colour && !sku.name.toLowerCase().includes(colour.toLowerCase()) ? `${colour} ${sku.name.charAt(0).toLowerCase()}${sku.name.slice(1)}` : sku.name) : "New arrival";
    const l = { id: `${r.id}-${newId().slice(-5)}`, shopId: r.id, skuId: sku?.id || null, title, category: sku?.category || cats[0] || "Ethnic wear",
      price, mrp: price, stock: 0, sizes: sku?.sizes || [], colors: colour ? [colour] : [], unit: sku?.unit || "pc", art: art || sku?.art || null,
      status: "draft", listedAt: nowIso(), studio: true, discountPct: 0,
      description: sku ? `${title}${sku.sizes?.length ? `, sizes ${sku.sizes[0]}–${sku.sizes[sku.sizes.length - 1]}` : ""}. From ${r.name}, ${r.area}.` : "",
      descriptionHi: sku ? `${r.name} (${r.area}) से। ${sku.sizes?.length ? `साइज़ ${sku.sizes[0]} से ${sku.sizes[sku.sizes.length - 1]}।` : ""}` : "",
      photo: photo ? { orig: photo, studio: null } : null, series: {},
      studioMeta: { engine: "rules (preview)", backgroundRemoved: !!art, source, note: caption, preview: true } };
    this.db.listings.push(l);
    return l;
  },

  // ---------------------------------------------------------------- shop bills (port of retail.py)
  _bills(rid) { this.db.shopBills ||= []; return this.db.shopBills.filter((b) => b.shopId === rid); },
  _makeBill(r, linesIn, { channel = "walk-in", payment = "cash", customer = null, orderId = null, by = "app", record = true } = {}) {
    const today = todayIso();
    const listings = Object.fromEntries(this.db.listings.filter((l) => l.shopId === r.id).map((l) => [l.id, l]));
    const catalog = Object.fromEntries(this.db.catalog.map((s) => [s.id, s]));
    const [bill, errors] = buildBill(r, linesIn, listings, catalog, { channel, payment, customer, orderId, checkStock: record });
    if (errors.length) throw new Error(errors.join("; "));
    r.billSeq = Number(r.billSeq || 0) + 1;
    Object.assign(bill, { id: `${r.id}-B${String(r.billSeq).padStart(5, "0")}`, number: billNumber(r, r.billSeq, today), seq: r.billSeq, by, day: today, createdAt: nowIso() });
    if (record) for (const ln of bill.lines) ln.saleId = this._recordSale(r.id, listings[ln.listingId], ln.qty, ln.price, channel === "online" ? "online" : "walk-in", orderId || bill.id).id;
    this.db.shopBills ||= [];
    this.db.shopBills.unshift(bill);
    const restock = this._autoRestock(r, new Set(bill.lines.map((x) => x.listingId)), today, catalog);
    if (restock) bill.restock = restock;
    return [bill, restock];
  },
  _autoRestock(r, soldIds, today, catalog) {
    if (r.autoRestock === false) return null;
    const listings = this.db.listings.filter((l) => l.shopId === r.id);
    const items = restockCandidates(listings, soldIds, catalog, this.seed.festivals, today);
    const text = restockText(items, catalog);
    if (!text) return null;
    const id = newId();
    const o = { id, retailerId: r.id, retailerName: r.name, area: r.area, channel: "auto-restock", status: "received", kind: "order",
      input: { kind: "text", text, lang: r.lang, intent: "restock" }, createdAt: nowIso(), receivedAt: Date.now(), lines: [], warnings: [] };
    this.db.orders.unshift(o);
    this._msg(r.id, "in", "text", text, { auto: true });
    for (const it of items) Object.assign(listings.find((l) => l.id === it.listingId), { restockPending: id, restockAt: nowIso(), restockDay: today, restockQty: it.qty });
    this._process(id, text);
    return { orderId: id, items, text };
  },
  async shopBills(rid) {
    const r = this._shop(rid);
    const bills = this._bills(rid);
    const pending = this.db.listings.filter((l) => l.shopId === rid && l.restockPending)
      .map((l) => ({ listingId: l.id, title: l.title, qty: l.restockQty, orderId: l.restockPending, at: l.restockAt }));
    return clone({ bills: bills.slice(0, 100), summary: billSummary(bills, todayIso()), autoRestock: r.autoRestock !== false, restockPending: pending });
  },
  async makeBill(rid, { lines, payment, customer }) {
    const [bill, restock] = this._makeBill(this._shop(rid), lines || [], { payment: payment || "cash", customer: customer || {}, by: "app" });
    this._save();
    return clone({ bill, restock });
  },
  async voidBill(rid, bid) {
    const b = this._bills(rid).find((x) => x.id === bid);
    if (!b) throw new Error("That bill doesn't exist.");
    if (b.channel === "online") throw new Error("Online bills are cancelled with the order.");
    if (b.status !== "void") {
      for (const ln of b.lines) {
        const l = this.db.listings.find((x) => x.id === ln.listingId && x.shopId === rid);
        if (!l) continue;
        l.stock = Number(l.stock || 0) + ln.qty;
        if ((b.day || "") === todayIso()) addToSeries(l, -ln.qty, "walk-in", todayIso());
      }
      this.db.sales = this.db.sales.filter((s) => s.orderId !== b.id);
      Object.assign(b, { status: "void", voidedAt: nowIso() });
      this._save();
    }
    return { bill: clone(b) };
  },
  async setAutoRestock(rid, on) {
    const r = this._shop(rid);
    r.autoRestock = !!on;
    this._save();
    return { autoRestock: r.autoRestock };
  },

  // ---------------------------------------------------------------- shop endpoints
  async shopHome(rid) {
    const r = this._shop(rid);
    const listings = this.db.listings.filter((l) => l.shopId === rid);
    const home = analyze(r, listings, this.db.catalog, this.db.customerOrders, this._searches(), this.seed.festivals, this.db.network, this.db.orders);
    const mine = this.db.customerOrders.filter((o) => o.shopId === rid).slice(0, 30);
    const activity = this.db.orders.filter((o) => o.retailerId === rid).slice(0, 25);
    const bills = this._bills(rid);
    home.bills = billSummary(bills, todayIso());
    home.autoRestock = r.autoRestock !== false;
    return clone({ home, listings: listings.map(({ series, ...l }) => l), orders: mine, activity, sales: this.db.sales.filter((s) => s.shopId === rid).slice(0, 20), bills: bills.slice(0, 12) });
  },
  async updateListing(rid, lid, b) {
    const l = this._listing(rid, lid);
    if ("price" in b) l.price = Math.max(1, parseInt(b.price));
    if ("stock" in b) l.stock = Math.max(0, parseInt(b.stock));
    if ("discountPct" in b) l.discountPct = Math.max(0, Math.min(70, parseInt(b.discountPct)));
    if (b.title?.trim()) l.title = b.title.trim().slice(0, 60);
    if (["live", "offline", "draft"].includes(b.status)) {
      if (b.status === "live" && !this._shop(rid).market?.live) throw new Error("Join the BazaarVaani marketplace first.");
      l.status = b.status;
    }
    this._save();
    return { listing: clone(l) };
  },
  async shopSale(rid, { listingId, qty, price, payment }) {
    const l = this._listing(rid, listingId);
    const [bill, restock] = this._makeBill(this._shop(rid), [{ listingId, qty: Math.max(1, parseInt(qty || 1)), price }], { payment: payment || "cash", by: "quick" });
    this._save();
    return clone({ bill, restock, listing: l });
  },
  async studio(rid, { photo, caption, art }) {
    const r = this._shop(rid);
    await wait(1400);
    const l = await this._studio(r, photo, caption, art, "app");
    this._save();
    return { listing: clone(l) };
  },
  async restock(rid, { items, text }) {
    const r = this._shop(rid);
    if (items?.length) {
      const parts = items.map((it) => { const s = this.db.catalog.find((x) => x.id === it.skuId); return s && it.qty > 0 ? `${it.qty} piece ${(s.aliases || [s.name])[0]}` : null; }).filter(Boolean);
      text = parts.length ? `Bhaiya, ${parts.join(", ")} bhej dena.` : "";
    }
    if (!text) throw new Error("Nothing to reorder.");
    return this.inbound({ retailerId: r.id, kind: "text", text, channel: "shop-app", intent: "restock" });
  },
  async packed(rid, oid) {
    const o = this.db.customerOrders.find((x) => x.id === oid && x.shopId === rid);
    if (!o) throw new Error("That order is not for this shop.");
    if (o.status === "placed") { o.status = "packed"; o.packedAt = nowIso(); this._save(); }
    return { order: clone(o) };
  },
  async creditApply(rid, amount) {
    const r = this._shop(rid);
    r.creditApplication = { amount: parseInt(amount || 0), at: nowIso(), status: "sent to partner" };
    this._save();
    return { application: clone(r.creditApplication) };
  },
  async joinMarket(rid) {
    const r = this._shop(rid);
    if (!r.market?.live) {
      r.market = { ...(r.market || {}), live: true, since: todayIso(), qr: `bv-${rid.toLowerCase()}` };
      for (const l of this.db.listings) if (l.shopId === rid && l.status === "offline") l.status = "live";
      this._save();
    }
    return { shop: clone(r) };
  },

  // ---------------------------------------------------------------- marketplace
  async market({ q, category, shop } = {}) {
    const net = this.db.network;
    const live = Object.fromEntries(this.db.retailers.filter((r) => r.market?.live).map((r) => [r.id, r]));
    let items = this.db.listings.filter((l) => l.status === "live" && live[l.shopId]);
    if (shop) items = items.filter((l) => l.shopId === shop);
    if (category) items = items.filter((l) => l.category === category);
    if (q) {
      const t = q.trim().toLowerCase();
      this.db.trends[t] = (this.db.trends[t] || 0) + 1;
      const cat = new Catalog(items.map((l) => { const s = this.db.catalog.find((x) => x.id === l.skuId) || {}; return { id: l.id, name: l.title, brand: "", aliases: s.aliases || [] }; }));
      const ranked = Object.fromEntries(cat.match(q, {}, 60).map(([s, sc]) => [s.id, sc]));
      const words = normalize(q).split(" ").filter((w) => w.length > 1);
      items = items.map((l) => [Math.max(ranked[l.id] || 0, words.length && words.every((w) => `${l.title} ${l.category}`.toLowerCase().includes(w)) ? 0.7 : 0), l])
        .filter(([sc]) => sc >= 0.55).sort((a, b) => b[0] - a[0]).map(([, l]) => l);
    } else {
      const sold = (l) => (l.series?.walkin || []).slice(0, 30).reduce((a, b) => a + b, 0) + (l.series?.online || []).slice(0, 30).reduce((a, b) => a + b, 0);
      items.sort((a, b) => sold(b) - sold(a));
    }
    let out = items.map((l) => this._publicListing(l));
    if (!shop) out = out.filter((i) => i.available > 0);
    const trending = [...this._searches()].sort((a, b) => (b.count - b.prev) / Math.max(1, b.prev) - (a.count - a.prev) / Math.max(1, a.prev)).slice(0, 6);
    return clone({ items: out, shops: Object.values(live).map((r) => ({ id: r.id, name: r.name, area: r.area, owner: r.owner, categories: r.categories, since: r.market.since, qr: r.market.qr, live: true })),
      trending, slots: slots(net), network: { name: net.name, city: net.city, platformFee: net.platformFee, safetyBuffer: net.safetyBuffer } });
  },
  async voiceSearch() { throw new Error("In preview mode voice search uses your browser's speech recognition (Chrome or Edge). Deployed on AWS, Amazon Bedrock hears it."); },
  async placeOrder(b) {
    const net = this.db.network;
    const shop = this._shop(b.shopId);
    const cust = this.db.customers.find((c) => c.id === b.customerId);
    if (!shop.market?.live) throw new Error("Shop is not on BazaarVaani");
    if (!cust) throw new Error("Unknown customer");
    const listings = Object.fromEntries(this.db.listings.filter((l) => l.shopId === shop.id).map((l) => [l.id, l]));
    const [order, errors] = buildCustomerOrder(b, listings, shop, cust, net, Object.fromEntries(this.db.catalog.map((s) => [s.id, s])), newId);
    if (errors.length) throw new Error(errors.join("; "));
    order.commissionPct = commissionFor(shop, net, todayIso());
    order.shopEarns = Math.round(order.totals.items * (1 - order.commissionPct / 100));
    for (const ln of order.lines) this._recordSale(shop.id, listings[ln.listingId], ln.qty, ln.price, "online", order.id);
    // the shop's bill for an online order is made automatically (stock already went down with the order)
    const [bill] = this._makeBill(shop, order.lines.map((ln) => ({ listingId: ln.listingId, qty: ln.qty, price: ln.price, variant: ln.variant })),
      { channel: "online", payment: order.payment === "cod" ? "cod" : "upi", customer: { name: cust.name, phone: cust.phone, area: cust.area }, orderId: order.id, by: "auto", record: false });
    Object.assign(order, { billId: bill.id, billNumber: bill.number });
    this.db.customerOrders.unshift(order);
    const slot = slots(net).find((s) => s.date === order.slot.date && s.index === order.slot.index);
    this._msg(shop.id, "out", "text", `🛍️ Naya BazaarVaani order ${order.id.slice(-5)}: ${order.lines.map((l) => `${l.qty} × ${l.title}${l.variant ? ` (${l.variant})` : ""}`).join(", ")}. Slot ${slot ? `${slot.day} ${slot.label}` : ""}. Pack karke 'pack ho gaya' bolein.`);
    this._save();
    return { order: clone(order) };
  },
  async myOrders(customer) {
    return { orders: clone(this.db.customerOrders.filter((o) => !customer || o.customerId === customer).slice(0, 40)) };
  },
  async advanceOrder(oid) {
    const o = this.db.customerOrders.find((x) => x.id === oid);
    if (!o) throw new Error("That order no longer exists.");
    o.status = nextStatus(o.status); o[`${o.status}At`] = nowIso();
    if (o.status === "delivered") {
      const b = (this.db.shopBills || []).find((x) => x.orderId === o.id && x.status === "due");
      if (b) Object.assign(b, { status: "paid", paidAt: nowIso() });
    }
    this._save();
    return { order: clone(o) };
  },
  async batches(date) {
    date = date || todayIso();
    return { date, slots: batches(this.db.customerOrders, this.db.network, date) };
  },
  async shopAssistant(rid, messages) {
    await wait(500);
    const h = (await this.shopHome(rid)).home;
    return shopAnswer(messages[messages.length - 1]?.text || "", h);
  },
};

export function shopAnswer(q, h) {
  const t = normalize(q);
  const f = (x) => `₹${inr(x)}`;
  if (/(dead|nahi bik|pada|purana|stuck|band pada)/.test(t)) {
    return { tools: ["dead_stock"], reply: h.dead.length ? `Yeh maal ${h.dead.length ? "60+ din" : ""} se nahi bika:\n${h.dead.map((d) => `• ${d.title}: ${d.stock} pcs (${f(d.stock * d.price)})`).join("\n")}\nStock page se 20% sale laga sakti hain.` : "Sab maal bik raha hai, koi dead stock nahi." };
  }
  if (/(mangwa|order kar|reorder|khatam|restock|kya mangana|kya mangwana)/.test(t)) {
    return { tools: ["reorder"], reply: h.reorder.length ? `Agle 2 hafte ke liye yeh mangwa lijiye${h.festival ? ` (${h.festival.name} chal raha hai)` : ""}:\n${h.reorder.slice(0, 4).map((r) => `• ${r.title}: ${r.suggest} pcs (abhi ${r.stock})`).join("\n")}` : "Abhi stock theek hai." };
  }
  if (/(loan|credit|udhaar|paisa chahiye|capital)/.test(t)) {
    const c = h.credit;
    return { tools: ["credit_offer"], reply: c.eligible ? `Aapko ${f(c.limit)} tak ${c.days} din ka bina byaaj credit mil sakta hai (fee ${c.feePct}%). Money page se apply karein.` : "Abhi credit offer nahi ban raha. Har hafte bikri aur time pe payment se score badhega." };
  }
  if (/(trend|chal raha|demand|kya bikega|search)/.test(t)) {
    return { tools: ["trending"], reply: `Indore mein abhi yeh dhoondha ja raha hai:\n${h.trending.map((x) => `• ${x.term} (+${x.growthPct}%)${x.stocked ? "" : " — aapke paas nahi hai"}`).join("\n")}` };
  }
  return { tools: ["today"], reply: `Aaj dukaan mein ${h.today.walkinUnits} piece bike (${f(h.today.walkinValue)}), online ${h.today.onlineOrders} order. ${h.today.toPack ? `${h.today.toPack} order pack karne baaki.` : ""} Pichhle 30 din: ${f(h.kpis.sales30)}, online hissa ${h.kpis.onlineShare}%.` };
}
