"""Shop billing: every sale the shop makes becomes a bill, and bills run the stock.

- Walk-in sales: the shopkeeper makes a bill in the shop app (or says it on
  WhatsApp: "do rayon kurti 599 wali bik gayi"). Stock goes down by the bill.
- Online orders: the bill is made automatically when the customer orders, and
  marked paid when the rider delivers.
- Auto-restock: after each bill, products that will run out within two weeks
  (same forecast as the reorder list) are ordered from the wholesaler by
  themselves, once, until the wholesaler's bill brings the stock back.

Prices on a shop's shelf include GST. A GST-registered shop issues a tax
invoice with CGST/SGST worked back out of the price; an unregistered shop
issues a bill of supply.
"""
import math
from datetime import datetime, timedelta

from . import billing, store
from . import shop as shoplib
from .web import log

PENDING_DAYS = 3          # a restock still unanswered after this many days can be sent again
PAYMENTS = {"cash": "Cash", "upi": "UPI", "card": "Card", "credit": "Udhaar (credit)", "cod": "Cash on delivery"}


def initials(name):
    w = [x for x in (name or "").replace("&", " ").split() if x[:1].isalpha()]
    return ("".join(x[0] for x in w[:2]) or "BV").upper()


def fy_label(today):
    start = today.year if today.month >= 4 else today.year - 1
    return f"{start % 100:02d}-{(start + 1) % 100:02d}"


def bill_number(shop, seq, today):
    return f"{initials(shop.get('name'))}/{fy_label(today)}/{int(seq):04d}"


def build_bill(shop, lines_in, listings_by_id, catalog_by_id, *, channel="walk-in", payment="cash", customer=None,
               order_id=None, check_stock=True):
    """(bill_without_number, errors). Pure: nothing is saved."""
    lines, errors = [], []
    for ln in lines_in or []:
        l = listings_by_id.get(ln.get("listingId"))
        try:
            qty = int(ln.get("qty") or 1)
        except (TypeError, ValueError):
            qty = 0
        if not l:
            errors.append(f"{ln.get('listingId')} is not in this shop")
            continue
        if qty < 1:
            errors.append(f"Quantity for {l.get('title')} must be at least 1")
            continue
        if check_stock and qty > int(l.get("stock") or 0):
            errors.append(f"Only {int(l.get('stock') or 0)} {l.get('title')} in stock")
            continue
        price = float(ln.get("price") or shoplib.price_of(l))
        if price <= 0:
            errors.append(f"Price for {l.get('title')} must be more than zero")
            continue
        sku = catalog_by_id.get(l.get("skuId")) or {}
        rate = billing.gst_rate(sku, price)
        amount = round(price * qty, 2)
        taxable = round(amount / (1 + rate / 100), 2)
        mrp = float(l.get("mrp") or price)
        lines.append({"listingId": l["id"], "skuId": l.get("skuId"), "title": l.get("title"), "variant": ln.get("variant") or None,
                      "hsn": sku.get("hsn"), "qty": qty, "price": price, "mrp": max(mrp, price), "gstRate": rate,
                      "amount": amount, "taxable": taxable, "tax": round(amount - taxable, 2)})
    if not lines and not errors:
        errors.append("Add at least one product to the bill")
    registered = bool((shop.get("gstin") or "").strip())
    items = round(sum(x["amount"] for x in lines), 2)
    taxable = round(sum(x["taxable"] for x in lines), 2)
    gst = round(items - taxable, 2)
    grand = int(math.floor(items + 0.5))   # half-up, same as the browser
    bill = {
        "shopId": shop["id"], "shopName": shop.get("name"), "shopArea": shop.get("area"), "shopCity": shop.get("city"),
        "shopPhone": shop.get("phone"), "shopGstin": shop.get("gstin") or "",
        "kind": "tax-invoice" if registered else "bill-of-supply",
        "channel": channel, "orderId": order_id,
        "customer": {"name": (customer or {}).get("name") or ("Walk-in customer" if channel == "walk-in" else ""),
                     "phone": (customer or {}).get("phone") or "", "area": (customer or {}).get("area") or ""},
        "lines": lines, "payment": payment if payment in PAYMENTS else "cash",
        "totals": {"items": items, "taxable": taxable if registered else items, "cgst": round(gst / 2, 2) if registered else 0,
                   "sgst": round(gst / 2, 2) if registered else 0, "gst": gst if registered else 0,
                   "savings": round(sum((x["mrp"] - x["price"]) * x["qty"] for x in lines), 2),
                   "roundOff": round(grand - items, 2), "grandTotal": grand, "pieces": sum(x["qty"] for x in lines)},
        "status": "paid" if channel == "walk-in" and payment != "credit" else "due",
    }
    return bill, errors


def restock_candidates(listings, sold_ids, catalog_by_id, festivals, today):
    """Products from this bill that will run out within two weeks, with how many to order."""
    out = []
    for l in listings:
        if l["id"] not in sold_ids or l.get("status") not in ("live", "offline"):
            continue
        pending = l.get("restockPending")
        if pending and (l.get("restockAt") or "")[:10] >= (today - timedelta(days=PENDING_DAYS)).isoformat():
            continue
        s = shoplib.listing_stats(l, today)
        boost, _ = shoplib.festival_now(s["category"], today, festivals)
        f14 = s["weeklyRate"] * 2 * boost
        low = f14 >= 1 and s["stock"] < f14
        if not low and s["stock"] > 2:
            continue
        case = int((catalog_by_id.get(l.get("skuId")) or {}).get("caseSize") or 1)
        need = max(case, math.ceil((max(f14 * 1.5, 3) - s["stock"]) / case) * case)
        out.append({"listingId": l["id"], "skuId": l.get("skuId"), "title": l.get("title"), "stock": s["stock"],
                    "daysCover": round(s["stock"] / (s["weeklyRate"] / 7), 1) if s["weeklyRate"] else None, "qty": need})
    return out


