"""Dashboard REST API (API Gateway HTTP API -> this Lambda).

Auth: every /api/* call except health, demo login, signup and public bills
must send header  x-bazaarvaani-key: <tenant key>.  The demo tenant's key is
'demo'.  Keys are stored only as SHA-256 hashes.
"""
import csv
import io
import re

import base64
from datetime import datetime

from .. import assistant, billing, config, insights, market, matcher, pipeline, replies, retail, seed, store, studio, voice
from .. import shop as shoplib
from ..web import HttpError, Router, header, json_body, query

router = Router()


def auth(event):
    key = header(event, "x-bazaarvaani-key") or ""
    if key == config.DEMO_KEY:
        if not store.get_profile(config.DEMO_TENANT):
            seed.seed_demo()
        return config.DEMO_TENANT
    tenant = store.tenant_for_key(key)
    if not tenant:
        raise HttpError(401, "unauthorised", "Sign in again: this access key is not valid.")
    return tenant


def _retailer(tenant, rid):
    r = store.get_retailer(tenant, rid)
    if not r:
        raise HttpError(400, "unknown_retailer", "That shop is not in your list.")
    return r


def _order(tenant, oid):
    o = store.get_order(tenant, oid)
    if not o:
        raise HttpError(400, "unknown_order", "That order no longer exists.")
    return o


def _origin(event):
    o = header(event, "origin") or ""
    return o if o.startswith("https://") or o.startswith("http://localhost") else None


def _with_media(order):
    k = (order.get("input") or {}).get("mediaKey")
    if k:
        order["input"]["mediaUrl"] = voice.presign(k)
    return order


# ---------------------------------------------------------------- session

@router.route("GET", "/api/health")
def health(event):
    return {"ok": True, "service": "bazaarvaani", "whatsapp": config.whatsapp_enabled(), "model": config.MODEL_ID,
            "region": config.REGION}


@router.route("POST", "/api/session")
def session(event):
    body = json_body(event)
    key = (body.get("key") or "").strip()
    if key == config.DEMO_KEY:
        seed.seed_demo()
        return {"key": key, "tenant": config.DEMO_TENANT, "profile": store.get_profile(config.DEMO_TENANT)}
    tenant = store.tenant_for_key(key)
    if not tenant:
        raise HttpError(401, "unauthorised", "That access key is not valid.")
    return {"key": key, "tenant": tenant, "profile": store.get_profile(tenant)}


@router.route("POST", "/api/signup")
def signup(event):
    b = json_body(event)
    name = (b.get("name") or "").strip()
    if len(name) < 3:
        raise HttpError(400, "name_required", "Enter your business name (at least 3 letters).")
    tenant, key = seed.create_tenant(name, b.get("owner", ""), b.get("stateCode", "27"), b.get("gstin", ""), b.get("phone", ""))
    return {"key": key, "tenant": tenant, "profile": store.get_profile(tenant)}


@router.route("GET", "/api/bootstrap")
def bootstrap(event):
    t = auth(event)
    profile = store.get_profile(t)
    return {
        "tenant": t, "profile": profile, "catalog": store.list_skus(t), "retailers": store.list_retailers(t),
        "samples": seed.SEED["samples"] if t == config.DEMO_TENANT else [],
        "whatsapp": {"enabled": config.whatsapp_enabled(), "webhookPath": "/webhook/whatsapp",
                     "verifyToken": config.WA_VERIFY_TOKEN if t == config.DEMO_TENANT else None},
        "languages": {k: v[0] for k, v in config.LANGS.items()},
        "network": store.get_network(t), "customers": store.list_customers(t),
    }


# ---------------------------------------------------------------- orders

@router.route("GET", "/api/orders")
def list_orders(event):
    t = auth(event)
    q = query(event)
    orders = store.list_orders(t, limit=int(q.get("limit") or 120))
    if q.get("shop"):
        orders = [o for o in orders if o.get("retailerId") == q["shop"]]
    else:   # the wholesaler's inbox: shop-side actions (sales, listings, packed) live in the shop app
        orders = [o for o in orders if o.get("kind") not in pipeline.SHOP_KINDS]
    if q.get("status"):
        wanted = set(q["status"].split(","))
        orders = [o for o in orders if o.get("status") in wanted]
    for o in orders:
        if o.get("status") == "transcribing":
            try:
                pipeline.poll_transcription(t, o)
            except Exception:
                pass
        o.pop("parsedItems", None)
    return {"orders": orders}


