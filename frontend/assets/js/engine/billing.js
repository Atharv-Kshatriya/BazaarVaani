// Port of backend/src/bazaarvaani/billing.py (keep the two in step).
import { toPieces } from "./matcher.js";

export const AUTO_CONFIDENCE = 0.8;
const r2 = (x) => Math.round((Number(x) + 1e-9) * 100) / 100;

// GST from 22 Sep 2025: apparel and footwear 5% up to Rs 2,500 per piece, 18% above.
export function gstRate(sku, unitValue) {
  if (sku?.gstRule === "apparel") return unitValue <= 2500 ? 5 : 18;
  return Number(sku?.gst || 0);
}

export function inr(x, decimals = false) {
  const neg = x < 0; x = Math.abs(Number(x) || 0);
  const whole = Math.floor(x + 1e-9);
  const frac = decimals ? (x - whole).toFixed(2).slice(1) : "";
  let s = String(whole);
  if (s.length > 3) {
    let head = s.slice(0, -3); const tail = s.slice(-3); const groups = [];
    while (head.length > 2) { groups.unshift(head.slice(-2)); head = head.slice(0, -2); }
    if (head) groups.unshift(head);
    s = [...groups, tail].join(",");
  }
  return (neg ? "-" : "") + s + frac;
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : ""));
const three = (n) => { const h = Math.floor(n / 100), r = n % 100; return (h ? ONES[h] + " Hundred" + (r ? " " : "") : "") + (r ? two(r) : ""); };
export function rupeesInWords(amount) {
  let n = Math.round(Number(amount));
  if (!n) return "Rupees Zero Only";
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const th = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(three(crore) + " Crore");
  if (lakh) parts.push(two(lakh) + " Lakh");
  if (th) parts.push(two(th) + " Thousand");
  if (n) parts.push(three(n));
  return "Rupees " + parts.join(" ") + " Only";
}
export function financialYear(d = new Date()) {
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}
export const invoiceNumber = (prefix, seq, d) => `${prefix}/${financialYear(d)}/${String(seq).padStart(4, "0")}`;

export function applyRepeat(items, lastLines, catalog) {
  const lines = {}; for (const l of lastLines || []) if (catalog.get(l.skuId) && !lines[l.skuId]) lines[l.skuId] = { ...l };
  const extra = [];
  for (const it of items) {
    const sid = it.sku, ch = it.change;
    if (sid && lines[sid] && ch === "double") { lines[sid].qty *= 2; lines[sid].phrase = it.phrase; lines[sid].confidence = it.confidence ?? 0.9; }
    else if (sid && lines[sid] && ch === "remove") delete lines[sid];
    else if (sid && lines[sid] && ch === "set") lines[sid].qty = toPieces(it.qty || 1, it.unit, catalog.get(sid));
    else extra.push(it);
  }
  return [...Object.values(lines).map((l) => ({ phrase: l.phrase || "repeat of last order", sku: l.skuId, qty: l.qty, unit: "pc", confidence: l.confidence ?? 0.95, matchedBy: "repeat-last", variant: l.variant || null })), ...extra];
}

export function priceLines(items, catalog) {
  const merged = {}, unmatched = [];
  for (const it of items) {
    const sku = it.sku ? catalog.get(it.sku) : null;
    if (!sku) { unmatched.push({ phrase: it.phrase || "", qty: it.qty, unit: it.unit, suggestions: it.suggestions || [] }); continue; }
    let pcs = toPieces(Number(it.qty || 1), it.unit, sku);
    if (Math.abs(pcs - Math.round(pcs)) < 1e-6) pcs = Math.round(pcs);
    if (pcs <= 0) continue;
    const key = `${sku.id}|${it.variant || ""}`;
    const line = merged[key];
    if (line) { line.qty += pcs; line.phrase = `${line.phrase} + ${it.phrase || ""}`; line.confidence = Math.min(line.confidence, Number(it.confidence || 0)); }
    else merged[key] = { skuId: sku.id, name: sku.name, hsn: sku.hsn || "", variant: it.variant || null, phrase: it.phrase || "", spokenQty: it.qty, spokenUnit: it.unit,
      qty: pcs, rate: Number(sku.rate), mrp: Number(sku.mrp || 0), gst: Number(sku.gst || 0), confidence: Number(it.confidence || 0), matchedBy: it.matchedBy || "ai" };
  }
  return [Object.values(merged), unmatched];
}

