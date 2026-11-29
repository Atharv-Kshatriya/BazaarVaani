"""End-to-end flows through the Lambda handlers with fake AWS."""
import base64
import json

import fakeaws
from fakeaws import AWS, bedrock_json, bedrock_text, bedrock_tool

from bazaarvaani import config, pipeline, store
from bazaarvaani.handlers import api, scheduled, transcribe_done, webhook, worker


def call(method, path, body=None, key="demo", qs=None, headers=None):
    ev = {"rawPath": path, "requestContext": {"http": {"method": method}},
          "headers": {"x-bazaarvaani-key": key, **(headers or {})}, "queryStringParameters": qs or {},
          "body": json.dumps(body) if body is not None else None}
    res = api.handler(ev, None)
    return res["statusCode"], json.loads(res["body"]) if res["body"] else None


def listing(rid, sku_id):
    return next(l for l in store.list_listings("demo", rid) if l.get("skuId") == sku_id)


def test_demo_session_and_bootstrap():
    code, data = call("POST", "/api/session", {"key": "demo"})
    assert code == 200 and data["profile"]["name"] == "Rangrez Wholesale"
    code, data = call("GET", "/api/bootstrap")
    assert code == 200 and len(data["catalog"]) == 28 and len(data["retailers"]) == 10
    assert data["network"]["safetyBuffer"] == 3 and len(data["customers"]) == 10
    assert call("GET", "/api/bootstrap", key="wrong")[0] == 401


def test_restock_bill_learn_alias_and_shop_stock_goes_up():
    call("POST", "/api/session", {"key": "demo"})
    AWS.bedrock_script.append(bedrock_json({
        "intent": "order", "language": "hi",
        "items": [{"phrase": "rayon kurti M size dus", "sku": "KURTI-RAYON", "qty": 10, "unit": "pc", "variant": "M", "confidence": 0.95},
                  {"phrase": "co ord set paanch", "sku": "CO-ORD-SET", "qty": 5, "unit": "pc", "variant": None, "confidence": 0.9},
                  {"phrase": "phulkari wali", "sku": None, "qty": 6, "unit": "pc", "confidence": 0.2}],
        "repeat_last": False, "question": None}))
    code, data = call("POST", "/api/inbound", {"retailerId": "R01", "kind": "text",
                                               "text": "rayon kurti M size dus, co ord set paanch, chhe phulkari wali"})
    oid = data["order"]["id"]
    o = store.get_order("demo", oid)
    assert o["status"] == "review" and o["ai"]["engine"] == "bedrock"
    assert [(l["skuId"], l["qty"], l["variant"]) for l in o["lines"]] == [("KURTI-RAYON", 10, "M"), ("CO-ORD-SET", 5, None)]
    assert o["unmatched"][0]["phrase"] == "phulkari wali"
    lines = [{"skuId": l["skuId"], "qty": l["qty"], "phrase": l["phrase"], "variant": l["variant"]} for l in o["lines"]]
    lines.append({"skuId": "DUPATTA-CHIFFON", "qty": 6, "phrase": "phulkari wali", "edited": True})
    code, data = call("POST", f"/api/orders/{oid}/update",
                      {"lines": lines, "unmatched": [], "learn": [{"phrase": "phulkari wali", "skuId": "DUPATTA-CHIFFON"}]})
    assert code == 200 and data["order"]["status"] == "ready"
    assert store.get_retailer("demo", "R01")["aliases"]["phulkari wali"] == "DUPATTA-CHIFFON"
    kurti_before = listing("R01", "KURTI-RAYON")["stock"]
    code, data = call("POST", f"/api/orders/{oid}/confirm")
    bill = data["order"]
    assert bill["status"] == "billed" and bill["invoice"]["number"].startswith("RGZ/")
    # BazaarVaani: the shop's stock went up by itself, and a new product waits to be published
    assert listing("R01", "KURTI-RAYON")["stock"] == kurti_before + 10
    coord = listing("R01", "CO-ORD-SET")
    assert coord["stock"] == 5 and coord["status"] == "draft"
    assert any(c["new"] for c in bill["stockIn"])
    msgs = store.thread("demo", "R01")
    assert msgs[-1]["kind"] == "bill" and "stock" in msgs[-1]["text"] and msgs[-1]["mediaKey"]
    link = data["link"].split("#/bill/")[1].split("/")
    assert call("GET", f"/api/public/bill/{link[0]}/{link[1]}/{link[2]}", key="")[0] == 200
    assert call("GET", f"/api/public/bill/{link[0]}/{link[1]}/nottoken", key="")[0] == 400


