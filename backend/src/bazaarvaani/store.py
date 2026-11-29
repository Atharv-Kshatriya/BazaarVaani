"""DynamoDB single-table data access.

Keys
  T#<tenant>        PROFILE                  distributor profile + counters
  T#<tenant>        SKU#<skuId>              catalogue item
  T#<tenant>        RET#<retailerId>         retailer (shop) incl. learned aliases
  T#<tenant>        ORD#<orderId>            order / bill (orderId sorts by time)
  T#<tenant>        MSG#<retailerId>#<ts>    WhatsApp/simulator thread message
  T#<tenant>        PAY#<ts>#<id>            payment received
  PHONE#<e164>      T#<tenant>               routes inbound WhatsApp to a retailer
  KEY#<sha256>      META                     API key -> tenant
  WAMSG#<wamid>     META                     webhook idempotency (TTL)
  T#<tenant>        NETWORK                  marketplace settings for the city
  T#<tenant>        LST#<shopId>#<listingId> shop listing: stock, price, 90-day sales series
  T#<tenant>        SALE#<shopId>#<id>       a logged sale (walk-in or online)
  T#<tenant>        CUST#<customerId>        marketplace customer
  T#<tenant>        CORD#<orderId>           marketplace (customer) order
  T#<tenant>        TREND#<term>             marketplace search counters
"""
import decimal
import hashlib
import json
import random
import string
import time
from datetime import datetime, timedelta, timezone

from boto3.dynamodb.conditions import Key

from .awsclients import table

IST = timezone(timedelta(hours=5, minutes=30))


# ---------------------------------------------------------------- conversion

def to_db(obj):
    return json.loads(json.dumps(obj, default=str), parse_float=decimal.Decimal)


def from_db(obj):
    if isinstance(obj, list):
        return [from_db(x) for x in obj]
    if isinstance(obj, dict):
        return {k: from_db(v) for k, v in obj.items() if k not in ("PK", "SK")}
    if isinstance(obj, decimal.Decimal):
        return int(obj) if obj == obj.to_integral_value() else float(obj)
    return obj


def now_iso():
    return datetime.now(IST).isoformat(timespec="seconds")


def new_id(prefix=""):
    ms = int(time.time() * 1000)
    rnd = "".join(random.choices(string.ascii_lowercase + string.digits, k=4))
    return f"{prefix}{ms:013d}{rnd}"


def tpk(tenant):
    return f"T#{tenant}"


def _query_all(pk, prefix, forward=True, limit=None):
    items, kwargs = [], {"KeyConditionExpression": Key("PK").eq(pk) & Key("SK").begins_with(prefix),
                         "ScanIndexForward": forward}
    while True:
        if limit:
            kwargs["Limit"] = min(limit - len(items), 500)
        resp = table().query(**kwargs)
        items.extend(resp.get("Items", []))
        if "LastEvaluatedKey" not in resp or (limit and len(items) >= limit):
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
    return [from_db(i) for i in items]


def _get(pk, sk):
    item = table().get_item(Key={"PK": pk, "SK": sk}).get("Item")
    return from_db(item) if item else None


def _put(pk, sk, data, **cond):
    table().put_item(Item={"PK": pk, "SK": sk, **to_db(data)}, **cond)


# ---------------------------------------------------------------- tenants & keys

def hash_key(key):
    return hashlib.sha256(("bazaarvaani:" + key).encode()).hexdigest()


def tenant_for_key(key):
    if not key:
        return None
    item = _get(f"KEY#{hash_key(key)}", "META")
    return item.get("tenant") if item else None


def save_key(key, tenant):
    _put(f"KEY#{hash_key(key)}", "META", {"tenant": tenant, "createdAt": now_iso()})


def get_profile(tenant):
    return _get(tpk(tenant), "PROFILE")


def put_profile(tenant, profile):
    _put(tpk(tenant), "PROFILE", {**profile, "tenant": tenant})


def update_profile(tenant, fields):
    prof = get_profile(tenant) or {}
    prof.update(fields)
    put_profile(tenant, prof)
    return prof


