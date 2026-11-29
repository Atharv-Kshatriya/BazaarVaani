// Port of backend/src/bazaarvaani/matcher.py (keep the two in step).
let LEX = null, NUMBERS = {}, UNIT_WORDS = {}, STOP = new Set(), REPEAT = [], CHANGE = {};
let SIZE_WORDS = new Set(), APP_SIZES = new Set(), COLORS = {};
const SIZE_ONLY = new Set(["xs", "xl", "xxl", "xxxl", "2xl", "3xl"]);
const LENGTH_UNITS = new Set(["ft", "feet", "foot", "inch", "inches", "फीट"]);
const DEV_DIGITS = { "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9" };
const VERBS_BEFORE_DO = new Set(["bhej", "kar", "de", "dila", "bata", "rakh", "laga", "bhijwa", "pahuncha", "भेज", "कर", "दे", "बता"]);
const DESCRIPTOR = new Set(["wala", "wale", "waala", "wali", "वाला", "वाले", "वाली"]);
const STRONG_Q = new Set(["rate", "price", "kitna", "kitne", "scheme", "offer", "baaki", "baki", "outstanding", "balance", "due",
  "what", "kya", "kab", "when", "how", "कितना", "रेट", "स्कीम", "बाकी", "कब", "क्या"]);
const PACK_UNITS = new Set(["kg", "g", "gm", "ml", "l", "ltr", "gram", "grams", "kilo", "किलो", "ग्राम", "लीटर"]);
export const MIN_SCORE = 0.6;
const PACK_RE = /(\d+(?:\.\d+)?)\s*(kg|kilo|g|gm|gms|gram|grams|ml|l|ltr|litre|liter|किलो|ग्राम|लीटर)(?![a-z])/i;

export function setLexicon(lex) {
  LEX = lex; NUMBERS = lex.numbers; CHANGE = lex.changeWords || {};
  UNIT_WORDS = {}; for (const [u, words] of Object.entries(lex.units)) for (const w of words) UNIT_WORDS[w] = u;
  STOP = new Set(lex.stopwords); REPEAT = lex.repeatPhrases;
  SIZE_WORDS = new Set(lex.sizeWords || []); APP_SIZES = new Set(lex.apparelSizes || []); COLORS = lex.colors || {};
}

const devDigits = (t) => t.replace(/[०-९]/g, (d) => DEV_DIGITS[d]);

