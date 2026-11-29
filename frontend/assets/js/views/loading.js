import { esc, icon, rs, inr, toast } from "../ui.js";
import { session } from "../storage.js";

export async function renderLoading(root, ctx) {
  root.className = "view";
  root.innerHTML = `<div class="page"><p class="muted">Loading…</p></div>`;
  let ls;
  try { ls = (await ctx.state.api.loading()).loading; } catch (e) { root.innerHTML = `<div class="page"><div class="alert">${esc(e.message)}</div></div>`; return; }
  const ticks = JSON.parse(session.get("bazaarvaani-ticks") || "{}");
  let cat = "";
  const rows = ls.items.map((it) => {
    let head = "";
    if (it.category !== cat) { cat = it.category; head = `<tr class="cat-row"><td colspan="6">${esc(cat || "Other")}</td></tr>`; }
    return head + `<tr><td><input type="checkbox" class="tick" data-tick="${it.skuId}" ${ticks[it.skuId] ? "checked" : ""} aria-label="Loaded ${esc(it.name)}"></td>
      <td><b>${esc(it.name)}</b></td>
      <td class="big num">${it.cases ? it.cases : "—"}</td>
      <td class="big num">${it.loose || (it.cases ? "—" : 0)}</td>
      <td class="num">${inr(it.pieces)} <span class="small muted">${it.caseSize > 1 ? `(${it.caseSize}/peti)` : ""}</span></td>
      <td class="num">${it.shops}</td></tr>`;
  }).join("");
  root.innerHTML = `<div class="page">
    <div class="pagehead">
      <div><h1>Tomorrow's van</h1><p>Everything billed but not yet loaded, added up by product, so the godown loads once instead of shop by shop.</p></div>
      <div class="pagehead__actions noprint"><button class="btn" onclick="print()">${icon("print")}Print loading sheet</button>
      <button class="btn btn--primary" data-all ${ls.orders ? "" : "disabled"}>${icon("truck")}Mark all loaded</button></div>
    </div>
    <div class="kpis">
      <div class="kpi"><span>Bills to deliver</span><strong class="num">${ls.orders}</strong></div>
      <div class="kpi"><span>Value on the van</span><strong class="num">${rs(ls.value)}</strong></div>
      <div class="kpi"><span>Products</span><strong class="num">${ls.items.length}</strong></div>
      <div class="kpi"><span>Areas</span><strong class="num">${ls.stops.length}</strong><em>${esc(ls.stops.map((s) => s.area).join(", "))}</em></div>
    </div>
    ${ls.orders ? `<div class="grid" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start">
      <div class="sheet"><table>
        <thead><tr><th style="width:40px">Loaded</th><th>Product</th><th>Peti</th><th>Loose</th><th>Total pcs</th><th>Shops</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
      <div class="panel"><div class="panel__head"><h3>Delivery stops</h3></div>
        ${ls.stops.map((s) => `<h3 style="font-size:14px;margin:12px 0 4px">${esc(s.area)}</h3><ul class="list">${s.orders.map((o) => `<li><div class="grow"><b>${esc(o.retailer)}</b><span>${esc(o.invoice || "")}</span></div><span class="num">${rs(o.amount)}</span></li>`).join("")}</ul>`).join("")}
      </div></div>`
      : `<div class="panel empty">${icon("truck")}<strong>Nothing to load yet</strong><p>Bills you confirm today show up here, added up for the van.</p></div>`}
  </div>`;
  root.querySelectorAll("[data-tick]").forEach((c) => (c.onchange = () => { ticks[c.dataset.tick] = c.checked; session.set("bazaarvaani-ticks", JSON.stringify(ticks)); }));
  root.querySelector("[data-all]")?.addEventListener("click", async () => {
    const r = await ctx.state.api.dispatchAll();
    session.del("bazaarvaani-ticks");
    toast(`${r.dispatched} bills marked as loaded`);
    await ctx.refreshOrders();
    renderLoading(root, ctx);
  });
}
