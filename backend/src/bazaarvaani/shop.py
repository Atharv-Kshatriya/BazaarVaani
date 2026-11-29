"""The shop side: stock that updates itself, sales logged by voice, dead-stock
and reorder signals, trending searches, and a credit offer built from real
sales. Pure analysis functions are mirrored in frontend/assets/js/engine/shop.js.

Every listing carries a 90-day daily sales series (index 0 = the series' end
day), split walk-in / online, so analysis needs no extra queries.
"""
import math
import re
from datetime import datetime, timedelta, timezone

from . import matcher, store
from .web import log

IST = timezone(timedelta(hours=5, minutes=30))
DAYS = 90
DEAD_DAYS = 60


# ---------------------------------------------------------------- dates & series

def today_ist(now=None):
    return (now or datetime.now(IST)).astimezone(IST).date()


def _date(s):
    return datetime.fromisoformat(s).date() if isinstance(s, str) else s


def aligned(listing, today):
    """Series shifted so index 0 is `today` (days with no data become 0)."""
    s = listing.get("series") or {}
    walk = list(s.get("walkin") or [0] * DAYS)
    onl = list(s.get("online") or [0] * DAYS)
    end = _date(s.get("end")) if s.get("end") else today
    shift = (today - end).days
    if shift > 0:
        walk = ([0] * shift + walk)[:DAYS]
        onl = ([0] * shift + onl)[:DAYS]
    return [int(x) for x in walk] + [0] * (DAYS - len(walk)), [int(x) for x in onl] + [0] * (DAYS - len(onl))


def add_to_series(listing, qty, channel, today):
    walk, onl = aligned(listing, today)
    (onl if channel == "online" else walk)[0] += int(qty)
    listing["series"] = {"end": today.isoformat(), "walkin": walk, "online": onl}


def price_of(listing):
    return round(float(listing.get("price") or 0) * (1 - float(listing.get("discountPct") or 0) / 100))


# ---------------------------------------------------------------- analysis

def listing_stats(l, today):
    walk, onl = aligned(l, today)
    total = [a + b for a, b in zip(walk, onl)]
    price = float(l.get("price") or 0)
    sold7, sold30, sold90 = sum(total[:7]), sum(total[:30]), sum(total)
    last = next((i for i, q in enumerate(total) if q), None)
    listed = _date(l["listedAt"][:10]) if l.get("listedAt") else today - timedelta(days=DAYS)
    age = (today - listed).days
    since = last if last is not None else min(age, DAYS)
    weeks = [sum(total[w * 7:(w + 1) * 7]) for w in range(4)]
    weekly_rate = 0.4 * weeks[0] + 0.3 * weeks[1] + 0.2 * weeks[2] + 0.1 * weeks[3]
    return {
        "listingId": l["id"], "title": l.get("title"), "category": l.get("category"), "skuId": l.get("skuId"),
        "stock": int(l.get("stock") or 0), "price": price, "sold7": sold7, "sold30": sold30, "sold90": sold90,
        "online30": sum(onl[:30]), "value30": sold30 * price, "daysSinceSale": since, "weeklyRate": round(weekly_rate, 2),
        "dead": since >= DEAD_DAYS and int(l.get("stock") or 0) > 0 and age >= DEAD_DAYS,
        "status": l.get("status"), "unit": l.get("unit", "pc"),
    }


def festival_now(category, today, festivals, horizon=14):
    """Biggest seasonal boost for a category in the next `horizon` days."""
    best = (1.0, None)
    for f in festivals or []:
        for d in range(horizon):
            day = today + timedelta(days=d)
            md = day.strftime("%m-%d")
            fr, to = f["from"], f["to"]
            inside = fr <= md <= to if fr <= to else (md >= fr or md <= to)
            if inside:
                b = float((f.get("boost") or {}).get(category, 1.0))
                if b > best[0]:
                    best = (b, f["name"])
                break
    return best