def test_rules_fallback_reads_sizes():
    call("POST", "/api/session", {"key": "demo"})
    _, data = call("POST", "/api/inbound", {"retailerId": "R03", "kind": "text",
                                            "text": "kolhapuri ek darjan aath number, das jodi slipper"})
    o = store.get_order("demo", data["order"]["id"])
    assert o["ai"]["engine"] == "rules"
    assert [(l["skuId"], l["qty"], l.get("variant")) for l in o["lines"]] == [("KOLHAPURI", 12, "8"), ("SLIPPER-EVA", 10, None)]


def test_voice_restock_through_transcribe_and_eventbridge():
    call("POST", "/api/session", {"key": "demo"})
    _, data = call("POST", "/api/inbound", {"retailerId": "R01", "kind": "voice", "sampleId": "S1"})
    oid = data["order"]["id"]
    o = store.get_order("demo", oid)
    assert o["status"] == "transcribing" and "samples/S1.mp3" in AWS.s3
    job = o["input"]["transcribeJob"]
    AWS.s3[f"transcripts/demo/{oid}.json"] = json.dumps({"results": {"transcripts": [{"transcript":
        "Rayon kurti M size dus piece aur L size dus piece, do darjan oxidised jhumke."}]}}).encode()
    AWS.transcribe_jobs[job]["TranscriptionJobStatus"] = "COMPLETED"
    transcribe_done.handler({"detail": {"TranscriptionJobName": job, "TranscriptionJobStatus": "COMPLETED"}}, None)
    o = store.get_order("demo", oid)
    assert [(l["skuId"], l["qty"], l.get("variant")) for l in o["lines"]] == [
        ("KURTI-RAYON", 10, "M"), ("KURTI-RAYON", 10, "L"), ("JHUMKA-OXI", 24, None)]


def test_sale_by_voice_is_logged_on_the_shop_side():
    call("POST", "/api/session", {"key": "demo"})
    before = listing("R01", "KURTI-RAYON")["stock"]
    _, data = call("POST", "/api/inbound", {"retailerId": "R01", "kind": "text",
                                            "text": "Aaj do rayon kurti 599 wali bik gayi aur ek jodi jhumke 199 ke, cash mein."})
    o = store.get_order("demo", data["order"]["id"])
    assert o["kind"] == "sale" and o["status"] == "logged"
    assert [(r["title"], r["qty"], r["price"]) for r in o["sales"]] == [("Rayon printed kurti", 2, 599),
                                                                       ("Oxidised jhumka earrings", 1, 199)]
    assert listing("R01", "KURTI-RAYON")["stock"] == before - 2
    assert "bikri likh li" in store.thread("demo", "R01")[-1]["text"]
    # the wholesaler's inbox does not show shop-side actions
    _, inbox = call("GET", "/api/orders")
    assert o["id"] not in [x["id"] for x in inbox["orders"]]
    _, mine = call("GET", "/api/orders", qs={"shop": "R01"})
    assert o["id"] in [x["id"] for x in mine["orders"]]


def test_cloud_studio_photo_to_live_listing():
    call("POST", "/api/session", {"key": "demo"})
    AWS.bedrock_script.append(lambda kw: (_assert_image(kw), bedrock_json({
        "title": "Teal cotton Anarkali kurti", "category": "Ethnic wear", "colors": ["Teal"], "material": "Cotton",
        "occasion": "festive", "description_en": "Flared cotton Anarkali with a printed yoke.",
        "description_hi": "प्रिंटेड योक वाली कॉटन अनारकली।", "price": 799, "sizes": ["M", "L", "XL"],
        "catalog_match": "Cotton Anarkali kurti"}))[1])
    img = base64.b64encode(b"\x89PNG fake product photo").decode()
    code, data = call("POST", "/api/inbound", {"retailerId": "R01", "kind": "product", "text": "Naya maal, 749 rupaye",
                                               "mediaBase64": img, "mediaType": "image/png"})
    o = store.get_order("demo", data["order"]["id"])
    assert o["kind"] == "listing" and o["studio"]["backgroundRemoved"] is True
    l = store.get_listing("demo", "R01", o["listingId"])
    assert l["title"] == "Teal cotton Anarkali kurti" and l["price"] == 749 and l["status"] == "draft"   # spoken price wins
    assert l["photo"]["studio"] in AWS.s3 and AWS.s3[l["photo"]["studio"]] == b"PNG-CUTOUT"
    assert AWS.canvas_calls[0]["modelId"] == config.STUDIO_MODEL_ID
    # publish with stock; buffer of 3 means 2 can be sold online
    code, data = call("POST", f"/api/shops/R01/listings/{l['id']}", {"stock": 5, "status": "live"})
    assert code == 200
    _, m = call("GET", "/api/market", qs={"shop": "R01"})
    item = next(i for i in m["items"] if i["id"] == l["id"])
    assert item["available"] == 2 and item["photo"]["studio"]