@router.route("GET", "/api/orders/{oid}")
def get_order(event, oid):
    t = auth(event)
    o = _order(t, oid)
    if o.get("status") == "transcribing":
        o = pipeline.poll_transcription(t, o) or o
    if o.get("status") == "billed":
        o["billLink"] = pipeline.bill_link(t, oid, _origin(event))
    return {"order": _with_media(o)}


@router.route("POST", "/api/orders/{oid}/update")
def update_order(event, oid):
    t = auth(event)
    b = json_body(event)
    o = _order(t, oid)
    if o.get("status") == "billed":
        raise HttpError(409, "already_billed", "This order is already billed. Create a credit note instead.")
    profile, skus, catalog = pipeline.context(t)
    r = _retailer(t, o["retailerId"])
    lines = []
    for l in b.get("lines") or []:
        if not catalog.get(l.get("skuId")):
            continue
        lines.append({"skuId": l["skuId"], "qty": float(l.get("qty") or 0), "phrase": l.get("phrase", ""),
                      "confidence": float(l.get("confidence") or 0.99), "edited": bool(l.get("edited")),
                      "matchedBy": l.get("matchedBy") or "manual", "spokenQty": l.get("spokenQty"),
                      "spokenUnit": l.get("spokenUnit"), "variant": (l.get("variant") or None)})
    o["lines"] = lines
    o["unmatched"] = b.get("unmatched", o.get("unmatched") or [])
    learned = []
    for a in b.get("learn") or []:
        phrase, sid = (a.get("phrase") or "").strip(), a.get("skuId")
        if phrase and catalog.get(sid) and len(phrase) <= 60:
            store.learn_alias(t, r["id"], phrase, sid)
            learned.append({"phrase": phrase, "skuId": sid})
    o = billing.recompute(o, catalog, store.get_retailer(t, r["id"]), profile)
    o["learned"] = (o.get("learned") or []) + learned
    store.put_order(t, o)
    return {"order": _with_media(o), "learned": learned}


@router.route("POST", "/api/orders/{oid}/confirm")
def confirm_order(event, oid):
    t = auth(event)
    try:
        o = pipeline.confirm(t, oid)
    except ValueError as e:
        raise HttpError(400, "empty_order", str(e))
    return {"order": _with_media(o), "link": pipeline.bill_link(t, oid, _origin(event))}


@router.route("POST", "/api/orders/{oid}/cancel")
def cancel_order(event, oid):
    t = auth(event)
    o = _order(t, oid)
    if o.get("status") == "billed":
        raise HttpError(409, "already_billed", "Billed orders cannot be cancelled here.")
    o["status"] = "cancelled"
    store.put_order(t, o)
    return {"order": o}


@router.route("POST", "/api/orders/{oid}/clarify")
def clarify_order(event, oid):
    t = auth(event)
    b = json_body(event)
    o = _order(t, oid)
    r = _retailer(t, o["retailerId"])
    msg = (b.get("message") or "").strip() or replies.clarify(r.get("lang", "hi"), r,
                                                             [u["phrase"] for u in o.get("unmatched") or []] or ["kuch items"])
    pipeline._say(t, r, msg, order_id=oid)
    return {"sent": msg}


@router.route("POST", "/api/orders/{oid}/dispatch")
def dispatch_order(event, oid):
    t = auth(event)
    o = _order(t, oid)
    o["dispatched"] = True
    store.put_order(t, o)
    return {"order": o}


@router.route("POST", "/api/loading/dispatch-all")
def dispatch_all(event):
    t = auth(event)
    n = 0
    for o in store.list_orders(t, limit=300):
        if o.get("status") == "billed" and not o.get("dispatched"):
            o["dispatched"] = True
            store.put_order(t, o)
            n += 1
    return {"dispatched": n}


# ---------------------------------------------------------------- inbound (simulator)

