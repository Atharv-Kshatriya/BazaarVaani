// Product pictures for listings that have no photo yet: simple flat drawings
// of each product type in its own colours (from the seed's "art" field).
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
};

function top(c, a, kind) {
  const d = shade(c, -0.25), l = shade(c, 0.25);
  const flare = kind === "anarkali" ? 46 : kind === "frock" ? 40 : kind === "nighty" ? 18 : 10;
  const len = kind === "frock" ? 118 : kind === "nighty" ? 178 : kind === "shirt" || kind === "coord" ? 130 : 158;
  const body = `<path d="M74 40 L60 46 L40 70 L52 88 L66 76 L64 ${len} Q100 ${len + 8} ${136 + flare - flare} ${len} L136 76 L150 88 L162 70 L140 46 L126 40 Q100 58 74 40 Z" fill="${c}"/>`;
  const hem = kind === "anarkali" || kind === "frock"
    ? `<path d="M66 ${len - 40} L${66 - flare} ${len} Q100 ${len + 14} ${134 + flare} ${len} L134 ${len - 40} Q100 ${len - 32} 66 ${len - 40} Z" fill="${l}"/><path d="M${66 - flare} ${len} Q100 ${len + 14} ${134 + flare} ${len}" stroke="${a}" stroke-width="5" fill="none"/>`
    : `<path d="M64 ${len - 6} Q100 ${len + 2} 136 ${len - 6}" stroke="${a}" stroke-width="5" fill="none"/>`;
  const neck = kind === "shirt"
    ? `<path d="M80 40 L100 62 L120 40 L112 36 L100 50 L88 36 Z" fill="${l}"/><g fill="${a}">${[70, 86, 102, 118].map((y) => `<circle cx="100" cy="${y}" r="2.6"/>`).join("")}</g><line x1="100" y1="62" x2="100" y2="${len}" stroke="${d}" stroke-width="1.5"/>`
    : `<path d="M84 42 Q100 70 116 42" stroke="${a}" stroke-width="4" fill="none"/>`;
  const print = kind === "kurti" || kind === "nighty" || kind === "coord"
    ? `<g fill="${a}" opacity=".55">${[[84, 90], [116, 96], [92, 120], [112, 132], [80, 146], [104, 154]].filter(([, y]) => y < len - 8).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4"/>`).join("")}</g>` : "";
  const extra = kind === "kurtaset"
    ? `<path d="M150 50 Q176 110 158 186" stroke="${a}" stroke-width="10" fill="none" opacity=".85"/><rect x="74" y="158" width="20" height="30" fill="${d}"/><rect x="106" y="158" width="20" height="30" fill="${d}"/>`
    : kind === "coord" ? `<rect x="70" y="134" width="26" height="54" rx="3" fill="${d}"/><rect x="104" y="134" width="26" height="54" rx="3" fill="${d}"/>` : "";
  return `${extra}${body}${hem}${print}${neck}`;
}

function drape(c, a, kind) {
  const d = shade(c, -0.22), l = shade(c, 0.2);
  if (kind === "curtain") {
    return `<rect x="34" y="26" width="132" height="6" rx="3" fill="#8b6b4a"/>${[0, 1].map((i) => `<path d="M${42 + i * 62} 32 h56 v150 q-14 8 -28 0 q-14 8 -28 0 z" fill="${i ? d : c}"/><path d="M${42 + i * 62} 172 h56" stroke="${a}" stroke-width="6"/>`).join("")}${[50, 70, 90, 112, 132, 152].map((x) => `<circle cx="${x}" cy="29" r="4" fill="none" stroke="#8b6b4a" stroke-width="2"/>`).join("")}`;
  }
  if (kind === "runner") {
    return `<path d="M20 120 L180 80 L186 104 L26 144 Z" fill="${c}"/><path d="M26 136 L182 97" stroke="${a}" stroke-width="5" stroke-dasharray="6 5"/><path d="M22 128 L180 88" stroke="${a}" stroke-width="3"/>`;
  }
  return `<path d="M40 60 Q100 34 160 60 L170 150 Q100 176 30 150 Z" fill="${c}"/><path d="M30 150 Q100 176 170 150" stroke="${a}" stroke-width="10" fill="none"/>
    <path d="M60 66 Q70 110 56 156 M100 54 Q110 110 98 166 M140 66 Q130 110 146 156" stroke="${d}" stroke-width="3" fill="none" opacity=".6"/>
    <g fill="${l}" opacity=".7">${[[78, 92], [120, 100], [96, 128], [138, 132], [64, 120]].map(([x, y]) => `<path d="M${x} ${y - 6} l5 6 -5 6 -5 -6z"/>`).join("")}</g>
    ${kind === "dupatta" ? "" : `<path d="M40 60 Q100 34 160 60" stroke="${a}" stroke-width="6" fill="none"/>`}`;
}

function legwear(c) {
  const d = shade(c, -0.2);
  return `<path d="M70 30 h60 l6 158 h-26 l-10 -120 l-10 120 h-26 z" fill="${c}"/><rect x="70" y="30" width="60" height="12" fill="${d}"/>`;
}

function jewel(c, a, kind) {
  const d = shade(c, -0.3), l = shade(c, 0.35);
  if (kind === "jhumka") {
    return [70, 130].map((x) => `<g><path d="M${x} 40 q-10 4 -4 16" stroke="${d}" stroke-width="3" fill="none"/><circle cx="${x}" cy="64" r="9" fill="${c}" stroke="${d}" stroke-width="2"/>
      <path d="M${x - 26} 120 Q${x} 64 ${x + 26} 120 Z" fill="${c}" stroke="${d}" stroke-width="2"/><path d="M${x - 20} 104 Q${x} 90 ${x + 20} 104" stroke="${l}" stroke-width="3" fill="none"/>
      ${[-20, -10, 0, 10, 20].map((o) => `<line x1="${x + o}" y1="120" x2="${x + o}" y2="134" stroke="${d}" stroke-width="1.5"/><circle cx="${x + o}" cy="137" r="3.5" fill="${a}"/>`).join("")}</g>`).join("");
  }
  if (kind === "necklace" || kind === "tikka") {
    if (kind === "tikka") return `<path d="M100 26 L100 120" stroke="${c}" stroke-width="4"/><path d="M60 30 Q100 50 140 30" stroke="${c}" stroke-width="3" fill="none"/><circle cx="100" cy="140" r="22" fill="${c}" stroke="${d}" stroke-width="3"/><circle cx="100" cy="140" r="9" fill="${a}"/>${[0, 60, 120, 180, 240, 300].map((g) => `<circle cx="${100 + 15 * Math.cos((g * Math.PI) / 180)}" cy="${140 + 15 * Math.sin((g * Math.PI) / 180)}" r="3" fill="${l}"/>`).join("")}<path d="M88 162 l12 14 12 -14" fill="${c}"/>`;
    return `<path d="M40 40 Q100 160 160 40" stroke="${c}" stroke-width="14" fill="none"/><path d="M40 40 Q100 160 160 40" stroke="${l}" stroke-width="3" fill="none"/>
      ${[0.15, 0.3, 0.45, 0.55, 0.7, 0.85].map((tt) => { const x = 40 + 120 * tt, y = 40 + 240 * tt * (1 - tt) + 6; return `<path d="M${x} ${y} l7 10 -7 12 -7 -12z" fill="${a}" stroke="${d}" stroke-width="1"/>`; }).join("")}
      <path d="M86 112 h28 l-14 34z" fill="${c}" stroke="${d}" stroke-width="2"/><circle cx="100" cy="124" r="6" fill="${a}"/>`;
  }
  if (kind === "bangles") return [0, 1, 2, 3].map((i) => `<ellipse cx="100" cy="${70 + i * 18}" rx="58" ry="20" fill="none" stroke="${i % 2 ? a : c}" stroke-width="9"/>`).join("") + `<ellipse cx="100" cy="70" rx="58" ry="20" fill="none" stroke="${l}" stroke-width="2"/>`;
  if (kind === "payal") return `<path d="M30 90 Q100 150 170 90" stroke="${c}" stroke-width="5" fill="none"/><path d="M30 96 Q100 156 170 96" stroke="${d}" stroke-width="2" fill="none"/>${[0.1, 0.22, 0.34, 0.46, 0.58, 0.7, 0.82, 0.94].map((tt) => { const x = 30 + 140 * tt, y = 90 + 240 * tt * (1 - tt) * 0.5 + 10; return `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 12}" stroke="${d}"/><circle cx="${x}" cy="${y + 16}" r="5" fill="${c}" stroke="${d}"/>`; }).join("")}`;
  return `<circle cx="100" cy="110" r="36" fill="none" stroke="${c}" stroke-width="10"/><path d="M84 70 l16 -22 16 22 -16 12z" fill="${a}" stroke="${d}"/>`;
}

function shoe(c, a, kind) {
  const d = shade(c, -0.3), l = shade(c, 0.3);
  const one = (x, y, s = 1) => {
    const SOLE = "M30 0 C50 0 60 18 58 40 C56 70 62 100 52 118 C44 130 16 130 8 118 C-2 100 4 70 2 40 C0 18 10 0 30 0 Z";
    if (kind === "slipper") return `<g transform="translate(${x} ${y}) scale(${s})"><path d="${SOLE}" fill="${d}" transform="translate(2 4)"/><path d="${SOLE}" fill="${c}"/><path d="M30 24 L6 62 M30 24 L54 62" stroke="${a}" stroke-width="7" stroke-linecap="round" fill="none"/><circle cx="30" cy="24" r="5" fill="${a}"/></g>`;
    if (kind === "kolhapuri") return `<g transform="translate(${x} ${y}) scale(${s})"><path d="${SOLE}" fill="${d}" transform="translate(2 4)"/><path d="${SOLE}" fill="${c}"/><path d="M2 48 Q30 36 58 48 M4 66 Q30 56 56 66" stroke="${d}" stroke-width="9" fill="none"/><path d="M2 48 Q30 36 58 48" stroke="${a}" stroke-width="2" fill="none" stroke-dasharray="3 3"/><circle cx="30" cy="16" r="6" fill="none" stroke="${d}" stroke-width="4"/></g>`;
    if (kind === "sneaker") return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 40 q0 -40 30 -40 h20 l40 34 q20 4 22 26 v8 h-112 z" fill="${c}" stroke="${d}" stroke-width="2"/><rect x="0" y="62" width="112" height="10" rx="4" fill="${a}"/>${[20, 30, 40].map((xx) => `<line x1="${xx + 8}" y1="${12 + xx / 3}" x2="${xx + 22}" y2="${12 + xx / 3}" stroke="${a}" stroke-width="2.5"/>`).join("")}</g>`;
    if (kind === "sandal") return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M4 56 q40 -6 100 4 v8 h-104 z" fill="${d}"/><rect x="80" y="60" width="20" height="26" fill="${d}"/><path d="M30 56 q14 -30 30 0 M70 58 q6 -26 22 -4" stroke="${c}" stroke-width="7" fill="none"/></g>`;
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 50 q4 -36 44 -38 q40 0 72 30 q4 14 -10 20 h-100 q-8 0 -6 -12z" fill="${c}"/><path d="M116 42 q10 -10 16 -24" stroke="${c}" stroke-width="6" fill="none"/><path d="M30 22 q20 20 50 8" stroke="${a}" stroke-width="4" fill="none" stroke-dasharray="4 3"/>${[40, 56, 72].map((xx) => `<circle cx="${xx}" cy="40" r="3.5" fill="${a}"/>`).join("")}<path d="M-2 62 h112" stroke="${d}" stroke-width="5"/></g>`;
  };
  if (kind === "slipper" || kind === "kolhapuri") return one(36, 34) + one(104, 46);
  return one(30, 54, 0.95) + one(52, 104, 0.95);
}

