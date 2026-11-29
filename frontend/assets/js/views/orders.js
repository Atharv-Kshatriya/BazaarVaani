import { esc, icon, rs, qtyFmt, when, dayLabel, statusChip, channelIcon, channelLabel, toast, drawer, waveBars, $ } from "../ui.js";
import { locate } from "../engine/matcher.js";
import { speak } from "../media.js";

const WORKING = new Set(["received", "transcribing", "transcribed", "reading"]);
const FILTERS = [
  ["active", "all", (o) => !["billed", "cancelled", "answered"].includes(o.status)],
  ["review", "review", (o) => o.status === "review" || o.status === "failed"],
  ["ready", "ready", (o) => o.status === "ready"],
  ["billed", "billed", (o) => o.status === "billed"],
  ["questions", "questions", (o) => o.status === "answered"],
];
let abort = null;
let draft = null; // { id, lines, unmatched, learn: {} }
let saveTimer = null;

export function renderOrders(root, ctx, selectedId) {
  abort?.abort();
  abort = new AbortController();
  const { state } = ctx;
  state.selectedId = selectedId || null;
  if (state.filter === "active" && !state.orders.some(FILTERS[0][2]) && !state.filterTouched) state.filter = "all";
  root.className = "view view--split" + (selectedId ? " has-selection" : "");
  root.innerHTML = `<div class="daybook"><div class="daybook__filters" role="toolbar" aria-label="Filter orders"></div><div class="daybook__list"></div></div><div class="review" id="review" aria-live="polite"></div>`;
  const list = root.querySelector(".daybook__list");
  const filters = root.querySelector(".daybook__filters");

  const drawFilters = () => {
    filters.innerHTML = FILTERS.map(([k, label, fn]) => {
      const n = state.orders.filter(fn).length;
      return `<button class="seg" data-f="${k}" aria-pressed="${state.filter === k}">${k === "active" ? ctx.t("open") : ctx.t(label)} <b>${n}</b></button>`;
    }).join("") + `<button class="seg" data-f="all" aria-pressed="${state.filter === "all"}">${ctx.t("all")}</button>`;
  };
  const drawList = () => {
    const fn = state.filter === "all" ? () => true : FILTERS.find((f) => f[0] === state.filter)?.[2] || (() => true);
    const rows = state.orders.filter(fn);
    if (!rows.length) {
      list.innerHTML = `<div class="empty">${icon("inbox")}<strong>No orders here</strong><p>Open the retailer phone and send a sample voice note, parchi photo or text. It will appear here in a few seconds.</p><button class="btn btn--primary" data-open-phone>${icon("phone")}Open retailer phone</button></div>`;
      return;
    }
    let html = "", day = "";
    for (const o of rows.slice(0, 120)) {
      const d = dayLabel(o.createdAt);
      if (d !== day) { html += `<div class="daygroup">${esc(d)}</div>`; day = d; }
      html += entry(o, state.selectedId === o.id);
    }
    list.innerHTML = html;
  };
  const drawReview = () => renderReview(root.querySelector("#review"), ctx);
  drawFilters(); drawList(); drawReview();

  filters.addEventListener("click", (e) => {
    const b = e.target.closest("[data-f]"); if (!b) return;
    state.filter = b.dataset.f; state.filterTouched = true; drawFilters(); drawList();
  }, { signal: abort.signal });
  list.addEventListener("click", (e) => {
    if (e.target.closest("[data-open-phone]")) return ctx.openDock("phone");
    const b = e.target.closest("[data-id]"); if (!b) return;
    ctx.go(`#/orders/${b.dataset.id}`);
  }, { signal: abort.signal });
  document.addEventListener("bazaarvaani:orders", () => {
    drawFilters(); drawList();
    const o = state.orders.find((x) => x.id === state.selectedId);
    const editing = document.activeElement?.closest?.(".ledger");
    if (o && !editing && (!draft || draft.id !== o.id || draft.status !== o.status)) drawReview();
  }, { signal: abort.signal });
  document.addEventListener("bazaarvaani:select", (e) => ctx.go(`#/orders/${e.detail}`), { signal: abort.signal });
}

