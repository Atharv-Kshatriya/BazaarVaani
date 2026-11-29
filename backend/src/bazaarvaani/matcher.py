"""India-aware product matching and a rule-based order parser.

Used two ways:
  1. To validate and repair what Bedrock returns (wrong/missing SKU ids).
  2. As a complete offline fallback parser if Bedrock is unavailable.

The same algorithm is ported to frontend/assets/js/engine/matcher.js for the
browser demo mode.
"""
import difflib
import json
import os
import re

_HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(_HERE, "data", "lexicon.json"), encoding="utf-8") as _f:
    LEX = json.load(_f)

NUMBERS = LEX["numbers"]
UNIT_WORDS = {w: u for u, words in LEX["units"].items() for w in words}
STOP = set(LEX["stopwords"])
REPEAT = LEX["repeatPhrases"]
CHANGE = LEX.get("changeWords", {})
DEV_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
VERBS_BEFORE_DO = {"bhej", "kar", "de", "dila", "bata", "rakh", "laga", "bhijwa", "pahuncha", "भेज", "कर", "दे", "बता"}
DESCRIPTOR = {"wala", "wale", "waala", "wali", "वाला", "वाले", "वाली"}
QUESTION_WORDS = {"rate", "price", "kitna", "kitne", "kya", "kab", "scheme", "offer", "baaki", "baki", "outstanding",
                  "balance", "due", "कितना", "क्या", "रेट", "स्कीम", "बाकी", "कब", "how", "what", "when"}
MIN_SCORE = 0.6  # below this an item goes to "needs review" instead of guessing
SIZE_WORDS = set(LEX.get("sizeWords", []))
APP_SIZES = set(LEX.get("apparelSizes", []))
SIZE_ONLY = {"xs", "xl", "xxl", "xxxl", "2xl", "3xl"}   # unambiguous on their own
COLORS = LEX.get("colors", {})
LENGTH_UNITS = {"ft", "feet", "foot", "inch", "inches", "फीट"}
PACK_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(kg|kilo|g|gm|gms|gram|grams|ml|l|ltr|litre|liter|किलो|ग्राम|लीटर)\b", re.I)