def next_invoice_seq(tenant):
    resp = table().update_item(
        Key={"PK": tpk(tenant), "SK": "PROFILE"},
        UpdateExpression="ADD invoiceSeq :one",
        ExpressionAttributeValues={":one": 1},
        ReturnValues="UPDATED_NEW",
    )
    return int(resp["Attributes"]["invoiceSeq"])


# ---------------------------------------------------------------- catalogue

def list_skus(tenant):
    return _query_all(tpk(tenant), "SKU#")


def put_sku(tenant, sku):
    _put(tpk(tenant), f"SKU#{sku['id']}", sku)


def adjust_stock(tenant, sku_id, delta):
    table().update_item(
        Key={"PK": tpk(tenant), "SK": f"SKU#{sku_id}"},
        UpdateExpression="ADD stock :d",
        ExpressionAttributeValues={":d": decimal.Decimal(str(delta))},
    )


# ---------------------------------------------------------------- retailers

def list_retailers(tenant):
    return _query_all(tpk(tenant), "RET#")


def get_retailer(tenant, rid):
    return _get(tpk(tenant), f"RET#{rid}")


def put_retailer(tenant, r):
    _put(tpk(tenant), f"RET#{r['id']}", r)
    if r.get("phone"):
        _put(f"PHONE#{r['phone']}", tpk(tenant), {"tenant": tenant, "retailerId": r["id"]})


def adjust_outstanding(tenant, rid, delta, last_order_at=None):
    expr, vals = "ADD outstanding :d", {":d": decimal.Decimal(str(round(delta, 2)))}
    names = {}
    if last_order_at:
        expr += " SET lastOrderAt = :t"
        vals[":t"] = last_order_at
    table().update_item(Key={"PK": tpk(tenant), "SK": f"RET#{rid}"}, UpdateExpression=expr,
                        ExpressionAttributeValues=vals, **({"ExpressionAttributeNames": names} if names else {}))


def learn_alias(tenant, rid, phrase, sku_id):
    r = get_retailer(tenant, rid)
    if not r:
        return
    aliases = r.get("aliases") or {}
    aliases[phrase.lower().strip()] = sku_id
    r["aliases"] = aliases
    put_retailer(tenant, r)


def retailer_by_phone(phone):
    resp = table().query(KeyConditionExpression=Key("PK").eq(f"PHONE#{phone}"), Limit=1)
    items = resp.get("Items", [])
    return from_db(items[0]) if items else None


# ---------------------------------------------------------------- orders

def put_order(tenant, order):
    order["updatedAt"] = now_iso()
    _put(tpk(tenant), f"ORD#{order['id']}", order)
    return order


def get_order(tenant, oid):
    return _get(tpk(tenant), f"ORD#{oid}")


def list_orders(tenant, limit=200):
    return _query_all(tpk(tenant), "ORD#", forward=False, limit=limit)


def last_billed_order(tenant, rid, exclude=None):
    for o in list_orders(tenant, limit=300):
        if o.get("retailerId") == rid and o.get("status") == "billed" and o.get("id") != exclude:
            return o
    return None


# ---------------------------------------------------------------- threads

def add_message(tenant, rid, direction, kind, text=None, media_key=None, order_id=None, extra=None):
    ts = now_iso()
    msg = {"id": new_id("m"), "retailerId": rid, "dir": direction, "kind": kind, "text": text,
           "mediaKey": media_key, "orderId": order_id, "at": ts, **(extra or {})}
    _put(tpk(tenant), f"MSG#{rid}#{msg['id']}", msg)
    return msg


def thread(tenant, rid, limit=60):
    msgs = _query_all(tpk(tenant), f"MSG#{rid}#", forward=False, limit=limit)
    return list(reversed(msgs))


# ---------------------------------------------------------------- payments

def add_payment(tenant, rid, amount, mode, note=""):
    pid = new_id("p")
    p = {"id": pid, "retailerId": rid, "amount": float(amount), "mode": mode, "note": note, "at": now_iso()}
    _put(tpk(tenant), f"PAY#{pid}", p)
    adjust_outstanding(tenant, rid, -float(amount))
    return p


