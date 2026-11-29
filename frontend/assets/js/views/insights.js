import { esc, icon, rs, inr, toast } from "../ui.js";

export async function renderInsights(root, ctx) {
  root.className = "view";
  root.innerHTML = `<div class="page"><p class="muted">Adding it up…</p></div>`;
  let ins;
  try { ins = (await ctx.state.api.insights()).insights; } catch (e) { root.innerHTML = `<div class="page"><div class="alert">${esc(e.message)}</div></div>`; return; }
  const max = Math.max(1, ...ins.trend.map((d) => d.value));
  const ch = ins.channels || {};
  const voice = Object.entries(ch).filter(([k]) => k.includes("voice")).reduce((a, [, v]) => a + v, 0);
  const photo = Object.entries(ch).filter(([k]) => k.includes("photo") || k.includes("image")).reduce((a, [, v]) => a + v, 0);
  const totalCh = Object.values(ch).reduce((a, b) => a + b, 0) || 1;
  root.innerHTML = `<div class="page">
    <div class="pagehead"><div><h1>How the business is doing</h1><p>Worked out from your bills, khata and stock. Ask Munim-ji for anything not shown here.</p></div>
      <div class="pagehead__actions"><button class="btn" data-ask>${icon("chat")}Ask Munim-ji</button></div></div>
    <div class="kpis">
      <div class="kpi"><span>Billed today</span><strong class="num">${rs(ins.today.value)}</strong><em>${ins.today.billed} bill${ins.today.billed === 1 ? "" : "s"}</em></div>
      <div class="kpi"><span>Waiting for your check</span><strong class="num">${ins.today.pendingReview}</strong><em>${ins.today.ready} ready to bill</em></div>
      <div class="kpi"><span>Message to draft bill</span><strong class="num">${ins.today.avgSecondsToBill ? ins.today.avgSecondsToBill + "s" : "—"}</strong><em>average, all channels</em></div>
      <div class="kpi"><span>Market outstanding</span><strong class="num">${rs(ins.collections.totalOutstanding)}</strong><em>${rs(ins.collections.collected7d)} collected this week</em></div>
    </div>
    <div class="grid grid--2">
      <div class="panel"><div class="panel__head"><h3>Sales, last 7 days</h3></div>
        <div class="bars" role="img" aria-label="Billed value per day">${ins.trend.map((d, i) => `<div class="bar ${i === 6 ? "is-today" : ""}"><b class="num">${d.value ? "₹" + compact(d.value) : ""}</b><i style="height:${Math.round((d.value / max) * 120)}px"></i><span>${esc(d.label)}</span></div>`).join("")}</div>
      </div>
      <div class="panel"><div class="panel__head"><h3>Shops that have gone quiet</h3></div>
        ${ins.quietShops.length ? `<ul class="list">${ins.quietShops.map((q) => `<li><div class="grow"><b>${esc(q.name)}</b><span>${q.daysSince} days since last order · usually every ${q.usualEvery} · avg bill ${rs(q.lostValue)}</span></div><button class="btn btn--sm" data-nudge="${q.retailerId}">${icon("whatsapp")}Nudge</button></li>`).join("")}</ul>` : `<p class="muted">Every shop is ordering on its usual rhythm.</p>`}
      </div>
      <div class="panel"><div class="panel__head"><h3>Reorder soon</h3></div>
        ${ins.stockRisk.length ? `<ul class="list">${ins.stockRisk.map((s) => `<li><div class="grow"><b>${esc(s.name)}</b><span>${s.stock} pcs left · about ${s.daysCover} days at current sales</span></div><span class="chip chip--review">Order ~${inr(Math.max(0, s.suggestReorder))}</span></li>`).join("")}</ul>` : `<p class="muted">Stock covers at least 5 days for every product.</p>`}
      </div>
      <div class="panel"><div class="panel__head"><h3>Money to collect</h3></div>
        <ul class="list">${ins.collections.top.map((r) => `<li><div class="grow"><b>${esc(r.name)}</b><span>${r.creditLimit ? `${Math.round((r.outstanding / r.creditLimit) * 100)}% of ${rs(r.creditLimit)} limit` : "no limit"}</span></div><span class="num" style="${r.creditLimit && r.outstanding > r.creditLimit ? "color:var(--red);font-weight:700" : ""}">${rs(r.outstanding)}</span></li>`).join("")}</ul>
      </div>
      <div class="panel"><div class="panel__head"><h3>Best sellers, 14 days</h3></div>
        <ul class="list">${ins.topProducts.map((p) => `<li><div class="grow"><b>${esc(p.name)}</b></div><span class="num">${inr(p.pieces)} pcs</span></li>`).join("")}</ul>
      </div>
      <div class="panel"><div class="panel__head"><h3>How orders arrive</h3></div>
        <ul class="list">
          <li><div class="grow"><b>Voice notes</b><span>heard by Amazon Bedrock (Voxtral)</span></div><span class="num">${Math.round((voice / totalCh) * 100)}%</span></li>
          <li><div class="grow"><b>Photos of handwritten lists</b><span>read by Bedrock vision</span></div><span class="num">${Math.round((photo / totalCh) * 100)}%</span></li>
          <li><div class="grow"><b>Typed messages and calls</b><span>read by Amazon Bedrock</span></div><span class="num">${Math.round(((totalCh - voice - photo) / totalCh) * 100)}%</span></li>
        </ul>
      </div>
    </div>
  </div>`;
  root.querySelector("[data-ask]").onclick = () => ctx.openDock("munim");
  root.querySelectorAll("[data-nudge]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      const { text } = await ctx.state.api.messageRetailer(b.dataset.nudge, { purpose: "nudge" });
      await ctx.state.api.messageRetailer(b.dataset.nudge, { text, send: true });
      toast("Nudge sent on WhatsApp");
      ctx.state.phoneRetailer = b.dataset.nudge;
      document.dispatchEvent(new CustomEvent("bazaarvaani:thread", { detail: b.dataset.nudge }));
    } catch (e) { toast(e.message, true); b.disabled = false; }
  }));
}

const compact = (v) => (v >= 100000 ? (v / 100000).toFixed(1) + "L" : v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + "k" : String(v));