export function normalize(text) {
  let t = devDigits(String(text || "")).toLowerCase();
  t = t.replace(/₹/g, " rs ");
  t = t.replace(/["'`’‘“”()\[\]{}!?*#]/g, " ");
  t = t.replace(/(\d)\s*(kg|g|gm|ml|l|ltr)(?![a-z])/g, "$1 $2");
  t = t.replace(/[^\w\sऀ-ॿ.\-:/x+]/g, " ");
  return t.replace(/\s+/g, " ").trim();
}

export function tokens(text) {
  return normalize(text).split(/[\s\-:/]+/).map((t) => t.replace(/^\.+|\.+$/g, "")).filter(Boolean);
}

export function core(text) {
  return normalize(text).split(" ").filter((t) => t && !STOP.has(t) && !DESCRIPTOR.has(t)).join(" ");
}

export function packOf(name) {
  const m = String(name).replace(/₹/g, "").match(PACK_RE);
  if (!m) return [null, null];
  const q = parseFloat(m[1]), u = m[2].toLowerCase();
  if (["kg", "kilo", "किलो"].includes(u)) return ["g", q * 1000];
  if (["g", "gm", "gms", "gram", "grams", "ग्राम"].includes(u)) return ["g", q];
  if (["l", "ltr", "litre", "liter", "लीटर"].includes(u)) return ["ml", q * 1000];
  if (u === "ml") return ["ml", q];
  return [null, null];
}

export function toPieces(qty, unit, sku) {
  unit = (unit || "pc").toLowerCase();
  if (unit === "set") return /set/i.test(sku.name) || sku.unit === "set" ? qty : qty * (parseInt(sku.caseSize) || 1);
  if (unit === "case") return qty * (parseInt(sku.caseSize) || 1);
  if (unit === "dozen") return qty * 12;
  if (["kg", "g", "l", "ml"].includes(unit)) {
    const [bu, ba] = packOf(sku.name);
    if (!bu) return qty;
    const amount = qty * (unit === "kg" || unit === "l" ? 1000 : 1);
    const want = unit === "kg" || unit === "g" ? "g" : "ml";
    if (want !== bu) return qty;
    return Math.max(1, Math.round(amount / ba));
  }
  return qty;
}

// difflib.SequenceMatcher.ratio() equivalent (Ratcliff/Obershelp)
function ratio(a, b) {
  if (!a.length && !b.length) return 1;
  const matches = (s1, s2) => {
    if (!s1.length || !s2.length) return 0;
    let best = 0, bi = 0, bj = 0;
    const prev = new Array(s2.length + 1).fill(0);
    for (let i = 1; i <= s1.length; i++) {
      let diag = 0;
      for (let j = 1; j <= s2.length; j++) {
        const tmp = prev[j];
        prev[j] = s1[i - 1] === s2[j - 1] ? diag + 1 : 0;
        if (prev[j] > best) { best = prev[j]; bi = i; bj = j; }
        diag = tmp;
      }
    }
    if (!best) return 0;
    return best + matches(s1.slice(0, bi - best), s2.slice(0, bj - best)) + matches(s1.slice(bi), s2.slice(bj));
  };
  return (2 * matches(a, b)) / (a.length + b.length);
}

export class Catalog {
  constructor(skus) {
    this.skus = skus.filter((s) => s.active !== false);
    this.byId = Object.fromEntries(this.skus.map((s) => [s.id, s]));
    this.index = [];
    for (const s of this.skus) {
      const names = new Map([[normalize(s.name), 1.0]]);
      for (const a of s.aliases || []) names.set(normalize(a), 1.0);
      const brand = normalize(s.brand || "");
      if (brand && !names.has(brand)) names.set(brand, 0.75);
      for (const [n, w] of names) if (n) this.index.push([n, new Set(n.split(" ")), s, w]);
    }
  }
  get(id) { return this.byId[id]; }
  match(phrase, retailerAliases = {}, top = 3) {
    const p = normalize(phrase);
    if (!p) return [];
    const pc = core(p);
    for (const [key, sid] of Object.entries(retailerAliases || {})) {
      const k = core(key);
      if (k && this.byId[sid] && (k === pc || ` ${pc} `.includes(` ${k} `))) return [[this.byId[sid], 0.99, "retailer-alias"]];
    }
    const ptoks = p.split(" ").filter((t) => !STOP.has(t));
    const pset = new Set(ptoks);
    if (!pset.size) return [];
    const joined = ptoks.join(" ");
    const [wu, wa] = packOf(p);
    const best = {};
    for (const [name, nset, s, weight] of this.index) {
      let sc;
      if (name === p || name === joined) sc = 1.0;
      else {
        let inter = 0; for (const t of pset) if (nset.has(t)) inter++;
        const cover = inter / Math.max(1, nset.size), prec = inter / Math.max(1, pset.size);
        const fuzzy = ratio(joined, name);
        let tokfuzzy = 0;
        for (const a of pset) { if (a.length < 3) continue; for (const b of nset) if (b.length >= 3) { const r = ratio(a, b); if (r > tokfuzzy) tokfuzzy = r; } }
        sc = 0.55 * cover + 0.25 * prec + 0.2 * fuzzy;
        if (fuzzy >= 0.88) sc = Math.max(sc, 0.9 * fuzzy);
        if (tokfuzzy >= 0.85 && pset.size === 1) sc = Math.max(sc, 0.8 * tokfuzzy);
        if (` ${joined} `.includes(` ${name} `) && name.length >= 3) sc = Math.max(sc, 0.86 + Math.min(0.1, name.length / 200));
      }
      sc *= weight;
      const [su, sa] = packOf(s.name);
      if (wu && su) { if (wu === su && Math.abs(wa - sa) < 1e-6) sc += 0.12; else if (wu === su) sc -= 0.2; }
      if (!best[s.id] || sc > best[s.id][0]) best[s.id] = [sc, s];
    }
    return Object.values(best).sort((a, b) => b[0] - a[0]).slice(0, top)
      .filter(([sc]) => sc > 0.3).map(([sc, s]) => [s, Math.round(Math.min(sc, 0.98) * 1000) / 1000, "catalog"]);
  }
}

const num = (tok) => {
  const t = devDigits(tok);
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t);
  if (/^\d+(\.\d+)?x$/.test(t)) return parseFloat(t.slice(0, -1));
  return Object.prototype.hasOwnProperty.call(NUMBERS, t) ? NUMBERS[t] : null;
};
const sizeValue = (tok) => {
  if (APP_SIZES.has(tok)) return tok.toUpperCase();
  const n = num(tok);
  if (n === null || n <= 0 || n > 13) return null;
  return String(n);
};
// 'saat number' -> 'sz_7', 'M size' -> 'sz_M', 'neeli' -> 'cl_Blue'
export function markVariants(toks) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i], nxt = toks[i + 1] || "";
    if (SIZE_WORDS.has(tk) && nxt && sizeValue(nxt) && !UNIT_WORDS[nxt]) { out.push("sz_" + sizeValue(nxt)); i++; continue; }
    if (SIZE_WORDS.has(nxt) && sizeValue(tk)) { out.push("sz_" + sizeValue(tk)); i++; continue; }
    if (SIZE_ONLY.has(tk)) out.push("sz_" + tk.toUpperCase());
    else if (Object.prototype.hasOwnProperty.call(COLORS, tk)) out.push("cl_" + COLORS[tk].replace(/ /g, "_"));
    else out.push(tk);
  }
  return out;
}
const isMarker = (t) => t.startsWith("sz_") || t.startsWith("cl_");
const cleanLine = (l) => l.replace(/^\s*\d+\s*[).]\s+/, "").replace(/^\s*[-*•]\s*/, "");
export const isQuestion = (text) => String(text || "").includes("?") || tokens(text).some((t) => STRONG_Q.has(t));

