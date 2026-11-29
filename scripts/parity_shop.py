"""Prints the Lambda's shop analysis for every demo shop as JSON (see parity_shop.mjs)."""
import json
import pathlib
import sys
from datetime import datetime, timedelta, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))
sys.path.insert(0, str(ROOT / "backend" / "tests"))
import fakeaws  # noqa: E402  (store imports boto3; the analysis itself never touches AWS)
fakeaws.install()
from bazaarvaani import intent, market, matcher, retail, shop  # noqa: E402

seed = json.loads((ROOT / "backend/src/bazaarvaani/data/seed.json").read_text())
now = datetime(2026, 11, 27, 9, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))
out = {"shops": {}}
for r in seed["retailers"]:
    h = shop.analyze(r, [l for l in seed["listings"] if l["shopId"] == r["id"]], seed["catalog"], seed["customerOrders"],
                     seed["searches"], seed["festivals"], seed["network"], seed["history"], now=now)
    out["shops"][r["id"]] = {"kpis": h["kpis"], "dead": [x["listingId"] for x in h["dead"]],
                             "reorder": [[x["listingId"], x["suggest"]] for x in h["reorder"]],
                             "credit": [h["credit"]["score"], h["credit"]["limit"], h["credit"]["eligible"]],
                             "trending": [[x["term"], x["stocked"]] for x in h["trending"]]}
s4 = next(s for s in seed["samples"] if s["id"] == "S4")
out["sale"] = [[x["listing"]["id"], x["qty"], x["price"]] for x in shop.parse_sale(s4["text"], [l for l in seed["listings"] if l["shopId"] == "R01"], seed["catalog"])]
out["intents"] = [intent.classify(s["text"], "product" if s["kind"] == "product" else "image" if s["kind"] == "parchi" else s["kind"]) for s in seed["samples"]]
custs = {c["id"]: c for c in seed["customers"]}
shops = {r["id"]: r for r in seed["retailers"]}
orders = [{**o, "customerArea": custs[o["customerId"]]["area"], "shopArea": shops[o["shopId"]]["area"],
           "customerName": custs[o["customerId"]]["name"], "shopName": shops[o["shopId"]]["name"]}
          for o in seed["customerOrders"] if o["slot"]["date"] == "2026-11-27"]
out["batches"] = [[[t["orders"], t["km"]] for t in s["trips"]] for s in market.batches(orders, seed["network"], "2026-11-27")]
cat_by = {c["id"]: c for c in seed["catalog"]}
out["bills"], out["restock"] = {}, {}
for r in seed["retailers"]:
    ls = [l for l in seed["listings"] if l["shopId"] == r["id"]]
    pick = [l for l in ls if int(l.get("stock") or 0) >= 2][:3]
    lines = [{"listingId": l["id"], "qty": 1 + (i % 2), **({"price": 2999} if i == 2 else {})} for i, l in enumerate(pick)]
    bill, errs = retail.build_bill(r, lines, {l["id"]: l for l in ls}, cat_by, payment="upi")
    out["bills"][r["id"]] = [retail.bill_number(r, 7, now.date()), bill["kind"], bill["totals"], [[x["gstRate"], x["taxable"], x["tax"]] for x in bill["lines"]], errs]
    out["restock"][r["id"]] = [[x["listingId"], x["qty"]] for x in retail.restock_candidates(ls, {l["id"] for l in ls}, cat_by, seed["festivals"], now.date())]
print(json.dumps(out))