function home(c, a, kind) {
  const d = shade(c, -0.22), l = shade(c, 0.3);
  if (kind === "cushion") return `<rect x="40" y="40" width="120" height="120" rx="20" fill="${c}" stroke="${d}" stroke-width="4"/><path d="M100 52 l40 48 -40 48 -40 -48z" fill="${l}"/><circle cx="100" cy="100" r="12" fill="${a}"/>${[60, 140].map((x) => [60, 140].map((y) => `<circle cx="${x}" cy="${y}" r="5" fill="${a}"/>`).join("")).join("")}`;
  if (kind === "clock") return `<circle cx="100" cy="100" r="66" fill="${c}"/><circle cx="100" cy="100" r="56" fill="#fff"/>${[...Array(12)].map((_, i) => { const g = (i * 30 * Math.PI) / 180; return `<line x1="${100 + 46 * Math.sin(g)}" y1="${100 - 46 * Math.cos(g)}" x2="${100 + 52 * Math.sin(g)}" y2="${100 - 52 * Math.cos(g)}" stroke="${c}" stroke-width="${i % 3 ? 2 : 4}"/>`; }).join("")}<line x1="100" y1="100" x2="100" y2="62" stroke="${c}" stroke-width="5" stroke-linecap="round"/><line x1="100" y1="100" x2="128" y2="114" stroke="${a}" stroke-width="4" stroke-linecap="round"/><circle cx="100" cy="100" r="5" fill="${a}"/>`;
  if (kind === "doormat") return [0, 1, 2].map((i) => `<rect x="${36 + i * 8}" y="${52 + i * 34}" width="128" height="30" rx="4" fill="${i === 1 ? a : c}" stroke="${d}" stroke-width="2"/><path d="M${44 + i * 8} ${67 + i * 34} h112" stroke="${l}" stroke-width="3" stroke-dasharray="6 4"/>`).join("");
  return [0, 1, 2].map((i) => `<rect x="${30 + i * 6}" y="${60 + i * 30}" width="140" height="34" rx="5" fill="${i === 2 ? c : d}"/>`).join("")
    + `<rect x="42" y="120" width="140" height="44" rx="6" fill="${c}"/><g fill="${a}">${[60, 90, 120, 150].map((x) => `<circle cx="${x}" cy="142" r="7"/><circle cx="${x + 15}" cy="${132}" r="3"/>`).join("")}</g><path d="M42 156 h140" stroke="${l}" stroke-width="3"/>`;
}

