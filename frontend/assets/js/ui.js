// Small UI toolkit: escaping, icons, formatting, toasts, drawers.
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const P = {
  inbox: '<path d="M4 13h4l1.5 3h5L16 13h4"/><path d="M5.5 5h13L21 13v6H3v-6z"/>',
  truck: '<path d="M2 6h11v10H2z"/><path d="M13 9h4l4 4v3h-8"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/><path d="M9 8h6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 1.3 14H1a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 2.6 7a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 7 2.6V2.5a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.4a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  camera: '<path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="3.5"/>',
  send: '<path d="m4 12 16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5 20 4"/>',
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  phone: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4.5M12 17.5v.5"/>',
  rupee: '<path d="M7 4h10M7 8.5h10M7 4c4.5 0 6 1.7 6 4.5S11 13 7 13l8 7"/>',
  voice: '<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  text: '<path d="M5 6h14M5 11h14M5 16h9"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.5M12 17v.3"/>',
  print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3"/><path d="M7 14h10v7H7z"/>',
  back: '<path d="M15 5 8 12l7 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  down: '<path d="M12 4v15M6 13l6 6 6-6"/>',
  whatsapp: '<path d="M4 20l1.4-4A8 8 0 1 1 8 18.6z"/><path d="M9 9c0 3 3 6 6 6l1-1.5-2-1-1 .8c-.8-.4-1.8-1.4-2.2-2.2l.8-1-1-2z" fill="currentColor" stroke="none"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  bag: '<path d="M5 8h14l-1.2 11.2A2 2 0 0 1 15.8 21H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  pin: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  store: '<path d="M4 10v10h16V10"/><path d="M3 10 5 4h14l2 6c0 1.7-1.3 3-3 3s-3-1.3-3-3c0 1.7-1.3 3-3 3s-3-1.3-3-3c0 1.7-1.3 3-3 3s-3-1.3-3-3z"/><path d="M10 20v-5h4v5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.2 4.2-6.5 8-6.5s7 2.3 8 6.5"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5.5 9.5V20h13V9.5"/>',
  heart: '<path d="M12 20s-7.5-4.6-9-9.3C2 7.5 4.2 5 7 5c2 0 3.4 1.1 5 3 1.6-1.9 3-3 5-3 2.8 0 5 2.5 4 5.7-1.5 4.7-9 9.3-9 9.3z"/>',
  chev: '<path d="m7 10 5 5 5-5"/>',
  receipt: '<path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  wallet: '<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1z"/><path d="M4 7l11-3v3"/><circle cx="16" cy="13.5" r="1.3" fill="currentColor" stroke="none"/>',
};
export const icon = (name, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`;

// A shopping bag that speaks: the marigold sound wave is the voice note.
export const logo = (size = 40) => `<svg class="logo" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">
  <rect width="48" height="48" rx="13" fill="#0f9d96"/>
  <path d="M18 17v-2.2a6 6 0 0 1 12 0V17" stroke="#ffffff" stroke-width="2.6" fill="none" stroke-linecap="round"/>
  <path d="M12.5 17h23l-1.7 17.4a3.4 3.4 0 0 1-3.4 3.1H17.6a3.4 3.4 0 0 1-3.4-3.1z" fill="#ffffff"/>
  <path d="M19 28.5v-2M22.3 31.5v-8M25.7 30v-5M29 28.5v-2" stroke="#f47a1f" stroke-width="2.6" stroke-linecap="round"/>
</svg>`;

/** The BazaarVaani wordmark: "Bazaar" in ink, "Vaani" in orange, and the voice waves. */
export const wordmark = (cls = "") => `<span class="wordmark ${cls}">Bazaar<b>Vaani</b><svg class="wordmark__waves" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M5 9.5a3.5 3.5 0 0 1 0 5"/><path d="M9.5 6.5a8 8 0 0 1 0 11"/><path d="M14 3.5a12.5 12.5 0 0 1 0 17"/></svg></span>`;

export const inr = (x, dec = false) => {
  const n = Number(x || 0);
  return n.toLocaleString("en-IN", { minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: dec ? 2 : 0 });
};
export const rs = (x, dec = false) => (Number(x) < 0 ? "−₹" : "₹") + inr(Math.abs(Number(x || 0)), dec);
export const qtyFmt = (q) => (Number.isInteger(Number(q)) ? String(Number(q)) : Number(q).toFixed(2).replace(/\.?0+$/, ""));

export function when(iso) {
  if (!iso) return "";
  const d = new Date(iso), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yest = new Date(now - 86400000).toDateString() === d.toDateString();
  const t = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  if (sameDay) return t;
  if (yest) return `Yesterday ${t}`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " " + t;
}
export function dayLabel(iso) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  if (new Date(now - 86400000).toDateString() === d.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" });
}
export const initials = (name) => (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

export function toast(msg, bad = false, ms = 3200) {
  let box = $(".toasts");
  if (!box) { box = document.createElement("div"); box.className = "toasts"; box.setAttribute("role", "status"); document.body.appendChild(box); }
  const el = document.createElement("div");
  el.className = "toast" + (bad ? " toast--bad" : "");
  el.innerHTML = icon(bad ? "alert" : "check") + `<span>${esc(msg)}</span>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

export function drawer(html, { onClose, modal = false } = {}) {
  const scrim = document.createElement("div");
  scrim.className = "scrim";
  const panel = document.createElement("div");
  panel.className = modal ? "modal" : "drawer";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.innerHTML = html;
  const prev = document.activeElement;
  const close = () => { scrim.remove(); panel.remove(); document.removeEventListener("keydown", onKey); onClose?.(); prev?.focus?.(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  scrim.addEventListener("click", close);
  panel.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", onKey);
  document.body.append(scrim, panel);
  setTimeout(() => (panel.querySelector("[autofocus], input, select, textarea, button") || panel).focus(), 30);
  return { panel, close };
}

export const statusChip = (s) => {
  const map = { review: ["review", "Needs check"], ready: ["ready", "Ready to bill"], billed: ["billed", "Billed"], answered: ["ready", "Answered"],
    failed: ["failed", "Couldn't read"], cancelled: ["cancelled", "Cancelled"], received: ["working", "Received"], transcribing: ["working", "Listening"],
    transcribed: ["working", "Reading"], reading: ["working", "Reading"] };
  const [c, t] = map[s] || ["working", s];
  return `<span class="chip chip--${c}">${t}</span>`;
};
export const channelIcon = (o) => {
  const k = o.kind === "question" ? "question" : (o.input?.kind || (o.channel || "").split("-").pop());
  return icon({ voice: "voice", image: "photo", photo: "photo", text: "text", question: "question", call: "phone" }[k] || "text");
};
export const channelLabel = (o) => {
  const k = o.input?.kind || "";
  const src = (o.channel || "").startsWith("whatsapp") ? "WhatsApp" : (o.channel || "").startsWith("simulator") ? "WhatsApp (simulator)" : (o.channel || "").includes("phone") ? "Phone call" : "WhatsApp";
  const what = o.kind === "question" ? "question" : { voice: "voice note", image: "photo of list", text: "text" }[k] || "message";
  return `${src} ${what}`;
};

export function waveBars(n = 28, seed = 3) {
  let x = seed, out = "";
  for (let i = 0; i < n; i++) { x = (x * 9301 + 49297) % 233280; const h = 5 + Math.round((x / 233280) * 20 * Math.sin((i / n) * Math.PI) + 4); out += `<i style="height:${h}px"></i>`; }
  return `<span class="wave" aria-hidden="true">${out}</span>`;
}

const AWS_REGION_NAMES = {
  "ap-south-1": "Asia Pacific (Mumbai)", "ap-south-2": "Asia Pacific (Hyderabad)",
  "ap-southeast-1": "Asia Pacific (Singapore)", "ap-southeast-2": "Asia Pacific (Sydney)",
  "ap-northeast-1": "Asia Pacific (Tokyo)", "us-east-1": "US East (N. Virginia)",
  "us-east-2": "US East (Ohio)", "us-west-2": "US West (Oregon)",
  "eu-north-1": "Europe (Stockholm)", "eu-west-1": "Europe (Ireland)", "eu-central-1": "Europe (Frankfurt)",
};
/** Friendly name of the Region deploy.sh wrote into config.js. */
export function awsRegionName() {
  const r = (window.BAZAARVAANI_CONFIG || {}).region || "";
  return AWS_REGION_NAMES[r] || r || "your AWS Region";
}