function splitChunks(text) {
  const raw = String(text || "").replace(/।/g, ".");
  let parts = [];
  for (let line of raw.split(/\n+/)) {
    line = cleanLine(line);
    let segs = [line];
    for (const sep of [",", ";", ". ", " aur ", " and ", " और ", " phir ", " fir ", " plus ", " तथा "]) segs = segs.flatMap((s) => s.split(sep));
    parts.push(...segs.map((s) => s.trim()).filter(Boolean));
  }
  const chunks = [];
  for (const part of parts) {
    const toks = markVariants(tokens(part));
    let cur = [];
    toks.forEach((tk, i) => {
      const n = num(tk), prev = toks[i - 1] || "", nxt = toks[i + 1] || "";
      let wordsAfter = false;
      for (const t2 of toks.slice(i + 1)) {
        if (num(t2) !== null) break;
        if (!STOP.has(t2) && !UNIT_WORDS[t2] && !DESCRIPTOR.has(t2) && !isMarker(t2)) { wordsAfter = true; break; }
      }
      const startsItem = n !== null && cur.length && wordsAfter
        && cur.some((c) => num(c) === null && !STOP.has(c) && !UNIT_WORDS[c] && !isMarker(c))
        && !DESCRIPTOR.has(nxt) && !["g", "gm", "ml", "kg", "l", "ltr", "gram"].includes(nxt)
        && !LENGTH_UNITS.has(nxt)
        && !((tk === "do" || tk === "दो") && VERBS_BEFORE_DO.has(prev));
      if (startsItem) { chunks.push(cur); cur = []; }
      cur.push(tk);
    });
    if (cur.length) chunks.push(cur);
  }
  return chunks;
}

function parseChunk(toks) {
  let qty = null, unit = null, change = null, afterSep = null;
  const words = [], sizes = [], colors = [];
  let i = 0;
  while (i < toks.length) {
    const tk = toks[i], nxt = toks[i + 1] || "", prev = toks[i - 1] || "";
    if (tk.startsWith("sz_")) { sizes.push(tk.slice(3)); i++; continue; }
    if (tk.startsWith("cl_")) { colors.push(tk.slice(3).replace(/_/g, " ")); i++; continue; }
    const n = num(tk);
    if ((tk === "do" || tk === "दो") && (VERBS_BEFORE_DO.has(prev) || i === toks.length - 1)) { i++; continue; }
    if (n !== null && LENGTH_UNITS.has(nxt)) { words.push(`${n}ft`); i += 2; continue; }
    if (n !== null) {
      if (PACK_UNITS.has(nxt)) {
        let u = UNIT_WORDS[nxt] || nxt; u = { gm: "g", ltr: "l", kilo: "kg" }[u] || u;
        const isPack = (i + 2 < toks.length && DESCRIPTOR.has(toks[i + 2])) || words.length > 0;
        if (isPack && (qty !== null || words.length)) { words.push(`${n}${u}`); }
        else { qty = n; unit = u; }
        i += 2; continue;
      }
      if (DESCRIPTOR.has(nxt)) { words.push(`${n}wala`); i += 2; continue; }
      if (qty === null) qty = n; else afterSep = n;
      i++; continue;
    }
    if (UNIT_WORDS[tk]) {
      const u = UNIT_WORDS[tk];
      if (u === "pc" && DESCRIPTOR.has(tk)) { i++; continue; }
      unit = unit === null || unit === "pc" ? u : unit;
      i++; continue;
    }
    if (CHANGE[tk] && tk !== "aur") { change = CHANGE[tk]; i++; continue; }
    if (!STOP.has(tk)) words.push(tk);
    i++;
  }
  const explicit = qty !== null;
  if (afterSep !== null && qty !== null) qty = afterSep;
  if (qty === null && words.length) qty = 1;
  const variant = [...sizes, ...colors].join(" · ") || null;
  if (!words.length && !(variant && qty !== null)) return null;
  return { qty, unit: unit || "pc", phrase: words.join(" "), explicit, change, variant };
}

