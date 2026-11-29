import { esc, icon, rs, when, toast, drawer, initials } from "../ui.js";

export async function renderKhata(root, ctx, rid) {
  root.className = "view";
  const { state } = ctx;
  try { state.retailers = (await state.api.retailers()).retailers; } catch { /* keep cached */ }
  const rows = [...state.retailers].sort((a, b) => (b.outstanding || 0) - (a.outstanding || 0));
  const total = rows.reduce((a, r) => a + Number(r.outstanding || 0), 0);
  const over = rows.filter((r) => r.creditLimit && r.outstanding > r.creditLimit).length;
  root.innerHTML = `<div class="page">
    <div class="pagehead">
      <div><h1>Khata</h1><p>Every shop's running balance, credit limit and the words they use for your products.</p></div>
      <div class="pagehead__actions"><button class="btn" data-add>${icon("plus")}Add shop</button></div>
    </div>
    <div class="kpis">
      <div class="kpi"><span>Market outstanding</span><strong class="num">${rs(total)}</strong></div>
      <div class="kpi"><span>Shops</span><strong class="num">${rows.length}</strong></div>
      <div class="kpi"><span>Over credit limit</span><strong class="num" style="color:${over ? "var(--red)" : "inherit"}">${over}</strong></div>
      <div class="kpi"><span>Words learned</span><strong class="num">${rows.reduce((a, r) => a + Object.keys(r.aliases || {}).length, 0)}</strong><em>shop-specific product names</em></div>
    </div>
    <div class="panel" style="padding:4px 8px"><table class="table">
      <thead><tr><th>Shop</th><th>Area</th><th>Last order</th><th class="r">Outstanding</th><th>Credit used</th><th>Language</th></tr></thead>
      <tbody>${rows.map((r) => {
        const pct = r.creditLimit ? Math.min(100, Math.round((r.outstanding / r.creditLimit) * 100)) : 0;
        const cls = pct >= 100 ? "meter--over" : pct >= 80 ? "meter--warn" : "";
        return `<tr class="clickable" data-r="${r.id}"><td><b>${esc(r.name)}</b><div class="small muted">${esc(r.owner || "")}</div></td><td>${esc(r.area || "")}</td>
          <td class="small">${r.lastOrderAt ? esc(when(r.lastOrderAt)) : "—"}</td><td class="r num"><b>${rs(r.outstanding || 0)}</b></td>
          <td><div class="meter ${cls}" title="${pct}% of ${rs(r.creditLimit)}"><i style="width:${pct}%"></i></div><span class="small muted">${r.creditLimit ? `${pct}% of ${rs(r.creditLimit)}` : "No limit set"}</span></td>
          <td class="small">${esc(state.languages?.[r.lang] || r.lang || "")}</td></tr>`;
      }).join("")}</tbody></table></div>
  </div>`;
  root.querySelectorAll("[data-r]").forEach((tr) => (tr.onclick = () => openShop(ctx, tr.dataset.r, () => renderKhata(root, ctx))));
  root.querySelector("[data-add]").onclick = () => editShop(ctx, null, () => renderKhata(root, ctx));
  if (rid) openShop(ctx, rid, () => renderKhata(root, ctx));
}

