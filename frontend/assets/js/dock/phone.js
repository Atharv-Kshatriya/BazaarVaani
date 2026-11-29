// The shopkeeper's WhatsApp, simulated: messages go through exactly the same
// pipeline as real WhatsApp (API -> worker Lambda -> Bedrock).
// BazaarVaani reads the intent: a restock order goes to the wholesaler; a sale,
// a product photo or "packed" updates the shop.
import { esc, icon, when, initials, toast, waveBars, $ } from "../ui.js";
import { startRecording, blobToBase64, compressImage, parchiImage, speak, toWav16k } from "../media.js";
import { artSvg, shopPhoto } from "../art.js";

const SAMPLE_ICON = { restock: "truck", sale: "rupee", listing: "sparkle", ready: "check", question: "question" };

let abort = null, rec = null, recTimer = null, threadTimer = null;

export function mountPhone(root, ctx) {
  abort?.abort();
  abort = new AbortController();
  clearInterval(threadTimer);
  const { state } = ctx;
  const r = ctx.retailer(state.phoneRetailer) || state.retailers[0];
  if (!r) { root.innerHTML = `<div class="empty">${icon("phone")}<strong>Add a shop in Khata first</strong></div>`; return; }
  state.phoneRetailer = r.id;
  const samples = state.samples || [];
  root.innerHTML = `
  <div class="phone">
    <div class="phone__head">
      <span class="avatar">${esc(initials(r.name))}</span>
      <div class="phone__who">
        <label class="sr-only" for="phoneShop">Shop sending the message</label>
        <select class="select" id="phoneShop">${state.retailers.map((x) => `<option value="${x.id}" ${x.id === r.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
        <small>${esc(r.owner || "")} · ${esc(r.area || "")} · speaks ${esc(state.languages?.[r.lang] || r.lang)}</small>
      </div>
    </div>
    <div class="phone__note">You're the shopkeeper, chatting with BazaarVaani on WhatsApp. Restock orders go to the wholesaler; sales, product photos and “packed” update your shop${state.whatsapp?.enabled ? ". Real WhatsApp messages land here too" : ""}.</div>
    <div class="thread" id="thread" aria-live="polite"><div class="empty small">Loading chat…</div></div>
    <div class="samples" role="group" aria-label="Sample messages">
      ${samples.map((s) => `<button class="sample sample--${esc(s.intent || "restock")}" data-sample="${s.id}" title="${esc(s.text)}">${icon(SAMPLE_ICON[s.intent] || (s.kind === "voice" ? "voice" : "text"))}${esc(shopShort(ctx, s.retailer))}: ${esc(s.label)}</button>`).join("")}
    </div>
    <div class="recbar" id="recbar" hidden>${icon("mic")}<span id="recTime">Recording 0:00</span><span class="small" id="recLive" style="flex:1;font-weight:400;overflow:hidden;white-space:nowrap;text-overflow:ellipsis"></span><button class="btn btn--sm" data-rec-cancel>Cancel</button><button class="btn btn--sm btn--primary" data-rec-send>${icon("send")}Send</button></div>
    <form class="composer" id="composer">
      <label class="iconbtn" title="Send a photo of a handwritten list">${icon("camera")}<input type="file" accept="image/*" capture="environment" hidden data-photo><span class="sr-only">Photo</span></label>
      <label class="sr-only" for="phoneText">Message</label>
      <textarea class="textarea" id="phoneText" rows="1" placeholder="Order, sale or question…"></textarea>
      <button type="button" class="iconbtn rec" data-rec title="Record a voice note">${icon("mic")}</button>
      <button type="submit" class="iconbtn" title="Send">${icon("send")}</button>
    </form>
  </div>`;
  const thread = root.querySelector("#thread");
  const draw = async () => {
    try {
      const { messages } = await state.api.thread(state.phoneRetailer);
      const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
      thread.innerHTML = messages.length ? messages.map((m) => bubble(m, ctx)).join("") : `<div class="empty small">No messages yet with ${esc(r.name)}.<br>Tap a sample below or record a voice note.</div>`;
      if (atBottom || thread.dataset.first !== "0") { thread.scrollTop = thread.scrollHeight; thread.dataset.first = "0"; }
    } catch (e) { thread.innerHTML = `<div class="empty small">${esc(e.message)}</div>`; }
  };
  draw();
  threadTimer = setInterval(() => { if (document.contains(thread)) draw(); else clearInterval(threadTimer); }, 2500);
  document.addEventListener("bazaarvaani:thread", (e) => { if (e.detail && e.detail !== state.phoneRetailer) { state.phoneRetailer = e.detail; mountPhone(root, ctx); } else draw(); }, { signal: abort.signal });

  root.querySelector("#phoneShop").addEventListener("change", (e) => { state.phoneRetailer = e.target.value; mountPhone(root, ctx); }, { signal: abort.signal });
  thread.addEventListener("click", (e) => {
    const b = e.target.closest("[data-speak]");
    if (b) { const m = JSON.parse(b.dataset.speak); if (!speak(m.text, m.lang)) toast("This browser has no voice for Hindi playback.", true); }
    const o = e.target.closest("[data-order]");
    if (o) ctx.go(`#/orders/${o.dataset.order}`);
  }, { signal: abort.signal });

  const send = async (payload, label, intent) => {
    try {
      const { order } = await state.api.inbound({ retailerId: state.phoneRetailer, ...payload });
      state.justSent.add(order.id);
      if (matchMedia("(max-width: 1360px)").matches) ctx.closeDock(); // overlay layouts: show the order being read
      ctx.kick?.();
      await ctx.refreshOrders();
      state.shopId = state.phoneRetailer;
      if (intent === "sale" || intent === "ready") setTimeout(() => ctx.go("#/shop"), state.api.mode === "demo" ? 3200 : 6000);
      else if (intent === "listing") setTimeout(() => ctx.go("#/shop/studio"), state.api.mode === "demo" ? 2400 : 9000);
      else if (!intent && state.role === "shop") setTimeout(() => ctx.go("#/shop"), 4000);
      else ctx.go(`#/orders/${order.id}`);
      document.dispatchEvent(new CustomEvent("bazaarvaani:orders"));
      draw();
      if (label) toast(label);
    } catch (e) { toast(e.message, true); }
  };
  root.querySelector("#composer").addEventListener("submit", (e) => {
    e.preventDefault();
    const ta = root.querySelector("#phoneText");
    const text = ta.value.trim();
    if (!text) return ta.focus();
    ta.value = "";
    send({ kind: "text", text });
  }, { signal: abort.signal });
  root.querySelector("#phoneText").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); root.querySelector("#composer").requestSubmit(); }
  }, { signal: abort.signal });
  root.querySelector(".samples").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-sample]"); if (!b) return;
    const s = samples.find((x) => x.id === b.dataset.sample);
    if (s.retailer !== state.phoneRetailer) { state.phoneRetailer = s.retailer; mountPhone(root, ctx); }
    if (s.kind === "product") {
      if (state.api.mode === "live") {
        const url = await shopPhoto(s.art);
        return send({ kind: "product", mediaBase64: url.split(",")[1], mediaType: "image/jpeg", text: s.text, sampleId: s.id }, "Product photo sent", "listing");
      }
      return send({ kind: "product", sampleId: s.id, text: s.text }, "Product photo sent", "listing");
    }
    if (s.kind === "voice") return send({ kind: "voice", sampleId: s.id }, "Voice note sent", s.intent);
    if (s.kind === "parchi") {
      if (state.api.mode === "live") {
        const img = await parchiImage(s.text);
        return send({ kind: "image", mediaBase64: img.base64, mediaType: img.mime, sampleId: s.id }, "Photo of the list sent");
      }
      return send({ kind: "image", sampleId: s.id }, "Photo of the list sent");
    }
    return send({ kind: "text", text: s.text, sampleId: s.id }, null, s.intent);
  }, { signal: abort.signal });
  root.querySelector("[data-photo]").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const img = await compressImage(f);
      // live: BazaarVaani decides from the photo (list -> order, product -> Cloud Studio); preview: Cloud Studio
      if (state.api.mode === "demo") send({ kind: "product", mediaBase64: img.base64, mediaType: img.mime, text: root.querySelector("#phoneText").value.trim() }, "Photo sent", "listing");
      else send({ kind: "image", mediaBase64: img.base64, mediaType: img.mime, text: root.querySelector("#phoneText").value.trim() || undefined }, "Photo sent");
    } catch (err) { toast(err.message, true); }
    e.target.value = "";
  }, { signal: abort.signal });

  // voice notes
  const recbar = root.querySelector("#recbar");
  const recBtn = root.querySelector("[data-rec]");
  const stopUi = () => { recbar.hidden = true; recBtn.classList.remove("is-live"); clearInterval(recTimer); };
  recBtn.addEventListener("click", async () => {
    if (rec) return;
    try {
      rec = await startRecording({ onLiveText: state.api.mode === "demo" ? (txt) => { root.querySelector("#recLive").textContent = txt; } : null });
      recbar.hidden = false; recBtn.classList.add("is-live");
      recTimer = setInterval(() => {
        const s = Math.floor((Date.now() - rec.started) / 1000);
        root.querySelector("#recTime").textContent = `Recording ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
        if (s >= 90) root.querySelector("[data-rec-send]").click();
      }, 250);
    } catch (e) { rec = null; toast(e.name === "NotAllowedError" ? "Allow microphone access to record a voice note." : e.message, true); }
  }, { signal: abort.signal });
  root.querySelector("[data-rec-cancel]").addEventListener("click", () => { rec?.cancel(); rec = null; stopUi(); }, { signal: abort.signal });
  root.querySelector("[data-rec-send]").addEventListener("click", async () => {
    if (!rec) return;
    const r2 = rec; rec = null; stopUi();
    const out = await r2.stop();
    if (out.seconds < 1) return toast("That voice note was too short.", true);
    if (state.api.mode === "demo") {
      if (!out.transcript) return toast("Preview mode needs Chrome's speech recognition to hear you. Deploy to AWS so Amazon Bedrock can hear you.", true);
      return send({ kind: "voice", transcript: out.transcript }, "Voice note sent");
    }
    const wav = await toWav16k(out.blob).catch(() => null);   // 16 kHz mono WAV: every speech model reads it
    send({ kind: "voice", mediaBase64: await blobToBase64(wav || out.blob), mediaType: wav ? "audio/wav" : out.mime }, "Voice note sent");
  }, { signal: abort.signal });
}

function shopShort(ctx, rid) {
  const r = ctx.retailer(rid);
  return r ? r.name.split(" ")[0] : rid;
}

function bubble(m, ctx) {
  const mine = m.dir === "in"; // the phone belongs to the retailer: their messages are "mine"
  const cls = `bubble ${mine ? "bubble--out" : "bubble--in"} ${m.kind === "bill" ? "bubble--bill" : ""}`;
  let body = "";
  if (m.kind === "voice") {
    body = m.mediaUrl
      ? `<div class="bubble__voice">${icon("voice")}<audio controls preload="none" src="${esc(m.mediaUrl)}"></audio></div>`
      : `<div class="bubble__voice"><button class="iconbtn" data-speak='${esc(JSON.stringify({ text: m.text || "", lang: "hi-IN" }))}' aria-label="Play voice note">${icon("play")}</button>${waveBars(26, (m.text || "").length)}</div>`;
    if (m.text) body += `<span class="small muted" style="display:block;margin-top:4px">${esc(m.text.slice(0, 140))}${m.text.length > 140 ? "…" : ""}</span>`;
  } else if (m.kind === "image") {
    const pic = m.mediaUrl || m.photo;
    body = pic ? `<img src="${esc(pic)}" alt="Photo" style="border-radius:8px;max-height:200px">`
      : m.art ? `<span class="bubble__art">${artSvg(m.art, { backdrop: "shop" })}</span>` : `<div class="parchi">${esc(m.text || "")}</div>`;
    if ((pic || m.art) && m.text) body += `<span class="small" style="display:block;margin-top:4px">${esc(m.text)}</span>`;
  } else {
    body = esc(m.text || "").replace(/\*(.+?)\*/g, "<b>$1</b>");
  }
  if (m.kind === "bill") {
    const audio = m.mediaUrl ? `<audio controls preload="none" src="${esc(m.mediaUrl)}" style="margin-top:6px"></audio>`
      : m.speech ? `<div class="bubble__voice" style="margin-top:6px"><button class="iconbtn" data-speak='${esc(JSON.stringify({ text: m.speech, lang: m.speechLang || "hi-IN" }))}' aria-label="Play Hindi voice reply">${icon("play")}</button>${waveBars(24, 7)}</div>` : "";
    body += audio + (m.orderId ? `<button class="btn btn--sm" data-order="${m.orderId}" style="margin-top:6px">Open this bill</button>` : "");
  }
  return `<div class="${cls}">${body}<time>${esc(when(m.at))}</time></div>`;
}
