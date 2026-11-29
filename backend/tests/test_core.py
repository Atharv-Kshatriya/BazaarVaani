import json
from datetime import datetime, timedelta, timezone

from bazaarvaani import billing, market, matcher, seed
from bazaarvaani import shop as shoplib

SEED = seed.SEED
CAT = matcher.Catalog(SEED["catalog"])
RET = {r["id"]: r for r in SEED["retailers"]}
IST = timezone(timedelta(hours=5, minutes=30))
NOW = datetime(2026, 11, 27, 9, 30, tzinfo=IST)


def parse(sample_id):
    s = next(x for x in SEED["samples"] if x["id"] == sample_id)
    return matcher.local_parse(s["text"], CAT, RET[s["retailer"]]["aliases"])


def rows(out):
    return [(i["sku"], matcher.to_pieces(i["qty"], i["unit"], CAT.get(i["sku"])), i.get("variant")) for i in out["items"]]


def test_restock_voice_note_with_sizes():
    assert rows(parse("S1")) == [("KURTI-RAYON", 10, "M"), ("KURTI-RAYON", 10, "L"), ("JHUMKA-OXI", 24, None),
                                 ("JUTTI-PUNJABI", 6, "7"), ("SAREE-BANARASI", 2, None)]


def test_devanagari_sizes_are_not_quantities():
    # "आठ नंबर" is a shoe size, "भेज दो" is not a quantity
    assert rows(parse("S2")) == [("KOLHAPURI", 12, "8"), ("SLIPPER-EVA", 10, None), ("SNEAKER-CANVAS", 6, "9")]


def test_handwritten_list_with_sets_and_lengths():
    assert rows(parse("S3")) == [("BEDSHEET-DOUBLE", 10, None), ("CUSHION-COVER-5", 8, None), ("CURTAIN-DOOR", 12, None),
                                 ("WALL-CLOCK", 4, None), ("TABLE-RUNNER", 6, None)]


def test_set_unit_depends_on_product():
    kurti, neck = CAT.get("KURTI-RAYON"), CAT.get("NECKSET-KUNDAN")
    assert matcher.to_pieces(2, "set", kurti) == 10       # 2 size-sets of 5
    assert matcher.to_pieces(2, "set", neck) == 2         # 2 necklace sets


def test_colour_is_a_variant():
    out = matcher.local_parse("das neeli rayon kurti XL", CAT)
    assert rows(out) == [("KURTI-RAYON", 10, "XL · Blue")]


def test_repeat_last_with_change():
    out = parse("S7")
    assert out["repeat_last"] and out["items"][0]["sku"] == "JHUMKA-OXI" and out["items"][0]["change"] == "double"
    last = [{"skuId": "JHUMKA-OXI", "qty": 24}, {"skuId": "PAYAL-OXI", "qty": 12}]
    assert {r["sku"]: r["qty"] for r in billing.apply_repeat(out["items"], last, CAT)} == {"JHUMKA-OXI": 48, "PAYAL-OXI": 12}


def test_question_only():
    out = parse("S8")
    assert out["intent"] == "query" and not out["items"]


def test_gst_by_category_and_piece_value():
    saree = CAT.get("SAREE-BANARASI")
    assert billing.gst_rate(saree, 1428) == 5          # wholesale price per piece <= 2,500
    assert billing.gst_rate(saree, 2999) == 18         # the same saree sold at retail above 2,500
    assert billing.gst_rate(CAT.get("JHUMKA-OXI"), 199) == 3
    assert billing.gst_rate(CAT.get("WALL-CLOCK"), 699) == 18


def test_schemes_and_credit_warning():
    parsed = {"items": [{"sku": "JHUMKA-OXI", "qty": 2, "unit": "dozen", "confidence": 0.95, "phrase": "do darjan jhumke"},
                        {"sku": "BEDSHEET-DOUBLE", "qty": 10, "unit": "pc", "confidence": 0.95, "phrase": "bedsheet"}]}
    o = billing.build_order(parsed, CAT, {**RET["R06"]}, SEED["distributor"])   # Saree Sadan is over its limit
    jh = next(l for l in o["lines"] if l["skuId"] == "JHUMKA-OXI")
    assert jh["qty"] == 24 and jh["freeQty"] == 2 and jh["gst"] == 3
    bed = next(l for l in o["lines"] if l["skuId"] == "BEDSHEET-DOUBLE")
    assert bed["discount"] == round(10 * bed["rate"] * 0.05, 2)
    assert o["totals"]["cgst"] == o["totals"]["sgst"] and o["totals"]["igst"] == 0
    assert any(w["type"] == "credit" for w in o["warnings"]) and o["status"] == "review"


