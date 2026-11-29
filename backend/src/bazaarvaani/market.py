"""The customer side: a marketplace of nearby shops with same-day delivery in
3-hour slots. Shops are the fulfilment points (no warehouse); riders batch up
to six drops per trip. A safety buffer of 3 units is kept off every listing so
a shop that forgot to log a walk-in sale does not oversell online.
Pure functions are mirrored in frontend/assets/js/engine/market.js.
"""
import math
from datetime import datetime, timedelta, timezone

from . import matcher, shop as shoplib, store

IST = timezone(timedelta(hours=5, minutes=30))
# Rough positions (km east, km north of Rajwada) used only to order stops on a trip.
AREAS = {"Rajwada": (0, 0), "Sarafa": (0.3, 0.2), "Malhar Ganj": (-1.2, 1.0), "Khajrana": (3.4, 2.1),
         "Palasia": (2.0, 1.1), "Vijay Nagar": (4.2, 3.1), "Sapna Sangeeta": (1.4, -1.6), "Bhawarkuan": (1.2, -3.2),
         "Sudama Nagar": (-2.1, -2.2), "Annapurna": (-1.0, -2.6), "Azad Nagar": (2.6, -1.0), "Bengali Square": (4.0, 1.0)}
RIDERS = ["Ramesh", "Sohail", "Gopal", "Imran", "Vinod", "Prakash"]
STATUS_FLOW = ["placed", "packed", "out", "delivered"]


def available(listing, buffer):
    return max(0, int(listing.get("stock") or 0) - int(buffer))


def slot_label(hours):
    f = lambda h: f"{(h - 1) % 12 + 1} {'am' if h < 12 else 'pm'}"
    return f"{f(hours[0])} – {f(hours[1])}"


def slots(net, now=None):
    """Next four open delivery slots. A slot closes 60 minutes before it starts."""
    now = (now or datetime.now(IST)).astimezone(IST)
    out = []
    for day in range(3):
        date = (now + timedelta(days=day)).date()
        for i, hrs in enumerate(net.get("slotHours") or [[10, 13], [13, 16], [16, 19], [19, 22]]):
            start = datetime(date.year, date.month, date.day, hrs[0], tzinfo=IST)
            if start - timedelta(minutes=60) <= now:
                continue
            out.append({"date": date.isoformat(), "index": i, "label": slot_label(hrs),
                        "day": "Today" if day == 0 else ("Tomorrow" if day == 1 else date.strftime("%a %d %b"))})
            if len(out) == 4:
                return out
    return out


def public_shop(r, net):
    m = r.get("market") or {}
    return {"id": r["id"], "name": r["name"], "area": r.get("area"), "owner": r.get("owner"),
            "categories": r.get("categories") or [], "since": m.get("since"), "qr": m.get("qr"), "live": bool(m.get("live"))}


def public_listing(l, net, shop=None):
    return {"id": l["id"], "shopId": l["shopId"], "skuId": l.get("skuId"), "listedAt": l.get("listedAt"),
            "shopName": (shop or {}).get("name"), "area": (shop or {}).get("area"),
            "title": l.get("title"), "category": l.get("category"), "price": shoplib.price_of(l), "mrp": l.get("mrp"),
            "discountPct": l.get("discountPct") or 0, "sizes": l.get("sizes") or [], "colors": l.get("colors") or [],
            "unit": l.get("unit", "pc"), "art": l.get("art"), "photo": l.get("photoUrls"),
            "description": l.get("description") or "", "descriptionHi": l.get("descriptionHi") or "",
            "available": available(l, net.get("safetyBuffer", 3)), "studio": bool(l.get("studio"))}


