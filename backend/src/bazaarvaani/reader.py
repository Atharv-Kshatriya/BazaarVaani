"""Reads an order message (text, voice transcript or handwritten photo) into
structured items. Bedrock does the reading; the rule-based matcher validates
every SKU id and takes over completely if Bedrock is unavailable.
"""
import time

from . import llm, matcher, ocr
from .web import log

SYSTEM = """You are the order reader for an Indian fashion & lifestyle wholesaler's WhatsApp line.
Shop owners (kurtis, sarees, imitation jewellery, footwear, home decor) send restock orders as
Hindi, Hinglish, English or regional-language voice-note transcripts, typed chats, or photos of
handwritten lists (parchi). Convert the message into order lines matched to the CATALOGUE.

Rules
- Use only SKU ids from the CATALOGUE. If nothing fits, use null and say why in "note".
- RETAILER ALIASES are this shop's own words for products. They override everything.
- "phrase" = the exact words from the message for that item, copied verbatim in the original script.
- "qty" = the number said or written. Hindi numbers: ek 1, do 2, teen 3, char 4, paanch 5,
  chhe 6, saat 7, aath 8, nau 9, das 10, barah 12, bees 20, pachaas 50, sau 100, aadha 0.5,
  dedh 1.5, dhai 2.5. "do" after a verb ("bhej do") means "give", not 2.
- "unit": dibba/bundle/box/case = "case"; set = "set"; darjan/dozen = "dozen";
  piece/pc/nag/jodi/joda/pair = "pc". No unit = "pc".
- Sizes and colours are NOT quantities: "saat number" / "size 7" = size 7, "M size" = size M,
  "neeli" = Blue. Put them in "variant" (e.g. "M", "7", "M · Blue"). The same product in two
  sizes is two items ("M size dus aur L size dus" = 10 x M and 10 x L).
- Lengths and price points describe the product: "parda 7 ft", "jhumka 199 wala".
- In a numbered handwritten list ignore the serial numbers ("1)", "2.").
- "Pichhli baar jaisa / same as last time" => repeat_last true; list only the changes, with
  change = "double" | "add" | "remove" | "set".
- Questions (rate, scheme, outstanding/baaki, delivery time) go in "question". If the message has
  no items at all, intent = "query" (or "other" for greetings/unrelated).
- confidence 0..1 = how sure you are of the SKU match. Be honest; below 0.8 a human will check.
- For photos, also return everything you read in "transcript".

Reply with ONLY this JSON, no prose:
{"intent":"order|query|other","language":"hi|en|mr|gu|pa|bn|ta|te|kn|ml",
 "items":[{"phrase":"...","sku":"SKU-ID or null","qty":0,"unit":"pc|case|dozen|kg|g|l|ml",
           "confidence":0.0,"change":null,"variant":null,"note":""}],
 "repeat_last":false,"question":null,"delivery_note":null,"payment_note":null,"transcript":null}"""


def catalog_block(catalog):
    rows = []
    for s in catalog.skus:
        al = ", ".join((s.get("aliases") or [])[:6])
        sizes = "/".join(s.get("sizes") or []) or "-"
        rows.append(f'{s["id"]} | {s["name"]} | case={s.get("caseSize", 1)} | sizes={sizes} | {al}')
    return "\n".join(rows)


def build_prompt(catalog, retailer, last_lines, kind, lang):
    aliases = retailer.get("aliases") or {}
    alias_txt = "\n".join(f'"{k}" => {v}' for k, v in aliases.items()) or "(none yet)"
    last = ", ".join(f'{l.get("qty")} x {l.get("skuId")}' for l in (last_lines or [])[:25]) or "(no previous order)"
    return (f"CATALOGUE (id | name | case size | sizes | common names)\n{catalog_block(catalog)}\n\n"
            f"RETAILER: {retailer.get('name')} ({retailer.get('area', '')})\n"
            f"RETAILER ALIASES\n{alias_txt}\n\nLAST ORDER: {last}\n\n"
            f"MESSAGE TYPE: {kind}; language hint: {lang or 'hi'}\n")