function entry(o, current) {
  const lines = o.lines || [];
  const what = WORKING.has(o.status) ? ({ transcribing: "Listening to the voice note…", reading: "Reading the order…" }[o.status] || "Received, reading…")
    : o.kind === "question" ? `Q: ${o.question || o.input?.text || ""}`
    : lines.length ? `${lines.length} item${lines.length > 1 ? "s" : ""} · ${lines.slice(0, 3).map((l) => l.name.split(" ").slice(0, 2).join(" ")).join(", ")}`
    : (o.input?.transcript || o.input?.text || o.error || "");
  const amt = o.totals?.grandTotal ? rs(o.totals.grandTotal) : "";
  const fresh = ["review", "ready"].includes(o.status) || WORKING.has(o.status);
  return `<button class="entry ${fresh ? "entry--new" : ""}" data-id="${o.id}" aria-current="${current}">
    <span class="entry__icon">${channelIcon(o)}</span>
    <span style="min-width:0"><span class="entry__who">${esc(o.retailerName)}</span><span class="entry__what">${esc(what)}</span></span>
    <span class="entry__side">${amt ? `<span class="entry__amt num">${amt}</span>` : ""}${statusChip(o.status)}<span class="small muted">${esc(when(o.createdAt).replace(/^Yesterday /, ""))}</span></span>
  </button>`;
}

// ---------------------------------------------------------------- review pane

async function renderReview(el, ctx) {
  const { state } = ctx;
  const id = state.selectedId;
  if (!id) {
    el.innerHTML = `<div class="empty" style="padding-top:12vh">${icon("inbox")}<strong>Pick an order to check and bill</strong>
      <p>Each line of the draft bill is linked to the words the shop owner used, so you can check it in seconds.</p>
      <button class="btn" data-open-phone>${icon("phone")}Send a test order from the retailer phone</button></div>`;
    el.querySelector("[data-open-phone]").onclick = () => ctx.openDock("phone");
    draft = null;
    return;
  }
  let o = state.orders.find((x) => x.id === id);
  try { o = (await state.api.order(id)).order; } catch (e) { if (!o) { el.innerHTML = `<div class="empty">${icon("alert")}<strong>${esc(e.message)}</strong></div>`; return; } }
  const i = state.orders.findIndex((x) => x.id === id);
  if (i >= 0) state.orders[i] = { ...state.orders[i], ...o };
  const r = ctx.retailer(o.retailerId) || { name: o.retailerName };
  const editable = ["review", "ready"].includes(o.status);
  if (!draft || draft.id !== o.id || !editable || draft.status !== o.status) {
    draft = { id: o.id, status: o.status, lines: (o.lines || []).map((l) => ({ ...l })), unmatched: (o.unmatched || []).map((u) => ({ ...u })), learn: {} };
  }
  const animate = editable && !state.writtenIn.has(o.id) && (state.justSent.has(o.id) || Date.now() - new Date(o.createdAt).getTime() < 90000);
  if (animate) state.writtenIn.add(o.id);
  state.justSent.delete(o.id);

  el.innerHTML = `
    <div class="review__head">
      <button class="iconbtn" data-back aria-label="Back to list" style="display:none">${icon("back")}</button>
      <div>
        <h2>${esc(o.retailerName)}</h2>
        <div class="review__meta">
          <span>${esc(channelLabel(o))} · ${esc(when(o.createdAt))}</span>
          ${r.area ? `<span>${esc(r.area)}</span>` : ""}
          ${r.creditLimit ? `<span>Khata <b>${rs(r.outstanding)}</b> of ${rs(r.creditLimit)}</span>` : ""}
          ${o.invoice ? `<span>Bill <b>${esc(o.invoice.number)}</b></span>` : ""}
        </div>
      </div>
      <div class="review__actions">
        ${statusChip(o.status)}
        ${editable || o.status === "failed" ? `<button class="btn btn--sm" data-ask>${icon("whatsapp")}${ctx.t("ask")}</button>` : ""}
        ${editable ? `<button class="btn btn--sm btn--quiet" data-cancel>${ctx.t("cancel")}</button>` : ""}
        ${o.status === "billed" ? `<a class="btn btn--sm" data-bill target="_blank" rel="noopener">${icon("print")}View bill</a>
           ${!o.dispatched ? `<button class="btn btn--sm" data-dispatch>${icon("truck")}Mark loaded</button>` : `<span class="chip">Loaded on van</span>`}` : ""}
      </div>
    </div>
    ${WORKING.has(o.status) ? processing(o) : `
      ${heard(o)}
      ${o.answer ? `<div class="answer"><b>BazaarVaani replied to ${esc(r.owner || r.name)}</b>${esc(o.answer)}</div>` : ""}
      ${o.status === "failed" ? `<div class="alert alert--credit">${icon("alert")}<span>${esc(o.error || "We couldn't read this message.")} Ask the shop to type the order, or add items below.</span></div>` : ""}
      ${alerts(o)}
      ${o.kind === "question" ? "" : ledger(o, ctx, editable, animate)}
      ${o.stockIn?.length ? `<div class="alert alert--info">${icon("box")}<span><b>${esc(r.name)}'s BazaarVaani stock went up by itself:</b> ${o.stockIn.map((c) => `+${c.added} ${esc(c.title)}${c.new ? " (new, ready to publish)" : ""}`).join(", ")}. <a href="#/shop/stock" data-goshop="${esc(r.id)}">Open the shop</a></span></div>` : ""}
      ${editable ? stickybar(o, ctx) : ""}`}
  `;
  bind(el, o, ctx, editable);
}

