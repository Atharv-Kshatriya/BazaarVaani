"""Turns parsed order items into priced lines, GST, warnings and invoices.

Pure functions (no AWS calls) so they are unit-tested and mirrored exactly in
frontend/assets/js/engine/billing.js for demo mode.
"""
from datetime import datetime, timedelta, timezone

from .matcher import to_pieces

IST = timezone(timedelta(hours=5, minutes=30))
AUTO_CONFIDENCE = 0.8


def r2(x):
    return round(float(x) + 1e-9, 2)


def gst_rate(sku, unit_value):
    """GST from 22 Sep 2025: apparel and footwear are 5% up to Rs 2,500 sale
    value per piece and 18% above; everything else uses the catalogue rate."""
    if (sku or {}).get("gstRule") == "apparel":
        return 5.0 if unit_value <= 2500 else 18.0
    return float((sku or {}).get("gst") or 0)


def apply_repeat(parsed_items, last_lines, catalog):
    """'Pichhli baar jaisa, bas Maggi double' -> last order with edits."""
    lines = {}
    for l in last_lines or []:
        if catalog.get(l["skuId"]):
            lines.setdefault(l["skuId"], dict(l))
    extra = []
    for it in parsed_items:
        sid, ch = it.get("sku"), it.get("change")
        if sid and sid in lines and ch == "double":
            lines[sid]["qty"] = lines[sid]["qty"] * 2
            lines[sid]["phrase"] = it.get("phrase")
            lines[sid]["confidence"] = it.get("confidence", 0.9)
        elif sid and sid in lines and ch == "remove":
            lines.pop(sid)
        elif sid and sid in lines and ch == "set":
            sku = catalog.get(sid)
            lines[sid]["qty"] = to_pieces(it.get("qty") or 1, it.get("unit"), sku)
        else:
            extra.append(it)
    out = []
    for l in lines.values():
        out.append({"phrase": l.get("phrase") or "repeat of last order", "sku": l["skuId"], "qty": l["qty"],
                    "unit": "pc", "confidence": l.get("confidence", 0.95), "matchedBy": "repeat-last",
                    "variant": l.get("variant")})
    return out + extra


def price_lines(items, catalog):
    """items: parser output -> billable lines (merged by SKU) + unmatched."""
    merged, unmatched = {}, []
    for it in items:
        sku = catalog.get(it.get("sku")) if it.get("sku") else None
        if not sku:
            unmatched.append({
                "phrase": it.get("phrase", ""), "qty": it.get("qty"), "unit": it.get("unit"),
                "suggestions": it.get("suggestions") or [],
            })
            continue
        pcs = to_pieces(float(it.get("qty") or 1), it.get("unit"), sku)
        pcs = int(round(pcs)) if abs(pcs - round(pcs)) < 1e-6 else pcs
        if pcs <= 0:
            continue
        key = f'{sku["id"]}|{it.get("variant") or ""}'
        line = merged.get(key)
        if line:
            line["qty"] += pcs
            line["phrase"] = f'{line["phrase"]} + {it.get("phrase", "")}'
            line["confidence"] = min(line["confidence"], float(it.get("confidence") or 0))
        else:
            merged[key] = {
                "skuId": sku["id"], "name": sku["name"], "hsn": sku.get("hsn", ""), "variant": it.get("variant"),
                "phrase": it.get("phrase", ""), "spokenQty": it.get("qty"), "spokenUnit": it.get("unit"),
                "qty": pcs, "rate": float(sku["rate"]), "mrp": float(sku.get("mrp") or 0),
                "gst": float(sku.get("gst") or 0), "confidence": float(it.get("confidence") or 0),
                "matchedBy": it.get("matchedBy") or "ai",
            }
    return list(merged.values()), unmatched