def test_cloud_studio_keeps_photo_when_canvas_unavailable():
    call("POST", "/api/session", {"key": "demo"})
    AWS.canvas_ok = False
    img = base64.b64encode(b"\xff\xd8\xff product").decode()
    code, data = call("POST", "/api/shops/R02/studio", {"imageBase64": img, "mediaType": "image/jpeg",
                                                         "caption": "kundan set 1199"})
    assert code == 200
    l = data["listing"]
    assert l["studioMeta"]["engine"] == "rules" and l["studioMeta"]["backgroundRemoved"] is False
    assert l["title"] == "Kundan necklace set" and l["price"] == 1199 and l["photo"]["studio"] is None


def _assert_image(kw):
    assert "image" in kw["messages"][0]["content"][0]


def test_customer_order_shop_packs_by_voice_rider_batches():
    call("POST", "/api/session", {"key": "demo"})
    l = listing("R01", "JHUMKA-OXI")
    stock = l["stock"]
    _, m = call("GET", "/api/market")
    slot = m["slots"][0]
    code, data = call("POST", "/api/market/orders", {"customerId": "C03", "shopId": "R01", "via": "shop-qr",
                                                     "lines": [{"listingId": l["id"], "qty": 2}], "slot": slot})
    assert code == 200
    o = data["order"]
    assert o["status"] == "placed" and o["totals"]["grandTotal"] == o["totals"]["items"] + 15
    assert o["commissionPct"] == 0 and o["shopEarns"] == o["totals"]["items"]
    assert listing("R01", "JHUMKA-OXI")["stock"] == stock - 2
    assert "Naya BazaarVaani order" in store.thread("demo", "R01")[-1]["text"]
    # too many for the safety buffer
    code, err = call("POST", "/api/market/orders", {"customerId": "C03", "shopId": "R01",
                                                    "lines": [{"listingId": l["id"], "qty": 500}], "slot": slot})
    assert code == 400 and "left online" in err["message"]
    # the shopkeeper says it is packed (WhatsApp text through the same pipeline)
    _, data = call("POST", "/api/inbound", {"retailerId": "R01", "kind": "text", "text": "Online wala order pack ho gaya"})
    assert store.get_order("demo", data["order"]["id"])["kind"] == "ready"
    assert store.get_customer_order("demo", o["id"])["status"] == "packed"
    _, b = call("GET", "/api/market/batches", qs={"date": slot["date"]})
    assert any(o["id"] in t["orders"] for s in b["slots"] for t in s["trips"])
    _, adv = call("POST", f"/api/market/orders/{o['id']}/advance")
    assert adv["order"]["status"] == "out"


def test_shop_home_and_restock_from_suggestions():
    call("POST", "/api/session", {"key": "demo"})
    code, data = call("GET", "/api/shops/R01/home")
    h = data["home"]
    assert code == 200 and h["credit"]["eligible"] and h["dead"] and h["reorder"]
    assert all("series" not in l for l in data["listings"])
    r = h["reorder"][0]
    code, data = call("POST", "/api/shops/R01/restock", {"items": [{"skuId": x["skuId"], "qty": x["suggest"]} for x in h["reorder"][:3]]})
    o = store.get_order("demo", data["order"]["id"])
    assert [(l["skuId"], l["qty"]) for l in o["lines"]] == [(x["skuId"], x["suggest"]) for x in h["reorder"][:3]]
    code, data = call("POST", "/api/shops/R01/credit/apply", {"amount": h["credit"]["limit"]})
    assert data["application"]["status"] == "sent to partner"