def normalize(text):
    t = (text or "").translate(DEV_DIGITS).lower()
    t = t.replace("₹", " rs ")
    t = re.sub(r"[\"'`’‘“”()\[\]{}!?*#]", " ", t)
    t = re.sub(r"(\d)\s*(kg|g|gm|ml|l|ltr)\b", r"\1 \2", t)
    t = re.sub(r"[^\w\sऀ-ॿ.\-:/x+]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def tokens(text):
    out = []
    for t in re.split(r"[\s\-:/]+", normalize(text)):
        t = t.strip(".")
        if t:
            out.append(t)
    return out


def core(text):
    """Words that carry meaning: drops fillers like 'wala', 'ji', 'bhej do'."""
    return " ".join(t for t in normalize(text).split() if t not in STOP and t not in DESCRIPTOR)


# ---------------------------------------------------------------- pack sizes

def pack_of(name):
    """'Aashirvaad Atta 5 kg' -> ('g', 5000). Returns (None, None) if absent."""
    m = PACK_RE.search(name.replace("₹", ""))
    if not m:
        return None, None
    qty, u = float(m.group(1)), m.group(2).lower()
    if u in ("kg", "kilo", "किलो"):
        return "g", qty * 1000
    if u in ("g", "gm", "gms", "gram", "grams", "ग्राम"):
        return "g", qty
    if u in ("l", "ltr", "litre", "liter", "लीटर"):
        return "ml", qty * 1000
    if u == "ml":
        return "ml", qty
    return None, None


def to_pieces(qty, unit, sku):
    """Convert a spoken quantity into sellable pieces of this SKU."""
    unit = (unit or "pc").lower()
    if unit == "set":
        # "2 set kundan" = 2 necklace sets; "2 set kurti" = 2 size-sets of 5
        if "set" in sku["name"].lower() or sku.get("unit") == "set":
            return qty
        return qty * int(sku.get("caseSize") or 1)
    if unit == "case":
        return qty * int(sku.get("caseSize") or 1)
    if unit == "dozen":
        return qty * 12
    if unit in ("kg", "g", "l", "ml"):
        base_unit, base_amt = pack_of(sku["name"])
        if not base_unit:
            return qty
        amount = qty * (1000 if unit in ("kg", "l") else 1)
        want_unit = "g" if unit in ("kg", "g") else "ml"
        if want_unit != base_unit:
            return qty
        return max(1, round(amount / base_amt))
    return qty


# ---------------------------------------------------------------- matching

class Catalog:
    def __init__(self, skus):
        self.skus = [s for s in skus if s.get("active", True)]
        self.by_id = {s["id"]: s for s in self.skus}
        self.index = []
        for s in self.skus:
            names = {normalize(s["name"]): 1.0}
            for a in s.get("aliases") or []:
                names[normalize(a)] = 1.0
            brand = normalize(s.get("brand", ""))
            if brand and brand not in names:
                names[brand] = 0.75   # a bare brand ("Maggi") is ambiguous across pack sizes
            for n, w in names.items():
                if n:
                    self.index.append((n, set(n.split()), s, w))

    def get(self, sku_id):
        return self.by_id.get(sku_id)

    def match(self, phrase, retailer_aliases=None, top=3):
        """Return [(sku, score, how)] best first. score in 0..1."""
        p = normalize(phrase)
        if not p:
            return []
        pc = core(p)
        for key, sid in (retailer_aliases or {}).items():
            k = core(key)
            if k and sid in self.by_id and (k == pc or f" {k} " in f" {pc} "):
                return [(self.by_id[sid], 0.99, "retailer-alias")]
        ptoks = [t for t in p.split() if t not in STOP]
        pset = set(ptoks)
        if not pset:
            return []
        want_unit, want_amt = pack_of(p)
        best = {}
        for name, nset, s, weight in self.index:
            if name == p or name == " ".join(ptoks):
                sc = 1.0
            else:
                inter = pset & nset
                cover = len(inter) / max(1, len(nset))          # how much of the alias is present
                prec = len(inter) / max(1, len(pset))           # how much of the phrase is explained
                fuzzy = difflib.SequenceMatcher(None, " ".join(ptoks), name).ratio()
                tokfuzzy = 0.0
                for a in pset:
                    if len(a) < 3:
                        continue
                    for b in nset:
                        if len(b) >= 3:
                            r = difflib.SequenceMatcher(None, a, b).ratio()
                            if r > tokfuzzy:
                                tokfuzzy = r
                sc = 0.55 * cover + 0.25 * prec + 0.2 * fuzzy
                if fuzzy >= 0.88:                       # whole-phrase near match ("kolgate" ~ "colgate")
                    sc = max(sc, 0.9 * fuzzy)
                if tokfuzzy >= 0.85 and len(pset) == 1:  # one-word typo
                    sc = max(sc, 0.8 * tokfuzzy)
                if f" {name} " in f" {' '.join(ptoks)} " and len(name) >= 3:
                    sc = max(sc, 0.86 + min(0.1, len(name) / 200))
            sc *= weight
            # pack-size agreement
            su, sa = pack_of(s["name"])
            if want_unit and su:
                if want_unit == su and abs(want_amt - sa) < 1e-6:
                    sc += 0.12
                elif want_unit == su:
                    sc -= 0.2
            if sc > best.get(s["id"], (0, None))[0]:
                best[s["id"]] = (sc, s)
        ranked = sorted(best.values(), key=lambda x: -x[0])[:top]
        return [(s, round(min(sc, 0.98), 3), "catalog") for sc, s in ranked if sc > 0.3]


# ---------------------------------------------------------------- rule parser

def _num(tok):
    t = tok.translate(DEV_DIGITS)
    if re.fullmatch(r"\d+(\.\d+)?", t):
        return float(t)
    if re.fullmatch(r"\d+(\.\d+)?x", t):
        return float(t[:-1])
    return NUMBERS.get(t)


def _size_value(tok):
    """'m' -> 'M', 'saat' -> '7', '2.6' -> '2.6'; None if not a size."""
    if tok in APP_SIZES:
        return tok.upper()
    n = _num(tok)
    if n is None or n <= 0 or n > 13:
        return None
    return str(int(n)) if float(n).is_integer() else str(n)


def mark_variants(toks):
    """Turn sizes and colours into marker tokens so they are not read as
    quantities or product words: 'saat number' -> 'sz_7', 'M size' -> 'sz_M',
    'neeli' -> 'cl_Blue'."""
    out, i = [], 0
    while i < len(toks):
        tk = toks[i]
        nxt = toks[i + 1] if i + 1 < len(toks) else ""
        if tk in SIZE_WORDS and nxt and _size_value(nxt) and nxt not in UNIT_WORDS:
            out.append("sz_" + _size_value(nxt))
            i += 2
            continue
        if nxt in SIZE_WORDS and _size_value(tk):
            out.append("sz_" + _size_value(tk))
            i += 2
            continue
        if tk in SIZE_ONLY:
            out.append("sz_" + tk.upper())
        elif tk in COLORS:
            out.append("cl_" + COLORS[tk].replace(" ", "_"))
        else:
            out.append(tk)
        i += 1
    return out


def _is_marker(t):
    return t.startswith("sz_") or t.startswith("cl_")


def _clean_line(line):
    line = re.sub(r"^\s*\d+\s*[).]\s+", "", line)   # "1) " list numbering
    line = re.sub(r"^\s*[-*•]\s*", "", line)
    return line


STRONG_Q = {"rate", "price", "kitna", "kitne", "scheme", "offer", "baaki", "baki", "outstanding", "balance", "due",
            "what", "kya", "kab", "when", "how", "कितना", "रेट", "स्कीम", "बाकी", "कब", "क्या"}


def is_question(text):
    toks = set(tokens(text))
    return "?" in (text or "") or bool(toks & STRONG_Q)


def split_chunks(text):
    """Split an order message into item chunks."""
    raw = (text or "").replace("।", ".")
    parts = []
    for line in re.split(r"\n+", raw):
        line = _clean_line(line)
        segs = [line]
        for sep in [",", ";", ". ", " aur ", " and ", " और ", " phir ", " fir ", " plus ", " तथा "]:
            segs = [x for s in segs for x in s.split(sep)]
        parts.extend(s.strip() for s in segs if s.strip())
    chunks = []
    for part in parts:
        toks = mark_variants(tokens(part))
        # split further at number tokens that start a new item ("do peti maggi paanch kilo namak")
        cur = []
        for i, tk in enumerate(toks):
            n = _num(tk)
            prev = toks[i - 1] if i else ""
            nxt = toks[i + 1] if i + 1 < len(toks) else ""
            words_after = False
            for t2 in toks[i + 1:]:
                if _num(t2) is not None:
                    break
                if t2 not in STOP and t2 not in UNIT_WORDS and t2 not in DESCRIPTOR and not _is_marker(t2):
                    words_after = True
                    break
            starts_item = (
                n is not None and cur and words_after
                and any(_num(c) is None and c not in STOP and c not in UNIT_WORDS and not _is_marker(c) for c in cur)
                and nxt not in DESCRIPTOR and nxt not in ("g", "gm", "ml", "kg", "l", "ltr", "gram")
                and nxt not in LENGTH_UNITS
                and not (tk in ("do", "दो") and prev in VERBS_BEFORE_DO)
            )
            if starts_item:
                chunks.append(cur)
                cur = []
            cur.append(tk)
        if cur:
            chunks.append(cur)
    return chunks


def parse_chunk(toks):
    """-> dict(qty, unit, phrase, pack) or None"""
    qty, unit, words, pack, change = None, None, [], None, None
    sizes, colors = [], []
    explicit = False
    i = 0
    after_sep_qty = None
    while i < len(toks):
        tk = toks[i]
        nxt = toks[i + 1] if i + 1 < len(toks) else ""
        prev = toks[i - 1] if i else ""
        if tk.startswith("sz_"):
            sizes.append(tk[3:])
            i += 1
            continue
        if tk.startswith("cl_"):
            colors.append(tk[3:].replace("_", " "))
            i += 1
            continue
        n = _num(tk)
        if tk in ("do", "दो") and (prev in VERBS_BEFORE_DO or i == len(toks) - 1):
            i += 1
            continue
        if n is not None and nxt in LENGTH_UNITS:     # "7 ft" describes the product
            nv = int(n) if float(n).is_integer() else n
            words.append(f"{nv}ft")
            i += 2
            continue
        if n is not None:
            if nxt in ("kg", "g", "gm", "ml", "l", "ltr", "gram", "grams", "kilo", "किलो", "ग्राम", "लीटर") and (
                    nxt + " " in " ".join(toks[i + 1:i + 3]) + " "):
                u = UNIT_WORDS.get(nxt, nxt)
                u = {"gm": "g", "ltr": "l", "kilo": "kg"}.get(u, u)
                is_pack = (toks[i + 2] in DESCRIPTOR if i + 2 < len(toks) else False) or bool(words)
                if is_pack and (qty is not None or words):
                    nv = int(n) if float(n).is_integer() else n
                    pack = f"{nv} {u}"
                    words.append(f"{nv}{u}")
                else:
                    qty, unit = n, u
                i += 2
                continue
            if nxt in DESCRIPTOR:       # "20 wala" -> price point descriptor
                nv = int(n) if float(n).is_integer() else n
                words.append(f"{nv}wala")
                i += 2
                continue
            if qty is None:
                qty = n
            else:
                after_sep_qty = n
            i += 1
            continue
        if tk in UNIT_WORDS:
            u = UNIT_WORDS[tk]
            if u == "pc" and tk in DESCRIPTOR:
                i += 1
                continue
            unit = u if unit in (None, "pc") else unit
            i += 1
            continue
        if tk in CHANGE and tk not in ("aur",):
            change = CHANGE[tk]
            i += 1
            continue
        if tk not in STOP:
            words.append(tk)
        i += 1
    explicit = qty is not None
    if after_sep_qty is not None and qty is not None:
        # "Cheeni 1kg - 20": first number was the pack, second the quantity
        qty = after_sep_qty
    if qty is None and words:
        qty = 1
    variant = " · ".join(sizes + colors) or None
    if not words and not (variant and qty is not None):
        return None
    if isinstance(qty, float) and qty.is_integer():
        qty = int(qty)
    return {"qty": qty, "unit": unit or "pc", "phrase": " ".join(words), "pack": pack,
            "explicit": explicit, "change": change, "variant": variant}


def local_parse(text, catalog, retailer_aliases=None):
    """Full offline parse. Returns the same shape the LLM returns."""
    out = {"intent": "order", "items": [], "repeat_last": False, "question": None, "engine": "rules"}
    norm = normalize(text)
    if any(p in norm for p in REPEAT):
        out["repeat_last"] = True
    pending_pack_for_prev = None
    for toks in split_chunks(text):
        joined = " ".join(toks)
        if is_question(joined) and not any(_num(t) is not None and t not in ("1l",) for t in toks[:2]):
            out["question"] = (out["question"] + " " if out["question"] else "") + joined
            continue
        item = parse_chunk(toks)
        if not item:
            # a bare "ek kilo wala" style chunk refines the previous item's pack
            m = PACK_RE.search(joined.translate(DEV_DIGITS))
            if m and out["items"]:
                prev = out["items"][-1]
                prev["phrase"] += " " + m.group(0)
            continue
        if not item["phrase"]:
            # "aur L size dus piece": same product as the previous line, another size
            if out["items"] and item["explicit"]:
                prev = out["items"][-1]
                out["items"].append({**prev, "qty": item["qty"], "unit": item["unit"], "variant": item["variant"]})
            continue
        matches = catalog.match(item["phrase"], retailer_aliases)
        best = matches[0] if matches else None
        if not item["explicit"]:
            # No quantity given: only keep it when it is a clear product mention
            # that changes a repeated order ("bas Maggi double kar dena").
            if not (out["repeat_last"] and item["change"] and best and best[1] >= 0.75):
                continue
        if not item["explicit"] and not out["repeat_last"]:
            continue
        out["items"].append({
            "phrase": item["phrase"],
            "sku": best[0]["id"] if best and best[1] >= MIN_SCORE else None,
            "qty": item["qty"],
            "unit": item["unit"],
            "confidence": best[1] if best else 0.0,
            "matchedBy": best[2] if best else None,
            "change": item.get("change") if out["repeat_last"] else None,
            "suggestions": [m[0]["id"] for m in matches[:3]],
            "variant": item.get("variant"),
        })
    # re-resolve items whose phrase gained a pack size
    for it in out["items"]:
        if it.get("matchedBy") != "retailer-alias":
            ms = catalog.match(it["phrase"], retailer_aliases)
            if ms and ms[0][1] >= MIN_SCORE:
                it["sku"], it["confidence"], it["matchedBy"] = ms[0][0]["id"], ms[0][1], ms[0][2]
                it["suggestions"] = [m[0]["id"] for m in ms[:3]]
    if not out["items"] and out["question"]:
        out["intent"] = "query"
    elif not out["items"] and not out["repeat_last"]:
        out["intent"] = "other"
    return out