def list_payments(tenant, limit=200):
    return _query_all(tpk(tenant), "PAY#", forward=False, limit=limit)


# ---------------------------------------------------------------- idempotency

def claim_once(key, ttl_seconds=86400):
    """True the first time a key is seen (webhook retries are ignored)."""
    from botocore.exceptions import ClientError
    try:
        table().put_item(
            Item={"PK": key, "SK": "META", "expiresAt": int(time.time()) + ttl_seconds},
            ConditionExpression="attribute_not_exists(PK)",
        )
        return True
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise


def batch_put(items):
    """items: [(pk, sk, data)]"""
    with table().batch_writer(overwrite_by_pkeys=["PK", "SK"]) as w:
        for pk, sk, data in items:
            w.put_item(Item={"PK": pk, "SK": sk, **to_db(data)})


# ---------------------------------------------------------------- marketplace

def get_network(tenant):
    return _get(tpk(tenant), "NETWORK") or {}


def put_network(tenant, net):
    _put(tpk(tenant), "NETWORK", net)


def list_listings(tenant, shop_id=None):
    return _query_all(tpk(tenant), f"LST#{shop_id}#" if shop_id else "LST#")


def get_listing(tenant, shop_id, lid):
    return _get(tpk(tenant), f"LST#{shop_id}#{lid}")


def put_listing(tenant, listing):
    listing["updatedAt"] = now_iso()
    _put(tpk(tenant), f"LST#{listing['shopId']}#{listing['id']}", listing)
    return listing


def add_sale(tenant, sale):
    sale.setdefault("id", new_id("s"))
    sale.setdefault("at", now_iso())
    _put(tpk(tenant), f"SALE#{sale['shopId']}#{sale['id']}", sale)
    return sale


def list_sales(tenant, shop_id, limit=50):
    return _query_all(tpk(tenant), f"SALE#{shop_id}#", forward=False, limit=limit)


def list_customers(tenant):
    return _query_all(tpk(tenant), "CUST#")


def get_customer(tenant, cid):
    return _get(tpk(tenant), f"CUST#{cid}")


def put_customer_order(tenant, o):
    o["updatedAt"] = now_iso()
    _put(tpk(tenant), f"CORD#{o['id']}", o)
    return o


def get_customer_order(tenant, oid):
    return _get(tpk(tenant), f"CORD#{oid}")


def list_customer_orders(tenant):
    return _query_all(tpk(tenant), "CORD#")


def list_trends(tenant):
    return _query_all(tpk(tenant), "TREND#")


def bump_trend(tenant, term):
    term = (term or "").strip().lower()[:40]
    if not term:
        return
    table().update_item(Key={"PK": tpk(tenant), "SK": f"TREND#{term}"},
                        UpdateExpression="ADD #c :one SET term = :t",
                        ExpressionAttributeNames={"#c": "count"},
                        ExpressionAttributeValues={":one": 1, ":t": term})


# ---------------------------------------------------------------- shop bills (walk-in and online)

def next_shop_bill_seq(tenant, shop_id):
    resp = table().update_item(
        Key={"PK": tpk(tenant), "SK": f"RSEQ#{shop_id}"},
        UpdateExpression="ADD billSeq :one",
        ExpressionAttributeValues={":one": 1},
        ReturnValues="UPDATED_NEW",
    )
    return int(resp["Attributes"]["billSeq"])


def put_shop_bill(tenant, bill):
    bill["updatedAt"] = now_iso()
    _put(tpk(tenant), f"RBILL#{bill['shopId']}#{bill['id']}", bill)
    return bill


def get_shop_bill(tenant, shop_id, bill_id):
    return _get(tpk(tenant), f"RBILL#{shop_id}#{bill_id}")


def list_shop_bills(tenant, shop_id, limit=100):
    return _query_all(tpk(tenant), f"RBILL#{shop_id}#", forward=False, limit=limit)
