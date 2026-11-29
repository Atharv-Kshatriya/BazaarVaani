// Checks the browser's shop analysis matches the Lambda's (run after parity_shop.py).
import { readFileSync } from "node:fs";
import { setLexicon } from "../frontend/assets/js/engine/matcher.js";
import { analyze, parseSale, setIntents, intentOf } from "../frontend/assets/js/engine/shop.js";
import { batches } from "../frontend/assets/js/engine/market.js";
import { buildBill, billNumber, restockCandidates } from "../frontend/assets/js/engine/retail.js";

const seed = JSON.parse(readFileSync(new URL("../frontend/assets/data/seed.json", import.meta.url)));
const lex = JSON.parse(readFileSync(new URL("../frontend/assets/data/lexicon.json", import.meta.url)));
setLexicon(lex); setIntents(lex);
const py = JSON.parse(readFileSync(process.argv[2]));
const now = new Date("2026-11-27T09:30:00+05:30");
let bad = 0;
const check = (label, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) bad++; console.log(`${ok ? "ok  " : "DIFF"} ${label}${ok ? "" : `\n  js: ${JSON.stringify(a)}\n  py: ${JSON.stringify(b)}`}`); };
for (const r of seed.retailers) {
  const h = analyze(r, seed.listings.filter((l) => l.shopId === r.id), seed.catalog, seed.customerOrders, seed.searches, seed.festivals, seed.network, seed.history, now);
  const p = py.shops[r.id];
  check(`${r.id} kpis`, h.kpis, p.kpis);
  check(`${r.id} dead`, h.dead.map((x) => x.listingId), p.dead);
  check(`${r.id} reorder`, h.reorder.map((x) => [x.listingId, x.suggest]), p.reorder);
  check(`${r.id} credit`, [h.credit.score, h.credit.limit, h.credit.eligible], p.credit);
  check(`${r.id} trending`, h.trending.map((x) => [x.term, x.stocked]), p.trending);
}
const s4 = seed.samples.find((s) => s.id === "S4");
check("sale S4", parseSale(s4.text, seed.listings.filter((l) => l.shopId === "R01"), seed.catalog).map((x) => [x.listing.id, x.qty, x.price]), py.sale);
check("intents", seed.samples.map((s) => intentOf(s.text, s.kind === "product" ? "product" : s.kind === "parchi" ? "image" : s.kind)), py.intents);
const custs = Object.fromEntries(seed.customers.map((c) => [c.id, c])), shops = Object.fromEntries(seed.retailers.map((r) => [r.id, r]));
const orders = seed.customerOrders.filter((o) => o.slot.date === "2026-11-27").map((o) => ({ ...o, customerArea: custs[o.customerId].area, shopArea: shops[o.shopId].area, customerName: custs[o.customerId].name, shopName: shops[o.shopId].name }));
check("batches", batches(orders, seed.network, "2026-11-27").map((s) => s.trips.map((t) => [t.orders, t.km])), py.batches);
const catBy = Object.fromEntries(seed.catalog.map((c) => [c.id, c]));
for (const r of seed.retailers) {
  const ls = seed.listings.filter((l) => l.shopId === r.id);
  const pick = ls.filter((l) => Number(l.stock || 0) >= 2).slice(0, 3);
  const lines = pick.map((l, i) => ({ listingId: l.id, qty: 1 + (i % 2), ...(i === 2 ? { price: 2999 } : {}) }));
  const [bill, errs] = buildBill(r, lines, Object.fromEntries(ls.map((l) => [l.id, l])), catBy, { payment: "upi" });
  check(`${r.id} bill`, [billNumber(r, 7, "2026-11-27"), bill.kind, bill.totals, bill.lines.map((x) => [x.gstRate, x.taxable, x.tax]), errs], py.bills[r.id]);
  check(`${r.id} auto-restock`, restockCandidates(ls, new Set(ls.map((l) => l.id)), catBy, seed.festivals, "2026-11-27").map((x) => [x.listingId, x.qty]), py.restock[r.id]);
}
process.exit(bad ? 1 : 0);
