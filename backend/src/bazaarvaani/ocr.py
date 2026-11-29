"""Text in photos of order lists.

Amazon Textract is used when the account's plan includes it. On the AWS Free
plan (new AWS experience) Textract isn't available, so Amazon Bedrock's vision
model copies the text lines instead. Either way, Bedrock vision reads the
order itself from the photo; this text is a hint and tells a list photo from a
product photo.
"""
import hashlib

from .awsclients import client
from .web import log

_denied = {"textract": False}
_cache = {}          # sha1(image) -> text, for the life of the container (same photo read twice)

OCR_SYSTEM = ("You copy text from photos exactly. Output only the text lines you can read, one per line, "
              "top to bottom, in the script they are written in. No commentary. If there is no text, output nothing.")


def _fmt(image_bytes):
    if image_bytes[:8].startswith(b"\x89PNG"):
        return "png"
    if image_bytes[:4] == b"RIFF" and image_bytes[8:12] == b"WEBP":
        return "webp"
    return "jpeg"


def _textract(image_bytes):
    if _denied["textract"]:
        return None
    try:
        resp = client("textract").detect_document_text(Document={"Bytes": image_bytes})
    except Exception as e:  # AccessDenied on the Free plan, unsupported format, size...
        if "AccessDenied" in repr(e) or "SubscriptionRequired" in repr(e):
            _denied["textract"] = True
        log("textract_skip", error=repr(e)[:200])
        return None
    lines = [b["Text"] for b in resp.get("Blocks", []) if b.get("BlockType") == "LINE" and b.get("Text")]
    return "\n".join(lines)


def _bedrock(image_bytes):
    from . import llm
    try:
        resp, model = llm.converse(OCR_SYSTEM, [{"role": "user", "content": [
            {"image": {"format": _fmt(image_bytes), "source": {"bytes": image_bytes}}},
            {"text": "Copy every line of text in this photo."}]}], max_tokens=600, needs_image=True)
    except Exception as e:
        log("bedrock_ocr_skip", error=repr(e)[:200])
        return None
    text = llm.text_of(resp).strip().strip("`").strip()
    log("bedrock_ocr_ok", model=model, lines=len(text.splitlines()))
    return text


def detect_text(image_bytes, use_bedrock=True):
    """Text lines in the photo ('' if none could be read)."""
    key = hashlib.sha1(image_bytes).hexdigest()
    if key in _cache:
        return _cache[key]
    text = _textract(image_bytes)
    if text is None and use_bedrock:
        text = _bedrock(image_bytes)
    if text is None:
        return ""
    if len(_cache) > 64:
        _cache.clear()
    _cache[key] = text
    return text