@router.route("POST", "/api/inbound")
def inbound(event):
    """Retailer phone simulator: same pipeline as a real WhatsApp message."""
    t = auth(event)
    b = json_body(event)
    r = _retailer(t, b.get("retailerId"))
    kind = b.get("kind") or "text"
    want = None
    if kind == "product":   # a product photo for Cloud Studio
        kind, want = "image", "listing"
    if kind not in ("text", "voice", "image"):
        raise HttpError(400, "bad_kind", "kind must be text, voice, image or product.")
    text = (b.get("text") or "").strip() or None
    if kind == "text" and not text:
        raise HttpError(400, "empty", "Type a message first.")
    oid = store.new_id()
    media_key = media_format = None
    sample = next((s for s in seed.SEED["samples"] if s["id"] == b.get("sampleId")), None)
    if b.get("mediaBase64"):
        try:
            media_key, media_format = pipeline.store_upload(t, oid, b["mediaBase64"], b.get("mediaType") or "")
        except ValueError as e:
            raise HttpError(413, "too_large", str(e))
    elif kind == "voice" and sample:
        media_key, media_format = pipeline.ensure_sample_audio(t, sample["id"]), "mp3"
    elif kind == "image" and sample:
        kind, text = "text", sample["text"]   # sample list sent as text when no photo is attached
    elif kind in ("voice", "image"):
        raise HttpError(400, "no_media", "Record a voice note or attach a photo first.")
    order = pipeline.create_inbound(t, r, kind, channel=f"simulator-{b.get('kind') or kind}", text=text,
                                    sample_id=b.get("sampleId"), order_id=oid, media_key=media_key,
                                    media_format=media_format, intent=want)
    pipeline.dispatch(t, order["id"])
    return {"order": store.get_order(t, order["id"])}


@router.route("POST", "/api/voice-search")
def voice_search(event):
    """Storefront voice search: a short recording -> text, heard by the Bedrock speech model."""
    auth(event)
    b = json_body(event)
    try:
        audio = base64.b64decode(b.get("audioBase64") or "", validate=False)
    except Exception:
        raise HttpError(400, "bad_audio", "That recording could not be read.")
    if not audio:
        raise HttpError(400, "no_audio", "Say something after the beep.")
    if len(audio) > 3_000_000:
        raise HttpError(413, "too_large", "Keep voice searches under 30 seconds.")
    text, model = voice.bedrock_transcribe(audio, voice.media_format(b.get("mime") or "wav"), b.get("lang") or "hi")
    if text is None:
        raise HttpError(503, "speech_unavailable", "Voice search isn't available right now. Type your search instead.")
    return {"text": text, "model": model}


@router.route("GET", "/api/threads/{rid}")
def get_thread(event, rid):
    t = auth(event)
    msgs = store.thread(t, rid)
    for m in msgs:
        if m.get("mediaKey"):
            m["mediaUrl"] = voice.presign(m["mediaKey"])
    return {"messages": msgs}


# ---------------------------------------------------------------- retailers & khata

@router.route("GET", "/api/retailers")
def retailers(event):
    t = auth(event)
    return {"retailers": store.list_retailers(t)}


@router.route("POST", "/api/retailers")
def upsert_retailer(event):
    t = auth(event)
    b = json_body(event)
    name = (b.get("name") or "").strip()
    if not name:
        raise HttpError(400, "name_required", "Enter the shop name.")
    phone = re.sub(r"[^\d+]", "", b.get("phone") or "")
    if phone and not phone.startswith("+"):
        phone = "+91" + phone[-10:]
    rid = b.get("id") or store.new_id("r")
    existing = store.get_retailer(t, rid) or {}
    r = {**existing, "id": rid, "name": name, "owner": b.get("owner", existing.get("owner", "")),
         "area": b.get("area", existing.get("area", "")), "phone": phone or existing.get("phone", ""),
         "lang": b.get("lang", existing.get("lang", "hi")), "creditLimit": float(b.get("creditLimit") or existing.get("creditLimit") or 0),
         "outstanding": float(existing.get("outstanding") or b.get("outstanding") or 0),
         "cadenceDays": float(b.get("cadenceDays") or existing.get("cadenceDays") or 7),
         "aliases": existing.get("aliases") or {}, "stateCode": b.get("stateCode", existing.get("stateCode", "")),
         "gstin": b.get("gstin", existing.get("gstin", ""))}
    store.put_retailer(t, r)
    return {"retailer": r}


@router.route("POST", "/api/retailers/{rid}/payment")
def payment(event, rid):
    t = auth(event)
    b = json_body(event)
    amt = float(b.get("amount") or 0)
    if amt <= 0:
        raise HttpError(400, "bad_amount", "Enter an amount above ₹0.")
    _retailer(t, rid)
    p = store.add_payment(t, rid, amt, b.get("mode") or "cash", b.get("note", ""))
    return {"payment": p, "retailer": store.get_retailer(t, rid)}