export function localParse(text, catalog, retailerAliases = {}) {
  const out = { intent: "order", items: [], repeat_last: false, question: null, engine: "rules" };
  const norm = normalize(text);
  if (REPEAT.some((p) => norm.includes(p))) out.repeat_last = true;
  for (const toks of splitChunks(text)) {
    const joined = toks.join(" ");
    if (isQuestion(joined) && !toks.slice(0, 2).some((t) => num(t) !== null && t !== "1l")) {
      out.question = (out.question ? out.question + " " : "") + joined; continue;
    }
    const item = parseChunk(toks);
    if (!item) {
      const m = devDigits(joined).match(PACK_RE);
      if (m && out.items.length) out.items[out.items.length - 1].phrase += " " + m[0];
      continue;
    }
    if (!item.phrase) {
      // "aur L size dus piece": same product as the previous line, another size
      if (out.items.length && item.explicit) out.items.push({ ...out.items[out.items.length - 1], qty: item.qty, unit: item.unit, variant: item.variant });
      continue;
    }
    const matches = catalog.match(item.phrase, retailerAliases);
    const best = matches[0];
    if (!item.explicit && !(out.repeat_last && item.change && best && best[1] >= 0.75)) continue;
    out.items.push({
      phrase: item.phrase, sku: best && best[1] >= MIN_SCORE ? best[0].id : null, qty: item.qty, unit: item.unit,
      confidence: best ? best[1] : 0, matchedBy: best ? best[2] : null, change: out.repeat_last ? item.change : null,
      suggestions: matches.slice(0, 3).map((m) => m[0].id), variant: item.variant,
    });
  }
  for (const it of out.items) {
    if (it.matchedBy === "retailer-alias") continue;
    const ms = catalog.match(it.phrase, retailerAliases);
    if (ms.length && ms[0][1] >= MIN_SCORE) { it.sku = ms[0][0].id; it.confidence = ms[0][1]; it.matchedBy = ms[0][2]; it.suggestions = ms.slice(0, 3).map((m) => m[0].id); }
  }
  if (!out.items.length && out.question) out.intent = "query";
  else if (!out.items.length && !out.repeat_last) out.intent = "other";
  return out;
}

// Find where each item's words appear in the original message, for highlighting.
export function locate(text, phrase) {
  if (!phrase) return null;
  const hay = devDigits(String(text)).toLowerCase();
  const direct = hay.indexOf(devDigits(phrase).toLowerCase());
  if (direct >= 0) return widenQty(hay, direct, direct + phrase.length);
  const words = phrase.toLowerCase().split(/\s+/).filter((w) => w.length > 1 && !/^\d/.test(w));
  let lo = Infinity, hi = -1;
  for (const w of words) {
    const at = hay.indexOf(w);
    if (at >= 0) { lo = Math.min(lo, at); hi = Math.max(hi, at + w.length); }
  }
  if (hi < 0) return null;
  return widenQty(hay, lo, hi);
}

// Include the spoken quantity and unit just before the product ("do peti Maggi").
function widenQty(hay, lo, hi) {
  // only look back within the same item: stop at a comma, full stop or "aur"
  let before = hay.slice(Math.max(0, lo - 30), lo);
  const cut = Math.max(before.lastIndexOf(","), before.lastIndexOf("."), before.lastIndexOf("।"), before.lastIndexOf(" aur "), before.lastIndexOf(" and "), before.lastIndexOf("\n"));
  if (cut >= 0) before = before.slice(cut + 1);
  const words = before.trim() ? before.trim().split(/\s+/) : [];
  let take = 0;
  for (let k = words.length - 1; k >= 0 && words.length - k <= 3; k--) {
    const w = words[k];
    if (num(w) !== null || UNIT_WORDS[w] || /^\d/.test(w)) take = words.length - k; else break;
  }
  if (take) {
    const tail = words.slice(words.length - take).join(" ");
    const at = hay.lastIndexOf(tail, lo);
    if (at >= 0 && lo - at <= tail.length + 3) lo = at;
  }
  return [Math.max(0, lo), hi];
}
