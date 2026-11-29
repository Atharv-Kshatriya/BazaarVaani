"""WhatsApp Cloud API webhook.

GET  /webhook/whatsapp  -> Meta verification handshake
POST /webhook/whatsapp  -> incoming messages. Must answer within a few
seconds, so it only records the message and hands off to the worker.
"""
import json

from .. import config, pipeline, store, whatsapp
from ..web import Router, log, query, raw_body, respond, header

router = Router()


@router.route("GET", "/webhook/whatsapp")
def verify(event):
    q = query(event)
    if q.get("hub.mode") == "subscribe" and q.get("hub.verify_token") == config.WA_VERIFY_TOKEN:
        return respond(200, raw=q.get("hub.challenge", ""), content_type="text/plain")
    return respond(403, raw="verification failed", content_type="text/plain")


def tenant_for_number(phone_number_id):
    # One WhatsApp number per deployment today; multi-number routing via WA#<id> is on the roadmap.
    return config.DEMO_TENANT


@router.route("POST", "/webhook/whatsapp")
def receive(event):
    raw = raw_body(event)
    if not whatsapp.verify_signature(raw, header(event, "x-hub-signature-256") or ""):
        log("webhook_bad_signature")
        return respond(401, raw="bad signature", content_type="text/plain")
    try:
        payload = json.loads(raw.decode("utf-8") or "{}")
    except ValueError:
        return respond(200, {"ignored": "not json"})
    for m in whatsapp.parse_webhook(payload):
        try:
            handle_message(m)
        except Exception as e:  # never make Meta retry the whole batch
            log("webhook_message_failed", error=repr(e)[:400], wamid=m.get("wamid"))
    return respond(200, {"ok": True})


def handle_message(m):
    if not m.get("wamid") or not store.claim_once(f"WAMSG#{m['wamid']}"):
        return
    tenant = tenant_for_number(m.get("phoneNumberId"))
    if not store.get_profile(tenant):
        from .. import seed
        seed.seed_demo()
    phone = "+" + m["from"]
    link = store.retailer_by_phone(phone)
    r = store.get_retailer(tenant, link["retailerId"]) if link and link.get("tenant") == tenant else None
    if not r:
        r = {"id": store.new_id("r"), "name": m.get("name") or f"New shop {phone[-4:]}", "owner": m.get("name") or "",
             "phone": phone, "area": "", "lang": "hi", "creditLimit": 0, "outstanding": 0, "cadenceDays": 7,
             "aliases": {}, "stateCode": "", "isNew": True}
    if not r.get("waVerified"):
        r["waVerified"] = True
        store.put_retailer(tenant, r)
    kind = {"text": "text", "audio": "voice", "image": "image"}.get(m["type"])
    if not kind:
        pipeline._say(tenant, r, "🙏 Abhi hum voice note, photo ya text message hi samajh paate hain.")
        return
    order = pipeline.create_inbound(tenant, r, kind, channel=f"whatsapp-{kind}", text=m.get("text") or m.get("caption"),
                                    wa_media_id=m.get("mediaId"), wa_mime=m.get("mime"))
    pipeline.dispatch(tenant, order["id"])


def handler(event, context):
    return router.dispatch(event, context)