@router.route("POST", "/api/retailers/{rid}/aliases/delete")
def delete_alias(event, rid):
    t = auth(event)
    b = json_body(event)
    r = _retailer(t, rid)
    (r.get("aliases") or {}).pop((b.get("phrase") or "").lower(), None)
    store.put_retailer(t, r)
    return {"retailer": r}


@router.route("POST", "/api/retailers/{rid}/message")
def message_retailer(event, rid):
    """purpose: reminder | nudge | custom. Drafts with Bedrock, sends only when send=true."""
    t = auth(event)
    b = json_body(event)
    r = _retailer(t, rid)
    profile = store.get_profile(t)
    purpose = b.get("purpose", "custom")
    text = (b.get("text") or "").strip()
    if not text:
        text = draft_message(purpose, r, profile, store.list_skus(t))
    if b.get("send"):
        pipeline._say(t, r, text)
    return {"text": text, "sent": bool(b.get("send"))}


def draft_message(purpose, r, profile, skus):
    from .. import llm
    lang = r.get("lang", "hi")
    schemes = [f'{s["name"]} ({s["scheme"]["label"]})' for s in skus if s.get("scheme")][:3]
    scheme_line = ("Is hafte scheme: " if lang == "hi" else "This week's schemes: ") + ", ".join(schemes) if schemes else ""
    fallback = (replies.reminder_fallback(lang, r, r.get("outstanding", 0), profile.get("name"))
                if purpose == "reminder" else replies.nudge_fallback(lang, r, scheme_line))
    goal = {"reminder": f"politely remind them that ₹{billing.inr(r.get('outstanding', 0))} is outstanding; keep the relationship warm, no threats",
            "nudge": f"they usually order every {r.get('cadenceDays')} days but have gone quiet; invite this week's order, mention: {scheme_line}"}.get(purpose, "a friendly check-in")
    try:
        resp, _ = llm.converse(
            f"Write one WhatsApp message from {profile.get('name')} (a fashion & lifestyle wholesaler) to a shop owner. "
            f"Language: {assistant.LANG_NAMES.get(lang, 'Hinglish')}. Max 3 short lines, warm, respectful, address as '<first name> ji'.",
            [{"role": "user", "content": [{"text": f"Shop: {r['name']}, owner: {r.get('owner')}. Goal: {goal}."}]}],
            max_tokens=250, temperature=0.5)
        out = llm.text_of(resp).strip().strip('"')
        return out or fallback
    except Exception:
        return fallback


# ---------------------------------------------------------------- catalogue

@router.route("GET", "/api/catalog")
def catalog(event):
    t = auth(event)
    return {"catalog": store.list_skus(t)}


@router.route("POST", "/api/catalog")
def upsert_sku(event):
    t = auth(event)
    b = json_body(event)
    name = (b.get("name") or "").strip()
    if not name:
        raise HttpError(400, "name_required", "Enter the product name.")
    sid = b.get("id") or re.sub(r"[^A-Z0-9]+", "-", name.upper())[:24].strip("-")
    aliases = b.get("aliases") or []
    if isinstance(aliases, str):
        aliases = [a.strip() for a in aliases.split(",") if a.strip()]
    sku = {"id": sid, "name": name, "brand": b.get("brand", ""), "category": b.get("category", "Other"),
           "mrp": float(b.get("mrp") or 0), "rate": float(b.get("rate") or 0), "gst": float(b.get("gst") or 0),
           "hsn": str(b.get("hsn") or ""), "unit": "pc", "caseSize": int(b.get("caseSize") or 1),
           "stock": float(b.get("stock") or 0), "aliases": aliases, "scheme": b.get("scheme"), "active": True}
    store.put_sku(t, sku)
    return {"sku": sku}


