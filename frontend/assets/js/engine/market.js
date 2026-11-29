// Port of backend/src/bazaarvaani/market.py (keep the two in step).
import { priceOf } from "./shop.js";

export const AREAS = { Rajwada: [0, 0], Sarafa: [0.3, 0.2], "Malhar Ganj": [-1.2, 1.0], Khajrana: [3.4, 2.1], Palasia: [2.0, 1.1],
  "Vijay Nagar": [4.2, 3.1], "Sapna Sangeeta": [1.4, -1.6], Bhawarkuan: [1.2, -3.2], "Sudama Nagar": [-2.1, -2.2], Annapurna: [-1.0, -2.6],
  "Azad Nagar": [2.6, -1.0], "Bengali Square": [4.0, 1.0] };
const RIDERS = ["Ramesh", "Sohail", "Gopal", "Imran", "Vinod", "Prakash"];
export const STATUS_FLOW = ["placed", "packed", "out", "delivered"];

export const available = (l, buffer) => Math.max(0, Number(l.stock || 0) - Number(buffer));

export function slotLabel([a, b]) {
  const f = (h) => `${((h - 1) % 12) + 1} ${h < 12 ? "am" : "pm"}`;
  return `${f(a)} – ${f(b)}`;
}

function istParts(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, mins: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

export function slots(net, now = new Date()) {
  const { date: today, mins } = istParts(now);
  const out = [];
  for (let day = 0; day < 3; day++) {
    const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + day);
    const date = d.toISOString().slice(0, 10);
    (net.slotHours || [[10, 13], [13, 16], [16, 19], [19, 22]]).forEach((hrs, i) => {
      if (out.length >= 4) return;
      if (day === 0 && hrs[0] * 60 - 60 <= mins) return;
      const label = day === 0 ? "Today" : day === 1 ? "Tomorrow" : d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", timeZone: "UTC" });
      out.push({ date, index: i, label: slotLabel(hrs), day: label });
    });
  }
  return out;
}

export function totals(lines, net) {
  const items = lines.reduce((a, l) => a + Number(l.price) * Number(l.qty), 0);
  const fee = Number(net.platformFee || 0);
  const gst = lines.reduce((a, l) => { const v = Number(l.price) * Number(l.qty), g = Number(l.gst || 5); return a + v - v / (1 + g / 100); }, 0);
  return { items: Math.round(items), platformFee: Math.round(fee), gstIncluded: Math.round(gst * 100) / 100, grandTotal: Math.round(items + fee) };
}

export function gstFor(sku, price) {
  if (sku?.gstRule === "apparel") return price <= 2500 ? 5 : 18;
  return Number(sku?.gst ?? 5);
}

export function commissionFor(shop, net, today) {
  const since = (shop.market || {}).since;
  if (!since) return Number(net.commissionPct || 12);
  const d = new Date(since + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + Number(net.commissionFreeMonths || 3));
  return today < d.toISOString().slice(0, 10) ? 0 : Number(net.commissionPct || 12);
}

export function buildCustomerOrder(payload, listingsById, shop, customer, net, catalogById, newId) {
  const lines = [], errors = [];
  const buf = net.safetyBuffer ?? 3;
  for (const ln of payload.lines || []) {
    const l = listingsById[ln.listingId], qty = parseInt(ln.qty || 1);
    if (!l || l.status !== "live" || l.shopId !== shop.id) { errors.push(`${ln.listingId} is not available`); continue; }
    if (qty > available(l, buf)) { errors.push(`Only ${available(l, buf)} of ${l.title} left online`); continue; }
    const price = priceOf(l);
    lines.push({ listingId: l.id, title: l.title, qty, price, variant: ln.variant || null, gst: gstFor(catalogById[l.skuId], price) });
  }
  if (!lines.length && !errors.length) errors.push("Cart is empty");
  const slot = payload.slot || {};
  const order = { id: newId("BV"), customerId: customer.id, customerName: customer.name, customerArea: customer.area, shopId: shop.id, shopName: shop.name,
    shopArea: shop.area, lines, slot: { date: slot.date, index: Number(slot.index || 0) }, status: "placed", createdAt: new Date().toISOString(),
    via: payload.via || "app", payment: payload.payment || "upi", totals: totals(lines, net) };
  return [order, errors];
}

const xy = (area) => AREAS[area] || [0, 0];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 1.4;

export function route(chunk) {
  let pos = [0, 0], km = 0;
  const stops = [], picked = new Set();
  const todo = new Set([...chunk.map((o) => `pick|${o.shopId}`), ...chunk.map((o) => `drop|${o.id}`)]);
  const byId = Object.fromEntries(chunk.map((o) => [o.id, o]));
  const shopArea = Object.fromEntries(chunk.map((o) => [o.shopId, o.shopArea]));
  const shopName = Object.fromEntries(chunk.map((o) => [o.shopId, o.shopName]));
  while (todo.size) {
    let best = null;
    for (const k of todo) {
      const [kind, key] = k.split("|");
      if (kind === "drop" && !picked.has(byId[key].shopId)) continue;
      const p = kind === "pick" ? xy(shopArea[key]) : xy(byId[key].customerArea);
      const d = dist(pos, p);
      if (!best || d < best.d || (d === best.d && k < best.k)) best = { d, k, kind, key, p };
    }
    km += best.d; pos = best.p; todo.delete(best.k);
    if (best.kind === "pick") { picked.add(best.key); stops.push({ type: "pickup", shop: shopName[best.key], area: shopArea[best.key] }); }
    else { const o = byId[best.key]; stops.push({ type: "drop", orderId: best.key, customer: o.customerName, area: o.customerArea }); }
  }
  return [stops, km];
}

export function batches(orders, net, date) {
  const size = Number(net.tripSize || 6);
  const hours = net.slotHours || [[10, 13], [13, 16], [16, 19], [19, 22]];
  const out = [];
  let rider = 0;
  hours.forEach((hrs, i) => {
    const todays = orders.filter((o) => o.slot?.date === date && Number(o.slot?.index) === i && STATUS_FLOW.includes(o.status));
    if (!todays.length) return;
    const angle = (o) => { const a = xy(o.shopArea), b = xy(o.customerArea); return Math.atan2((a[1] + b[1]) / 2, (a[0] + b[0]) / 2); };
    todays.sort((a, b) => angle(a) - angle(b));
    const trips = [];
    for (let k = 0; k < todays.length; k += size) {
      const chunk = todays.slice(k, k + size);
      const [stops, km] = route(chunk);
      const solo = chunk.reduce((a, o) => a + dist([0, 0], xy(o.shopArea)) + dist(xy(o.shopArea), xy(o.customerArea)), 0);
      const ready = chunk.every((o) => ["packed", "out", "delivered"].includes(o.status));
      trips.push({ rider: RIDERS[rider % RIDERS.length], orders: chunk.map((o) => o.id), stops,
        drops: chunk.map((o) => ({ orderId: o.id, customer: o.customerName, area: o.customerArea, status: o.status, shop: o.shopName })),
        km: Math.round(km * 10) / 10, soloKm: Math.round(solo * 10) / 10, ready,
        status: chunk.some((o) => o.status === "out") ? "out" : chunk.every((o) => o.status === "delivered") ? "done" : ready ? "ready" : "waiting" });
      rider++;
    }
    out.push({ index: i, label: slotLabel(hrs), orders: todays.length, trips });
  });
  return out;
}

export const nextStatus = (s) => STATUS_FLOW[Math.min(STATUS_FLOW.indexOf(s) + 1, STATUS_FLOW.length - 1)];
