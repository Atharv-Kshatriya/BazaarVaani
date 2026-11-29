"""Messages BazaarVaani sends back to retailers, in their language.

Hindi-belt shop owners mostly read WhatsApp in Roman Hinglish, so text replies
for 'hi' are Hinglish and the voice note is proper Devanagari Hindi (Polly).
Other languages are produced from the English text with Amazon Translate.
"""
from .billing import inr


def first_name(r):
    owner = (r.get("owner") or r.get("name") or "").split()
    return owner[0] if owner else "Bhai"


def ack(lang, kind):
    if lang == "hi":
        return {"voice": "🙏 Voice note mil gaya. Aapka bill bana rahe hain, thodi der mein bhejte hain.",
                "image": "🙏 Parchi mil gayi. Padh ke bill bana rahe hain, thodi der mein bhejte hain."}.get(
            kind, "🙏 Order mil gaya, bill bana rahe hain.")
    return {"voice": "🙏 Got your voice note. Preparing your bill now.",
            "image": "🙏 Got your list. Reading it and preparing your bill now."}.get(kind, "🙏 Order received, preparing your bill.")


def bill_text(lang, retailer, order, link):
    t = order["totals"]
    lines = []
    for l in order["lines"]:
        free = f" (+{l['freeQty']} free)" if l.get("freeQty") else ""
        var = f" ({l['variant']})" if l.get("variant") else ""
        lines.append(f"• {l['name']}{var} × {int(l['qty']) if float(l['qty']).is_integer() else l['qty']}{free} — ₹{inr(l['amount'], True)}")
    inv = order.get("invoice", {}).get("number", "")
    body = "\n".join(lines)
    if lang == "hi":
        return (f"✅ *Order confirm* — Bill {inv}\n{first_name(retailer)} ji, aapka maal:\n{body}\n\n"
                f"*Kul: ₹{inr(t['grandTotal'])}*\nIs bill ke baad baaki: ₹{inr(t['outstandingAfter'])}\n"
                f"Delivery: kal subah\nBill dekhein: {link}")
    return (f"✅ *Order confirmed* — Bill {inv}\nHi {first_name(retailer)}, here is your order:\n{body}\n\n"
            f"*Total: ₹{inr(t['grandTotal'])}*\nOutstanding after this bill: ₹{inr(t['outstandingAfter'])}\n"
            f"Delivery: tomorrow morning\nView bill: {link}")


def bill_voice_hi(retailer, order):
    t = order["totals"]
    n = len(order["lines"])
    return (f"{first_name(retailer)} जी, नमस्ते। आपका ऑर्डर कन्फर्म हो गया है। "
            f"{n} आइटम, कुल {int(t['grandTotal'])} रुपये। माल कल सुबह पहुँच जाएगा। धन्यवाद!")


def bill_voice_en(retailer, order):
    t = order["totals"]
    return (f"Hello {first_name(retailer)}, your order is confirmed. {len(order['lines'])} items, "
            f"total {int(t['grandTotal'])} rupees. Delivery tomorrow morning. Thank you!")


def clarify(lang, retailer, phrases):
    items = ", ".join(f'"{p}"' for p in phrases[:4])
    if lang == "hi":
        return f"{first_name(retailer)} ji, {items} samajh nahi aaya. Kaunsa brand / size chahiye? Ek baar likh dijiye 🙏"
    return f"Hi {first_name(retailer)}, we couldn't understand {items}. Which brand / size do you need?"


def reminder_fallback(lang, retailer, amount, distributor):
    if lang == "hi":
        return (f"Namaste {first_name(retailer)} ji 🙏 {distributor} ki taraf se yaad dilana tha — "
                f"aapka ₹{inr(amount)} ka payment baaki hai. Suvidha ho toh is hafte UPI/cash se clear kar dijiye. Dhanyavaad!")
    return (f"Hello {first_name(retailer)}, a gentle reminder from {distributor}: ₹{inr(amount)} is pending on your account. "
            f"Please clear it this week by UPI or cash. Thank you!")


def nudge_fallback(lang, retailer, scheme_line):
    if lang == "hi":
        return (f"Namaste {first_name(retailer)} ji 🙏 Is hafte ka order bhejna hai? "
                f"{scheme_line} Bas voice note bhej dijiye, bill hum bana denge.")
    return f"Hello {first_name(retailer)}, shall we send your weekly stock? {scheme_line} Just send a voice note."


# ---------------------------------------------------------------- shop side (BazaarVaani)

def stock_note(lang, changes):
    n = sum(c["added"] for c in changes or [])
    new = sum(1 for c in changes or [] if c.get("new"))
    if lang == "hi":
        extra = f" {new} naye product app mein publish karne ke liye taiyar hain." if new else ""
        return f"📦 BazaarVaani stock apne aap update ho gaya: +{n} piece.{extra}"
    extra = f" {new} new products are ready to publish in the app." if new else ""
    return f"📦 Your BazaarVaani stock was updated automatically: +{n} pieces.{extra}"


def sale_logged(retailer, rows, bill=None, restock=None):
    body = "\n".join(f"• {r['title']}{' (' + r['variant'] + ')' if r.get('variant') else ''} × {r['qty']} — ₹{inr(r['price'] * r['qty'])}"
                     for r in rows)
    total = sum(r["price"] * r["qty"] for r in rows)
    head = f"🧾 Bill {bill['number']}" if bill else "📝 Bikri"
    text = f"{head}: {first_name(retailer)} ji, bikri likh li:\n{body}\n*Kul ₹{inr(total)}*. Stock bhi kam kar diya."
    if restock:
        text += "\n🔁 Stock kam ho raha tha, isliye wholesaler ko order bhej diya: " + ", ".join(
            f"{it['qty']} × {it['title']}" for it in restock["items"])
    return text


def sale_unclear(retailer):
    return (f"{first_name(retailer)} ji, samajh nahi aaya kaunsa maal bika. "
            "Aise boliye: \"do rayon kurti 599 wali bik gayi\".")


def packed(retailer, n):
    if not n:
        return f"{first_name(retailer)} ji, abhi koi online order pack karne ke liye nahi hai."
    return (f"👍 {n} online order packed. Rider apne slot mein pickup karega — "
            "app mein trip aur samay dikh raha hai.")


def listed(retailer, listing):
    bg = "background hata ke studio photo bana di" if (listing.get("studioMeta") or {}).get("backgroundRemoved") else "photo laga di"
    return (f"✨ {first_name(retailer)} ji, listing taiyar: *{listing['title']}* — ₹{inr(listing['price'])}. "
            f"Cloud Studio ne {bg}. App mein stock daal ke 'Publish' dabaiye.")
