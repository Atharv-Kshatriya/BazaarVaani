"""Order pipeline.

  inbound (WhatsApp webhook or dashboard simulator)
    -> create order 'received' and invoke the worker asynchronously
  worker
    -> voice: store in S3, Bedrock speech model (Voxtral) -> transcript
       (fallback: Amazon Transcribe -> EventBridge -> transcribe_done handler -> continue())
    -> photo: Bedrock vision (+ Textract where the plan has it)       text: Bedrock
    -> price, schemes, GST, stock, credit     ('review' or 'ready')
    -> questions answered by the retailer assistant
  confirm (dashboard click or autopilot)
    -> invoice number, stock & khata updated, bill + Hindi voice note sent back
    -> the shop's own stock goes up automatically (BazaarVaani listings)

BazaarVaani: before reading an order, the worker checks what the shopkeeper
wants. A sale ("2 kurti bik gayi"), a product photo for the marketplace, or
"order pack ho gaya" are handled on the shop side instead of the wholesaler's.
"""
import base64
import hashlib
import hmac
import json
import time

from . import assistant, billing, config, intent, market, matcher, ocr, reader, replies, store, voice, whatsapp
from . import shop as shoplib
from . import retail
from . import studio
from .awsclients import client, s3
from .web import log


def link_token(tenant, order_id):
    return hmac.new(config.LINK_SECRET.encode(), f"{tenant}:{order_id}".encode(), hashlib.sha256).hexdigest()[:20]


def bill_link(tenant, order_id, base=None):
    base = (base or config.app_url() or "").rstrip("/")
    return f"{base}/#/bill/{tenant}/{order_id}/{link_token(tenant, order_id)}"


def context(tenant):
    profile = store.get_profile(tenant) or {}
    skus = store.list_skus(tenant)
    return profile, skus, matcher.Catalog(skus)


# ---------------------------------------------------------------- inbound

def create_inbound(tenant, retailer, kind, *, channel, text=None, media_key=None, media_format=None,
                   wa_media_id=None, wa_mime=None, sample_id=None, order_id=None, intent=None):
    oid = order_id or store.new_id()
    order = {
        "id": oid, "tenant": tenant, "retailerId": retailer["id"], "retailerName": retailer["name"],
        "area": retailer.get("area"), "channel": channel, "status": "received",
        "input": {"kind": kind, "text": text, "mediaKey": media_key, "mediaFormat": media_format,
                  "waMediaId": wa_media_id, "waMime": wa_mime, "sampleId": sample_id,
                  "lang": retailer.get("lang", "hi"), "intent": intent},
        "createdAt": store.now_iso(), "receivedAtEpoch": time.time(), "lines": [], "warnings": [],
    }
    store.put_order(tenant, order)
    store.add_message(tenant, retailer["id"], "in", kind, text=text, media_key=media_key, order_id=oid)
    return order


def dispatch(tenant, order_id):
    """Run the worker asynchronously (or inline when no worker is configured, e.g. tests)."""
    if config.WORKER_FUNCTION:
        client("lambda").invoke(FunctionName=config.WORKER_FUNCTION, InvocationType="Event",
                                Payload=json.dumps({"tenant": tenant, "orderId": order_id}).encode())
    else:
        process(tenant, order_id)


def _say(tenant, retailer, text, kind="text", audio=None, order_id=None):
    """Record an outbound message in the thread and send it on WhatsApp if possible."""
    media_key = None
    if audio:
        media_key = f"outbound/{tenant}/{store.new_id('a')}.mp3"
        s3().put_object(Bucket=config.MEDIA_BUCKET, Key=media_key, Body=audio, ContentType="audio/mpeg")
    store.add_message(tenant, retailer["id"], "out", kind, text=text, media_key=media_key, order_id=order_id)
    if retailer.get("waVerified") and config.whatsapp_enabled():
        try:
            if text:
                whatsapp.send_text(retailer["phone"], text)
            if audio:
                whatsapp.send_audio(retailer["phone"], audio)
        except Exception as e:
            log("whatsapp_send_failed", error=repr(e)[:300])


# ---------------------------------------------------------------- worker