def test_interstate_uses_igst():
    o = billing.build_order({"items": [{"sku": "KOLHAPURI", "qty": 6, "unit": "pc", "confidence": 0.99}]},
                            CAT, {**RET["R03"], "stateCode": "24"}, SEED["distributor"])
    assert o["totals"]["igst"] > 0 and o["totals"]["cgst"] == 0


def test_money_formatting():
    assert billing.inr(1234567) == "12,34,567"
    assert billing.rupees_in_words(1250000) == "Rupees Twelve Lakh Fifty Thousand Only"
    assert billing.invoice_number("RGZ", 42).startswith("RGZ/") and billing.invoice_number("RGZ", 42).endswith("/0042")


# ---------------------------------------------------------------- shop side

def _shop_listings(rid):
    return [l for l in SEED["listings"] if l["shopId"] == rid]


def test_shop_analysis_finds_dead_stock_reorders_trends_and_credit():
    home = shoplib.analyze(RET["R01"], _shop_listings("R01"), SEED["catalog"], SEED["customerOrders"], SEED["searches"],
                           SEED["festivals"], SEED["network"], SEED["history"], now=NOW)
    dead = {d["skuId"] for d in home["dead"]}
    assert {"NIGHTY-COTTON", "SHIRT-MEN-COTTON"} <= dead
    assert home["reorder"] and all(r["suggest"] > 0 for r in home["reorder"])
    coord = next(t for t in home["trending"] if t["term"] == "co-ord set")
    assert coord["stocked"] is False and coord["growthPct"] > 100            # Neha doesn't stock co-ord sets yet
    assert home["festival"]["name"] == "Wedding season"
    c = home["credit"]
    assert c["eligible"] and c["limit"] >= 5000 and c["limit"] % 5000 == 0 and c["days"] == 14
    assert home["commission"]["pct"] == 0                                    # first 3 months on the marketplace


def test_series_realign_after_days_pass():
    l = _shop_listings("R01")[0]
    later = NOW.date() + timedelta(days=3)
    walk, onl = shoplib.aligned(l, later)
    assert walk[3:] == l["series"]["walkin"][:87] and walk[:3] == [0, 0, 0]


def test_sale_by_voice_uses_spoken_prices():
    sale = next(s for s in SEED["samples"] if s["id"] == "S4")
    got = shoplib.parse_sale(sale["text"], _shop_listings("R01"), SEED["catalog"])
    assert [(g["listing"]["skuId"], g["qty"], g["price"]) for g in got] == [("KURTI-RAYON", 2, 599), ("JHUMKA-OXI", 1, 199)]


def test_delivery_slots_and_batches():
    net = SEED["network"]
    s = market.slots(net, NOW.replace(hour=14, minute=50))
    assert s[0]["day"] == "Today" and s[0]["index"] == 2                     # 4-7 pm open until 3 pm
    assert market.slots(net, NOW.replace(hour=15, minute=10))[0]["index"] == 3
    assert market.slots(net, NOW.replace(hour=21, minute=0))[0]["day"] == "Tomorrow"
    custs = {c["id"]: c for c in SEED["customers"]}
    shops = RET
    orders = [{**o, "customerArea": custs[o["customerId"]]["area"], "shopArea": shops[o["shopId"]]["area"],
               "customerName": custs[o["customerId"]]["name"], "shopName": shops[o["shopId"]]["name"]}
              for o in SEED["customerOrders"] if o["slot"]["date"] == "2026-11-27"]
    b = market.batches(orders, net, "2026-11-27")
    trips = b[0]["trips"]
    assert [len(t["orders"]) for t in trips] == [6, 2]
    assert all(t["km"] < t["soloKm"] for t in trips)                          # batching saves distance


def test_safety_buffer_blocks_overselling():
    l = {**_shop_listings("R01")[0], "stock": 4, "status": "live"}
    shop = {**RET["R01"]}
    cust = SEED["customers"][0]
    _, errors = market.build_order({"lines": [{"listingId": l["id"], "qty": 2}]}, {l["id"]: l}, shop, cust,
                                   SEED["network"], {s["id"]: s for s in SEED["catalog"]})
    assert errors and "Only 1" in errors[0]


def test_seed_lexicon_in_sync_with_frontend():
    import os
    root = os.path.join(os.path.dirname(__file__), "..", "..")
    for name in ("seed.json", "lexicon.json"):
        a = json.load(open(os.path.join(root, "backend/src/bazaarvaani/data", name), encoding="utf-8"))
        b = json.load(open(os.path.join(root, "frontend/assets/data", name), encoding="utf-8"))
        assert a == b, f"{name} differs between backend and frontend; run scripts/build_seed.py"