async function openShop(ctx, rid, refresh) {
  const { state } = ctx;
  const r = ctx.retailer(rid);
  if (!r) return;
  const bills = state.orders.filter((o) => o.retailerId === rid && o.status === "billed").slice(0, 6);
  const aliases = Object.entries(r.aliases || {});
  const d = drawer(`
    <div class="drawer__head"><span class="avatar">${esc(initials(r.name))}</span><div><h2>${esc(r.name)}</h2><span class="small muted">${esc(r.owner || "")} · ${esc(r.area || "")} · ${esc(r.phone || "")}</span></div><button class="iconbtn" data-close style="margin-left:auto" aria-label="Close">${icon("x")}</button></div>
    <div class="drawer__body">
      <div class="kpis" style="grid-template-columns:1fr 1fr;margin:0">
        <div class="kpi"><span>Outstanding</span><strong class="num">${rs(r.outstanding || 0)}</strong></div>
        <div class="kpi"><span>Credit limit</span><strong class="num">${rs(r.creditLimit || 0)}</strong><em>orders every ~${r.cadenceDays || 7} days</em></div>
      </div>
      <form class="panel grid" data-pay>
        <h3>Record a payment</h3>
        <div class="grid grid--2"><label class="field"><span>Amount</span><input class="input num" name="amount" type="number" min="1" step="1" inputmode="numeric" required></label>
        <label class="field"><span>Mode</span><select class="select" name="mode"><option value="upi">UPI</option><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="neft">NEFT</option></select></label></div>
        <button class="btn btn--primary">${icon("rupee")}Save payment</button>
      </form>
      <div class="panel grid">
        <h3>Message ${esc(r.owner?.split(" ")[0] || "the shop")} on WhatsApp</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn--sm" data-draft="reminder">Draft payment reminder</button><button class="btn btn--sm" data-draft="nudge">Draft order nudge</button></div>
        <textarea class="textarea" rows="4" data-msg placeholder="Write a message, or let AI draft one in ${esc(state.languages?.[r.lang] || "their language")}"></textarea>
        <button class="btn" data-send>${icon("send")}Send on WhatsApp</button>
      </div>
      <div class="panel">
        <h3>Words this shop uses</h3>
        <p class="small muted" style="margin:4px 0 8px">Learned when you corrected a line. Next time these are matched automatically.</p>
        ${aliases.length ? `<ul class="list">${aliases.map(([p, sid]) => `<li><div class="grow"><b>"${esc(p)}"</b><span>${esc(ctx.sku(sid)?.name || sid)}</span></div><button class="btn btn--sm btn--quiet" data-unlearn="${esc(p)}">Forget</button></li>`).join("")}</ul>` : `<p class="small muted">None yet.</p>`}
      </div>
      <div class="panel"><h3>Recent bills</h3>
        ${bills.length ? `<ul class="list">${bills.map((o) => `<li><div class="grow"><b>${esc(o.invoice?.number || "")}</b><span>${esc(when(o.createdAt))} · ${o.lines.length} items</span></div><span class="num">${rs(o.totals?.grandTotal || 0)}</span></li>`).join("")}</ul>` : `<p class="small muted">No bills yet.</p>`}
      </div>
      <button class="btn" data-edit>Edit shop details</button>
    </div>`);
  const p = d.panel;
  p.querySelector("[data-pay]").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try { await state.api.payment(rid, f); toast(`${rs(f.amount)} received from ${r.name}`); d.close(); refresh(); } catch (err) { toast(err.message, true); }
  };
  p.querySelectorAll("[data-draft]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; const ta = p.querySelector("[data-msg]"); ta.value = "Drafting…";
    try { ta.value = (await state.api.messageRetailer(rid, { purpose: b.dataset.draft })).text; } catch (err) { ta.value = ""; toast(err.message, true); }
    b.disabled = false;
  }));
  p.querySelector("[data-send]").onclick = async () => {
    const text = p.querySelector("[data-msg]").value.trim();
    if (!text) return toast("Write or draft a message first.", true);
    await state.api.messageRetailer(rid, { text, send: true });
    toast("Sent on WhatsApp");
    state.phoneRetailer = rid;
    document.dispatchEvent(new CustomEvent("bazaarvaani:thread", { detail: rid }));
  };
  p.querySelectorAll("[data-unlearn]").forEach((b) => (b.onclick = async () => { await state.api.deleteAlias(rid, b.dataset.unlearn); toast("Forgotten"); d.close(); refresh(); }));
  p.querySelector("[data-edit]").onclick = () => { d.close(); editShop(ctx, r, refresh); };
}

function editShop(ctx, r, refresh) {
  const langs = ctx.state.languages || {};
  const d = drawer(`<h2>${r ? "Edit shop" : "Add a shop"}</h2><form class="grid" data-f>
    <label class="field"><span>Shop name</span><input class="input" name="name" required value="${esc(r?.name || "")}"></label>
    <div class="grid grid--2"><label class="field"><span>Owner</span><input class="input" name="owner" value="${esc(r?.owner || "")}"></label>
    <label class="field"><span>Area</span><input class="input" name="area" value="${esc(r?.area || "")}"></label></div>
    <div class="grid grid--2"><label class="field"><span>WhatsApp number</span><input class="input" name="phone" inputmode="tel" value="${esc(r?.phone || "")}" placeholder="+91…"></label>
    <label class="field"><span>Reply language</span><select class="select" name="lang">${Object.entries(langs).map(([k, v]) => `<option value="${k}" ${k === (r?.lang || "hi") ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label></div>
    <div class="grid grid--2"><label class="field"><span>Credit limit (₹)</span><input class="input num" name="creditLimit" type="number" min="0" value="${r?.creditLimit ?? 20000}"></label>
    <label class="field"><span>Usually orders every (days)</span><input class="input num" name="cadenceDays" type="number" min="1" value="${r?.cadenceDays ?? 5}"></label></div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn--primary">Save shop</button></div></form>`, { modal: true });
  d.panel.querySelector("[data-f]").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try { await ctx.state.api.upsertRetailer({ ...(r ? { id: r.id } : {}), ...f }); await ctx.refreshMaster(); toast("Shop saved"); d.close(); refresh(); } catch (err) { toast(err.message, true); }
  };
}
