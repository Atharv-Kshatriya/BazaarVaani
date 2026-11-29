// Munim-ji: the distributor's AI clerk. On AWS it uses Amazon Bedrock with
// tool use over live data; every number comes from the database.
import { esc, icon, toast } from "../ui.js";
import { speak } from "../media.js";

const SUGGEST = [
  "Aaj kitna bika?",
  "Sabse zyada baaki kiska hai?",
  "Kal ki gaadi mein kya jaayega?",
  "Kaunsa maal khatam hone wala hai?",
  "Kaun si dukaan chup hai?",
  "Neha Fashion ka hisaab batao",
];
const SHOP_SUGGEST = ["Aaj kitna bika?", "Kya mangwana chahiye?", "Kaunsa maal nahi bik raha?", "Indore mein kya trend chal raha hai?", "Credit mil sakta hai?"];
const TOOL_NAMES = { business_summary: "today's summary", retailer_info: "shop khata", top_outstanding: "outstanding list", stock_lookup: "godown stock",
  loading_sheet: "loading sheet", orders_list: "orders", rules: "on-device answers", shop_facts: "your shop's data", dead_stock: "dead stock",
  reorder: "reorder plan", credit_offer: "credit offer", trending: "city searches", today: "today's sales" };

export function mountMunim(root, ctx) {
  const { state } = ctx;
  const forShop = state.role === "shop";
  const shop = forShop ? ctx.retailer(state.shopId) : null;
  const key = forShop ? `shop:${shop.id}` : "wholesaler";
  state.munimLogs ||= {};
  state.munim = state.munimLogs[key] ||= [];
  if (!state.munim.length) state.munim.push({ role: "assistant", text: forShop
    ? `Namaste ${shop.owner?.split(" ")[0] || ""} ji. Main Munim-ji hoon — ${shop.name} ki bikri, stock aur credit mere paas hai. Kuch bhi poochhiye.`
    : `Namaste ${state.profile.owner?.split(" ")[0] || ""} ji. Main Munim-ji hoon — ${state.profile.name} ka hisaab mere paas hai. Hindi, Hinglish ya English mein poochhiye.` });
  root.innerHTML = `<div class="chat">
    <div class="chat__head"><h3>Munim-ji${forShop ? ` · ${esc(shop.name)}` : ""}</h3><p>${forShop ? "Ask about today's sales, what to reorder, dead stock, trends or credit." : "Ask about sales, khata, stock or tomorrow's van."} Answers come from your live data${state.api.mode === "live" ? " via Amazon Bedrock" : ""}.</p></div>
    <div class="chat__log" id="mlog" aria-live="polite"></div>
    <div class="suggest">${(forShop ? SHOP_SUGGEST : SUGGEST).map((s) => `<button class="sample" data-q="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <form class="composer" id="mform">
      <button type="button" class="iconbtn" data-voice-toggle aria-pressed="${state.munimVoice ? "true" : "false"}" title="Read answers aloud">${icon("speaker")}</button>
      <label class="sr-only" for="mq">Question</label>
      <textarea class="textarea" id="mq" rows="1" placeholder="Poochhiye…"></textarea>
      <button type="button" class="iconbtn" data-mic title="Speak your question">${icon("mic")}</button>
      <button class="iconbtn" type="submit" title="Ask">${icon("send")}</button>
    </form>
  </div>`;
  const log = root.querySelector("#mlog");
  const draw = (typing = false) => {
    log.innerHTML = state.munim.map((m) => `<div class="msg msg--${m.role === "user" ? "user" : "bot"}">${esc(m.text)}${m.tools?.length ? `<span class="msg__tools">Checked: ${m.tools.map((x) => TOOL_NAMES[x] || x).join(", ")}</span>` : ""}</div>`).join("")
      + (typing ? `<div class="msg msg--bot"><span class="typing"><i></i><i></i><i></i></span></div>` : "");
    log.scrollTop = log.scrollHeight;
  };
  draw();
  const ask = async (q) => {
    q = q.trim(); if (!q) return;
    state.munim.push({ role: "user", text: q }); draw(true);
    try {
      const msgs = state.munim.filter((m) => m.text).map((m) => ({ role: m.role, text: m.text }));
      const res = forShop ? await state.api.shopAssistant(shop.id, msgs) : await state.api.assistant(msgs);
      state.munim.push({ role: "assistant", text: res.reply, tools: res.tools });
      if (state.munimVoice) say(res.reply, ctx);
    } catch (e) { state.munim.push({ role: "assistant", text: `Abhi jawab nahi de paaya: ${e.message}` }); }
    draw();
  };
  root.querySelector("#mform").addEventListener("submit", (e) => { e.preventDefault(); const ta = root.querySelector("#mq"); ask(ta.value); ta.value = ""; });
  root.querySelector("#mq").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); root.querySelector("#mform").requestSubmit(); } });
  root.querySelector(".suggest").addEventListener("click", (e) => { const b = e.target.closest("[data-q]"); if (b) ask(b.dataset.q); });
  root.querySelector("[data-voice-toggle]").addEventListener("click", (e) => {
    state.munimVoice = !state.munimVoice; e.currentTarget.setAttribute("aria-pressed", String(state.munimVoice));
    toast(state.munimVoice ? "Munim-ji will read answers aloud" : "Voice answers off");
  });
  root.querySelector("[data-mic]").addEventListener("click", () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return toast("Voice questions need Chrome. You can type instead.", true);
    const r = new SR(); r.lang = "hi-IN"; r.interimResults = false;
    r.onresult = (e) => ask(e.results[0][0].transcript);
    r.onerror = () => toast("Didn't catch that. Try again or type.", true);
    r.start(); toast("Listening… bolie");
  });
}

async function say(text, ctx) {
  const plain = text.replace(/[•*₹]/g, (c) => (c === "₹" ? "rupaye " : " "));
  if (ctx.state.api.mode === "live") {
    try {
      const res = await ctx.state.api.tts(plain.slice(0, 900), "hi");
      if (res?.audio) { new Audio(`data:${res.mime};base64,${res.audio}`).play(); return; }
    } catch { /* fall back to browser voice */ }
  }
  speak(plain, "hi-IN");
}
