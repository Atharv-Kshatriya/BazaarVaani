// Port of backend/src/bazaarvaani/shop.py + intent.py (keep the two in step).
import { Catalog, localParse, normalize, toPieces } from "./matcher.js";

const DAYS = 90;
export const DEAD_DAYS = 60;
let INTENTS = {};
export function setIntents(lex) { INTENTS = lex.intents || {}; }

const iso = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const todayIso = (now = new Date()) => iso(now);
const daysBetween = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export function intentOf(text, kind = "text") {
  const t = ` ${normalize(text)} `;
  const has = (words) => (words || []).some((w) => t.includes(` ${w} `));
  if (kind === "product") return "listing";
  if ((kind === "image" || kind === "photo") && has(INTENTS.listing)) return "listing";
  if (has(INTENTS.ready)) return "ready";
  if (has(INTENTS.sale)) return "sale";
  return "restock";
}

export function aligned(l, today) {
  const s = l.series || {};
  let walk = [...(s.walkin || Array(DAYS).fill(0))], onl = [...(s.online || Array(DAYS).fill(0))];
  const shift = s.end ? daysBetween(s.end, today) : 0;
  if (shift > 0) { walk = [...Array(shift).fill(0), ...walk].slice(0, DAYS); onl = [...Array(shift).fill(0), ...onl].slice(0, DAYS); }
  while (walk.length < DAYS) walk.push(0);
  while (onl.length < DAYS) onl.push(0);
  return [walk, onl];
}

export function addToSeries(l, qty, channel, today) {
  const [walk, onl] = aligned(l, today);
  (channel === "online" ? onl : walk)[0] += Number(qty);
  l.series = { end: today, walkin: walk, online: onl };
}

export const priceOf = (l) => Math.round(Number(l.price || 0) * (1 - Number(l.discountPct || 0) / 100));

export function listingStats(l, today) {
  const [walk, onl] = aligned(l, today);
  const total = walk.map((a, i) => a + onl[i]);
  const price = Number(l.price || 0);
  const sum = (a, n) => a.slice(0, n).reduce((x, y) => x + y, 0);
  const last = total.findIndex((q) => q > 0);
  const listed = l.listedAt ? String(l.listedAt).slice(0, 10) : addDays(today, -DAYS);
  const age = daysBetween(listed, today);
  const since = last >= 0 ? last : Math.min(age, DAYS);
  const weeks = [0, 1, 2, 3].map((w) => total.slice(w * 7, (w + 1) * 7).reduce((x, y) => x + y, 0));
  const weeklyRate = 0.4 * weeks[0] + 0.3 * weeks[1] + 0.2 * weeks[2] + 0.1 * weeks[3];
  return {
    listingId: l.id, title: l.title, category: l.category, skuId: l.skuId, stock: Number(l.stock || 0), price,
    sold7: sum(total, 7), sold30: sum(total, 30), sold90: sum(total, 90), online30: sum(onl, 30), value30: sum(total, 30) * price,
    daysSinceSale: since, weeklyRate: Math.round(weeklyRate * 100) / 100,
    dead: since >= DEAD_DAYS && Number(l.stock || 0) > 0 && age >= DEAD_DAYS, status: l.status, unit: l.unit || "pc",
  };
}

export function festivalNow(category, today, festivals, horizon = 14) {
  let best = [1, null];
  for (const f of festivals || []) {
    for (let d = 0; d < horizon; d++) {
      const md = addDays(today, d).slice(5);
      const inside = f.from <= f.to ? md >= f.from && md <= f.to : md >= f.from || md <= f.to;
      if (inside) { const b = Number((f.boost || {})[category] || 1); if (b > best[0]) best = [b, f.name]; break; }
    }
  }
  return best;
}

export function shopTrend(shop, listings, searches, catalog) {
  const stocked = new Set(listings.map((l) => l.skuId));
  const out = [];
  for (const s of searches || []) {
    if (!(shop.categories || []).includes(s.category)) continue;
    const growth = Math.round((100 * (s.count - s.prev)) / Math.max(1, s.prev));
    const m = catalog ? catalog.match(s.term) : [];
    const sku = m.length && m[0][1] >= 0.6 ? m[0][0].id : null;
    out.push({ term: s.term, count: s.count, growthPct: growth, skuId: sku, stocked: !!(sku && stocked.has(sku)) });
  }
  out.sort((a, b) => b.growthPct - a.growthPct || b.count - a.count);
  return out.slice(0, 5);
}