def shop_trend(shop, listings, searches, catalog):
    stocked = {l.get("skuId") for l in listings}
    out = []
    for s in searches or []:
        growth = round(100 * (s["count"] - s["prev"]) / max(1, s["prev"]))
        if s.get("category") not in (shop.get("categories") or []):
            continue
        m = catalog.match(s["term"]) if catalog else []
        sku = m[0][0]["id"] if m and m[0][1] >= 0.6 else None
        out.append({"term": s["term"], "count": s["count"], "growthPct": growth, "skuId": sku,
                    "stocked": bool(sku and sku in stocked)})
    out.sort(key=lambda x: (-x["growthPct"], -x["count"]))
    return out[:5]


def credit_offer(shop, stats, weekly, network, wholesale_bills90):
    """Indicative working-capital offer from the shop's own data. The lender
    (an NBFC partner) makes the final decision and carries the risk."""
    sales30 = sum(w["walkin"] + w["online"] for w in weekly[:4]) if weekly else 0
    prev30 = sum(w["walkin"] + w["online"] for w in weekly[4:8]) if weekly else 0
    weeks_active = sum(1 for w in weekly if w["walkin"] + w["online"] > 0)
    consistency = weeks_active / max(1, len(weekly))
    growth = (sales30 - prev30) / prev30 if prev30 else 0
    limit_w = float(shop.get("creditLimit") or 0)
    out_w = float(shop.get("outstanding") or 0)
    use = out_w / limit_w if limit_w else 0
    stock_value = sum(s["stock"] * s["price"] for s in stats)
    dead_value = sum(s["stock"] * s["price"] for s in stats if s["dead"])
    dead_ratio = dead_value / stock_value if stock_value else 0
    pay_score = 1.0 if use < 0.6 else (0.5 if use < 0.9 else 0.0)
    score = round(40 * consistency + 20 * max(0, min(1, 0.5 + growth)) + 20 * pay_score
                  + 10 * max(0, 1 - 2 * dead_ratio) + 10 * min(1, wholesale_bills90 / 6))
    limit = int(min(200000, 0.5 * sales30 * score / 100) // 5000 * 5000)
    eligible = score >= 55 and limit >= 5000
    fee_pct = float(network.get("creditFeePct") or 1.5)

    def grade(ok, mid):
        return "good" if ok else ("ok" if mid else "weak")
    factors = [
        {"label": "Sales every week", "detail": f"{weeks_active} of {len(weekly)} weeks had sales", "grade": grade(consistency >= 0.9, consistency >= 0.6)},
        {"label": "Sales trend", "detail": f"Last 4 weeks ₹{round(sales30):,} vs ₹{round(prev30):,} before", "grade": grade(growth >= 0, growth >= -0.15)},
        {"label": "Pays the wholesaler", "detail": f"Using {round(use * 100)}% of the ₹{round(limit_w):,} credit line", "grade": grade(use < 0.6, use < 0.9)},
        {"label": "Stock that sells", "detail": f"{round(dead_ratio * 100)}% of stock value has not sold in {DEAD_DAYS} days", "grade": grade(dead_ratio < 0.15, dead_ratio < 0.3)},
        {"label": "Buys regularly", "detail": f"{wholesale_bills90} wholesale bills in 90 days", "grade": grade(wholesale_bills90 >= 6, wholesale_bills90 >= 3)},
    ]
    return {"eligible": eligible, "score": score, "limit": limit if eligible else 0, "days": int(network.get("creditDays") or 14),
            "feePct": fee_pct, "fee": round((limit if eligible else 0) * fee_pct / 100), "partner": network.get("creditPartner"),
            "sales30": round(sales30), "factors": factors}


def analyze(shop, listings, catalog_list, customer_orders, searches, festivals, network, wholesale_orders, now=None):
    """Everything the shop's home screen needs, from data already loaded."""
    now = now or datetime.now(IST)
    today = today_ist(now)
    catalog = matcher.Catalog(catalog_list) if catalog_list else None
    by_sku = {s["id"]: s for s in catalog_list or []}
    stats = [listing_stats(l, today) for l in listings]
    # weekly revenue, last 8 weeks (index 0 = this week)
    weekly = []
    for w in range(8):
        walk = onl = 0.0
        for l in listings:
            a, b = aligned(l, today)
            p = float(l.get("price") or 0)
            walk += sum(a[w * 7:(w + 1) * 7]) * p
            onl += sum(b[w * 7:(w + 1) * 7]) * p
        weekly.append({"week": w, "walkin": round(walk), "online": round(onl)})
    # reorder suggestions: two weeks of forecast demand vs stock
    reorder, fast = [], []
    for s in stats:
        boost, fest = festival_now(s["category"], today, festivals)
        f14 = s["weeklyRate"] * 2 * boost
        s["forecast14"] = round(f14, 1)
        s["daysCover"] = round(s["stock"] / (s["weeklyRate"] / 7), 1) if s["weeklyRate"] else None
        if s["status"] in ("live", "offline") and f14 >= 1 and s["stock"] < f14:
            sku = by_sku.get(s["skuId"]) or {}
            case = int(sku.get("caseSize") or 1)
            need = max(case, math.ceil((f14 * 1.5 - s["stock"]) / case) * case)
            reorder.append({**s, "suggest": need, "festival": fest, "boost": boost})
    reorder.sort(key=lambda x: (x["daysCover"] if x["daysCover"] is not None else 999))
    fast = sorted([s for s in stats if s["sold30"]], key=lambda x: -x["value30"])[:5]
    dead = sorted([s for s in stats if s["dead"]], key=lambda x: -(x["stock"] * x["price"]))
    today_orders = [o for o in customer_orders if o.get("shopId") == shop["id"] and (o.get("createdAt") or "")[:10] == today.isoformat()]
    to_pack = [o for o in customer_orders if o.get("shopId") == shop["id"] and o.get("status") == "placed"]
    walk0 = sum(aligned(l, today)[0][0] for l in listings)
    walk0v = sum(aligned(l, today)[0][0] * float(l.get("price") or 0) for l in listings)
    sales30 = sum(w["walkin"] + w["online"] for w in weekly[:4])
    online30 = sum(w["online"] for w in weekly[:4])
    bills90 = sum(1 for o in wholesale_orders if o.get("retailerId") == shop["id"] and o.get("status") == "billed"
                  and (o.get("createdAt") or "")[:10] >= (today - timedelta(days=90)).isoformat())
    market = shop.get("market") or {}
    since = market.get("since")
    free_until = None
    commission = int(network.get("commissionPct") or 12)
    if since:
        d = _date(since)
        m = d.month - 1 + int(network.get("commissionFreeMonths") or 3)
        free_until = d.replace(year=d.year + m // 12, month=m % 12 + 1)
        if today < free_until:
            commission = 0
    return {
        "shop": shop,
        "today": {"walkinUnits": walk0, "walkinValue": round(walk0v), "onlineOrders": len(today_orders),
                  "onlineValue": round(sum(_order_items_value(o) for o in today_orders)), "toPack": len(to_pack)},
        "kpis": {"sales30": round(sales30), "sales30Prev": round(sum(w["walkin"] + w["online"] for w in weekly[4:8])),
                 "onlineShare": round(100 * online30 / sales30) if sales30 else 0,
                 "stockValue": round(sum(s["stock"] * s["price"] for s in stats)),
                 "deadValue": round(sum(s["stock"] * s["price"] for s in dead)), "listings": len(stats),
                 "live": sum(1 for s in stats if s["status"] == "live")},
        "weekly": weekly,
        "dead": dead[:6],
        "reorder": reorder[:6],
        "fast": fast,
        "trending": shop_trend(shop, listings, searches, catalog),
        "festival": next(({"name": r["festival"], "boost": r["boost"]} for r in reorder if r.get("festival")), None),
        "credit": credit_offer(shop, stats, weekly, network, bills90),
        "commission": {"pct": commission, "freeUntil": free_until.isoformat() if free_until else None},
    }


def _order_items_value(o):
    return sum(float(l.get("price") or 0) * float(l.get("qty") or 0) for l in o.get("lines") or [])


# ---------------------------------------------------------------- sales by voice

PRICE_RE = re.compile(r"(?:₹|rs\.?\s*)?(\d{2,5})\s*(?:wali|wala|wale|waali|ke|ki|ka|rs|rupaye|rupay|rupees|rupee|₹|वाली|वाला|के|की|रुपये)\b", re.I)
SALE_NOISE = {"aaj", "abhi", "cash", "mein", "me", "upi", "paytm", "online", "bik", "bika", "biki", "bike", "gaya",
              "gayi", "gaye", "becha", "bechi", "beche", "diya", "di", "sold", "today", "hua", "hui", "आज", "बिक", "गया",
              "गई", "गयी", "बेचा", "बेची", "कैश", "में"}


def listing_catalog(listings, catalog_list):
    by_sku = {s["id"]: s for s in catalog_list or []}
    pseudo = []
    for l in listings:
        sku = by_sku.get(l.get("skuId")) or {}
        pseudo.append({"id": l["id"], "name": l.get("title") or sku.get("name", ""), "brand": "",
                       "aliases": list(sku.get("aliases") or []), "caseSize": sku.get("caseSize", 1), "unit": l.get("unit")})
    return matcher.Catalog(pseudo)


def parse_sale(text, listings, catalog_list):
    """'do rayon kurti 599 wali bik gayi, ek jodi jhumke 199 ke' ->
    [{listing, qty, price}]; prices said aloud override the listed price."""
    prices = [int(m.group(1)) for m in PRICE_RE.finditer(matcher.normalize(text))]
    clean = PRICE_RE.sub(" ", matcher.normalize(text))
    clean = " ".join(w for w in clean.split() if w not in SALE_NOISE)
    cat = listing_catalog(listings, catalog_list)
    parsed = matcher.local_parse(clean, cat)
    by_id = {l["id"]: l for l in listings}
    out = []
    for i, it in enumerate(parsed["items"]):
        l = by_id.get(it.get("sku"))
        if not l:
            continue
        qty = matcher.to_pieces(float(it.get("qty") or 1), it.get("unit"), cat.get(l["id"]) or {})
        spoken = prices[i] if i < len(prices) else None
        out.append({"listing": l, "qty": int(qty), "price": spoken or price_of(l), "phrase": it.get("phrase"),
                    "variant": it.get("variant")})
    return out


def record_sale(tenant, shop_id, listing, qty, price, channel="walk-in", order_id=None, now=None):
    today = today_ist(now)
    add_to_series(listing, qty, channel, today)
    listing["stock"] = max(0, int(listing.get("stock") or 0) - int(qty))
    listing["lastSoldAt"] = store.now_iso()
    store.put_listing(tenant, listing)
    return store.add_sale(tenant, {"shopId": shop_id, "listingId": listing["id"], "title": listing.get("title"),
                                   "qty": int(qty), "price": float(price), "amount": float(price) * int(qty),
                                   "channel": channel, "orderId": order_id})


def stock_in(tenant, shop, order, catalog):
    """A confirmed wholesale bill adds stock to the shop's listings, creating
    offline listings for new products (shown in the shop app to publish)."""
    listings = {l.get("skuId"): l for l in store.list_listings(tenant, shop["id"])}
    changes = []
    for line in order.get("lines") or []:
        sku = catalog.get(line["skuId"]) or {}
        qty = int(float(line.get("qty") or 0) + float(line.get("freeQty") or 0))
        l = listings.get(line["skuId"])
        if not l:
            n = len(listings) + 1
            l = {"id": f"{shop['id']}-{store.new_id()[-6:]}", "shopId": shop["id"], "skuId": sku.get("id"),
                 "title": sku.get("name"), "category": sku.get("category"),
                 "price": int(round(float(sku.get("mrp") or 0) * 0.9 / 10) * 10 - 1), "mrp": sku.get("mrp"),
                 "stock": 0, "sizes": sku.get("sizes") or [], "colors": sku.get("colors") or [], "unit": sku.get("unit", "pc"),
                 "art": sku.get("art"), "status": "draft", "listedAt": store.now_iso(), "studio": False,
                 "description": "", "discountPct": 0, "photo": None, "series": {}}
            listings[line["skuId"]] = l
        l["stock"] = int(l.get("stock") or 0) + qty
        l["lastStockInAt"] = store.now_iso()
        for k in ("restockPending", "restockAt", "restockQty"):
            l.pop(k, None)
        store.put_listing(tenant, l)
        changes.append({"listingId": l["id"], "title": l["title"], "added": qty, "stock": l["stock"], "new": l["status"] == "draft"})
    log("stock_in", shop=shop["id"], lines=len(changes))
    return changes