def _validate(parsed, catalog, retailer):
    """Repair SKU ids with the deterministic matcher and apply retailer aliases."""
    items = []
    for it in parsed.get("items") or []:
        if not isinstance(it, dict):
            continue
        phrase = str(it.get("phrase") or "").strip()
        sku_id = it.get("sku") if it.get("sku") in catalog.by_id else None
        conf = float(it.get("confidence") or (0.85 if sku_id else 0))
        how = "ai"
        local = catalog.match(phrase, retailer.get("aliases")) if phrase else []
        if local and local[0][2] == "retailer-alias":
            sku_id, conf, how = local[0][0]["id"], 0.99, "retailer-alias"
        elif not sku_id and local and local[0][1] >= 0.75:
            sku_id, conf, how = local[0][0]["id"], round(local[0][1] * 0.92, 3), "catalog"
        elif sku_id and local and local[0][0]["id"] == sku_id:
            conf = max(conf, local[0][1])
        try:
            qty = float(it.get("qty") or 0) or 1.0
        except (TypeError, ValueError):
            qty = 1.0
        unit = str(it.get("unit") or "pc").lower()
        if unit not in ("pc", "case", "set", "dozen", "kg", "g", "l", "ml"):
            unit = "pc"
        variant = it.get("variant")
        if not variant and phrase:   # the model left the size inside the phrase
            marks = matcher.mark_variants(matcher.tokens(phrase))
            vs = [m[3:].replace("_", " ") for m in marks if m.startswith(("sz_", "cl_"))]
            variant = " · ".join(vs) or None
        items.append({"phrase": phrase, "sku": sku_id, "qty": int(qty) if qty.is_integer() else qty, "unit": unit,
                      "confidence": round(min(conf, 0.99), 3), "matchedBy": how, "change": it.get("change"),
                      "variant": str(variant)[:30] if variant else None,
                      "note": it.get("note") or "", "suggestions": [m[0]["id"] for m in local[:3]]})
    parsed["items"] = items
    return parsed


def read_order(*, catalog, retailer, last_lines=None, text=None, image_bytes=None, image_format="jpeg",
               kind="text", lang="hi"):
    """Returns (parsed, meta). meta = {engine, model, ms, ocr}."""
    t0 = time.time()
    meta = {"engine": "bedrock", "model": None, "ocr": None}
    prompt = build_prompt(catalog, retailer, last_lines, kind, lang)
    try:
        if image_bytes:
            ocr_text = ocr.detect_text(image_bytes, use_bedrock=False)  # vision reads the photo itself
            meta["ocr"] = ocr_text
            content = [
                {"image": {"format": image_format, "source": {"bytes": image_bytes}}},
                {"text": prompt + "The message is the attached photo of a handwritten/printed order list."
                 + (f"\nOCR of the photo (English-only OCR, may miss Hindi):\n<<<\n{ocr_text}\n>>>" if ocr_text else "")},
            ]
            parsed, model = llm.ask_json(SYSTEM, content, needs_image=True)
        else:
            content = [{"text": prompt + f"MESSAGE:\n<<<\n{text}\n>>>"}]
            parsed, model = llm.ask_json(SYSTEM, content)
        meta["model"] = model
        parsed = _validate(parsed, catalog, retailer)
        if not parsed.get("items") and not parsed.get("question") and not parsed.get("repeat_last") and text:
            # model returned nothing useful: try rules before giving up
            rules = matcher.local_parse(text, catalog, retailer.get("aliases"))
            if rules["items"]:
                parsed, meta["engine"] = rules, "rules"
    except (llm.LLMUnavailable, ValueError, KeyError, TypeError) as e:
        log("reader_fallback", error=repr(e)[:300])
        source = text or meta.get("ocr") or ""
        parsed = matcher.local_parse(source, catalog, retailer.get("aliases"))
        meta["engine"] = "rules"
        meta["fallbackReason"] = str(e)[:200]
    meta["ms"] = int((time.time() - t0) * 1000)
    return parsed, meta
