// "Shop your voice": say what you want ("jhumke 300 ke andar", "red saree"),
// and the storefront opens with those results. The browser's own speech
// recognition is used where it exists (Chrome, Edge); otherwise, on AWS, a
// short recording is heard by the Bedrock speech model (Voxtral).
import { icon, toast } from "./ui.js";
import { startRecording, blobToBase64, toWav16k } from "./media.js";
import { presetBazaar } from "./views/bazaar.js";

const HI = {
  "झुमका": "jhumka", "झुमके": "jhumka", "झुमकी": "jhumka", "कुर्ती": "kurti", "कुर्ता": "kurta", "साड़ी": "saree", "साडी": "saree",
  "जूती": "jutti", "जूतियां": "jutti", "चप्पल": "chappal", "सैंडल": "sandal", "जूते": "shoes", "जूता": "shoes", "चूड़ी": "bangle", "चूड़ियां": "bangle",
  "कंगन": "bangle", "पायल": "payal", "हार": "necklace", "टीका": "tikka", "बेडशीट": "bedsheet", "चादर": "bedsheet", "कुशन": "cushion",
  "पर्दा": "curtain", "पर्दे": "curtain", "घड़ी": "clock", "लेगिंग": "leggings", "शर्ट": "shirt", "फ्रॉक": "frock", "दुपट्टा": "dupatta",
  "नाइटी": "nighty", "अनारकली": "anarkali", "लाल": "red", "नीला": "blue", "नीली": "blue", "पीला": "yellow", "हरा": "green", "काला": "black",
  "सफेद": "white", "गुलाबी": "pink", "सोने": "gold", "चांदी": "silver",
};
const NUM_HI = { "सौ": 100, "दो सौ": 200, "तीन सौ": 300, "चार सौ": 400, "पांच सौ": 500, "हज़ार": 1000, "हजार": 1000 };
const FILLER = new Set(("mujhe muje mujhko dikhao dikha dikhaiye dikhana chahiye chaiye chahie please plz show me find search for get buy " +
  "kuch koi acchi achi achha accha wala wali wale ke ki ka liye under below rupaye rupay rupees rupee rs andar kam se tak ek mere mera " +
  "my i want need some a an the of in with upto up to within around about hai hain do de dena kya order karo kar").split(" "));
const CATEGORY_WORDS = [
  [/\b(shoes?|footwear|chappals?|sandals?|joote|jutti|juttis|mojari|slippers?|sneakers?|kolhapuri)\b/, "Footwear"],
  [/\b(jewell?ery|gehne|gehna)\b/, "Jewellery"],
  [/\b(home|decor|ghar)\b/, "Home decor"],
  [/\b(kids?|bachche|bacchon|baby)\b/, "Kids"],
];

/** Turn what someone said into a storefront search: words, a price limit and maybe a category. */
export function parseVoiceQuery(said) {
  let t = ` ${String(said || "").toLowerCase()} `;
  for (const [hi, en] of Object.entries(NUM_HI)) t = t.replaceAll(hi, ` ${en} `);
  for (const [hi, en] of Object.entries(HI)) t = t.replaceAll(hi, ` ${en} `);
  t = t.replace(/[₹,.!?]/g, " ").replace(/(\d)\s*(k)\b/g, (m, d) => `${d}000`);
  let maxPrice = null;
  const m = t.match(/(?:under|below|within|upto|up to|less than|ke andar|se kam|tak)\s+(\d{2,5})/) || t.match(/(\d{2,5})\s*(?:rupaye|rupay|rupees?|rs)?\s*(?:ke andar|se kam|tak|ke neeche|ya kam)/);
  if (m) maxPrice = Number(m[1]);
  t = t.replace(/\d{2,5}/g, " ");
  let category = "";
  const words = t.split(/\s+/).filter((w) => w && !FILLER.has(w));
  const q = words.join(" ").trim();
  if (!q) for (const [re, c] of CATEGORY_WORDS) if (re.test(t)) { category = c; break; }
  return { said: String(said || "").trim(), q: category ? "" : q, category, maxPrice };
}

let open = null;