function processing(o) {
  const k = o.input?.kind;
  const steps = k === "voice"
    ? [["received", "Voice note received"], ["transcribing", "Listening — Bedrock speech model (Voxtral)"], ["reading", "Understanding the order — Amazon Bedrock"], ["pricing", "Prices, schemes, GST, stock and credit"]]
    : k === "image"
      ? [["received", "Photo received"], ["reading", "Reading the handwriting — Bedrock vision"], ["pricing", "Prices, schemes, GST, stock and credit"]]
      : [["received", "Message received"], ["reading", "Understanding the order — Amazon Bedrock"], ["pricing", "Prices, schemes, GST, stock and credit"]];
  const now = o.status === "transcribed" ? "reading" : o.status;
  const at = Math.max(0, steps.findIndex((s) => s[0] === now));
  return `<div class="processing">
    <h3>Working on it</h3>
    <ol class="steps">${steps.map((s, i) => `<li class="${i < at ? "done" : i === at ? "now" : ""}">${esc(s[1])}</li>`).join("")}</ol>
    <p class="small muted">Usually 10–20 seconds for a voice note. You can keep working; it will appear in the list.</p>
  </div>`;
}

function heard(o) {
  const src = o.input?.transcript || o.input?.text || "";
  const k = o.input?.kind;
  const lab = { voice: ["voice", "Voice note, transcribed"], image: ["photo", "Photo of handwritten list, read by AI"], text: ["text", "Text message"] }[k] || ["text", "Message"];
  const items = [...(o.lines || []).map((l, i) => ({ n: i + 1, phrase: l.phrase, cls: l.confidence >= 0.8 ? "" : "mark--review", key: `l${i}` })),
    ...(o.unmatched || []).map((u, i) => ({ n: (o.lines || []).length + i + 1, phrase: u.phrase, cls: "mark--miss", key: `u${i}` }))];
  const spans = [];
  for (const it of items) {
    for (const part of String(it.phrase || "").split(" + ")) {
      const at = locate(src, part);
      if (at) spans.push({ ...it, s: at[0], e: at[1] });
    }
  }
  spans.sort((a, b) => a.s - b.s);
  let html = "", pos = 0;
  for (const sp of spans) {
    if (sp.s < pos) continue;
    html += esc(src.slice(pos, sp.s)) + `<mark class="mark ${sp.cls}" data-key="${sp.key}">${esc(src.slice(sp.s, sp.e))}<sup>${sp.n}</sup></mark>`;
    pos = sp.e;
  }
  html += esc(src.slice(pos));
  const media = o.input?.mediaUrl;
  const ai = o.ai || {};
  const engine = ai.engine === "bedrock" ? `Read by Amazon Bedrock${ai.model ? ` (${esc(ai.model)})` : ""}` : ai.engine ? `Read by ${esc(ai.engine)}` : "";
  return `<section class="heard">
    <div class="heard__label">${icon(lab[0])}${esc(lab[1])}${o.input?.detectedLanguage ? ` · ${esc(o.input.detectedLanguage)}` : ""}</div>
    ${k === "image" && media ? `<img class="heard__photo" src="${esc(media)}" alt="Photo the retailer sent">` : ""}
    <p class="heard__text ${k === "image" ? "heard__text--hand" : ""}">${html || '<span class="muted">No text could be read.</span>'}</p>
    ${k === "voice" && media ? `<audio controls preload="none" src="${esc(media)}"></audio>` : ""}
    ${k === "voice" && !media && src ? `<button class="btn btn--sm" data-say style="margin-top:10px">${icon("play")}Play voice note</button>` : ""}
    <div class="ai-note">${engine ? `<span>${engine}</span>` : ""}${o.aiSeconds ? `<span>Message to draft bill in ${o.aiSeconds}s</span>` : ""}${(o.learned || []).length ? `<span>Learned ${o.learned.length} new word${o.learned.length > 1 ? "s" : ""} for this shop</span>` : ""}</div>
  </section>`;
}