def process(tenant, order_id):
    order = store.get_order(tenant, order_id)
    if not order or order.get("status") not in ("received", "transcribed"):
        return order
    retailer = store.get_retailer(tenant, order["retailerId"]) or {"id": order["retailerId"], "name": order.get("retailerName")}
    inp = order["input"]
    lang = inp.get("lang") or retailer.get("lang") or "hi"
    try:
        # 1. pull WhatsApp media into S3
        if inp.get("waMediaId") and not inp.get("mediaKey"):
            data, mime = whatsapp.download_media(inp["waMediaId"])
            ext = voice.media_format(mime) if inp["kind"] == "voice" else ("png" if "png" in (mime or "") else "jpg")
            key = f"inbound/{tenant}/{order_id}.{ext}"
            s3().put_object(Bucket=config.MEDIA_BUCKET, Key=key, Body=data, ContentType=mime or "application/octet-stream")
            inp.update(mediaKey=key, mediaFormat=ext)
        # 2. voice -> Bedrock speech model (sync, Free plan); Amazon Transcribe only as a fallback
        if inp["kind"] == "voice" and not inp.get("transcript"):
            if order.get("channel", "").startswith("whatsapp") and retailer.get("waVerified"):
                _say(tenant, retailer, replies.ack(lang, "voice"), order_id=order_id)
            if not inp.get("mediaKey") and inp.get("sampleId"):
                inp["mediaKey"] = ensure_sample_audio(tenant, inp["sampleId"])
                inp["mediaFormat"] = "mp3"
            fmt = voice.media_format(inp.get("mediaFormat"))
            audio = s3().get_object(Bucket=config.MEDIA_BUCKET, Key=inp["mediaKey"])["Body"].read()
            t_speech = time.time()
            heard, speech_model = voice.bedrock_transcribe(audio, fmt, lang)
            if heard is not None:
                inp.update(transcript=heard, speechModel=speech_model,
                           speechMs=int((time.time() - t_speech) * 1000))
                order["status"] = "transcribed"
                store.put_order(tenant, order)
                if not heard.strip():
                    order.update(status="failed", error="The voice note had no speech we could hear.")
                    store.put_order(tenant, order)
                    return order
            else:
                log("speech_fallback_transcribe", errors=speech_model)
                job = voice.start_transcription(tenant, order_id, inp["mediaKey"], fmt, lang)
                inp["transcribeJob"] = job
                order["status"] = "transcribing"
                store.put_order(tenant, order)
                return order
        # 3. what does the shopkeeper want?
        want = inp.get("intent") or intent.classify(inp.get("transcript") or inp.get("text") or "", inp["kind"])
        if inp["kind"] == "image" and want == "restock" and not (inp.get("text") or "").strip():
            img = s3().get_object(Bucket=config.MEDIA_BUCKET, Key=inp["mediaKey"])["Body"].read()
            if not intent.looks_like_list(ocr.detect_text(img)):  # Textract, or Bedrock vision on the Free plan
                want = "listing"
        if want in ("sale", "ready", "listing"):
            return shop_action(tenant, order, retailer, want, lang)
        # 4. read the order
        profile, skus, catalog = context(tenant)
        last = store.last_billed_order(tenant, retailer["id"], exclude=order_id)
        last_lines = (last or {}).get("lines")
        if inp["kind"] == "image":
            if order.get("channel", "").startswith("whatsapp") and retailer.get("waVerified"):
                _say(tenant, retailer, replies.ack(lang, "image"), order_id=order_id)
            img = s3().get_object(Bucket=config.MEDIA_BUCKET, Key=inp["mediaKey"])["Body"].read()
            fmt = "png" if inp.get("mediaFormat") == "png" else ("webp" if inp.get("mediaFormat") == "webp" else "jpeg")
            parsed, meta = reader.read_order(catalog=catalog, retailer=retailer, last_lines=last_lines,
                                             image_bytes=img, image_format=fmt, kind="photo", lang=lang)
            inp["transcript"] = parsed.get("transcript") or meta.get("ocr")
        else:
            src = inp.get("transcript") or inp.get("text") or ""
            parsed, meta = reader.read_order(catalog=catalog, retailer=retailer, last_lines=last_lines,
                                             text=src, kind="voice transcript" if inp["kind"] == "voice" else "chat",
                                             lang=lang)
        order["ai"] = meta
        order["parsed"] = {k: parsed.get(k) for k in ("intent", "language", "repeat_last", "question",
                                                       "delivery_note", "payment_note")}
        order["parsedItems"] = parsed.get("items") or []
        # 4. question only -> answer it, no bill
        if parsed.get("intent") in ("query", "other") and not parsed.get("items") and not parsed.get("repeat_last"):
            q = parsed.get("question") or inp.get("text") or inp.get("transcript") or ""
            answer, facts = assistant.answer_retailer(q, retailer, skus, profile, lang)
            order.update(status="answered", kind="question", answer=answer, question=q)
            _finish(order)
            store.put_order(tenant, order)
            _say(tenant, retailer, answer, order_id=order_id)
            return order
        # 5. price it
        built = billing.build_order(parsed, catalog, retailer, profile, last_lines)
        order.update(built)
        order["kind"] = "order"
        if built.get("question"):
            answer, _ = assistant.answer_retailer(built["question"], retailer, skus, profile, lang)
            order["answer"] = answer
            _say(tenant, retailer, answer, order_id=order_id)
        _finish(order)
        store.put_order(tenant, order)
        if order["status"] == "ready" and profile.get("autopilot"):
            return confirm(tenant, order_id, by="autopilot")
        return order
    except Exception as e:
        log("pipeline_failed", tenant=tenant, order=order_id, error=repr(e)[:500])
        order.update(status="failed", error=str(e)[:300])
        store.put_order(tenant, order)
        raise