def test_shop_munim_answers_from_shop_data():
    call("POST", "/api/session", {"key": "demo"})
    code, data = call("POST", "/api/shops/R01/assistant", {"messages": [{"role": "user", "text": "Kaunsa maal nahi bik raha?"}]})
    assert code == 200 and data["tools"] == ["dead_stock"] and "Cotton nighty" in data["reply"]
    AWS.bedrock_script.append(lambda kw: (_assert_facts(kw), bedrock_text("Neha ji, 4 cheezein mangwa lijiye."))[1])
    code, data = call("POST", "/api/shops/R01/assistant", {"messages": [{"role": "user", "text": "Kya mangwana chahiye?"}]})
    assert data["tools"] == ["shop_facts"] and data["reply"].startswith("Neha ji")


def _assert_facts(kw):
    text = kw["messages"][-1]["content"][0]["text"]
    assert text.startswith("FACTS:") and "reorder" in text and "Kya mangwana" in text


def test_question_gets_answered_not_billed():
    call("POST", "/api/session", {"key": "demo"})
    AWS.bedrock_script.append(bedrock_json({"intent": "query", "items": [], "question": "what is my balance?"}))
    AWS.bedrock_script.append(bedrock_text("Hi Ankita, your balance is ₹31,000."))
    _, data = call("POST", "/api/inbound", {"retailerId": "R05", "kind": "text", "text": "What is my balance?"})
    o = store.get_order("demo", data["order"]["id"])
    assert o["status"] == "answered" and "31,000" in o["answer"]


def test_photo_list_uses_textract_and_vision():
    call("POST", "/api/session", {"key": "demo"})
    AWS.textract_text = "Double bedsheet - 10\nWall clock - 4"
    AWS.bedrock_script.append(lambda kw: (_assert_image(kw), bedrock_json({"intent": "order", "items": [
        {"phrase": "Double bedsheet - 10", "sku": "BEDSHEET-DOUBLE", "qty": 10, "unit": "pc", "confidence": 0.93}],
        "transcript": "Double bedsheet - 10"}))[1])
    img = base64.b64encode(b"\xff\xd8\xff fake jpeg").decode()
    _, data = call("POST", "/api/inbound", {"retailerId": "R04", "kind": "image", "mediaBase64": img, "mediaType": "image/jpeg"})
    o = store.get_order("demo", data["order"]["id"])
    assert o["kind"] == "order" and o["lines"][0]["skuId"] == "BEDSHEET-DOUBLE"


def test_model_fallback_chain():
    call("POST", "/api/session", {"key": "demo"})
    AWS.bedrock_script.append(fakeaws.ClientError({"Error": {"Code": "ValidationException"}}, "Converse"))
    AWS.bedrock_script.append(bedrock_json({"intent": "order", "items": [
        {"phrase": "das jhumke", "sku": "JHUMKA-OXI", "qty": 10, "unit": "pc", "confidence": 0.97}]}))
    _, data = call("POST", "/api/inbound", {"retailerId": "R02", "kind": "text", "text": "das jhumke"})
    o = store.get_order("demo", data["order"]["id"])
    assert o["ai"]["engine"] == "bedrock" and o["ai"]["model"] == config.FALLBACK_MODEL_IDS[0]


def test_owner_assistant_tools_and_fallback():
    call("POST", "/api/session", {"key": "demo"})
    AWS.bedrock_script.append(bedrock_tool("top_outstanding", {"limit": 3}))
    AWS.bedrock_script.append(bedrock_text("Sabse zyada baaki: Saree Sadan ₹51,200."))
    code, data = call("POST", "/api/assistant", {"messages": [{"role": "user", "text": "sabse zyada baaki kiska hai?"}]})
    assert code == 200 and data["tools"] == ["top_outstanding"] and "Saree Sadan" in data["reply"]
    code, data = call("POST", "/api/assistant", {"messages": [{"role": "user", "text": "kaun si dukaan chup ho gayi?"}]})
    assert "Saree Sadan" in data["reply"]