function alerts(o) {
  const ws = (o.warnings || []).filter((w) => w.type !== "unmatched");
  if (!ws.length) return "";
  return `<div class="alerts">${ws.map((w) => `<div class="alert ${w.type === "credit" ? "alert--credit" : ""}">${icon(w.type === "credit" ? "rupee" : "alert")}<span>${esc(w.text)}</span></div>`).join("")}</div>`;
}

function productOptions(ctx, selected, suggestions = []) {
  const byCat = {};
  for (const s of ctx.state.catalog) (byCat[s.category || "Other"] ||= []).push(s);
  const opt = (s) => `<option value="${s.id}" ${s.id === selected ? "selected" : ""}>${esc(s.name)}</option>`;
  const sug = suggestions.map((id) => ctx.sku(id)).filter(Boolean);
  return (selected ? "" : `<option value="" selected>Choose the product…</option>`)
    + (sug.length && !selected ? `<optgroup label="Best guesses">${sug.map(opt).join("")}</optgroup>` : "")
    + Object.entries(byCat).map(([c, list]) => `<optgroup label="${esc(c)}">${list.map(opt).join("")}</optgroup>`).join("");
}

const UNIT_WORD = { case: "peti", dozen: "darjan", kg: "kg", g: "g", l: "litre", ml: "ml" };