export function creditOffer(shop, stats, weekly, network, bills90) {
  const sum = (ws) => ws.reduce((a, w) => a + w.walkin + w.online, 0);
  const sales30 = sum(weekly.slice(0, 4)), prev30 = sum(weekly.slice(4, 8));
  const weeksActive = weekly.filter((w) => w.walkin + w.online > 0).length;
  const consistency = weeksActive / Math.max(1, weekly.length);
  const growth = prev30 ? (sales30 - prev30) / prev30 : 0;
  const limitW = Number(shop.creditLimit || 0), outW = Number(shop.outstanding || 0);
  const use = limitW ? outW / limitW : 0;
  const stockValue = stats.reduce((a, s) => a + s.stock * s.price, 0);
  const deadValue = stats.filter((s) => s.dead).reduce((a, s) => a + s.stock * s.price, 0);
  const deadRatio = stockValue ? deadValue / stockValue : 0;
  const pay = use < 0.6 ? 1 : use < 0.9 ? 0.5 : 0;
  const score = Math.round(40 * consistency + 20 * Math.max(0, Math.min(1, 0.5 + growth)) + 20 * pay
    + 10 * Math.max(0, 1 - 2 * deadRatio) + 10 * Math.min(1, bills90 / 6));
  const limit = Math.floor(Math.min(200000, (0.5 * sales30 * score) / 100) / 5000) * 5000;
  const eligible = score >= 55 && limit >= 5000;
  const feePct = Number(network.creditFeePct || 1.5);
  const grade = (ok, mid) => (ok ? "good" : mid ? "ok" : "weak");
  const f = (n) => Math.round(n).toLocaleString("en-IN");
  return {
    eligible, score, limit: eligible ? limit : 0, days: Number(network.creditDays || 14), feePct,
    fee: Math.round(((eligible ? limit : 0) * feePct) / 100), partner: network.creditPartner, sales30: Math.round(sales30),
    factors: [
      { label: "Sales every week", detail: `${weeksActive} of ${weekly.length} weeks had sales`, grade: grade(consistency >= 0.9, consistency >= 0.6) },
      { label: "Sales trend", detail: `Last 4 weeks ₹${f(sales30)} vs ₹${f(prev30)} before`, grade: grade(growth >= 0, growth >= -0.15) },
      { label: "Pays the wholesaler", detail: `Using ${Math.round(use * 100)}% of the ₹${f(limitW)} credit line`, grade: grade(use < 0.6, use < 0.9) },
      { label: "Stock that sells", detail: `${Math.round(deadRatio * 100)}% of stock value has not sold in ${DEAD_DAYS} days`, grade: grade(deadRatio < 0.15, deadRatio < 0.3) },
      { label: "Buys regularly", detail: `${bills90} wholesale bills in 90 days`, grade: grade(bills90 >= 6, bills90 >= 3) },
    ],
  };
}

const itemsValue = (o) => (o.lines || []).reduce((a, l) => a + Number(l.price || 0) * Number(l.qty || 0), 0);

