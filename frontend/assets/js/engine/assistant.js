// On-device fallbacks for the two chatbots (ports of assistant.py fallbacks).
// In live mode Amazon Bedrock answers; these only run in preview mode.
import { normalize, Catalog } from "./matcher.js";
import { inr } from "./billing.js";
import { compute, loadingSheet, orderValue } from "./insights.js";

const firstName = (r) => (r.owner || r.name || "").split(" ")[0] || "Bhai";

export function retailerAnswer(question, retailer, catalog, lang = "hi") {
  const q = normalize(question);
  const cat = new Catalog(catalog);
  const parts = [];
  if (/(baaki|baki|outstanding|balance|due|बाकी)/.test(q)) parts.push(lang === "hi" ? `Aapka baaki ₹${inr(retailer.outstanding || 0)} hai.` : `Your outstanding is ₹${inr(retailer.outstanding || 0)}.`);
  const seen = new Set();
  for (const chunk of [q, ...q.split(" aur ")]) for (const [s, sc] of cat.match(chunk, retailer.aliases)) {
    if (sc >= 0.7 && !seen.has(s.id) && !/scheme|baaki|outstanding/.test(s.name.toLowerCase())) {
      seen.add(s.id);
      const price = Math.round(s.rate * (1 + s.gst / 100) * 100) / 100;
      parts.push(`${s.name}: ₹${inr(price, true)} (MRP ₹${s.mrp})${s.scheme ? `, scheme ${s.scheme.label}` : ""}.`);
    }
  }
  if (/(scheme|offer|स्कीम)/.test(q)) {
    const sch = catalog.filter((s) => s.scheme).slice(0, 4).map((s) => `${s.name}: ${s.scheme.label}`);
    if (sch.length) parts.push((lang === "hi" ? "Chalu schemes: " : "Running schemes: ") + sch.join("; ") + ".");
  }
  if (!parts.length) parts.push(lang === "hi" ? "Owner aapko thodi der mein call karenge." : "The owner will call you back shortly.");
  return (lang === "hi" ? `${firstName(retailer)} ji 🙏\n` : `Hi ${firstName(retailer)},\n`) + parts.join("\n");
}

function findRetailer(name, retailers) {
  const n = normalize(name);
  let best = null, score = 0;
  for (const r of retailers) for (const c of [r.name, r.owner || "", r.area || ""]) {
    const cn = normalize(c);
    const s = n && (cn.includes(n) || n.includes(cn.split(" ")[0])) ? 0.9 : 0;
    if (s > score) { best = r; score = s; }
  }
  return score >= 0.45 ? best : null;
}

export function ownerAnswer(q, db) {
  const t = normalize(q);
  const ins = compute(db.orders, db.retailers, db.catalog, db.payments);
  const byId = Object.fromEntries(db.catalog.map((s) => [s.id, s]));
  // a named shop?
  for (const r of db.retailers) {
    const key = normalize(r.name).split(" ")[0];
    if (key.length > 3 && t.includes(key)) {
      const mine = db.orders.filter((o) => o.retailerId === r.id && o.status === "billed").slice(0, 3);
      return { tools: ["retailer_info"], reply: `${r.name} (${r.area})\nBaaki: ₹${inr(r.outstanding || 0)} / limit ₹${inr(r.creditLimit || 0)}\nUsually orders every ${r.cadenceDays} days.\nLast bills: ${mine.map((o) => `₹${inr(orderValue(o, byId))} on ${o.createdAt.slice(5, 10)}`).join(", ") || "none"}` };
    }
  }
  if (/(baaki|outstanding|due|udhaar|बाकी|पैसा|payment|collection)/.test(t)) {
    const rs = [...db.retailers].sort((a, b) => b.outstanding - a.outstanding).slice(0, 5);
    return { tools: ["top_outstanding"], reply: `Market mein kul baaki ₹${inr(ins.collections.totalOutstanding)}.\nSabse zyada:\n${rs.map((r) => `• ${r.name}: ₹${inr(r.outstanding)}${r.outstanding > r.creditLimit ? " (limit se upar)" : ""}`).join("\n")}` };
  }
  if (/(stock|maal|khatam|reorder|स्टॉक)/.test(t)) {
    const cat = new Catalog(db.catalog);
    const words = t.split(" ").filter((w) => w.length > 3 && !/(stock|kitna|hai|maal)/.test(w));
    for (const w of words) { const m = cat.match(w)[0]; if (m && m[1] > 0.8) return { tools: ["stock_lookup"], reply: `${m[0].name}: ${Math.floor(m[0].stock)} pcs in godown.${m[0].scheme ? " Scheme: " + m[0].scheme.label : ""}` }; }
    return { tools: ["stock_lookup"], reply: ins.stockRisk.length ? `Jaldi khatam hoga:\n${ins.stockRisk.map((s) => `• ${s.name}: ${s.stock} pcs (${s.daysCover} din ka)`).join("\n")}` : "Sab stock theek hai." };
  }
  if (/(loading|gaadi|gadi|van|dispatch|गाड़ी|delivery)/.test(t)) {
    const ls = loadingSheet(db.orders, db.catalog);
    return { tools: ["loading_sheet"], reply: `Gaadi mein: ${ls.orders} bill${ls.orders === 1 ? "" : "s"}, ₹${inr(ls.value)}.\nAreas: ${ls.stops.map((s) => s.area).join(", ") || "none"}.\nSabse bada item: ${ls.items.sort((a, b) => b.pieces - a.pieces)[0]?.name || "-"}.` };
  }
  if (/(quiet|chup|चुप|band|nahi aaya|order nahi|silent|gayab)/.test(t)) {
    return { tools: ["business_summary"], reply: ins.quietShops.length ? `Yeh dukaanein chup hain:\n${ins.quietShops.map((q) => `• ${q.name}: ${q.daysSince} din se order nahi (aam taur pe har ${q.usualEvery} din)`).join("\n")}\nKhata page se nudge bhej sakte hain.` : "Sab dukaanein time pe order kar rahi hain." };
  }
  if (/(top|best|sabse zyada bik|selling|bikta)/.test(t)) {
    return { tools: ["business_summary"], reply: `Pichhle 14 din ke top items:\n${ins.topProducts.slice(0, 5).map((p) => `• ${p.name}: ${inr(p.pieces)} pcs`).join("\n")}` };
  }
  const d = ins.today;
  return { tools: ["business_summary"], reply: `Aaj ${d.orders} orders aaye, ${d.billed} bill bane (₹${inr(d.value)}).\n${d.pendingReview} check karne baaki, ${d.ready} bill ke liye taiyaar.\nMarket mein kul baaki ₹${inr(ins.collections.totalOutstanding)}.` };
}