def test_wholesaler_insights_and_payment():
    call("POST", "/api/session", {"key": "demo"})
    _, data = call("GET", "/api/insights")
    ins = data["insights"]
    assert any(q["name"] == "Saree Sadan" for q in ins["quietShops"])
    assert any(r["name"] == "Saree Sadan" for r in ins["collections"]["overLimit"])
    _, data = call("POST", "/api/retailers/R04/payment", {"amount": 2000, "mode": "upi"})
    assert data["retailer"]["outstanding"] == 2200


def test_whatsapp_webhook_routes_shop_messages():
    ev = {"rawPath": "/webhook/whatsapp", "requestContext": {"http": {"method": "GET"}},
          "queryStringParameters": {"hub.mode": "subscribe", "hub.verify_token": config.WA_VERIFY_TOKEN, "hub.challenge": "42"}}
    assert webhook.handler(ev, None)["body"] == "42"
    payload = {"entry": [{"changes": [{"value": {
        "metadata": {"phone_number_id": "123"},
        "contacts": [{"wa_id": "917000010001", "profile": {"name": "Neha"}}],
        "messages": [{"id": "wamid.1", "from": "917000010001", "type": "text",
                      "text": {"body": "rayon kurti XL bees piece bhej do"}}]}}]}]}
    ev = {"rawPath": "/webhook/whatsapp", "requestContext": {"http": {"method": "POST"}}, "headers": {},
          "body": json.dumps(payload)}
    assert webhook.handler(ev, None)["statusCode"] == 200
    assert webhook.handler(ev, None)["statusCode"] == 200   # retried delivery is ignored
    orders = [o for o in store.list_orders("demo") if o.get("channel") == "whatsapp-text" and not o.get("seeded")]
    assert len(orders) == 1 and [(l["skuId"], l["qty"], l["variant"]) for l in orders[0]["lines"]] == [("KURTI-RAYON", 20, "XL")]
    assert store.get_retailer("demo", "R01")["waVerified"] is True


def test_worker_and_morning_brief():
    call("POST", "/api/session", {"key": "demo"})
    assert worker.handler({}, None)["ok"] is False
    assert "Van loading" in scheduled.handler({}, None)["brief"]


def test_signup_creates_isolated_tenant():
    code, data = call("POST", "/api/signup", {"name": "Om Sai Agencies", "stateCode": "27"}, key="")
    assert code == 200
    _, boot = call("GET", "/api/bootstrap", key=data["key"])
    assert boot["profile"]["name"] == "Om Sai Agencies" and boot["retailers"] == []


# ---------------------------------------------------------------- AWS Free plan: everything on Bedrock

def test_voice_note_heard_by_bedrock_speech_model_free_plan():
    """No Amazon Transcribe: Voxtral on Bedrock hears the note synchronously."""
    call("POST", "/api/session", {"key": "demo"})
    AWS.speech_text = "Rayon kurti M size 10 piece aur L size 10 piece, 2 darjan oxidised jhumke."
    _, data = call("POST", "/api/inbound", {"retailerId": "R01", "kind": "voice", "sampleId": "S1"})
    o = store.get_order("demo", data["order"]["id"])
    assert not AWS.transcribe_jobs, "Transcribe must not be used when Bedrock hears the note"
    assert o["input"]["speechModel"] == config.SPEECH_MODEL_IDS[0]
    call_kw = AWS.speech_calls[0]
    body = json.loads(call_kw["body"])
    audio = body["messages"][0]["content"][0]
    assert audio["type"] == "input_audio" and audio["input_audio"]["format"] == "mp3"
    assert [(l["skuId"], l["qty"], l.get("variant")) for l in o["lines"]] == [
        ("KURTI-RAYON", 10, "M"), ("KURTI-RAYON", 10, "L"), ("JHUMKA-OXI", 24, None)]


def test_captionless_list_photo_read_by_bedrock_when_textract_unavailable():
    call("POST", "/api/session", {"key": "demo"})
    AWS.textract_ok = False
    AWS.bedrock_script.append(lambda kw: (_assert_image(kw), bedrock_text("Double bedsheet - 10\nWall clock - 4"))[1])
    AWS.bedrock_script.append(lambda kw: (_assert_image(kw), bedrock_json({"intent": "order", "items": [
        {"phrase": "Double bedsheet - 10", "sku": "BEDSHEET-DOUBLE", "qty": 10, "unit": "pc", "confidence": 0.93}]}))[1])
    img = base64.b64encode(b"\xff\xd8\xff another fake jpeg").decode()
    _, data = call("POST", "/api/inbound", {"retailerId": "R04", "kind": "image", "mediaBase64": img, "mediaType": "image/jpeg"})
    o = store.get_order("demo", data["order"]["id"])
    assert o["kind"] == "order" and o["lines"][0]["skuId"] == "BEDSHEET-DOUBLE"
    assert "Wall clock - 4" in o["ai"]["ocr"]          # Bedrock's OCR reused by the reader, no second OCR call
    assert len(AWS.bedrock_calls) == 2


