"""WhatsApp Business Cloud API client (Meta Graph API) using only urllib.

Setup (free test number): developers.facebook.com -> your app -> WhatsApp ->
API Setup. Put the token, phone number id, verify token and app secret into
the SAM parameters; set the webhook URL to <ApiUrl>/webhook/whatsapp.
"""
import hashlib
import hmac
import json
import urllib.error
import urllib.request
import uuid

from . import config
from .web import log

GRAPH = "https://graph.facebook.com"


def verify_signature(raw_body: bytes, signature_header: str) -> bool:
    if not config.WA_APP_SECRET:
        return True  # signature checking is enabled once the app secret is configured
    if not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = hmac.new(config.WA_APP_SECRET.encode(), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header[7:])


def parse_webhook(payload):
    """-> list of {wamid, from, name, type, text, mediaId, mime, caption, phoneNumberId}"""
    out = []
    for entry in payload.get("entry", []) or []:
        for change in entry.get("changes", []) or []:
            v = change.get("value", {}) or {}
            names = {c.get("wa_id"): (c.get("profile") or {}).get("name") for c in v.get("contacts", []) or []}
            pnid = (v.get("metadata") or {}).get("phone_number_id")
            for m in v.get("messages", []) or []:
                t = m.get("type")
                item = {"wamid": m.get("id"), "from": m.get("from"), "name": names.get(m.get("from")),
                        "type": t, "text": None, "mediaId": None, "mime": None, "caption": None,
                        "phoneNumberId": pnid}
                if t == "text":
                    item["text"] = (m.get("text") or {}).get("body")
                elif t in ("audio", "voice"):
                    a = m.get("audio") or m.get("voice") or {}
                    item.update(type="audio", mediaId=a.get("id"), mime=a.get("mime_type"))
                elif t in ("image", "document"):
                    a = m.get(t) or {}
                    item.update(type="image", mediaId=a.get("id"), mime=a.get("mime_type"), caption=a.get("caption"))
                elif t == "interactive":
                    i = m.get("interactive") or {}
                    item.update(type="text", text=(i.get("button_reply") or i.get("list_reply") or {}).get("title"))
                elif t == "button":
                    item.update(type="text", text=(m.get("button") or {}).get("text"))
                out.append(item)
    return out


def _req(url, data=None, headers=None, method=None, timeout=15):
    h = {"Authorization": f"Bearer {config.WA_TOKEN}", **(headers or {})}
    req = urllib.request.Request(url, data=data, headers=h, method=method or ("POST" if data else "GET"))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read(), r.headers.get("Content-Type", "")
    except urllib.error.HTTPError as e:
        body = e.read()[:500]
        log("whatsapp_http_error", url=url.split("?")[0], status=e.code, body=body.decode(errors="ignore"))
        raise


def download_media(media_id):
    meta, _ = _req(f"{GRAPH}/{config.GRAPH_VERSION}/{media_id}")
    info = json.loads(meta)
    data, ctype = _req(info["url"], timeout=30)
    return data, info.get("mime_type") or ctype


def to_wa(phone):
    return "".join(ch for ch in phone if ch.isdigit())


def send_text(phone, body):
    if not config.whatsapp_enabled():
        return None
    payload = {"messaging_product": "whatsapp", "to": to_wa(phone), "type": "text",
               "text": {"preview_url": True, "body": body[:4000]}}
    raw, _ = _req(f"{GRAPH}/{config.GRAPH_VERSION}/{config.WA_PHONE_NUMBER_ID}/messages",
                  data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    return json.loads(raw)


def _multipart(fields, file_field, filename, content, ctype):
    boundary = uuid.uuid4().hex
    parts = []
    for k, v in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
                 f"Content-Type: {ctype}\r\n\r\n".encode() + content + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def send_audio(phone, mp3_bytes):
    if not config.whatsapp_enabled() or not mp3_bytes:
        return None
    body, ctype = _multipart({"messaging_product": "whatsapp", "type": "audio/mpeg"}, "file", "reply.mp3",
                             mp3_bytes, "audio/mpeg")
    raw, _ = _req(f"{GRAPH}/{config.GRAPH_VERSION}/{config.WA_PHONE_NUMBER_ID}/media", data=body,
                  headers={"Content-Type": ctype}, timeout=30)
    media_id = json.loads(raw)["id"]
    payload = {"messaging_product": "whatsapp", "to": to_wa(phone), "type": "audio", "audio": {"id": media_id}}
    raw, _ = _req(f"{GRAPH}/{config.GRAPH_VERSION}/{config.WA_PHONE_NUMBER_ID}/messages",
                  data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    return json.loads(raw)