@router.route("POST", "/api/catalog/import")
def import_csv(event):
    """CSV columns: name,mrp,rate,gst,hsn,caseSize,stock,aliases (aliases separated by |)."""
    t = auth(event)
    b = json_body(event)
    rows = list(csv.DictReader(io.StringIO(b.get("csv") or "")))
    n = 0
    for row in rows[:2000]:
        row = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
        if not row.get("name"):
            continue
        sid = row.get("id") or re.sub(r"[^A-Z0-9]+", "-", row["name"].upper())[:24].strip("-")
        store.put_sku(t, {"id": sid, "name": row["name"], "brand": row.get("brand", ""), "category": row.get("category", "Other"),
                          "mrp": float(row.get("mrp") or 0), "rate": float(row.get("rate") or 0),
                          "gst": float(row.get("gst") or 0), "hsn": row.get("hsn", ""), "unit": "pc",
                          "caseSize": int(float(row.get("casesize") or 1)), "stock": float(row.get("stock") or 0),
                          "aliases": [a.strip() for a in row.get("aliases", "").split("|") if a.strip()],
                          "scheme": None, "active": True})
        n += 1
    return {"imported": n}


# ---------------------------------------------------------------- insights & assistant

def _view(t):
    orders = [o for o in store.list_orders(t, limit=400) if o.get("kind") not in pipeline.SHOP_KINDS]
    return assistant.DataView(store.get_profile(t), orders, store.list_retailers(t),
                              store.list_skus(t), store.list_payments(t))


@router.route("GET", "/api/insights")
def get_insights(event):
    t = auth(event)
    v = _view(t)
    return {"insights": insights.compute(v.orders, v.retailers, v.catalog, v.payments),
            "loading": insights.loading_sheet(v.orders, v.catalog)}


@router.route("GET", "/api/loading")
def get_loading(event):
    t = auth(event)
    v = _view(t)
    return {"loading": insights.loading_sheet(v.orders, v.catalog)}


@router.route("POST", "/api/assistant")
def owner_assistant(event):
    t = auth(event)
    b = json_body(event)
    msgs = [m for m in (b.get("messages") or []) if isinstance(m, dict)][-12:]
    if not msgs:
        raise HttpError(400, "empty", "Ask Munim-ji something first.")
    reply, tools = assistant.owner_chat(msgs, _view(t))
    return {"reply": reply, "tools": tools}


@router.route("POST", "/api/tts")
def tts(event):
    auth(event)
    b = json_body(event)
    audio = voice.synthesize((b.get("text") or "")[:1500], b.get("lang") or "hi")
    if not audio:
        raise HttpError(400, "no_voice", "No voice is available for that language.")
    import base64
    return {"audio": base64.b64encode(audio).decode(), "mime": "audio/mpeg"}


# ---------------------------------------------------------------- settings

@router.route("POST", "/api/settings")
def settings(event):
    t = auth(event)
    b = json_body(event)
    allowed = {k: b[k] for k in ("name", "owner", "gstin", "stateCode", "state", "address", "phone", "upi",
                                 "autopilot", "invoicePrefix", "creditDays", "language") if k in b}
    if "upi" in allowed and allowed["upi"] and not re.fullmatch(r"[\w.\-]{2,64}@[A-Za-z]{2,32}", allowed["upi"]):
        raise HttpError(400, "bad_upi", "UPI ID should look like name@bank.")
    return {"profile": store.update_profile(t, allowed)}


@router.route("POST", "/api/demo/reset")
def reset_demo(event):
    t = auth(event)
    if t != config.DEMO_TENANT:
        raise HttpError(403, "not_demo", "Only the demo account can be reset.")
    return seed.seed_demo(force=True)


# ---------------------------------------------------------------- public bill

@router.route("GET", "/api/public/bill/{tenant}/{oid}/{token}")
def public_bill(event, tenant, oid, token):
    import hmac as _h
    if not _h.compare_digest(pipeline.link_token(tenant, oid), token):
        raise HttpError(400, "bad_link", "This bill link is not valid.")
    o = store.get_order(tenant, oid)
    if not o or o.get("status") != "billed":
        raise HttpError(400, "not_billed", "This bill is not available.")
    p = store.get_profile(tenant) or {}
    r = store.get_retailer(tenant, o["retailerId"]) or {}
    safe_profile = {k: p.get(k) for k in ("name", "address", "gstin", "phone", "upi", "state", "stateCode", "tagline")}
    safe_retailer = {k: r.get(k) for k in ("name", "owner", "area", "city", "gstin", "stateCode")}
    o.pop("input", None)
    o.pop("ai", None)
    return {"order": o, "distributor": safe_profile, "retailer": safe_retailer}


# ---------------------------------------------------------------- shop app (BazaarVaani)