def test_translation_falls_back_to_bedrock_without_amazon_translate():
    from bazaarvaani import voice
    AWS.translate_ok = False
    AWS.bedrock_script.append(bedrock_text("बिल तैयार है: ₹4,200"))
    assert voice.translate("Bill ready: ₹4,200", "mr") == "बिल तैयार है: ₹4,200"
    AWS.bedrock_script.append(bedrock_text("दुसरा"))
    voice.translate("Second", "mr")
    assert AWS.translate_calls == ["mr"], "a denied Translate is not retried in the same container"


def test_storefront_voice_search_uses_bedrock_speech():
    call("POST", "/api/session", {"key": "demo"})
    AWS.speech_text = "jhumke 300 ke andar"
    audio = base64.b64encode(b"RIFF....WAVEfmt fake").decode()
    code, data = call("POST", "/api/voice-search", {"audioBase64": audio, "mime": "audio/wav"})
    assert code == 200 and data["text"] == "jhumke 300 ke andar" and data["model"] == config.SPEECH_MODEL_IDS[0]
    assert json.loads(AWS.speech_calls[0]["body"])["messages"][0]["content"][0]["input_audio"]["format"] == "wav"
    AWS.speech_text = None
    code, data = call("POST", "/api/voice-search", {"audioBase64": audio, "mime": "audio/wav"})
    assert code == 503
    assert call("POST", "/api/voice-search", {"audioBase64": audio}, key="wrong")[0] == 401


def test_storefront_listing_exposes_sku_for_photos():
    call("POST", "/api/session", {"key": "demo"})
    code, data = call("GET", "/api/market")
    assert code == 200 and all(i.get("skuId") for i in data["items"])


# ---------------------------------------------------------------- shop billing runs the stock

def test_walk_in_bill_is_a_tax_invoice_and_lowers_stock():
    call("POST", "/api/session", {"key": "demo"})
    kurti, jhumka = listing("R01", "KURTI-RAYON"), listing("R01", "JHUMKA-OXI")
    code, data = call("POST", "/api/shops/R01/bills", {"payment": "upi", "customer": {"name": "Pooja", "phone": "9000000001"},
                      "lines": [{"listingId": kurti["id"], "qty": 2}, {"listingId": jhumka["id"], "qty": 1, "price": 179}]})
    assert code == 200, data
    b = data["bill"]
    assert b["kind"] == "tax-invoice" and b["number"].startswith("NF/") and b["number"].endswith("/0001")
    assert b["channel"] == "walk-in" and b["status"] == "paid" and b["customer"]["name"] == "Pooja"
    kl = next(x for x in b["lines"] if x["listingId"] == kurti["id"])
    assert kl["gstRate"] == 5.0 and abs(kl["taxable"] + kl["tax"] - kl["amount"]) < 0.02
    jl = next(x for x in b["lines"] if x["listingId"] == jhumka["id"])
    assert jl["gstRate"] == 3.0 and jl["amount"] == 179
    assert b["totals"]["cgst"] == b["totals"]["sgst"] and b["totals"]["grandTotal"] == round(kl["amount"] + 179)
    assert listing("R01", "KURTI-RAYON")["stock"] == kurti["stock"] - 2
    assert listing("R01", "JHUMKA-OXI")["stock"] == jhumka["stock"] - 1
    _, bills = call("GET", "/api/shops/R01/bills")
    assert bills["bills"][0]["id"] == b["id"] and bills["summary"]["walk-in"]["count"] == 1
    # unregistered shop -> bill of supply; and you cannot bill more than is in stock
    other = listing("R02", "JHUMKA-OXI")
    code, data = call("POST", "/api/shops/R02/bills", {"lines": [{"listingId": other["id"], "qty": 1}]})
    assert code == 200 and data["bill"]["kind"] == "bill-of-supply" and data["bill"]["totals"]["gst"] == 0
    code, data = call("POST", "/api/shops/R02/bills", {"lines": [{"listingId": other["id"], "qty": 9999}]})
    assert code == 400 and "in stock" in data["message"]