function ledger(o, ctx, editable, animate) {
  const lines = editable ? draft.lines : o.lines || [];
  const unmatched = editable ? draft.unmatched : o.unmatched || [];
  const t = o.totals || {};
  const r = ctx.retailer(o.retailerId) || {};
  const row = (l, i) => {
    const said = l.phrase ? `"${l.phrase}"` : "";
    const conv = l.spokenUnit && UNIT_WORD[l.spokenUnit] && Number(l.spokenQty) !== Number(l.qty) ? ` · ${qtyFmt(l.spokenQty)} ${UNIT_WORD[l.spokenUnit]} = ${qtyFmt(l.qty)} pcs` : "";
    const conf = l.confidence >= 0.8 ? "" : l.confidence >= 0.5 ? "conf--mid" : "conf--low";
    const learnKey = l.phrase && l.matchedBy !== "retailer-alias" && l.changed ? l.phrase : null;
    return `<tr data-row="${i}" data-key="l${i}" style="${animate ? `animation-delay:${i * 110}ms` : ""}">
      <td class="c-no">${i + 1}</td>
      <td>${editable ? `<div class="itemcell"><span class="conf ${conf}" title="Match confidence ${Math.round((l.confidence || 0) * 100)}%"></span><label class="pick"><span class="pick__name">${esc(ctx.sku(l.skuId)?.name || l.name)}${l.variant ? ` <span class="variant">${esc(l.variant)}</span>` : ""}</span>${icon("down", "pick__caret")}<select data-sku aria-label="Change product for line ${i + 1}">${productOptions(ctx, l.skuId)}</select></label></div>` : `<b>${esc(l.name)}</b>${l.variant ? ` <span class="variant">${esc(l.variant)}</span>` : ""}`}
        <span class="said">${l.matchedBy === "repeat-last" ? "same as last order" : esc(said)}${esc(conv)}${l.matchedBy === "retailer-alias" ? " · this shop's word" : ""}</span>
        ${editable && learnKey ? `<label class="learn"><input type="checkbox" data-learn checked> Remember "${esc(learnKey)}" for ${esc(r.name || "this shop")}</label>` : ""}</td>
      <td class="c-qty">${editable ? `<input class="qty num" type="number" min="0" step="1" inputmode="numeric" value="${qtyFmt(l.qty)}" data-qty aria-label="Quantity for line ${i + 1}">` : `<span class="num">${qtyFmt(l.qty)}</span>`}
        ${l.freeQty ? `<span class="free">+${l.freeQty} free</span>` : ""}</td>
      <td class="c-rate num">${rs(l.rate, true)}<span class="sub">+${l.gst}% GST</span></td>
      <td class="c-amt num">${l.amount != null ? rs(l.amount, true) : ""}${l.scheme ? `<span class="free">${esc(l.scheme)}</span>` : ""}${l.stockShort ? `<span class="free" style="color:var(--red)">short ${qtyFmt(l.stockShort)}</span>` : ""}</td>
      <td>${editable ? `<button class="iconbtn" data-del aria-label="Remove line ${i + 1}">${icon("x")}</button>` : ""}</td>
    </tr>`;
  };
  const missRow = (u, j) => `<tr class="row-miss" data-miss="${j}" data-key="u${j}">
      <td class="c-no">${lines.length + j + 1}</td>
      <td><label class="pick pick--empty"><span class="pick__name">Choose the product…</span>${icon("down", "pick__caret")}<select data-pick aria-label="Choose product for ${esc(u.phrase)}">${productOptions(ctx, null, u.suggestions)}</select></label>
        <span class="said" style="color:var(--red)">"${esc(u.phrase)}" — not in your catalogue words yet</span></td>
      <td class="c-qty"><span class="num muted">${u.qty ? qtyFmt(u.qty) + (u.unit && u.unit !== "pc" ? " " + (UNIT_WORD[u.unit] || u.unit) : "") : ""}</span></td>
      <td class="c-rate"></td><td class="c-amt"></td>
      <td>${editable ? `<button class="iconbtn" data-skip aria-label="Ignore this item">${icon("x")}</button>` : ""}</td>
    </tr>`;
  const sumRow = (label, val) => (val ? `<tr><td colspan="4" class="lbl">${label}</td><td class="c-amt num">${val}</td><td></td></tr>` : "");
  return `<section class="ledger ${animate ? "write-in" : ""}" aria-label="${ctx.t("ledger")}">
    <div class="ledger__title"><h3>${ctx.t("ledger")}</h3><span class="small muted">${lines.length} item${lines.length === 1 ? "" : "s"} · ${t.pieces || 0} pcs${t.intraState === false ? " · inter-state (IGST)" : ""}</span></div>
    <div class="ledger__scroll"><table>
      <colgroup><col class="k-no"><col><col class="k-qty"><col class="k-rate"><col class="k-amt"><col class="k-x"></colgroup>
      <thead><tr><th class="c-no">#</th><th>Item</th><th class="c-qty">Qty</th><th class="c-rate">Rate</th><th class="c-amt">Amount</th><th></th></tr></thead>
      <tbody>${lines.map(row).join("")}${unmatched.map(missRow).join("")}
      ${editable ? `<tr class="addrow"><td class="c-no"></td><td colspan="5"><select class="prod" data-add aria-label="${ctx.t("addItem")}" style="max-width:340px">${`<option value="">+ ${ctx.t("addItem")}…</option>` + productOptions(ctx, "x").replace('selected', '')}</select></td></tr>` : ""}</tbody>
      <tfoot>
        ${sumRow("Taxable value", t.taxable != null ? rs(t.taxable, true) : "")}
        ${sumRow("Scheme discount", t.discount ? "−" + rs(t.discount, true) : "")}
        ${t.intraState === false ? sumRow("IGST", rs(t.igst, true)) : sumRow("CGST", rs(t.cgst, true)) + sumRow("SGST", rs(t.sgst, true))}
        ${sumRow("Round off", t.roundOff ? rs(t.roundOff, true) : "")}
        <tr class="grand"><td colspan="4" class="lbl">${ctx.t("total")}</td><td class="c-amt num">${rs(t.grandTotal || 0)}</td><td></td></tr>
      </tfoot>
    </table></div>
  </section>`;
}

function stickybar(o, ctx) {
  const t = o.totals || {};
  const blocked = draft.unmatched.length > 0 || !draft.lines.length;
  return `<div class="stickybar">
    <div class="stickybar__total num">${rs(t.grandTotal || 0)}<small>Khata after this bill: ${rs(t.outstandingAfter || 0)}</small></div>
    ${blocked ? `<span class="small muted">${draft.unmatched.length ? "Fix the red items first" : "Add at least one item"}</span>` : ""}
    <button class="btn btn--primary btn--lg" data-confirm ${blocked ? "disabled" : ""}>${icon("check")}${ctx.t("confirm")}</button>
  </div>`;
}