def _photos(l):
    p = l.get("photo") or {}
    if p.get("orig") or p.get("studio"):
        l["photoUrls"] = {"orig": voice.presign(p.get("orig")), "studio": voice.presign(p.get("studio"))}
    return l


def _shop(t, rid):
    r = store.get_retailer(t, rid)
    if not r:
        raise HttpError(400, "unknown_shop", "That shop is not on BazaarVaani.")
    return r


def _searches(t):
    """Seeded city search counts plus live marketplace searches for the same terms."""
    live = {x.get("term"): int(x.get("count") or 0) for x in store.list_trends(t)}
    return [{**s, "count": s["count"] + live.get(s["term"], 0)} for s in seed.SEED["searches"]]


@router.route("GET", "/api/shops/{rid}/home")
def shop_home(event, rid):
    t = auth(event)
    r = _shop(t, rid)
    listings = [_photos(l) for l in store.list_listings(t, rid)]
    corders = store.list_customer_orders(t)
    wholesale = store.list_orders(t, limit=400)
    data = shoplib.analyze(r, listings, store.list_skus(t), corders, _searches(t),
                           seed.SEED["festivals"], store.get_network(t), wholesale)
    mine = sorted([o for o in corders if o.get("shopId") == rid], key=lambda o: o.get("createdAt") or "", reverse=True)[:30]
    activity = [o for o in wholesale if o.get("retailerId") == rid][:25]
    for l in listings:
        l.pop("series", None)
    bills = store.list_shop_bills(t, rid, limit=60)
    data["bills"] = retail.summary(bills, shoplib.today_ist())
    data["autoRestock"] = r.get("autoRestock") is not False
    return {"home": data, "listings": listings, "orders": mine, "activity": activity,
            "sales": store.list_sales(t, rid, limit=20), "bills": bills[:12]}


@router.route("POST", "/api/shops/{rid}/listings/{lid}")
def shop_update_listing(event, rid, lid):
    t = auth(event)
    b = json_body(event)
    l = store.get_listing(t, rid, lid)
    if not l:
        raise HttpError(400, "unknown_listing", "That product is not in this shop.")
    if "price" in b:
        l["price"] = max(1, int(b["price"]))
    if "stock" in b:
        l["stock"] = max(0, int(b["stock"]))
    if "discountPct" in b:
        l["discountPct"] = max(0, min(70, int(b["discountPct"])))
    if "title" in b and str(b["title"]).strip():
        l["title"] = str(b["title"]).strip()[:60]
    if b.get("status") in ("live", "offline", "draft"):
        if b["status"] == "live" and not (store.get_retailer(t, rid).get("market") or {}).get("live"):
            raise HttpError(400, "not_on_market", "Join the BazaarVaani marketplace first.")
        l["status"] = b["status"]
    store.put_listing(t, l)
    return {"listing": _photos(l)}


@router.route("POST", "/api/shops/{rid}/sale")
def shop_sale(event, rid):
    t = auth(event)
    b = json_body(event)
    l = store.get_listing(t, rid, b.get("listingId"))
    if not l:
        raise HttpError(400, "unknown_listing", "That product is not in this shop.")
    qty = max(1, int(b.get("qty") or 1))
    try:   # a quick sale is a one-line walk-in bill
        bill, restock = retail.make_bill(t, _shop(t, rid), [{"listingId": l["id"], "qty": qty, "price": b.get("price")}],
                                         payment=b.get("payment") or "cash", by="quick")
    except ValueError as e:
        raise HttpError(400, "bad_bill", str(e))
    return {"bill": bill, "restock": restock, "listing": _photos(store.get_listing(t, rid, l["id"]))}


@router.route("GET", "/api/shops/{rid}/bills")
def shop_bills(event, rid):
    t = auth(event)
    r = _shop(t, rid)
    bills = store.list_shop_bills(t, rid, limit=int(query(event).get("limit") or 100))
    pending = [{"listingId": l["id"], "title": l.get("title"), "qty": l.get("restockQty"), "orderId": l.get("restockPending"),
                "at": l.get("restockAt")} for l in store.list_listings(t, rid) if l.get("restockPending")]
    return {"bills": bills, "summary": retail.summary(bills, shoplib.today_ist()),
            "autoRestock": r.get("autoRestock") is not False, "restockPending": pending}