def test_bill_that_runs_stock_low_restocks_from_the_wholesaler_by_itself():
    call("POST", "/api/session", {"key": "demo"})
    l = listing("R01", "KURTI-RAYON")
    sell = int(l["stock"]) - 1
    code, data = call("POST", "/api/shops/R01/bills", {"lines": [{"listingId": l["id"], "qty": sell}]})
    assert code == 200 and data["restock"], data
    r = data["restock"]
    assert r["items"][0]["listingId"] == l["id"] and r["items"][0]["qty"] >= 1
    wo = store.get_order("demo", r["orderId"])
    assert wo["retailerId"] == "R01" and wo["channel"] == "auto-restock" and "bhej dena" in wo["input"]["text"]
    assert listing("R01", "KURTI-RAYON")["restockPending"] == r["orderId"]
    # selling again doesn't send a second order while the first is pending
    code, data = call("POST", "/api/shops/R01/bills", {"lines": [{"listingId": l["id"], "qty": 1}]})
    assert code == 200 and not data["restock"]
    # the wholesaler confirms -> stock comes back and the flag clears
    pipeline.process("demo", r["orderId"])
    call("POST", f"/api/orders/{r['orderId']}/confirm", {})
    after = listing("R01", "KURTI-RAYON")
    assert after["stock"] >= r["items"][0]["qty"] and "restockPending" not in after
    # with auto-restock off, nothing is sent
    call("POST", "/api/shops/R01/autorestock", {"on": False})
    l2 = listing("R01", "JHUMKA-OXI")
    code, data = call("POST", "/api/shops/R01/bills", {"lines": [{"listingId": l2["id"], "qty": int(l2["stock"])}]})
    assert code == 200 and not data["restock"]


def test_online_order_gets_its_bill_automatically_and_is_paid_on_delivery():
    call("POST", "/api/session", {"key": "demo"})
    l = listing("R01", "KURTI-ANARKALI")
    _, m = call("GET", "/api/market", qs={"shop": "R01"})
    slot = m["slots"][0]
    code, data = call("POST", "/api/market/orders", {"customerId": "C03", "shopId": "R01", "payment": "cod",
                      "slot": {"date": slot["date"], "index": slot["index"]}, "lines": [{"listingId": l["id"], "qty": 1, "variant": "M"}]})
    assert code == 200, data
    o = data["order"]
    assert o["billNumber"].startswith("NF/")
    bill = store.get_shop_bill("demo", "R01", o["billId"])
    assert bill["channel"] == "online" and bill["status"] == "due" and bill["payment"] == "cod" and bill["orderId"] == o["id"]
    assert listing("R01", "KURTI-ANARKALI")["stock"] == l["stock"] - 1   # lowered once, by the order
    for _ in range(3):
        call("POST", f"/api/market/orders/{o['id']}/advance", {})
    assert store.get_shop_bill("demo", "R01", o["billId"])["status"] == "paid"
    code, data = call("POST", f"/api/shops/R01/bills/{o['billId']}/void", {})
    assert code == 400


def test_void_bill_puts_stock_back_and_voice_sale_makes_a_bill():
    call("POST", "/api/session", {"key": "demo"})
    l = listing("R03", "KOLHAPURI")
    _, data = call("POST", "/api/shops/R03/bills", {"lines": [{"listingId": l["id"], "qty": 2}]})
    bid = data["bill"]["id"]
    code, data = call("POST", f"/api/shops/R03/bills/{bid}/void", {})
    assert code == 200 and data["bill"]["status"] == "void"
    assert listing("R03", "KOLHAPURI")["stock"] == l["stock"]
    _, inb = call("POST", "/api/inbound", {"retailerId": "R01", "kind": "text", "text": "Aaj do rayon kurti 599 wali bik gayi, cash mein."})
    o = store.get_order("demo", inb["order"]["id"])
    assert o["kind"] == "sale" and o["billNumber"].startswith("NF/")
    assert "Bill NF/" in store.thread("demo", "R01")[-1]["text"]