def browse(listings, retailers, net, catalog_list, q=None, category=None, shop_id=None):
    shops = {r["id"]: r for r in retailers if (r.get("market") or {}).get("live")}
    items = [l for l in listings if l.get("status") == "live" and l["shopId"] in shops]
    if shop_id:
        items = [l for l in items if l["shopId"] == shop_id]
    if category:
        items = [l for l in items if l.get("category") == category]
    scored = []
    if q:
        cat = shoplib.listing_catalog(items, catalog_list)
        ranked = {}
        for sku, score, _ in cat.match(q, top=60):
            ranked[sku["id"]] = score
        words = matcher.core(q).split()
        for l in items:
            text = f"{l.get('title', '')} {l.get('category', '')}".lower()
            word_hit = words and all(w in text for w in words)
            sc = max(ranked.get(l["id"], 0), 0.7 if word_hit else 0)
            if sc >= 0.55:
                scored.append((sc, l))
        scored.sort(key=lambda x: -x[0])
        items = [l for _, l in scored]
    else:
        today = shoplib.today_ist()
        items.sort(key=lambda l: -shoplib.listing_stats(l, today)["sold30"])
    out = [public_listing(l, net, shops[l["shopId"]]) for l in items]
    if not shop_id:
        out = [i for i in out if i["available"] > 0]
    return {"items": out, "shops": [public_shop(r, net) for r in shops.values()]}


def totals(lines, net):
    items = sum(float(l["price"]) * int(l["qty"]) for l in lines)
    fee = float(net.get("platformFee") or 0)
    gst_included = 0.0
    for l in lines:
        g = float(l.get("gst") or 5)
        v = float(l["price"]) * int(l["qty"])
        gst_included += v - v / (1 + g / 100)
    return {"items": round(items), "platformFee": round(fee), "gstIncluded": round(gst_included, 2),
            "grandTotal": round(items + fee)}


def build_order(payload, listings_by_id, shop, customer, net, catalog_by_id, now=None):
    """Validate a cart and return (order, errors). Does not save anything."""
    lines, errors = [], []
    for ln in payload.get("lines") or []:
        l = listings_by_id.get(ln.get("listingId"))
        qty = int(ln.get("qty") or 1)
        if not l or l.get("status") != "live" or l["shopId"] != shop["id"]:
            errors.append(f"{ln.get('listingId')} is not available")
            continue
        if qty > available(l, net.get("safetyBuffer", 3)):
            errors.append(f"Only {available(l, net.get('safetyBuffer', 3))} of {l['title']} left online")
            continue
        price = shoplib.price_of(l)
        sku = catalog_by_id.get(l.get("skuId")) or {}
        gst = 5 if sku.get("gstRule") == "apparel" and price <= 2500 else (18 if sku.get("gstRule") == "apparel" else float(sku.get("gst") or 5))
        lines.append({"listingId": l["id"], "title": l["title"], "qty": qty, "price": price,
                      "variant": ln.get("variant"), "gst": gst})
    slot = payload.get("slot") or {}
    order = {"id": store.new_id("BV"), "customerId": customer["id"], "customerName": customer.get("name"),
             "customerArea": customer.get("area"), "shopId": shop["id"], "shopName": shop["name"], "shopArea": shop.get("area"),
             "lines": lines, "slot": {"date": slot.get("date"), "index": int(slot.get("index") or 0)},
             "status": "placed", "createdAt": store.now_iso(), "via": payload.get("via") or "app",
             "payment": payload.get("payment") or "upi", "totals": totals(lines, net)}
    if not lines:
        errors.append("Cart is empty")
    return order, errors


def commission_for(shop, net, today):
    since = (shop.get("market") or {}).get("since")
    if not since:
        return int(net.get("commissionPct") or 12)
    d = datetime.fromisoformat(since).date()
    m = d.month - 1 + int(net.get("commissionFreeMonths") or 3)
    free_until = d.replace(year=d.year + m // 12, month=m % 12 + 1)
    return 0 if today < free_until else int(net.get("commissionPct") or 12)


def _xy(area):
    return AREAS.get(area or "", (0.0, 0.0))


def _dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1]) * 1.4   # road distance is longer than a straight line


