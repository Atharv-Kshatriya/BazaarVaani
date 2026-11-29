"""What does a shopkeeper's WhatsApp message want? Mirrored in
frontend/assets/js/engine/shop.js (intentOf).

restock  - an order to the wholesaler (the BoloBill flow)
sale     - "2 kurti bik gayi": log a walk-in sale
listing  - a product photo to put on the marketplace (Cloud Studio)
ready    - "order pack ho gaya": the marketplace order is packed
question - handled later by the reader (rates, balance)
"""
from .matcher import LEX, normalize

WORDS = LEX.get("intents", {})


def _has(text, words):
    t = f" {text} "
    return any(f" {w} " in t for w in words)


def classify(text, kind="text"):
    t = normalize(text)
    if kind == "product":
        return "listing"
    if kind in ("image", "photo") and _has(t, WORDS.get("listing", [])):
        return "listing"
    if _has(t, WORDS.get("ready", [])):
        return "ready"
    if _has(t, WORDS.get("sale", [])):
        return "sale"
    return "restock"


def looks_like_list(ocr_text):
    """A photo whose text has several lines with numbers is an order list,
    otherwise it is treated as a product photo."""
    lines = [l for l in (ocr_text or "").splitlines() if any(c.isdigit() for c in l)]
    return len(lines) >= 2