def compute(lines, catalog, retailer, distributor):
    """Fill in scheme, tax and totals. Mutates and returns (lines, totals, warnings)."""
    intra = (retailer.get("stateCode") or distributor.get("stateCode")) == distributor.get("stateCode")
    taxable_total = cgst = sgst = igst = discount_total = 0.0
    warnings = []
    for l in lines:
        sku = catalog.get(l["skuId"]) or {}
        qty = float(l["qty"])
        gross = qty * float(l["rate"])
        free = 0
        disc = 0.0
        scheme = sku.get("scheme")
        if scheme:
            t = scheme.get("type")
            if t == "free" and qty >= scheme["buy"]:
                free = int(qty // scheme["buy"]) * scheme["get"]
            elif t == "pct":
                disc = gross * scheme["pct"] / 100
            elif t == "flat":
                disc = qty * scheme["amount"]
        l["freeQty"] = free
        l["scheme"] = scheme.get("label") if scheme and (free or disc) else None
        l["discount"] = r2(disc)
        l["taxable"] = r2(gross - disc)
        l["gst"] = gst_rate(sku, (gross - disc) / qty if qty else 0) if sku else float(l.get("gst") or 0)
        tax = l["taxable"] * l["gst"] / 100
        l["tax"] = r2(tax)
        l["amount"] = r2(l["taxable"] + tax)
        taxable_total += l["taxable"]
        discount_total += disc
        if intra:
            cgst += tax / 2
            sgst += tax / 2
        else:
            igst += tax
        stock = sku.get("stock")
        if stock is not None and qty + free > float(stock) and not l.get("_stockChecked"):
            l["stockShort"] = r2(qty + free - float(stock))
            warnings.append({"type": "stock", "skuId": l["skuId"],
                             "text": f'Only {int(stock)} {sku["name"]} in stock; order needs {int(qty + free)}.'})
        if l["confidence"] < AUTO_CONFIDENCE:
            warnings.append({"type": "confidence", "skuId": l["skuId"],
                             "text": f'Check "{l["phrase"]}" — matched to {sku.get("name")} with low confidence.'})
    gross_total = taxable_total + cgst + sgst + igst
    grand = round(gross_total)
    totals = {
        "items": len(lines), "pieces": int(sum(float(l["qty"]) + l.get("freeQty", 0) for l in lines)),
        "taxable": r2(taxable_total), "discount": r2(discount_total),
        "cgst": r2(cgst), "sgst": r2(sgst), "igst": r2(igst),
        "roundOff": r2(grand - gross_total), "grandTotal": grand, "intraState": intra,
    }
    limit = float(retailer.get("creditLimit") or 0)
    out = float(retailer.get("outstanding") or 0)
    if limit and out + grand > limit:
        warnings.append({"type": "credit", "text":
                         f"Credit limit ₹{inr(limit)} would be crossed: ₹{inr(out)} already outstanding + this bill ₹{inr(grand)}."})
    totals["outstandingAfter"] = r2(out + grand)
    return lines, totals, warnings


def build_order(parsed, catalog, retailer, distributor, last_lines=None):
    items = parsed.get("items") or []
    if parsed.get("repeat_last"):
        items = apply_repeat(items, last_lines, catalog)
    lines, unmatched = price_lines(items, catalog)
    lines, totals, warnings = compute(lines, catalog, retailer, distributor)
    for u in unmatched:
        warnings.append({"type": "unmatched", "text": f'Could not find "{u["phrase"]}" in your catalogue.'})
    if parsed.get("repeat_last") and not last_lines:
        warnings.append({"type": "repeat", "text": "Retailer asked to repeat the last order, but no previous order was found."})
    needs_review = bool(warnings) or not lines
    return {
        "lines": lines, "unmatched": unmatched, "totals": totals, "warnings": warnings,
        "status": "review" if needs_review else "ready",
        "question": parsed.get("question"), "repeatLast": bool(parsed.get("repeat_last")),
        "deliveryNote": parsed.get("delivery_note"), "paymentNote": parsed.get("payment_note"),
    }


def recompute(order, catalog, retailer, distributor):
    """After a human edits lines in the dashboard."""
    lines = []
    for l in order.get("lines") or []:
        sku = catalog.get(l.get("skuId"))
        if not sku or float(l.get("qty") or 0) <= 0:
            continue
        lines.append({**l, "name": sku["name"], "hsn": sku.get("hsn", ""), "rate": float(l.get("rate") or sku["rate"]),
                      "mrp": float(sku.get("mrp") or 0), "gst": float(sku.get("gst") or 0),
                      "confidence": max(float(l.get("confidence") or 0), 0.99 if l.get("edited") else 0)})
    lines, totals, warnings = compute(lines, catalog, retailer, distributor)
    order.update({"lines": lines, "totals": totals,
                  "warnings": warnings + [{"type": "unmatched", "text": f'Could not find "{u["phrase"]}" in your catalogue.'}
                                          for u in order.get("unmatched") or []]})
    order["status"] = "review" if order["warnings"] or not lines else "ready"
    return order


# ---------------------------------------------------------------- formatting

def inr(x, decimals=False):
    """Indian digit grouping: 1234567.5 -> '12,34,567.50'"""
    neg = x < 0
    x = abs(float(x))
    whole = int(x)
    frac = f"{x - whole:.2f}"[1:] if decimals else ""
    s = str(whole)
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups + [tail])
    return ("-" if neg else "") + s + frac


_ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
         "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"]
_TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"]


def _two(n):
    return _ONES[n] if n < 20 else (_TENS[n // 10] + (" " + _ONES[n % 10] if n % 10 else ""))


def _three(n):
    h, rest = divmod(n, 100)
    return ((_ONES[h] + " Hundred" + (" " if rest else "")) if h else "") + (_two(rest) if rest else "")


def rupees_in_words(amount):
    """Indian system words for invoices: 'Rupees Two Thousand Three Hundred Forty Only'."""
    n = int(round(float(amount)))
    if n == 0:
        return "Rupees Zero Only"
    parts = []
    crore, n = divmod(n, 10_000_000)
    lakh, n = divmod(n, 100_000)
    thousand, n = divmod(n, 1000)
    if crore:
        parts.append(_three(crore) + " Crore")
    if lakh:
        parts.append(_two(lakh) + " Lakh")
    if thousand:
        parts.append(_two(thousand) + " Thousand")
    if n:
        parts.append(_three(n))
    return "Rupees " + " ".join(parts) + " Only"


def financial_year(dt=None):
    dt = dt or datetime.now(IST)
    start = dt.year if dt.month >= 4 else dt.year - 1
    return f"{str(start)[2:]}-{str(start + 1)[2:]}"


def invoice_number(prefix, seq, dt=None):
    return f"{prefix}/{financial_year(dt)}/{int(seq):04d}"


def initials(name):
    words = [w for w in (name or "").replace("'", "").split() if w[:1].isalpha()]
    return ("".join(w[0] for w in words[:3]) or "BB").upper()
