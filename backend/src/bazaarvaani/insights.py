"""Business insights computed from orders, retailers, catalogue and payments.
Pure functions; mirrored in frontend/assets/js/engine/insights.js."""
from collections import defaultdict
from datetime import datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))


def _dt(s):
    try:
        d = datetime.fromisoformat(s)
        return d if d.tzinfo else d.replace(tzinfo=IST)
    except (TypeError, ValueError):
        return None


def order_value(o, by_id):
    t = (o.get("totals") or {}).get("grandTotal")
    if t is not None:
        return float(t)
    total = 0.0
    for l in o.get("lines") or []:
        s = by_id.get(l.get("skuId"))
        if s:
            total += float(l.get("qty") or 0) * float(s["rate"]) * (1 + float(s["gst"]) / 100)
    return total


def loading_sheet(orders, catalog, day=None):
    """Aggregate billed, not-yet-dispatched orders into a van loading list."""
    by_id = {s["id"]: s for s in catalog}
    pending = [o for o in orders if o.get("status") == "billed" and not o.get("dispatched")]
    rows = defaultdict(lambda: {"qty": 0, "free": 0, "shops": set()})
    stops = defaultdict(list)
    for o in pending:
        stops[o.get("area") or "Other"].append({"orderId": o["id"], "retailer": o.get("retailerName"),
                                                 "amount": order_value(o, by_id), "invoice": (o.get("invoice") or {}).get("number")})
        for l in o.get("lines") or []:
            r = rows[l["skuId"]]
            r["qty"] += float(l.get("qty") or 0)
            r["free"] += float(l.get("freeQty") or 0)
            r["shops"].add(o.get("retailerName"))
    items = []
    for sid, r in rows.items():
        s = by_id.get(sid, {"name": sid, "caseSize": 1, "category": ""})
        total = int(r["qty"] + r["free"])
        case = int(s.get("caseSize") or 1)
        items.append({"skuId": sid, "name": s["name"], "category": s.get("category", ""), "pieces": total,
                      "cases": total // case if case > 1 else 0, "loose": total % case if case > 1 else total,
                      "caseSize": case, "shops": len(r["shops"])})
    items.sort(key=lambda x: (x["category"], x["name"]))
    return {"orders": len(pending), "items": items,
            "stops": [{"area": a, "orders": v} for a, v in sorted(stops.items())],
            "value": round(sum(order_value(o, by_id) for o in pending))}


def compute(orders, retailers, catalog, payments=None, now=None):
    now = now or datetime.now(IST)
    by_id = {s["id"]: s for s in catalog}
    today = now.date()
    billed = [o for o in orders if o.get("status") == "billed"]
    # --- today
    todays = [o for o in orders if (_dt(o.get("createdAt")) or now).date() == today]
    todays_billed = [o for o in todays if o.get("status") == "billed"]
    ai_secs = [o.get("aiSeconds") for o in orders if o.get("aiSeconds")]
    # --- trend: last 7 days billed value
    trend = []
    for d in range(6, -1, -1):
        day = today - timedelta(days=d)
        val = sum(order_value(o, by_id) for o in billed if (_dt(o.get("createdAt")) or now).date() == day)
        cnt = sum(1 for o in billed if (_dt(o.get("createdAt")) or now).date() == day)
        trend.append({"date": day.isoformat(), "label": day.strftime("%a"), "value": round(val), "orders": cnt})
    # --- top products (14 days)
    since = now - timedelta(days=14)
    qty = defaultdict(float)
    for o in billed:
        if (_dt(o.get("createdAt")) or now) >= since:
            for l in o.get("lines") or []:
                qty[l["skuId"]] += float(l.get("qty") or 0)
    top = sorted(qty.items(), key=lambda x: -x[1])[:8]
    top_products = [{"skuId": k, "name": by_id.get(k, {}).get("name", k), "pieces": int(v)} for k, v in top]
    # --- quiet shops: overdue vs their own ordering rhythm
    last_by_r = {}
    for o in billed:
        d = _dt(o.get("createdAt"))
        if d and (o["retailerId"] not in last_by_r or d > last_by_r[o["retailerId"]]):
            last_by_r[o["retailerId"]] = d
    quiet = []
    for r in retailers:
        last = last_by_r.get(r["id"]) or _dt(r.get("lastOrderAt"))
        if not last:
            continue
        gap = (now - last).days
        cadence = float(r.get("cadenceDays") or 7)
        if gap >= max(3, cadence * 1.6):
            quiet.append({"retailerId": r["id"], "name": r["name"], "area": r.get("area"), "daysSince": gap,
                          "usualEvery": cadence, "lostValue": round(_avg_order(r["id"], billed, by_id))})
    quiet.sort(key=lambda x: -x["daysSince"] / max(1, x["usualEvery"]))
    # --- stock risk: days of cover from 14-day velocity
    risk = []
    for s in catalog:
        daily = qty.get(s["id"], 0) / 14
        if daily <= 0:
            continue
        cover = float(s.get("stock") or 0) / daily
        if cover < 5:
            risk.append({"skuId": s["id"], "name": s["name"], "stock": int(s.get("stock") or 0),
                         "daysCover": round(cover, 1), "suggestReorder": int(daily * 14 - float(s.get("stock") or 0))})
    risk.sort(key=lambda x: x["daysCover"])
    # --- collections
    total_out = sum(float(r.get("outstanding") or 0) for r in retailers)
    over = [r for r in retailers if r.get("creditLimit") and float(r.get("outstanding") or 0) > float(r["creditLimit"])]
    top_due = sorted(retailers, key=lambda r: -float(r.get("outstanding") or 0))[:6]
    collected_7d = sum(float(p["amount"]) for p in (payments or []) if (_dt(p.get("at")) or now) >= now - timedelta(days=7))
    return {
        "today": {
            "orders": len(todays), "billed": len(todays_billed),
            "value": round(sum(order_value(o, by_id) for o in todays_billed)),
            "pendingReview": sum(1 for o in orders if o.get("status") == "review"),
            "ready": sum(1 for o in orders if o.get("status") == "ready"),
            "avgSecondsToBill": round(sum(ai_secs) / len(ai_secs)) if ai_secs else None,
        },
        "trend": trend,
        "topProducts": top_products,
        "quietShops": quiet[:6],
        "stockRisk": risk[:6],
        "collections": {
            "totalOutstanding": round(total_out), "overLimit": [{"retailerId": r["id"], "name": r["name"],
                                                                  "outstanding": r["outstanding"], "creditLimit": r["creditLimit"]} for r in over],
            "top": [{"retailerId": r["id"], "name": r["name"], "outstanding": r.get("outstanding", 0),
                     "creditLimit": r.get("creditLimit", 0)} for r in top_due if float(r.get("outstanding") or 0) > 0],
            "collected7d": round(collected_7d),
        },
        "channels": _channels(orders),
    }


def _avg_order(rid, billed, by_id):
    vals = [order_value(o, by_id) for o in billed if o.get("retailerId") == rid]
    return sum(vals) / len(vals) if vals else 0


def _channels(orders):
    c = defaultdict(int)
    for o in orders:
        c[o.get("channel") or "whatsapp-text"] += 1
    return dict(c)