// ---------------------------------------------------------------- events

function bind(el, o, ctx, editable) {
  el.querySelector("[data-goshop]")?.addEventListener("click", (e) => { ctx.state.shopId = e.currentTarget.dataset.goshop; });
  const { state, api } = { state: ctx.state, api: ctx.state.api };
  const back = el.querySelector("[data-back]");
  if (back && matchMedia("(max-width: 900px)").matches) { back.style.display = "inline-grid"; back.onclick = () => ctx.go("#/orders"); }
  el.querySelector("[data-say]")?.addEventListener("click", () => speak(o.input.transcript || o.input.text || "", o.input.lang === "en" ? "en-IN" : "hi-IN"));
  const billBtn = el.querySelector("[data-bill]");
  if (billBtn) billBtn.href = api.mode === "demo" ? `#/bill/demo/${o.id}/preview` : (o.billLink || "#");
  el.querySelector("[data-dispatch]")?.addEventListener("click", async () => { await api.dispatchOrder(o.id); toast("Marked as loaded on the van"); await ctx.refreshOrders(); renderReview(el, ctx); });
  el.querySelector("[data-cancel]")?.addEventListener("click", async () => { await api.cancelOrder(o.id); toast("Order cancelled"); await ctx.refreshOrders(); document.dispatchEvent(new CustomEvent("bazaarvaani:orders")); });
  el.querySelector("[data-ask]")?.addEventListener("click", () => askRetailer(o, ctx));

  // hover links between words and ledger lines
  el.addEventListener("mouseover", (e) => {
    const k = e.target.closest("[data-key]")?.dataset.key;
    el.querySelectorAll(".is-hot").forEach((x) => x.classList.remove("is-hot"));
    if (k) el.querySelectorAll(`[data-key="${k}"]`).forEach((x) => x.classList.add("is-hot"));
  });
  el.querySelectorAll("mark[data-key]").forEach((m) => m.addEventListener("click", () => el.querySelector(`tr[data-key="${m.dataset.key}"] select, tr[data-key="${m.dataset.key}"] input`)?.focus()));

  if (!editable) return;
  const ledgerEl = el.querySelector(".ledger");
  const push = (immediate = false) => {
    clearTimeout(saveTimer);
    const run = async () => {
      const learn = Object.entries(draft.learn).map(([phrase, skuId]) => ({ phrase, skuId }));
      try {
        const res = await api.updateOrder(o.id, { lines: draft.lines.map((l) => ({ skuId: l.skuId, qty: l.qty, phrase: l.phrase, confidence: l.confidence, edited: l.edited, matchedBy: l.matchedBy, spokenQty: l.spokenQty, spokenUnit: l.spokenUnit, variant: l.variant || null })), unmatched: draft.unmatched, learn });
        draft.learn = {};
        if (res.learned?.length) toast(`Learned: "${res.learned[0].phrase}" means ${ctx.sku(res.learned[0].skuId)?.name}`);
        const i = state.orders.findIndex((x) => x.id === o.id);
        if (i >= 0) state.orders[i] = res.order;
        draft = { ...draft, status: res.order.status, lines: res.order.lines.map((l, j) => ({ ...l, changed: draft.lines[j]?.changed })), unmatched: res.order.unmatched || [] };
        await ctx.refreshMaster().catch(() => {});
        renderReview(el, ctx);
      } catch (e) { toast(e.message, true); }
    };
    immediate ? run() : (saveTimer = setTimeout(run, 350));
  };
  ledgerEl.addEventListener("change", (e) => {
    const tr = e.target.closest("tr");
    if (e.target.matches("[data-sku]")) {
      const l = draft.lines[+tr.dataset.row];
      l.skuId = e.target.value; l.edited = true; l.changed = true; l.confidence = 0.99;
      if (l.phrase && l.matchedBy !== "retailer-alias") draft.learn[l.phrase.split(" + ")[0]] = l.skuId;
      push(true);
    } else if (e.target.matches("[data-qty]")) {
      const l = draft.lines[+tr.dataset.row];
      l.qty = Math.max(0, Number(e.target.value || 0)); l.edited = true; push();
    } else if (e.target.matches("[data-learn]")) {
      const l = draft.lines[+tr.dataset.row];
      if (e.target.checked) draft.learn[l.phrase] = l.skuId; else delete draft.learn[l.phrase];
    } else if (e.target.matches("[data-pick]")) {
      const j = +tr.dataset.miss, u = draft.unmatched[j];
      const sku = ctx.sku(e.target.value); if (!sku) return;
      const unitMul = { case: sku.caseSize || 1, dozen: 12 }[u.unit] || 1;
      draft.lines.push({ skuId: sku.id, qty: Math.max(1, Math.round((Number(u.qty) || 1) * unitMul)), phrase: u.phrase, confidence: 0.99, edited: true, changed: true, matchedBy: "manual", spokenQty: u.qty, spokenUnit: u.unit });
      draft.unmatched.splice(j, 1);
      draft.learn[u.phrase] = sku.id;
      push(true);
    } else if (e.target.matches("[data-add]")) {
      const sku = ctx.sku(e.target.value); if (!sku) return;
      draft.lines.push({ skuId: sku.id, qty: 1, phrase: "", confidence: 0.99, edited: true, matchedBy: "manual" });
      push(true);
    }
  });
  ledgerEl.addEventListener("click", (e) => {
    const tr = e.target.closest("tr");
    if (e.target.closest("[data-del]")) { draft.lines.splice(+tr.dataset.row, 1); push(true); }
    if (e.target.closest("[data-skip]")) { draft.unmatched.splice(+tr.dataset.miss, 1); push(true); }
  });
  el.querySelector("[data-confirm]")?.addEventListener("click", async (e) => {
    const credit = (o.warnings || []).find((w) => w.type === "credit");
    if (credit && !(await confirmDialog("This bill crosses the credit limit", credit.text + " Bill anyway?", "Bill anyway"))) return;
    const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = `${icon("refresh")}Sending…`;
    try {
      const res = await api.confirmOrder(o.id);
      const i = state.orders.findIndex((x) => x.id === o.id);
      if (i >= 0) state.orders[i] = { ...res.order, billLink: res.link };
      toast(`Bill ${res.order.invoice.number} sent to ${o.retailerName}`);
      await ctx.refreshMaster();
      state.phoneRetailer = o.retailerId;
      document.dispatchEvent(new CustomEvent("bazaarvaani:thread", { detail: o.retailerId }));
      ctx.refreshOrders().then(() => document.dispatchEvent(new CustomEvent("bazaarvaani:orders")));
      renderReview(el, ctx);
    } catch (err) { toast(err.message, true); btn.disabled = false; btn.innerHTML = `${icon("check")}${ctx.t("confirm")}`; }
  });
}