SHOP_KINDS = ("sale", "listing", "ready")


def shop_action(tenant, order, retailer, want, lang):
    inp = order["input"]
    text = inp.get("transcript") or inp.get("text") or ""
    order["kind"] = want
    if want == "sale":
        listings = store.list_listings(tenant, retailer["id"])
        sold = shoplib.parse_sale(text, listings, store.list_skus(tenant))
        rows, bill, restock = [], None, None
        if sold:
            # a spoken sale becomes a walk-in bill, which lowers the stock (more than in stock: sell what is there)
            lines = [{"listingId": s["listing"]["id"], "qty": min(s["qty"], max(1, int(s["listing"].get("stock") or 0))),
                      "price": s["price"], "variant": s.get("variant")} for s in sold if int(s["listing"].get("stock") or 0) > 0]
            if lines:
                bill, restock = retail.make_bill(tenant, retailer, lines, channel="walk-in", payment="cash", by="voice")
                rows = [{"listingId": ln["listingId"], "title": ln["title"], "qty": ln["qty"], "price": ln["price"],
                         "variant": ln.get("variant")} for ln in bill["lines"]]
        order.update(status="logged" if rows else "review", sales=rows)
        if bill:
            order.update(billId=bill["id"], billNumber=bill["number"], restock=restock)
        reply = replies.sale_logged(retailer, rows, bill, restock) if rows else replies.sale_unclear(retailer)
    elif want == "ready":
        packed = []
        for o in store.list_customer_orders(tenant):
            if o.get("shopId") == retailer["id"] and o.get("status") == "placed":
                o["status"] = "packed"
                o["packedAt"] = store.now_iso()
                store.put_customer_order(tenant, o)
                packed.append(o["id"])
        order.update(status="logged", packed=packed)
        reply = replies.packed(retailer, len(packed))
    else:
        img = s3().get_object(Bucket=config.MEDIA_BUCKET, Key=inp["mediaKey"])["Body"].read()
        fmt = "png" if inp.get("mediaFormat") == "png" else "jpeg"
        listing = studio.create_listing(tenant, retailer, img, fmt, inp.get("text") or "", store.list_skus(tenant))
        order.update(status="logged", listingId=listing["id"], listingTitle=listing["title"], listingPrice=listing["price"],
                     studio=listing.get("studioMeta"))
        reply = replies.listed(retailer, listing)
    _finish(order)
    store.put_order(tenant, order)
    _say(tenant, retailer, reply, order_id=order["id"])
    return order


def _finish(order):
    order["aiSeconds"] = round(time.time() - float(order.get("receivedAtEpoch") or time.time()), 1)


def continue_after_transcript(tenant, order_id):
    order = store.get_order(tenant, order_id)
    if not order or order.get("status") != "transcribing":
        return order
    text, detected = voice.read_transcript(tenant, order_id)
    order["input"]["transcript"] = text
    order["input"]["detectedLanguage"] = detected
    order["status"] = "transcribed"
    store.put_order(tenant, order)
    if not text.strip():
        order.update(status="failed", error="The voice note had no speech we could hear.")
        store.put_order(tenant, order)
        return order
    return process(tenant, order_id)