export function analyze(shop, listings, catalogList, customerOrders, searches, festivals, network, wholesaleOrders, now = new Date()) {
  const today = todayIso(now);
  const catalog = catalogList?.length ? new Catalog(catalogList) : null;
  const bySku = Object.fromEntries((catalogList || []).map((s) => [s.id, s]));
  const stats = listings.map((l) => listingStats(l, today));
  const weekly = [];
  for (let w = 0; w < 8; w++) {
    let walk = 0, onl = 0;
    for (const l of listings) {
      const [a, b] = aligned(l, today), p = Number(l.price || 0);
      walk += a.slice(w * 7, (w + 1) * 7).reduce((x, y) => x + y, 0) * p;
      onl += b.slice(w * 7, (w + 1) * 7).reduce((x, y) => x + y, 0) * p;
    }
    weekly.push({ week: w, walkin: Math.round(walk), online: Math.round(onl) });
  }
  const reorder = [];
  for (const s of stats) {
    const [boost, fest] = festivalNow(s.category, today, festivals);
    const f14 = s.weeklyRate * 2 * boost;
    s.forecast14 = Math.round(f14 * 10) / 10;
    s.daysCover = s.weeklyRate ? Math.round((s.stock / (s.weeklyRate / 7)) * 10) / 10 : null;
    if ((s.status === "live" || s.status === "offline") && f14 >= 1 && s.stock < f14) {
      const kase = parseInt((bySku[s.skuId] || {}).caseSize) || 1;
      const need = Math.max(kase, Math.ceil((f14 * 1.5 - s.stock) / kase) * kase);
      reorder.push({ ...s, suggest: need, festival: fest, boost });
    }
  }
  reorder.sort((a, b) => (a.daysCover ?? 999) - (b.daysCover ?? 999));
  const fast = stats.filter((s) => s.sold30).sort((a, b) => b.value30 - a.value30).slice(0, 5);
  const dead = stats.filter((s) => s.dead).sort((a, b) => b.stock * b.price - a.stock * a.price);
  const todays = customerOrders.filter((o) => o.shopId === shop.id && (o.createdAt || "").slice(0, 10) === today);
  const toPack = customerOrders.filter((o) => o.shopId === shop.id && o.status === "placed");
  let walk0 = 0, walk0v = 0;
  for (const l of listings) { const q = aligned(l, today)[0][0]; walk0 += q; walk0v += q * Number(l.price || 0); }
  const sales30 = weekly.slice(0, 4).reduce((a, w) => a + w.walkin + w.online, 0);
  const online30 = weekly.slice(0, 4).reduce((a, w) => a + w.online, 0);
  const from = addDays(today, -90);
  const bills90 = wholesaleOrders.filter((o) => o.retailerId === shop.id && o.status === "billed" && (o.createdAt || "").slice(0, 10) >= from).length;
  const since = (shop.market || {}).since;
  let freeUntil = null, commission = Number(network.commissionPct || 12);
  if (since) {
    const d = new Date(since + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + Number(network.commissionFreeMonths || 3));
    freeUntil = d.toISOString().slice(0, 10);
    if (today < freeUntil) commission = 0;
  }
  const r = (x) => Math.round(x);
  return {
    shop,
    today: { walkinUnits: walk0, walkinValue: r(walk0v), onlineOrders: todays.length, onlineValue: r(todays.reduce((a, o) => a + itemsValue(o), 0)), toPack: toPack.length },
    kpis: { sales30: r(sales30), sales30Prev: r(weekly.slice(4, 8).reduce((a, w) => a + w.walkin + w.online, 0)), onlineShare: sales30 ? r((100 * online30) / sales30) : 0,
      stockValue: r(stats.reduce((a, s) => a + s.stock * s.price, 0)), deadValue: r(dead.reduce((a, s) => a + s.stock * s.price, 0)),
      listings: stats.length, live: stats.filter((s) => s.status === "live").length },
    weekly, dead: dead.slice(0, 6), reorder: reorder.slice(0, 6), fast,
    trending: shopTrend(shop, listings, searches, catalog),
    festival: (() => { const x = reorder.find((q) => q.festival); return x ? { name: x.festival, boost: x.boost } : null; })(),
    credit: creditOffer(shop, stats, weekly, network, bills90),
    commission: { pct: commission, freeUntil },
  };
}

// ------------------------------------------------------------------ sales by voice
const PRICE_RE = /(?:₹|rs\.?\s*)?(\d{2,5})\s*(?:wali|wala|wale|waali|ke|ki|ka|rs|rupaye|rupay|rupees|rupee|₹|वाली|वाला|के|की|रुपये)(?![\wऀ-ॿ])/gi;
const SALE_NOISE = new Set(["aaj", "abhi", "cash", "mein", "me", "upi", "paytm", "online", "bik", "bika", "biki", "bike", "gaya", "gayi", "gaye", "becha", "bechi",
  "beche", "diya", "di", "sold", "today", "hua", "hui", "आज", "बिक", "गया", "गई", "गयी", "बेचा", "बेची", "कैश", "में"]);

export function listingCatalog(listings, catalogList) {
  const bySku = Object.fromEntries((catalogList || []).map((s) => [s.id, s]));
  return new Catalog(listings.map((l) => {
    const sku = bySku[l.skuId] || {};
    return { id: l.id, name: l.title || sku.name || "", brand: "", aliases: [...(sku.aliases || [])], caseSize: sku.caseSize || 1, unit: l.unit };
  }));
}

export function parseSale(text, listings, catalogList) {
  const norm = normalize(text);
  const prices = [...norm.matchAll(PRICE_RE)].map((m) => parseInt(m[1]));
  const clean = norm.replace(PRICE_RE, " ").split(/\s+/).filter((w) => w && !SALE_NOISE.has(w)).join(" ");
  const cat = listingCatalog(listings, catalogList);
  const parsed = localParse(clean, cat);
  const byId = Object.fromEntries(listings.map((l) => [l.id, l]));
  const out = [];
  parsed.items.forEach((it, i) => {
    const l = byId[it.sku];
    if (!l) return;
    const qty = toPieces(Number(it.qty || 1), it.unit, cat.get(l.id) || {});
    out.push({ listing: l, qty: Math.round(qty), price: prices[i] || priceOf(l), phrase: it.phrase, variant: it.variant || null });
  });
  return out;
}