def restock_text(items, catalog_by_id):
    parts = []
    for it in items:
        sku = catalog_by_id.get(it.get("skuId"))
        if sku and int(it.get("qty") or 0) > 0:
            parts.append(f"{int(it['qty'])} piece {(sku.get('aliases') or [sku['name']])[0]}")
    return "Bhaiya, " + ", ".join(parts) + " bhej dena." if parts else ""


# ---------------------------------------------------------------- with storage

def make_bill(tenant, shop, lines_in, *, channel="walk-in", payment="cash", customer=None, order_id=None, by="app",
              record=True, now=None):
    """Save a bill, record the sales (stock goes down) and run auto-restock. Returns (bill, restock)."""
    now = now or datetime.now(shoplib.IST)
    today = shoplib.today_ist(now)
    listings = {l["id"]: l for l in store.list_listings(tenant, shop["id"])}
    catalog_by_id = {s["id"]: s for s in store.list_skus(tenant)}
    bill, errors = build_bill(shop, lines_in, listings, catalog_by_id, channel=channel, payment=payment,
                              customer=customer, order_id=order_id, check_stock=record)
    if errors:
        raise ValueError("; ".join(errors))
    seq = store.next_shop_bill_seq(tenant, shop["id"])
    bill.update(id=f"{shop['id']}-B{seq:05d}", number=bill_number(shop, seq, today), seq=seq, by=by,
                day=today.isoformat(), createdAt=store.now_iso())
    if record:
        for ln in bill["lines"]:
            sale = shoplib.record_sale(tenant, shop["id"], listings[ln["listingId"]], ln["qty"], ln["price"],
                                       "online" if channel == "online" else "walk-in", order_id or bill["id"], now=now)
            ln["saleId"] = sale["id"]
    store.put_shop_bill(tenant, bill)
    restock = auto_restock(tenant, shop, {ln["listingId"] for ln in bill["lines"]}, today, catalog_by_id)
    if restock:
        bill["restock"] = restock
        store.put_shop_bill(tenant, bill)
    log("shop_bill", shop=shop["id"], bill=bill["number"], channel=channel, total=bill["totals"]["grandTotal"],
        restock=bool(restock))
    return bill, restock


def auto_restock(tenant, shop, sold_ids, today, catalog_by_id=None):
    """Order low products from the wholesaler by themselves (if the shop has auto-restock on)."""
    if shop.get("autoRestock") is False:
        return None
    from . import pipeline   # late import: pipeline imports this module
    catalog_by_id = catalog_by_id or {s["id"]: s for s in store.list_skus(tenant)}
    listings = store.list_listings(tenant, shop["id"])
    seed_fest = _festivals()
    items = restock_candidates(listings, sold_ids, catalog_by_id, seed_fest, today)
    text = restock_text(items, catalog_by_id)
    if not text:
        return None
    order = pipeline.create_inbound(tenant, shop, "text", channel="auto-restock", text=text, intent="restock")
    by_id = {l["id"]: l for l in listings}
    for it in items:
        l = by_id[it["listingId"]]
        l.update(restockPending=order["id"], restockAt=store.now_iso(), restockQty=it["qty"])
        store.put_listing(tenant, l)
    pipeline.dispatch(tenant, order["id"])
    return {"orderId": order["id"], "items": items, "text": text}


def _festivals():
    from .seed import SEED
    return SEED.get("festivals") or []


def void_bill(tenant, shop, bill_id):
    """Cancel a bill: its pieces go back into stock."""
    bill = store.get_shop_bill(tenant, shop["id"], bill_id)
    if not bill:
        raise KeyError(bill_id)
    if bill.get("status") == "void":
        return bill
    today = shoplib.today_ist()
    for ln in bill["lines"]:
        l = store.get_listing(tenant, shop["id"], ln["listingId"])
        if not l:
            continue
        l["stock"] = int(l.get("stock") or 0) + int(ln["qty"])
        if (bill.get("day") or bill.get("createdAt") or "")[:10] == today.isoformat():
            shoplib.add_to_series(l, -int(ln["qty"]), "online" if bill.get("channel") == "online" else "walk-in", today)
        store.put_listing(tenant, l)
    bill.update(status="void", voidedAt=store.now_iso())
    store.put_shop_bill(tenant, bill)
    return bill


def mark_paid(tenant, shop_id, order_id):
    for b in store.list_shop_bills(tenant, shop_id, limit=200):
        if b.get("orderId") == order_id and b.get("status") == "due":
            b.update(status="paid", paidAt=store.now_iso())
            store.put_shop_bill(tenant, b)
            return b
    return None


def summary(bills, today):
    day = today.isoformat()
    out = {"walk-in": {"count": 0, "value": 0}, "online": {"count": 0, "value": 0}, "due": 0}
    for b in bills:
        if b.get("status") == "void" or (b.get("day") or b.get("createdAt") or "")[:10] != day:
            continue
        k = "online" if b.get("channel") == "online" else "walk-in"
        out[k]["count"] += 1
        out[k]["value"] += b["totals"]["grandTotal"]
        if b.get("status") == "due":
            out["due"] += b["totals"]["grandTotal"]
    return out