export function compute(lines, catalog, retailer, distributor) {
  const intra = (retailer.stateCode || distributor.stateCode) === distributor.stateCode;
  let taxable = 0, cgst = 0, sgst = 0, igst = 0, discount = 0;
  const warnings = [];
  for (const l of lines) {
    const sku = catalog.get(l.skuId) || {};
    const qty = Number(l.qty), gross = qty * Number(l.rate);
    let free = 0, disc = 0;
    const sc = sku.scheme;
    if (sc) {
      if (sc.type === "free" && qty >= sc.buy) free = Math.floor(qty / sc.buy) * sc.get;
      else if (sc.type === "pct") disc = (gross * sc.pct) / 100;
      else if (sc.type === "flat") disc = qty * sc.amount;
    }
    l.freeQty = free; l.scheme = sc && (free || disc) ? sc.label : null; l.discount = r2(disc);
    l.taxable = r2(gross - disc);
    l.gst = sku.id ? gstRate(sku, qty ? (gross - disc) / qty : 0) : Number(l.gst || 0);
    const tax = (l.taxable * l.gst) / 100;
    l.tax = r2(tax); l.amount = r2(l.taxable + tax);
    taxable += l.taxable; discount += disc;
    if (intra) { cgst += tax / 2; sgst += tax / 2; } else igst += tax;
    if (sku.stock != null && qty + free > Number(sku.stock)) {
      l.stockShort = r2(qty + free - Number(sku.stock));
      warnings.push({ type: "stock", skuId: l.skuId, text: `Only ${Math.floor(sku.stock)} ${sku.name} in stock; order needs ${Math.floor(qty + free)}.` });
    } else delete l.stockShort;
    if (l.confidence < AUTO_CONFIDENCE) warnings.push({ type: "confidence", skuId: l.skuId, text: `Check "${l.phrase}" — matched to ${sku.name} with low confidence.` });
  }
  const grossTotal = taxable + cgst + sgst + igst, grand = Math.round(grossTotal);
  const totals = { items: lines.length, pieces: Math.round(lines.reduce((a, l) => a + Number(l.qty) + (l.freeQty || 0), 0)),
    taxable: r2(taxable), discount: r2(discount), cgst: r2(cgst), sgst: r2(sgst), igst: r2(igst), roundOff: r2(grand - grossTotal), grandTotal: grand, intraState: intra };
  const limit = Number(retailer.creditLimit || 0), out = Number(retailer.outstanding || 0);
  if (limit && out + grand > limit) warnings.push({ type: "credit", text: `Credit limit ₹${inr(limit)} would be crossed: ₹${inr(out)} already outstanding + this bill ₹${inr(grand)}.` });
  totals.outstandingAfter = r2(out + grand);
  return [lines, totals, warnings];
}

export function buildOrder(parsed, catalog, retailer, distributor, lastLines) {
  let items = parsed.items || [];
  if (parsed.repeat_last) items = applyRepeat(items, lastLines, catalog);
  const [priced, unmatched] = priceLines(items, catalog);
  const [lines, totals, warnings] = compute(priced, catalog, retailer, distributor);
  for (const u of unmatched) warnings.push({ type: "unmatched", text: `Could not find "${u.phrase}" in your catalogue.` });
  if (parsed.repeat_last && !(lastLines || []).length) warnings.push({ type: "repeat", text: "Retailer asked to repeat the last order, but no previous order was found." });
  return { lines, unmatched, totals, warnings, status: warnings.length || !lines.length ? "review" : "ready",
    question: parsed.question, repeatLast: !!parsed.repeat_last };
}

export function recompute(order, catalog, retailer, distributor) {
  const lines = [];
  for (const l of order.lines || []) {
    const sku = catalog.get(l.skuId);
    if (!sku || Number(l.qty || 0) <= 0) continue;
    lines.push({ ...l, name: sku.name, hsn: sku.hsn || "", rate: Number(l.rate || sku.rate), mrp: Number(sku.mrp || 0), gst: Number(sku.gst || 0),
      confidence: Math.max(Number(l.confidence || 0), l.edited ? 0.99 : 0) });
  }
  const [ls, totals, warnings] = compute(lines, catalog, retailer, distributor);
  order.lines = ls; order.totals = totals;
  order.warnings = [...warnings, ...(order.unmatched || []).map((u) => ({ type: "unmatched", text: `Could not find "${u.phrase}" in your catalogue.` }))];
  order.status = order.warnings.length || !ls.length ? "review" : "ready";
  return order;
}

export const initials = (name) => ((name || "").replace(/'/g, "").split(/\s+/).filter((w) => /^[a-z]/i.test(w)).slice(0, 3).map((w) => w[0]).join("") || "BB").toUpperCase();
