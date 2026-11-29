"""Cloud Studio: a shopkeeper's phone photo becomes a marketplace listing.

1. Amazon Bedrock (Nova, vision) writes the listing: title, category, colour,
   material, occasion, an English and a Hindi description, and a price if the
   shopkeeper did not say one.
2. Amazon Nova Canvas removes the background (BACKGROUND_REMOVAL); the web app
   shows the cut-out on a clean studio backdrop. If Nova Canvas is not
   available in the account, the original photo is used.
The listing is saved as a draft; the shopkeeper sets stock and publishes it.
"""
import base64
import json
import re

from . import config, llm, matcher, shop as shoplib, store
from .awsclients import client, s3
from .web import log

CATEGORIES = ["Ethnic wear", "Western & daily wear", "Jewellery", "Footwear", "Home decor", "Kids"]

SYSTEM = (
    "You write product listings for small fashion and lifestyle shops in Indian Tier 2 cities. "
    "Look at the photo and the shopkeeper's note. Reply with ONLY a JSON object: "
    '{"title": "short product name, max 6 words, no brand names unless visible", '
    f'"category": one of {json.dumps(CATEGORIES)}, '
    '"colors": ["main colours"], "material": "fabric or material if visible, else null", '
    '"occasion": "e.g. daily wear, festive, wedding, office", '
    '"description_en": "2 short sentences for shoppers, factual, no superlatives", '
    '"description_hi": "the same in simple Hindi (Devanagari)", '
    '"price": number or null (use the price in the note if given, else a fair Indore retail price), '
    '"sizes": ["sizes if relevant, e.g. S, M, L, XL or 5, 6, 7"], '
    '"catalog_match": "closest product name from CATALOG, or null"}. '
    "Never invent claims such as pure silk or handmade unless the note says so."
)


def describe(image_bytes, fmt, caption, catalog_list, shop):
    names = [s["name"] for s in catalog_list if s.get("category") in (shop.get("categories") or CATEGORIES)]
    content = [
        {"image": {"format": fmt, "source": {"bytes": image_bytes}}},
        {"text": f"Shop: {shop.get('name')} ({', '.join(shop.get('categories') or [])})\n"
                 f"Shopkeeper's note: {caption or '(none)'}\nCATALOG: {json.dumps(names, ensure_ascii=False)}"},
    ]
    data, model = llm.ask_json(SYSTEM, content, max_tokens=700, needs_image=True)
    return data, {"model": model}


def fallback_describe(caption, catalog_list, shop):
    """Without Bedrock: use the note and the closest catalogue product."""
    cat = matcher.Catalog([s for s in catalog_list if s.get("category") in (shop.get("categories") or CATEGORIES)])
    m = cat.match(caption or "")
    sku = m[0][0] if m and m[0][1] >= 0.6 else None
    return {"title": sku["name"] if sku else "New arrival", "category": (sku or {}).get("category") or (shop.get("categories") or ["Ethnic wear"])[0],
            "colors": (sku or {}).get("colors", [])[:1], "material": None, "occasion": None,
            "description_en": "", "description_hi": "", "price": None, "sizes": (sku or {}).get("sizes", []),
            "catalog_match": sku["name"] if sku else None}


def remove_background(image_bytes):
    """Nova Canvas BACKGROUND_REMOVAL -> transparent PNG bytes, or None."""
    try:
        body = {"taskType": "BACKGROUND_REMOVAL",
                "backgroundRemovalParams": {"image": base64.b64encode(image_bytes).decode()}}
        resp = client("bedrock-runtime", region=config.STUDIO_REGION).invoke_model(
            modelId=config.STUDIO_MODEL_ID, body=json.dumps(body), contentType="application/json", accept="application/json")
        out = json.loads(resp["body"].read())
        if out.get("error"):
            raise RuntimeError(out["error"])
        return base64.b64decode(out["images"][0])
    except Exception as e:
        log("studio_bg_removal_unavailable", error=repr(e)[:300])
        return None


def price_in(text):
    m = re.search(r"(?:₹|rs\.?|rupaye|rupees|rupay)?\s*(\d{2,5})\s*(?:rupaye|rupees|rupay|rs|₹|/-)?", text or "", re.I)
    return int(m.group(1)) if m else None


def create_listing(tenant, shop, image_bytes, fmt, caption, catalog_list, source="whatsapp"):
    try:
        data, meta = describe(image_bytes, fmt, caption, catalog_list, shop)
        engine = "bedrock"
    except llm.LLMUnavailable as e:
        log("studio_describe_fallback", error=str(e)[:200])
        data, meta, engine = fallback_describe(caption, catalog_list, shop), {}, "rules"
    data = data if isinstance(data, dict) else {}
    by_name = {s["name"].lower(): s for s in catalog_list}
    sku = by_name.get(str(data.get("catalog_match") or "").lower())
    price = price_in(caption) or data.get("price") or (sku or {}).get("mrp") or 499
    lid = f"{shop['id']}-{store.new_id()[-6:]}"
    ext = "png" if fmt == "png" else "jpg"
    orig_key = f"listings/{tenant}/{lid}-orig.{ext}"
    s3().put_object(Bucket=config.MEDIA_BUCKET, Key=orig_key, Body=image_bytes, ContentType=f"image/{'png' if ext == 'png' else 'jpeg'}")
    cut = remove_background(image_bytes)
    studio_key = None
    if cut:
        studio_key = f"listings/{tenant}/{lid}-studio.png"
        s3().put_object(Bucket=config.MEDIA_BUCKET, Key=studio_key, Body=cut, ContentType="image/png")
    category = data.get("category") if data.get("category") in CATEGORIES else (sku or {}).get("category", CATEGORIES[0])
    listing = {
        "id": lid, "shopId": shop["id"], "skuId": (sku or {}).get("id"),
        "title": str(data.get("title") or (sku or {}).get("name") or "New arrival")[:60], "category": category,
        "price": int(price), "mrp": int(price), "stock": 0, "sizes": data.get("sizes") or (sku or {}).get("sizes") or [],
        "colors": data.get("colors") or [], "unit": (sku or {}).get("unit", "pc"), "art": (sku or {}).get("art"),
        "status": "draft", "listedAt": store.now_iso(), "studio": True, "discountPct": 0,
        "description": data.get("description_en") or "", "descriptionHi": data.get("description_hi") or "",
        "material": data.get("material"), "occasion": data.get("occasion"),
        "photo": {"orig": orig_key, "studio": studio_key}, "series": {},
        "studioMeta": {"engine": engine, "model": meta.get("model"), "backgroundRemoved": bool(cut), "source": source,
                       "note": caption},
    }
    store.put_listing(tenant, listing)
    return listing
