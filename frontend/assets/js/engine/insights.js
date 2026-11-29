// Port of backend/src/bazaarvaani/insights.py (keep the two in step).
const DAY = 86400000;
const dt = (s) => (s ? new Date(s) : null);
const dayKey = (d) => d.toLocaleDateString("en-CA");

export function orderValue(o, byId) {
  if (o.totals && o.totals.grandTotal != null) return Number(o.totals.grandTotal);
  let t = 0;
  for (const l of o.lines || []) { const s = byId[l.skuId]; if (s) t += Number(l.qty || 0) * s.rate * (1 + s.gst / 100); }
  return t;
}

export function loadingSheet(orders, catalog) {
  const byId = Object.fromEntries(catalog.map((s) => [s.id, s]));
  const pending = orders.filter((o) => o.status === "billed" && !o.dispatched);
  const rows = {}, stops = {};
  for (const o of pending) {
    (stops[o.area || "Other"] ||= []).push({ orderId: o.id, retailer: o.retailerName, amount: orderValue(o, byId), invoice: o.invoice?.number });
    for (const l of o.lines || []) {
      const r = (rows[l.skuId] ||= { qty: 0, free: 0, shops: new Set() });
      r.qty += Number(l.qty || 0); r.free += Number(l.freeQty || 0); r.shops.add(o.retailerName);
    }
  }
  const items = Object.entries(rows).map(([sid, r]) => {
    const s = byId[sid] || { name: sid, caseSize: 1, category: "" };
    const total = Math.round(r.qty + r.free), cs = parseInt(s.caseSize) || 1;
    return { skuId: sid, name: s.name, category: s.category || "", pieces: total, cases: cs > 1 ? Math.floor(total / cs) : 0, loose: cs > 1 ? total % cs : total, caseSize: cs, shops: r.shops.size };
  }).sort((a, b) => (a.category + a.name).localeCompare(b.category + b.name));
  return { orders: pending.length, items, stops: Object.keys(stops).sort().map((a) => ({ area: a, orders: stops[a] })),
    value: Math.round(pending.reduce((a, o) => a + orderValue(o, byId), 0)) };
}

export function compute(orders, retailers, catalog, payments = [], now = new Date()) {
  const byId = Object.fromEntries(catalog.map((s) => [s.id, s]));
  const today = dayKey(now);
  const billed = orders.filter((o) => o.status === "billed");
  const todays = orders.filter((o) => dayKey(dt(o.createdAt) || now) === today);
  const todaysBilled = todays.filter((o) => o.status === "billed");
  const ai = orders.map((o) => o.aiSeconds).filter(Boolean);
  const trend = [];
  for (let d = 6; d >= 0; d--) {
    const day = new Date(now - d * DAY), k = dayKey(day);
    const ofDay = billed.filter((o) => dayKey(dt(o.createdAt) || now) === k);
    trend.push({ date: k, label: day.toLocaleDateString("en-IN", { weekday: "short" }), value: Math.round(ofDay.reduce((a, o) => a + orderValue(o, byId), 0)), orders: ofDay.length });
  }
  const since = now - 14 * DAY, qty = {};
  for (const o of billed) if ((dt(o.createdAt) || now) >= since) for (const l of o.lines || []) qty[l.skuId] = (qty[l.skuId] || 0) + Number(l.qty || 0);
  const topProducts = Object.entries(qty).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => ({ skuId: k, name: byId[k]?.name || k, pieces: Math.round(v) }));
  const lastBy = {};
  for (const o of billed) { const d = dt(o.createdAt); if (d && (!lastBy[o.retailerId] || d > lastBy[o.retailerId])) lastBy[o.retailerId] = d; }
  const quiet = [];
  for (const r of retailers) {
    const last = lastBy[r.id] || dt(r.lastOrderAt); if (!last) continue;
    const gap = Math.floor((now - last) / DAY), cad = Number(r.cadenceDays || 7);
    if (gap >= Math.max(3, cad * 1.6)) {
      const vals = billed.filter((o) => o.retailerId === r.id).map((o) => orderValue(o, byId));
      quiet.push({ retailerId: r.id, name: r.name, area: r.area, daysSince: gap, usualEvery: cad, lostValue: Math.round(vals.length ? vals.reduce((a, b) => a + b) / vals.length : 0) });
    }
  }
  quiet.sort((a, b) => b.daysSince / Math.max(1, b.usualEvery) - a.daysSince / Math.max(1, a.usualEvery));
  const risk = [];
  for (const s of catalog) {
    const daily = (qty[s.id] || 0) / 14; if (daily <= 0) continue;
    const cover = Number(s.stock || 0) / daily;
    if (cover < 5) risk.push({ skuId: s.id, name: s.name, stock: Math.floor(s.stock || 0), daysCover: Math.round(cover * 10) / 10, suggestReorder: Math.round(daily * 14 - Number(s.stock || 0)) });
  }
  risk.sort((a, b) => a.daysCover - b.daysCover);
  const totalOut = retailers.reduce((a, r) => a + Number(r.outstanding || 0), 0);
  const over = retailers.filter((r) => r.creditLimit && Number(r.outstanding || 0) > Number(r.creditLimit));
  const top = [...retailers].sort((a, b) => Number(b.outstanding || 0) - Number(a.outstanding || 0)).slice(0, 6).filter((r) => Number(r.outstanding || 0) > 0);
  const collected7d = payments.filter((p) => (dt(p.at) || now) >= now - 7 * DAY).reduce((a, p) => a + Number(p.amount), 0);
  const channels = {}; for (const o of orders) channels[o.channel || "whatsapp-text"] = (channels[o.channel || "whatsapp-text"] || 0) + 1;
  return {
    today: { orders: todays.length, billed: todaysBilled.length, value: Math.round(todaysBilled.reduce((a, o) => a + orderValue(o, byId), 0)),
      pendingReview: orders.filter((o) => o.status === "review").length, ready: orders.filter((o) => o.status === "ready").length,
      avgSecondsToBill: ai.length ? Math.round(ai.reduce((a, b) => a + b) / ai.length) : null },
    trend, topProducts, quietShops: quiet.slice(0, 6), stockRisk: risk.slice(0, 6),
    collections: { totalOutstanding: Math.round(totalOut), overLimit: over.map((r) => ({ retailerId: r.id, name: r.name, outstanding: r.outstanding, creditLimit: r.creditLimit })),
      top: top.map((r) => ({ retailerId: r.id, name: r.name, outstanding: r.outstanding || 0, creditLimit: r.creditLimit || 0 })), collected7d: Math.round(collected7d) },
    channels,
  };
}