@router.route("POST", "/api/shops/{rid}/bills")
def shop_make_bill(event, rid):
    """Walk-in bill from the shop's billing counter."""
    t = auth(event)
    b = json_body(event)
    r = _shop(t, rid)
    try:
        bill, restock = retail.make_bill(t, r, b.get("lines") or [], payment=b.get("payment") or "cash",
                                         customer=b.get("customer") or {}, by="app")
    except ValueError as e:
        raise HttpError(400, "bad_bill", str(e))
    return {"bill": bill, "restock": restock}


@router.route("POST", "/api/shops/{rid}/bills/{bid}/void")
def shop_void_bill(event, rid, bid):
    t = auth(event)
    r = _shop(t, rid)
    existing = store.get_shop_bill(t, rid, bid)
    if not existing:
        raise HttpError(400, "unknown_bill", "That bill doesn't exist.")
    if existing.get("channel") == "online":
        raise HttpError(400, "online_bill", "Online bills are cancelled with the order.")
    return {"bill": retail.void_bill(t, r, bid)}


@router.route("POST", "/api/shops/{rid}/autorestock")
def shop_autorestock(event, rid):
    t = auth(event)
    r = _shop(t, rid)
    r["autoRestock"] = bool(json_body(event).get("on"))
    store.put_retailer(t, r)
    return {"autoRestock": r["autoRestock"]}


@router.route("POST", "/api/shops/{rid}/studio")
def shop_studio(event, rid):
    t = auth(event)
    b = json_body(event)
    r = _shop(t, rid)
    try:
        img = base64.b64decode(b.get("imageBase64") or "")
    except Exception:
        raise HttpError(400, "bad_image", "Attach a JPEG or PNG photo.")
    if not img or len(img) > 6_000_000:
        raise HttpError(400, "bad_image", "Attach a JPEG or PNG photo under 6 MB.")
    fmt = "png" if "png" in (b.get("mediaType") or "") else "jpeg"
    listing = studio.create_listing(t, r, img, fmt, b.get("caption") or "", store.list_skus(t), source="app")
    return {"listing": _photos(listing)}


@router.route("POST", "/api/shops/{rid}/restock")
def shop_restock(event, rid):
    """Reorder suggestions -> a restock message to the wholesaler (same pipeline)."""
    t = auth(event)
    b = json_body(event)
    r = _shop(t, rid)
    text = (b.get("text") or "").strip()
    if b.get("items"):   # from reorder suggestions: say it the way a shopkeeper would
        by_id = {x["id"]: x for x in store.list_skus(t)}
        parts = []
        for it in b["items"]:
            sku = by_id.get(it.get("skuId"))
            if sku and int(it.get("qty") or 0) > 0:
                name = (sku.get("aliases") or [sku["name"]])[0]
                parts.append(f"{int(it['qty'])} piece {name}")
        text = "Bhaiya, " + ", ".join(parts) + " bhej dena." if parts else ""
    if not text:
        raise HttpError(400, "empty", "Nothing to reorder.")
    order = pipeline.create_inbound(t, r, "text", channel="shop-app", text=text, intent="restock")
    pipeline.dispatch(t, order["id"])
    return {"order": store.get_order(t, order["id"])}


@router.route("POST", "/api/shops/{rid}/orders/{oid}/packed")
def shop_packed(event, rid, oid):
    t = auth(event)
    o = store.get_customer_order(t, oid)
    if not o or o.get("shopId") != rid:
        raise HttpError(400, "unknown_order", "That order is not for this shop.")
    if o.get("status") == "placed":
        o.update(status="packed", packedAt=store.now_iso())
        store.put_customer_order(t, o)
    return {"order": o}


@router.route("POST", "/api/shops/{rid}/assistant")
def shop_assistant(event, rid):
    t = auth(event)
    r = _shop(t, rid)
    listings = store.list_listings(t, rid)
    home = shoplib.analyze(r, listings, store.list_skus(t), store.list_customer_orders(t), _searches(t),
                           seed.SEED["festivals"], store.get_network(t), store.list_orders(t, limit=400))
    return assistant.shop_chat(json_body(event).get("messages") or [], home)


@router.route("POST", "/api/shops/{rid}/credit/apply")
def shop_credit_apply(event, rid):
    t = auth(event)
    r = _shop(t, rid)
    b = json_body(event)
    r["creditApplication"] = {"amount": int(b.get("amount") or 0), "at": store.now_iso(), "status": "sent to partner"}
    store.put_retailer(t, r)
    return {"application": r["creditApplication"]}