function confirmDialog(title, text, ok) {
  return new Promise((resolve) => {
    let done = false;
    const d = drawer(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-close>Go back</button><button class="btn btn--primary" data-ok>${esc(ok)}</button></div>`,
      { modal: true, onClose: () => { if (!done) resolve(false); } });
    d.panel.querySelector("[data-ok]").onclick = () => { done = true; resolve(true); d.close(); };
  });
}

function askRetailer(o, ctx) {
  const r = ctx.retailer(o.retailerId) || {};
  const first = (r.owner || r.name || "").split(" ")[0];
  const items = (o.unmatched || []).map((u) => `"${u.phrase}"`).join(", ");
  const def = r.lang === "hi"
    ? `${first} ji, ${items || "aapka order"} samajh nahi aaya. Kaunsa brand / size chahiye? Ek baar likh dijiye 🙏`
    : `Hi ${first}, we couldn't understand ${items || "your order"}. Which brand / size do you need?`;
  const d = drawer(`<h2>Ask ${esc(r.name || o.retailerName)}</h2><label class="field"><span>Message on WhatsApp</span><textarea class="textarea" rows="4">${esc(def)}</textarea></label>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-close>Cancel</button><button class="btn btn--primary" data-send>${icon("send")}Send</button></div>`, { modal: true });
  d.panel.querySelector("[data-send]").onclick = async () => {
    await ctx.state.api.clarifyOrder(o.id, d.panel.querySelector("textarea").value);
    d.close(); toast("Question sent on WhatsApp");
    ctx.state.phoneRetailer = o.retailerId;
    document.dispatchEvent(new CustomEvent("bazaarvaani:thread", { detail: o.retailerId }));
  };
}
