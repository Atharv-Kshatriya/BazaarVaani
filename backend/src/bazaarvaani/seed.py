"""Creates the demo network (fictional wholesaler 'Rangrez Wholesale') with its
catalogue, retailers and 30 days of order history, so a fresh deployment is
instantly demo-able. Safe to call repeatedly."""
import json
import os
import secrets
from datetime import datetime, timedelta, timezone

from . import billing, config, matcher, store

_HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(_HERE, "data", "seed.json"), encoding="utf-8") as f:
    SEED = json.load(f)

IST = timezone(timedelta(hours=5, minutes=30))


def _shift(iso, now):
    """History in the seed file is anchored to 27 Nov 2026; move it to 'now'."""
    anchor = datetime(2026, 11, 27, 9, 30, tzinfo=IST)
    d = datetime.fromisoformat(iso)
    return (now - (anchor - d)).isoformat(timespec="seconds")


def seed_demo(force=False):
    tenant = config.DEMO_TENANT
    if store.get_profile(tenant) and not force:
        return {"seeded": False, "tenant": tenant}
    now = datetime.now(IST)
    profile = {**SEED["distributor"], "invoicePrefix": "RGZ", "invoiceSeq": 41, "autopilot": False,
               "createdAt": store.now_iso()}
    items = [(store.tpk(tenant), "PROFILE", {**profile, "tenant": tenant})]
    for s in SEED["catalog"]:
        items.append((store.tpk(tenant), f"SKU#{s['id']}", {**s, "active": True}))
    by_r = {}
    for r in SEED["retailers"]:
        r = {**r, "waVerified": False, "createdAt": store.now_iso()}
        if (r.get("market") or {}).get("since"):
            r["market"] = {**r["market"], "since": _shift(r["market"]["since"] + "T09:30:00+05:30", now)[:10]}
        by_r[r["id"]] = r
        items.append((store.tpk(tenant), f"RET#{r['id']}", r))
        items.append((f"PHONE#{r['phone']}", store.tpk(tenant), {"tenant": tenant, "retailerId": r["id"]}))
    catalog = matcher.Catalog(SEED["catalog"])
    seq = 0
    last_at = {}
    for h in sorted(SEED["history"], key=lambda x: x["createdAt"]):
        r = by_r[h["retailerId"]]
        lines, _ = billing.price_lines([{"sku": l["skuId"], "qty": l["qty"], "unit": "pc", "confidence": 0.97,
                                         "phrase": catalog.get(l["skuId"])["name"], "variant": l.get("variant")} for l in h["lines"]], catalog)
        # history must not trip today's stock/credit warnings
        lines, totals, _ = billing.compute(lines, catalog, {**r, "outstanding": 0, "creditLimit": 0}, profile)
        seq += 1
        created = _shift(h["createdAt"], now)
        is_today = created[:10] == now.date().isoformat()
        order = {"id": "0" + h["id"], "tenant": tenant, "retailerId": r["id"], "retailerName": r["name"],
                 "area": r.get("area"), "channel": h["channel"], "status": "billed", "kind": "order",
                 "lines": lines, "totals": totals, "warnings": [], "createdAt": created, "billedAt": created,
                 "aiSeconds": h["aiSeconds"], "dispatched": not is_today, "seeded": True,
                 "invoice": {"number": billing.invoice_number("RGZ", seq), "date": created,
                             "amountInWords": billing.rupees_in_words(totals["grandTotal"]), "by": "history"},
                 "input": {"kind": "voice" if "voice" in h["channel"] else "text", "lang": r.get("lang")}}
        items.append((store.tpk(tenant), f"ORD#{order['id']}", order))
        last_at[r["id"]] = created
    for rid, at in last_at.items():
        by_r[rid]["lastOrderAt"] = at
        items.append((store.tpk(tenant), f"RET#{rid}", by_r[rid]))
    profile["invoiceSeq"] = seq
    items[0] = (store.tpk(tenant), "PROFILE", {**profile, "tenant": tenant})
    items.extend(market_items(tenant, now, by_r))
    store.batch_put(items)
    store.save_key(config.DEMO_KEY, tenant)
    return {"seeded": True, "tenant": tenant, "items": len(items)}


def market_items(tenant, now, shops):
    """Marketplace part of the demo: network settings, listings with their
    90-day sales series (re-anchored to today), customers and orders."""
    pk = store.tpk(tenant)
    out = [(pk, "NETWORK", {**SEED["network"], "launchedOn": _shift(SEED["network"]["launchedOn"] + "T09:30:00+05:30", now)[:10]})]
    today = now.date().isoformat()
    for l in SEED["listings"]:
        l = {**l, "listedAt": _shift(l["listedAt"], now), "series": {**l["series"], "end": today}}
        out.append((pk, f"LST#{l['shopId']}#{l['id']}", l))
    custs = {c["id"]: c for c in SEED["customers"]}
    for c in SEED["customers"]:
        out.append((pk, f"CUST#{c['id']}", c))
    from . import market
    for o in SEED["customerOrders"]:
        created = _shift(o["createdAt"], now)
        c, sh = custs.get(o["customerId"], {}), shops.get(o["shopId"], {})
        slot_date = _shift(o["slot"]["date"] + "T09:30:00+05:30", now)[:10]
        lines = [{**l, "gst": 5 if "JHUMKA" not in l["listingId"] else 3} for l in o["lines"]]
        o = {**o, "createdAt": created, "slot": {**o["slot"], "date": slot_date}, "lines": lines,
             "customerName": c.get("name"), "customerArea": c.get("area"), "shopName": sh.get("name"),
             "shopArea": sh.get("area"), "totals": market.totals(lines, SEED["network"]), "seeded": True}
        out.append((pk, f"CORD#{o['id']}", o))
    return out


def create_tenant(name, owner="", state_code="27", gstin="", phone=""):
    """Self-serve signup: empty distributor with a starter catalogue copy."""
    tenant = "t" + secrets.token_hex(5)
    key = "bb_" + secrets.token_urlsafe(18)
    profile = {"name": name[:80], "owner": owner[:60], "stateCode": state_code, "gstin": gstin, "phone": phone,
               "language": "hi", "creditDays": 15, "invoicePrefix": billing.initials(name), "invoiceSeq": 0,
               "autopilot": False, "isDemo": False, "createdAt": store.now_iso(), "address": ""}
    items = [(store.tpk(tenant), "PROFILE", {**profile, "tenant": tenant})]
    for s in SEED["catalog"]:
        items.append((store.tpk(tenant), f"SKU#{s['id']}", {**s, "active": True, "stock": 0}))
    store.batch_put(items)
    store.save_key(key, tenant)
    return tenant, key