export function openVoiceSearch(ctx) {
  open?.close();
  const { state } = ctx;
  const box = document.createElement("div");
  box.className = "vsearch";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Voice search");
  box.innerHTML = `
    <div class="vsearch__top"><span class="vsearch__dots" aria-hidden="true"><i></i><i></i><i></i></span><b>BazaarVaani voice</b>
      <button class="iconbtn" data-x aria-label="Close voice search">${icon("x")}</button></div>
    <div class="vsearch__wave" aria-hidden="true">${Array.from({ length: 28 }, (_, k) => `<i style="animation-delay:${(k % 7) * 0.09}s"></i>`).join("")}</div>
    <p class="vsearch__status" aria-live="polite">Listening…</p>
    <p class="vsearch__said"></p>
    <p class="vsearch__hint">Try “jhumke 300 ke andar”, “red saree” or “kolhapuri chappal”</p>
    <div class="vsearch__actions"><button class="btn btn--sm" data-type>Type instead</button><button class="btn btn--sm btn--primary" data-done>Done</button></div>`;
  document.body.appendChild(box);
  requestAnimationFrame(() => box.classList.add("is-open"));
  const status = box.querySelector(".vsearch__status");
  const saidEl = box.querySelector(".vsearch__said");
  let stopper = null, finished = false, heard = "";

  const close = () => { finished = true; try { stopper?.(); } catch { /* ignore */ } box.remove(); if (open?.box === box) open = null; };
  open = { box, close };
  box.querySelector("[data-x]").onclick = close;
  box.querySelector("[data-type]").onclick = () => { close(); const input = document.querySelector("[data-search] input"); input?.focus(); };
  const go = async (text) => {
    if (finished) return;
    finished = true;
    const p = parseVoiceQuery(text);
    if (!p.q && !p.category) { box.classList.add("is-idle"); status.textContent = "I didn't catch a product. Try again?"; finished = false; return; }
    status.textContent = "Searching…";
    presetBazaar({ q: p.q, category: p.category, maxPrice: p.maxPrice, said: p.said });
    box.remove(); open = null;
    try { await ctx.enter("#/bazaar"); } catch (e) { toast(e.message, true); }
  };

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    let rec;
    try {
      rec = new SR();
      rec.lang = "en-IN"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      rec.onresult = (e) => { heard = [...e.results].map((r) => r[0].transcript).join(" "); saidEl.textContent = `“${heard}”`; };
      rec.onerror = (e) => { if (!finished) { box.classList.add("is-idle"); status.textContent = e.error === "not-allowed" ? "Allow the microphone to search by voice." : "I couldn't hear that. Tap Done to try again."; } };
      rec.onend = () => { if (heard) go(heard); else if (!finished) { box.classList.add("is-idle"); if (status.textContent === "Listening…") status.textContent = "I couldn't hear that. Tap Done to try again."; } };
      rec.start();
      stopper = () => rec.stop();
      box.querySelector("[data-done]").onclick = () => { if (heard) go(heard); else if (box.classList.contains("is-idle")) { close(); openVoiceSearch(ctx); } else rec.stop(); };
      return;
    } catch { /* fall through to recording */ }
  }
  if (state.api?.mode === "demo") {
    box.classList.add("is-idle");
    status.textContent = "This browser has no speech recognition. Use Chrome or Edge, or type your search.";
    box.querySelector("[data-done]").onclick = close;
    return;
  }
  // AWS: record up to 6 seconds, then let Bedrock hear it.
  (async () => {
    try {
      const recd = await startRecording();
      stopper = () => recd.cancel();
      let stopped = false;
      const finish = async () => {
        if (stopped) return; stopped = true; stopper = null;
        status.textContent = "Hearing you with Amazon Bedrock…";
        box.classList.add("is-idle");
        const out = await recd.stop();
        const wav = await toWav16k(out.blob).catch(() => null);
        await ctx.ensureSession();
        const res = await state.api.voiceSearch({ audioBase64: await blobToBase64(wav || out.blob), mime: wav ? "audio/wav" : out.mime });
        saidEl.textContent = `“${res.text}”`;
        go(res.text);
      };
      const timer = setTimeout(() => finish().catch((e) => { status.textContent = e.message; }), 6000);
      box.querySelector("[data-done]").onclick = () => { clearTimeout(timer); finish().catch((e) => { status.textContent = e.message; }); };
    } catch (e) {
      box.classList.add("is-idle");
      status.textContent = e.message || "The microphone isn't available.";
      box.querySelector("[data-done]").onclick = close;
    }
  })();
}