def poll_transcription(tenant, order):
    """Safety net if the EventBridge rule is slow: resume from the API poll."""
    job = (order.get("input") or {}).get("transcribeJob")
    if order.get("status") != "transcribing" or not job:
        return order
    status, info = voice.transcription_status(job)
    if status == "COMPLETED":
        return continue_after_transcript(tenant, order["id"])
    if status == "FAILED":
        order.update(status="failed", error=info.get("FailureReason", "Transcription failed"))
        store.put_order(tenant, order)
    return order


# ---------------------------------------------------------------- confirm

def confirm(tenant, order_id, by="dashboard"):
    order = store.get_order(tenant, order_id)
    if not order:
        raise KeyError(order_id)
    if order.get("status") == "billed":
        return order
    profile, skus, catalog = context(tenant)
    retailer = store.get_retailer(tenant, order["retailerId"])
    order = billing.recompute(order, catalog, retailer, profile)
    if not order["lines"]:
        raise ValueError("This order has no items to bill.")
    seq = store.next_invoice_seq(tenant)
    prefix = profile.get("invoicePrefix") or billing.initials(profile.get("name"))
    order["invoice"] = {"number": billing.invoice_number(prefix, seq), "date": store.now_iso(),
                        "amountInWords": billing.rupees_in_words(order["totals"]["grandTotal"]), "by": by}
    order["status"] = "billed"
    order["billedAt"] = store.now_iso()
    _finish(order) if not order.get("aiSeconds") else None
    store.put_order(tenant, order)
    for l in order["lines"]:
        store.adjust_stock(tenant, l["skuId"], -(float(l["qty"]) + float(l.get("freeQty") or 0)))
    store.adjust_outstanding(tenant, retailer["id"], order["totals"]["grandTotal"], last_order_at=order["billedAt"])
    lang = retailer.get("lang") or "hi"
    link = bill_link(tenant, order_id)
    text = replies.bill_text("hi" if lang == "hi" else "en", retailer, order, link)
    if lang not in ("hi", "en"):
        text = voice.translate(text, lang, "en")
    speech = replies.bill_voice_hi(retailer, order) if lang == "hi" else (
        replies.bill_voice_en(retailer, order) if lang == "en" else None)
    audio = voice.synthesize(speech, lang) if speech else None
    try:
        order["stockIn"] = shoplib.stock_in(tenant, retailer, order, catalog)
        store.put_order(tenant, order)
        text += "\n" + replies.stock_note(lang, order["stockIn"])
    except Exception as e:
        log("stock_in_failed", error=repr(e)[:300])
    _say(tenant, retailer, text, kind="bill", audio=audio, order_id=order_id)
    return order


# ---------------------------------------------------------------- samples

def ensure_sample_audio(tenant, sample_id):
    """Sample voice notes are synthesised once by Polly so the demo is end-to-end real."""
    key = f"samples/{sample_id}.mp3"
    try:
        s3().head_object(Bucket=config.MEDIA_BUCKET, Key=key)
        return key
    except Exception:
        pass
    from .seed import SEED
    sample = next(s for s in SEED["samples"] if s["id"] == sample_id)
    audio = voice.synthesize(sample["text"], sample.get("lang", "hi"))
    if not audio:
        raise RuntimeError("Amazon Polly could not create the sample voice note.")
    s3().put_object(Bucket=config.MEDIA_BUCKET, Key=key, Body=audio, ContentType="audio/mpeg")
    return key


def store_upload(tenant, order_id, b64, mime):
    data = base64.b64decode(b64)
    if len(data) > 6_000_000:
        raise ValueError("File is larger than 6 MB.")
    ext = "jpg"
    if "png" in mime:
        ext = "png"
    elif "webp" in mime:
        ext = "webp"
    elif mime.startswith("audio") or "webm" in mime or "ogg" in mime:
        ext = voice.media_format(mime)
    key = f"inbound/{tenant}/{order_id}.{ext}"
    s3().put_object(Bucket=config.MEDIA_BUCKET, Key=key, Body=data, ContentType=mime)
    return key, ext