def route(chunk):
    """Greedy nearest-stop route from the hub; a drop only after its pickup."""
    pos, km, stops = (0.0, 0.0), 0.0, []
    picked, todo = set(), {("pick", o["shopId"]) for o in chunk} | {("drop", o["id"]) for o in chunk}
    by_id = {o["id"]: o for o in chunk}
    shop_area = {o["shopId"]: o.get("shopArea") for o in chunk}
    shop_name = {o["shopId"]: o.get("shopName") for o in chunk}
    while todo:
        options = []
        for kind, key in todo:
            if kind == "drop" and by_id[key]["shopId"] not in picked:
                continue
            xy = _xy(shop_area[key]) if kind == "pick" else _xy(by_id[key].get("customerArea"))
            options.append((_dist(pos, xy), kind, key, xy))
        d, kind, key, xy = min(options)
        km += d
        pos = xy
        todo.discard((kind, key))
        if kind == "pick":
            picked.add(key)
            stops.append({"type": "pickup", "shop": shop_name[key], "area": shop_area[key]})
        else:
            o = by_id[key]
            stops.append({"type": "drop", "orderId": key, "customer": o.get("customerName"), "area": o.get("customerArea")})
    return stops, km


def batches(orders, net, date):
    """Group the day's orders into rider trips: per slot, sort orders by
    direction from the city centre, cut into trips of `tripSize`, and route
    each trip nearest-stop-first."""
    size = int(net.get("tripSize") or 6)
    hours = net.get("slotHours") or [[10, 13], [13, 16], [16, 19], [19, 22]]
    out, rider = [], 0
    for i, hrs in enumerate(hours):
        todays = [o for o in orders if (o.get("slot") or {}).get("date") == date and int((o.get("slot") or {}).get("index", -1)) == i
                  and o.get("status") in ("placed", "packed", "out", "delivered")]
        if not todays:
            continue

        def angle(o):
            a, b = _xy(o.get("shopArea")), _xy(o.get("customerArea"))
            return math.atan2((a[1] + b[1]) / 2, (a[0] + b[0]) / 2)
        todays.sort(key=angle)
        trips = []
        for k in range(0, len(todays), size):
            chunk = todays[k:k + size]
            stops, km = route(chunk)
            # without batching: one rider per order, hub -> shop -> customer
            solo = sum(_dist((0.0, 0.0), _xy(o.get("shopArea"))) + _dist(_xy(o.get("shopArea")), _xy(o.get("customerArea")))
                       for o in chunk)
            ready = all(o["status"] in ("packed", "out", "delivered") for o in chunk)
            trips.append({"rider": RIDERS[rider % len(RIDERS)], "orders": [o["id"] for o in chunk], "stops": stops,
                          "pickups": [st for st in stops if st["type"] == "pickup"],
                          "drops": [{"orderId": o["id"], "customer": o.get("customerName"), "area": o.get("customerArea"),
                                     "status": o["status"], "shop": o.get("shopName")} for o in chunk],
                          "km": round(km, 1), "soloKm": round(solo, 1), "ready": ready,
                          "status": "out" if any(o["status"] == "out" for o in chunk) else
                          ("done" if all(o["status"] == "delivered" for o in chunk) else ("ready" if ready else "waiting"))})
            rider += 1
        out.append({"index": i, "label": slot_label(hrs), "orders": len(todays), "trips": trips})
    return out


def next_status(status):
    i = STATUS_FLOW.index(status) if status in STATUS_FLOW else 0
    return STATUS_FLOW[min(i + 1, len(STATUS_FLOW) - 1)]


# ---------------------------------------------------------------- store-backed actions

def place_order(tenant, payload):
    net = store.get_network(tenant)
    shop = store.get_retailer(tenant, payload.get("shopId"))
    customer = store.get_customer(tenant, payload.get("customerId"))
    if not shop or not (shop.get("market") or {}).get("live"):
        return None, ["Shop is not on BazaarVaani"]
    if not customer:
        return None, ["Unknown customer"]
    listings = {l["id"]: l for l in store.list_listings(tenant, shop["id"])}
    catalog_by_id = {s["id"]: s for s in store.list_skus(tenant)}
    order, errors = build_order(payload, listings, shop, customer, net, catalog_by_id)
    if errors:
        return None, errors
    order["commissionPct"] = commission_for(shop, net, shoplib.today_ist())
    order["shopEarns"] = round(order["totals"]["items"] * (1 - order["commissionPct"] / 100))
    for ln in order["lines"]:
        shoplib.record_sale(tenant, shop["id"], listings[ln["listingId"]], ln["qty"], ln["price"], "online", order["id"])
    store.put_customer_order(tenant, order)
    return order, []
