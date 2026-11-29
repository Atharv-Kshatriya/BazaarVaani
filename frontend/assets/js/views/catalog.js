import { esc, icon, rs, inr, toast, drawer } from "../ui.js";

export async function renderCatalog(root, ctx) {
  root.className = "view";
  const { state } = ctx;
  try { state.catalog = (await state.api.catalog()).catalog; } catch { /* cached */ }
  let q = "";
  const draw = () => {
    const rows = state.catalog.filter((s) => !q || (s.name + " " + (s.aliases || []).join(" ")).toLowerCase().includes(q));
    root.querySelector("tbody").innerHTML = rows.map((s) => `<tr class="clickable" data-s="${esc(s.id)}">
      <td><b>${esc(s.name)}</b><div class="small muted">${esc((s.aliases || []).slice(0, 4).join(", "))}${(s.aliases || []).length > 4 ? "…" : ""}</div></td>
      <td class="small">${esc(s.category || "")}</td><td class="r num">${rs(s.rate, true)}</td><td class="r num">${rs(s.mrp)}</td><td class="r num">${s.gst}%</td>
      <td class="r num" style="${s.stock <= 0 ? "color:var(--red);font-weight:600" : ""}">${inr(s.stock)}</td><td class="r num">${s.caseSize}</td>
      <td class="small">${s.scheme ? `<span class="chip chip--billed">${esc(s.scheme.label)}</span>` : ""}</td></tr>`).join("") || `<tr><td colspan="8" class="muted">No products match "${esc(q)}".</td></tr>`;
    root.querySelectorAll("[data-s]").forEach((tr) => (tr.onclick = () => edit(ctx, state.catalog.find((s) => s.id === tr.dataset.s), () => renderCatalog(root, ctx))));
  };
  root.innerHTML = `<div class="page">
    <div class="pagehead"><div><h1>Catalogue</h1><p>Your products, prices to retailers (before GST), schemes and stock. The "also called" words help BazaarVaani understand orders.</p></div>
      <div class="pagehead__actions"><button class="btn" data-import>Import CSV</button><button class="btn btn--primary" data-add>${icon("plus")}Add product</button></div></div>
    <div class="panel" style="padding:12px 12px 4px">
      <label class="sr-only" for="cq">Search products</label>
      <input class="input" id="cq" type="search" placeholder="Search by name or what shops call it (e.g. neela sabun, chai patti)" style="max-width:460px;margin-bottom:8px">
      <table class="table"><thead><tr><th>Product</th><th>Category</th><th class="r">Rate</th><th class="r">MRP</th><th class="r">GST</th><th class="r">Stock</th><th class="r">Per peti</th><th>Scheme</th></tr></thead><tbody></tbody></table>
    </div>
    <p class="small muted" style="margin-top:10px">GST rates follow the 22 Sept 2025 structure (0/5/18/40%). Demo prices are indicative; check rates with your CA before going live.</p>
  </div>`;
  root.querySelector("#cq").oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  root.querySelector("[data-add]").onclick = () => edit(ctx, null, () => renderCatalog(root, ctx));
  root.querySelector("[data-import]").onclick = () => importCsv(ctx, () => renderCatalog(root, ctx));
  draw();
}

function edit(ctx, s, refresh) {
  const d = drawer(`<h2>${s ? "Edit product" : "Add product"}</h2><form class="grid" data-f>
    <label class="field"><span>Name with pack size</span><input class="input" name="name" required value="${esc(s?.name || "")}" placeholder="e.g. Tata Salt 1 kg"></label>
    <div class="grid grid--2"><label class="field"><span>Brand</span><input class="input" name="brand" value="${esc(s?.brand || "")}"></label>
    <label class="field"><span>Category</span><input class="input" name="category" value="${esc(s?.category || "")}"></label></div>
    <div class="grid grid--3"><label class="field"><span>Rate to retailer (₹, before GST)</span><input class="input num" name="rate" type="number" step="0.01" min="0" required value="${s?.rate ?? ""}"></label>
    <label class="field"><span>MRP (₹)</span><input class="input num" name="mrp" type="number" step="0.01" min="0" value="${s?.mrp ?? ""}"></label>
    <label class="field"><span>GST %</span><select class="select" name="gst">${[0, 5, 18, 40].map((g) => `<option ${Number(s?.gst ?? 5) === g ? "selected" : ""}>${g}</option>`).join("")}</select></label></div>
    <div class="grid grid--3"><label class="field"><span>HSN</span><input class="input" name="hsn" value="${esc(s?.hsn || "")}"></label>
    <label class="field"><span>Pieces per peti</span><input class="input num" name="caseSize" type="number" min="1" value="${s?.caseSize ?? 1}"></label>
    <label class="field"><span>Stock (pcs)</span><input class="input num" name="stock" type="number" value="${s?.stock ?? 0}"></label></div>
    <label class="field"><span>Also called (comma separated)</span><textarea class="textarea" name="aliases" rows="2">${esc((s?.aliases || []).join(", "))}</textarea><span class="hint">Hinglish, Hindi or local names shops use: namak, नमक, tata namak</span></label>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn--primary">Save product</button></div></form>`, { modal: true });
  d.panel.querySelector("[data-f]").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    f.aliases = f.aliases.split(",").map((x) => x.trim()).filter(Boolean);
    try { await ctx.state.api.upsertSku({ ...(s ? { id: s.id, scheme: s.scheme } : {}), ...f }); await ctx.refreshMaster(); toast("Product saved"); d.close(); refresh(); } catch (err) { toast(err.message, true); }
  };
}

function importCsv(ctx, refresh) {
  const d = drawer(`<h2>Import products from CSV</h2>
    <p class="small">Columns: <span class="code">name,mrp,rate,gst,hsn,caseSize,stock,aliases</span>. Separate aliases with <span class="code">|</span>. Export from Tally or Excel as CSV.</p>
    <textarea class="textarea" rows="8" data-csv>name,mrp,rate,gst,hsn,caseSize,stock,aliases
Patanjali Dant Kanti 100 g,60,50.4,5,3306,72,100,dant kanti|patanjali paste</textarea>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn btn--primary" data-go>Import</button></div>`, { modal: true });
  d.panel.querySelector("[data-go]").onclick = async () => {
    try { const r = await ctx.state.api.importCsv(d.panel.querySelector("[data-csv]").value); await ctx.refreshMaster(); toast(`${r.imported} products imported`); d.close(); refresh(); } catch (e) { toast(e.message, true); }
  };
}