const FAMILY = { kurti: top, anarkali: top, kurtaset: top, coord: top, shirt: top, frock: top, nighty: top,
  saree: drape, dupatta: drape, curtain: drape, runner: drape, leggings: legwear,
  jhumka: jewel, necklace: jewel, tikka: jewel, bangles: jewel, payal: jewel, ring: jewel,
  jutti: shoe, kolhapuri: shoe, sandal: shoe, slipper: shoe, sneaker: shoe,
  bedsheet: home, cushion: home, clock: home, doormat: home };

export function artSvg(art, { backdrop = "studio", label = "" } = {}) {
  const a = art || { kind: "kurti", color: "#8a8f98", accent: "#c0c4cc" };
  const draw = FAMILY[a.kind] || top;
  const bg = backdrop === "studio"
    ? `<defs><radialGradient id="g" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ebf0ee"/></radialGradient></defs><rect width="200" height="200" fill="url(#g)"/><ellipse cx="100" cy="186" rx="62" ry="7" fill="#14232b" opacity=".08"/>`
    : backdrop === "shop"
      ? `<rect width="200" height="200" fill="#c9b89a"/><rect y="0" width="200" height="70" fill="#a58c6a"/>${[10, 48, 86, 124, 162].map((x, i) => `<rect x="${x}" y="8" width="30" height="54" fill="${["#7a3b2e", "#2e5e7a", "#7a6a2e", "#4e2e7a", "#2e7a55"][i]}" opacity=".7"/>`).join("")}<rect y="150" width="200" height="50" fill="#8d7556"/><path d="M0 150 h200" stroke="#6b5640" stroke-width="3"/><circle cx="170" cy="170" r="12" fill="#e9d8b8"/><rect x="14" y="160" width="40" height="22" rx="3" fill="#d9c9a8" transform="rotate(-8 34 171)"/>`
      : backdrop === "soft"
        ? `<ellipse cx="100" cy="190" rx="56" ry="6" fill="#14232b" opacity=".07"/>`
        : "";
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label.replace(/"/g, "")}">${bg}<g>${draw(a.color, a.accent, a.kind)}</g></svg>`;
}

// A phone-camera style photo of the product on a shop counter (for the
// Cloud Studio demo), as a PNG data URL.
export async function shopPhoto(art, size = 720) {
  const svg = artSvg(art, { backdrop: "shop" }).replace("<g>", '<g transform="translate(14 6) rotate(-4 100 100)">');
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0, size, size);
  // phone-photo feel: warm cast, vignette, a little noise
  g.fillStyle = "rgba(255,190,120,.10)"; g.fillRect(0, 0, size, size);
  const v = g.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size * 0.75);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.35)");
  g.fillStyle = v; g.fillRect(0, 0, size, size);
  return c.toDataURL("image/jpeg", 0.85);
}
