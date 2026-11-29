// Port of backend/src/bazaarvaani/retail.py (keep the two in step).
// Shop billing: every sale becomes a bill, bills run the stock, and products
// that will run out within two weeks are reordered from the wholesaler.
import { gstRate } from "./billing.js";
import { listingStats, festivalNow, priceOf } from "./shop.js";

export const PENDING_DAYS = 3;
export const PAYMENTS = { cash: "Cash", upi: "UPI", card: "Card", credit: "Udhaar (credit)", cod: "Cash on delivery" };
const r2 = (x) => Math.round((Number(x) + 1e-9) * 100) / 100;

export function shopInitials(name) {
  const w = (name || "").replace(/&/g, " ").split(/\s+/).filter((x) => /^\p{L}/u.test(x));
  return (w.slice(0, 2).map((x) => x[0]).join("") || "BV").toUpperCase();
}
export function fyLabel(day) {
  const [y, m] = day.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}
export const billNumber = (shop, seq, day) => `${shopInitials(shop.name)}/${fyLabel(day)}/${String(seq).padStart(4, "0")}`;

export function buildBill(shop, linesIn, listingsById, catalogById, { channel = "walk-in", payment = "cash", customer = null, orderId = null, checkStock = true } = {}) {
  const lines = [], errors = [];
  for (const ln of linesIn || []) {
    const l = listingsById[ln.listingId];
    const qty = parseInt(ln.qty ?? 1) || 0;
    if (!l) { errors.push(`${ln.listingId} is not in this shop`); continue; }
    if (qty < 1) { errors.push(`Quantity for ${l.title} must be at least 1`); continue; }
    if (checkStock && qty > Number(l.stock || 0)) { errors.push(`Only ${Number(l.stock || 0)} ${l.title} in stock`); continue; }
    const price = Number(ln.price || priceOf(l));
    if (!(price > 0)) { errors.push(`Price for ${l.title} must be more than zero`); continue; }
    const sku = catalogById[l.skuId] || {};
    const rate = gstRate(sku, price);
    const amount = r2(price * qty);
    const taxable = r2(amount / (1 + rate / 100));
    const mrp = Number(l.mrp || price);
    lines.push({ listingId: l.id, skuId: l.skuId, title: l.title, variant: ln.variant || null, hsn: sku.hsn, qty, price, mrp: Math.max(mrp, price), gstRate: rate,
      amount, taxable, tax: r2(amount - taxable) });
  }
  if (!lines.length && !errors.length) errors.push("Add at least one product to the bill");
  const registered = !!(shop.gstin || "").trim();
  const items = r2(lines.reduce((a, x) => a + x.amount, 0));
  const taxable = r2(lines.reduce((a, x) => a + x.taxable, 0));
  const gst = r2(items - taxable);
  const grand = Math.floor(items + 0.5);
  const bill = {
    shopId: shop.id, shopName: shop.name, shopArea: shop.area, shopCity: shop.city, shopPhone: shop.phone, shopGstin: shop.gstin || "",
    kind: registered ? "tax-invoice" : "bill-of-supply", channel, orderId,
    customer: { name: customer?.name || (channel === "walk-in" ? "Walk-in customer" : ""), phone: customer?.phone || "", area: customer?.area || "" },
    lines, payment: PAYMENTS[payment] ? payment : "cash",
    totals: { items, taxable: registered ? taxable : items, cgst: registered ? r2(gst / 2) : 0, sgst: registered ? r2(gst / 2) : 0, gst: registered ? gst : 0,
      savings: r2(lines.reduce((a, x) => a + (x.mrp - x.price) * x.qty, 0)), roundOff: r2(grand - items), grandTotal: grand, pieces: lines.reduce((a, x) => a + x.qty, 0) },
    status: channel === "walk-in" && payment !== "credit" ? "paid" : "due",
  };
  return [bill, errors];
}

const addDays = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export function restockCandidates(listings, soldIds, catalogById, festivals, today) {
  const out = [];
  for (const l of listings) {
    if (!soldIds.has(l.id) || !["live", "offline"].includes(l.status)) continue;
    if (l.restockPending && String(l.restockDay || l.restockAt || "").slice(0, 10) >= addDays(today, -PENDING_DAYS)) continue;
    const s = listingStats(l, today);
    const [boost] = festivalNow(s.category, today, festivals);
    const f14 = s.weeklyRate * 2 * boost;
    const low = f14 >= 1 && s.stock < f14;
    if (!low && s.stock > 2) continue;
    const kase = Number(catalogById[l.skuId]?.caseSize || 1);
    const need = Math.max(kase, Math.ceil((Math.max(f14 * 1.5, 3) - s.stock) / kase) * kase);
    out.push({ listingId: l.id, skuId: l.skuId, title: l.title, stock: s.stock, daysCover: s.weeklyRate ? Math.round((s.stock / (s.weeklyRate / 7)) * 10) / 10 : null, qty: need });
  }
  return out;
}

export function restockText(items, catalogById) {
  const parts = items.map((it) => { const s = catalogById[it.skuId]; return s && it.qty > 0 ? `${it.qty} piece ${(s.aliases || [s.name])[0]}` : null; }).filter(Boolean);
  return parts.length ? `Bhaiya, ${parts.join(", ")} bhej dena.` : "";
}

export function billSummary(bills, today) {
  const out = { "walk-in": { count: 0, value: 0 }, online: { count: 0, value: 0 }, due: 0 };
  for (const b of bills) {
    if (b.status === "void" || String(b.day || b.createdAt || "").slice(0, 10) !== today) continue;
    const k = b.channel === "online" ? "online" : "walk-in";
    out[k].count += 1; out[k].value += b.totals.grandTotal;
    if (b.status === "due") out.due += b.totals.grandTotal;
  }
  return out;
}