@router.route("POST", "/api/shops/{rid}/join")
def shop_join(event, rid):
    t = auth(event)
    r = _shop(t, rid)
    m = r.get("market") or {}
    if not m.get("live"):
        m.update(live=True, since=datetime.now(shoplib.IST).date().isoformat(), qr=f"bv-{rid.lower()}")
        r["market"] = m
        store.put_retailer(t, r)
        for l in store.list_listings(t, rid):
            if l.get("status") == "offline":
                l["status"] = "live"
                store.put_listing(t, l)
    return {"shop": r}


# ---------------------------------------------------------------- marketplace (customers)

@router.route("GET", "/api/market")
def market_browse(event):
    t = auth(event)
    q = query(event)
    net = store.get_network(t)
    listings = [_photos(l) for l in store.list_listings(t)]
    if q.get("q"):
        store.bump_trend(t, q["q"])
    res = market.browse(listings, store.list_retailers(t), net, store.list_skus(t), q=q.get("q"),
                        category=q.get("category"), shop_id=q.get("shop"))
    res["trending"] = sorted(_searches(t), key=lambda s: -(s["count"] - s["prev"]) / max(1, s["prev"]))[:6]
    res["slots"] = market.slots(net)
    res["network"] = {k: net.get(k) for k in ("name", "city", "platformFee", "safetyBuffer")}
    return res


@router.route("POST", "/api/market/orders")
def market_order(event):
    t = auth(event)
    order, errors = market.place_order(t, json_body(event))
    if errors:
        raise HttpError(400, "cart_problem", "; ".join(errors))
    shop = store.get_retailer(t, order["shopId"])
    # the shop's bill for an online order is made automatically (stock already went down with the order)
    customer = store.get_customer(t, order["customerId"]) or {}
    bill, _ = retail.make_bill(t, shop, [{"listingId": ln["listingId"], "qty": ln["qty"], "price": ln["price"], "variant": ln.get("variant")}
                                         for ln in order["lines"]],
                               channel="online", payment="cod" if order.get("payment") == "cod" else "upi",
                               customer={"name": customer.get("name"), "phone": customer.get("phone"), "area": customer.get("area")},
                               order_id=order["id"], by="auto", record=False)
    order.update(billId=bill["id"], billNumber=bill["number"])
    store.put_customer_order(t, order)
    slot = next((s for s in market.slots(store.get_network(t)) if s["date"] == order["slot"]["date"]
                 and s["index"] == order["slot"]["index"]), None)
    lines = ", ".join(f'{l["qty"]} × {l["title"]}{" (" + l["variant"] + ")" if l.get("variant") else ""}' for l in order["lines"])
    pipeline._say(t, shop, f"🛍️ Naya BazaarVaani order {order['id'][-5:]}: {lines}. "
                           f"Slot {slot['day'] + ' ' + slot['label'] if slot else ''}. Pack karke 'pack ho gaya' bolein.",
                  order_id=None)
    return {"order": order}


@router.route("GET", "/api/market/orders")
def market_orders(event):
    t = auth(event)
    q = query(event)
    orders = store.list_customer_orders(t)
    if q.get("customer"):
        orders = [o for o in orders if o.get("customerId") == q["customer"]]
    orders.sort(key=lambda o: o.get("createdAt") or "", reverse=True)
    return {"orders": orders[:40]}


@router.route("POST", "/api/market/orders/{oid}/advance")
def market_advance(event, oid):
    """Demo control: move an order to its next delivery step."""
    t = auth(event)
    o = store.get_customer_order(t, oid)
    if not o:
        raise HttpError(400, "unknown_order", "That order no longer exists.")
    o["status"] = market.next_status(o["status"])
    o[f"{o['status']}At"] = store.now_iso()
    store.put_customer_order(t, o)
    if o["status"] == "delivered":
        retail.mark_paid(t, o["shopId"], o["id"])
    return {"order": o}


@router.route("GET", "/api/market/batches")
def market_batches(event):
    t = auth(event)
    q = query(event)
    date = q.get("date") or datetime.now(shoplib.IST).date().isoformat()
    return {"date": date, "slots": market.batches(store.list_customer_orders(t), store.get_network(t), date)}


def handler(event, context):
    return router.dispatch(event, context)
