"""Two chatbots on Amazon Bedrock:

1. answer_retailer(): replies to a shop owner's WhatsApp question
   ("Maggi ka rate?", "mera kitna baaki hai?") from live data.
2. owner_chat(): "Munim-ji", the distributor's assistant. Uses Bedrock tool
   use so every number comes from the database, never from the model.
"""
import json

from . import insights, llm, matcher
from .billing import inr
from .replies import first_name
from .web import log

LANG_NAMES = {"hi": "Hinglish (Hindi in Roman script)", "en": "English", "mr": "Marathi", "gu": "Gujarati",
              "pa": "Punjabi", "bn": "Bengali", "ta": "Tamil", "te": "Telugu", "kn": "Kannada", "ml": "Malayalam"}


# ---------------------------------------------------------------- retailer Q&A

def retailer_facts(question, retailer, catalog_list, profile):
    cat = matcher.Catalog(catalog_list)
    mentioned = []
    q = matcher.normalize(question)
    for chunk in [q] + q.split(" aur "):
        for s, sc, _ in cat.match(chunk, retailer.get("aliases"), top=3):
            if sc >= 0.7 and s["id"] not in [m["id"] for m in mentioned]:
                mentioned.append(s)
    schemes = [f'{s["name"]}: {s["scheme"]["label"]}' for s in catalog_list if s.get("scheme")]
    return {
        "shop": retailer.get("name"), "owner_first_name": first_name(retailer),
        "outstanding_rupees": round(float(retailer.get("outstanding") or 0)),
        "credit_limit_rupees": round(float(retailer.get("creditLimit") or 0)),
        "products_asked": [{"name": s["name"], "price_to_you_incl_gst": round(s["rate"] * (1 + s["gst"] / 100), 2),
                            "mrp": s.get("mrp"), "in_stock": int(s.get("stock") or 0) > 0,
                            "scheme": (s.get("scheme") or {}).get("label")} for s in mentioned[:5]],
        "running_schemes": schemes[:8],
        "delivery": "Orders received before 7 pm are delivered next morning.",
        "distributor": profile.get("name"),
    }


def answer_retailer(question, retailer, catalog_list, profile, lang="hi"):
    facts = retailer_facts(question, retailer, catalog_list, profile)
    system = ("You answer shop owners on WhatsApp for a fashion & lifestyle wholesaler. Use ONLY the FACTS. "
              f"Reply in {LANG_NAMES.get(lang, 'Hinglish')}, warm and short (max 4 lines), address them as "
              "'<first name> ji'. Use ₹ with Indian digit grouping. If a fact is missing, say the owner will call back.")
    try:
        resp, _ = llm.converse(system, [{"role": "user", "content": [
            {"text": f"FACTS: {json.dumps(facts, ensure_ascii=False)}\n\nQUESTION: {question}"}]}],
            max_tokens=350, temperature=0.3)
        text = llm.text_of(resp).strip()
        if text:
            return text, facts
    except llm.LLMUnavailable as e:
        log("retailer_answer_fallback", error=str(e)[:200])
    return fallback_answer(question, facts, lang), facts


def fallback_answer(question, facts, lang):
    q = matcher.normalize(question)
    parts = []
    if any(w in q for w in ("baaki", "baki", "outstanding", "balance", "due", "kitna", "बाकी")):
        parts.append((f"Aapka baaki ₹{inr(facts['outstanding_rupees'])} hai." if lang == "hi"
                      else f"Your outstanding is ₹{inr(facts['outstanding_rupees'])}."))
    for p in facts["products_asked"]:
        parts.append(f"{p['name']}: ₹{inr(p['price_to_you_incl_gst'], True)} (MRP ₹{p['mrp']})"
                     + (f", scheme {p['scheme']}" if p.get("scheme") else "") + ".")
    if "scheme" in q or "offer" in q or "स्कीम" in q:
        if facts["running_schemes"]:
            parts.append(("Chalu schemes: " if lang == "hi" else "Running schemes: ") + "; ".join(facts["running_schemes"][:4]) + ".")
    if not parts:
        parts.append("Owner aapko thodi der mein call karenge." if lang == "hi" else "The owner will call you back shortly.")
    greet = f"{facts['owner_first_name']} ji 🙏\n" if lang == "hi" else f"Hi {facts['owner_first_name']},\n"
    return greet + "\n".join(parts)


# ---------------------------------------------------------------- Munim-ji (owner)

TOOLS = {"tools": [
    {"toolSpec": {"name": "business_summary", "description": "Today's orders, sales value, pending review, outstanding, stock risks, quiet shops.",
                  "inputSchema": {"json": {"type": "object", "properties": {}}}}},
    {"toolSpec": {"name": "retailer_info", "description": "Details for one shop: outstanding, credit limit, last orders. Fuzzy name match.",
                  "inputSchema": {"json": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}}}},
    {"toolSpec": {"name": "top_outstanding", "description": "Shops with the most money due.",
                  "inputSchema": {"json": {"type": "object", "properties": {"limit": {"type": "integer"}}}}}},
    {"toolSpec": {"name": "stock_lookup", "description": "Stock and price for a product (fuzzy) or the low-stock list if no product given.",
                  "inputSchema": {"json": {"type": "object", "properties": {"product": {"type": "string"}}}}}},
    {"toolSpec": {"name": "loading_sheet", "description": "Tomorrow's van loading list: billed but not dispatched, by product and by area.",
                  "inputSchema": {"json": {"type": "object", "properties": {}}}}},
    {"toolSpec": {"name": "orders_list", "description": "Recent orders, optionally filtered by status (review, ready, billed) or shop name.",
                  "inputSchema": {"json": {"type": "object", "properties": {"status": {"type": "string"}, "shop": {"type": "string"},
                                                                             "limit": {"type": "integer"}}}}}},
]}


class DataView:
    """Everything the owner assistant may look at, loaded once per request."""

    def __init__(self, profile, orders, retailers, catalog, payments):
        self.profile, self.orders, self.retailers, self.catalog, self.payments = profile, orders, retailers, catalog, payments
        self.cat = matcher.Catalog(catalog)

    def find_retailer(self, name):
        n = matcher.normalize(name)
        best, score = None, 0
        import difflib
        for r in self.retailers:
            for cand in (r["name"], r.get("owner", ""), r.get("area", "")):
                s = difflib.SequenceMatcher(None, n, matcher.normalize(cand)).ratio()
                if n and n in matcher.normalize(cand):
                    s = max(s, 0.9)
                if s > score:
                    best, score = r, s
        return best if score >= 0.45 else None

    def run(self, tool, args):
        args = args or {}
        if tool == "business_summary":
            ins = insights.compute(self.orders, self.retailers, self.catalog, self.payments)
            return {"today": ins["today"], "outstanding_total": ins["collections"]["totalOutstanding"],
                    "over_credit_limit": ins["collections"]["overLimit"], "stock_risk": ins["stockRisk"][:4],
                    "quiet_shops": ins["quietShops"][:4], "top_products_14d": ins["topProducts"][:5]}
        if tool == "retailer_info":
            r = self.find_retailer(args.get("name", ""))
            if not r:
                return {"error": "No shop by that name."}
            mine = [o for o in self.orders if o.get("retailerId") == r["id"]][:5]
            return {"shop": r["name"], "owner": r.get("owner"), "area": r.get("area"), "phone": r.get("phone"),
                    "outstanding": r.get("outstanding"), "credit_limit": r.get("creditLimit"),
                    "orders_every_days": r.get("cadenceDays"),
                    "recent_orders": [{"date": o.get("createdAt", "")[:10], "status": o.get("status"),
                                       "value": round(insights.order_value(o, self.cat.by_id))} for o in mine]}
        if tool == "top_outstanding":
            lim = int(args.get("limit") or 5)
            rs = sorted(self.retailers, key=lambda r: -float(r.get("outstanding") or 0))[:lim]
            return [{"shop": r["name"], "outstanding": r.get("outstanding"), "credit_limit": r.get("creditLimit")} for r in rs]
        if tool == "stock_lookup":
            p = args.get("product")
            if p:
                ms = self.cat.match(p, top=3)
                return [{"name": s["name"], "stock": s.get("stock"), "rate_excl_gst": s["rate"], "gst": s["gst"],
                         "mrp": s.get("mrp"), "scheme": (s.get("scheme") or {}).get("label")} for s, sc, _ in ms if sc > 0.5]
            return insights.compute(self.orders, self.retailers, self.catalog, self.payments)["stockRisk"]
        if tool == "loading_sheet":
            ls = insights.loading_sheet(self.orders, self.catalog)
            return {"orders": ls["orders"], "value": ls["value"], "items": ls["items"][:30],
                    "areas": [s["area"] for s in ls["stops"]]}
        if tool == "orders_list":
            out = self.orders
            if args.get("status"):
                out = [o for o in out if o.get("status") == args["status"]]
            if args.get("shop"):
                r = self.find_retailer(args["shop"])
                out = [o for o in out if r and o.get("retailerId") == r["id"]]
            return [{"id": o["id"], "shop": o.get("retailerName"), "status": o.get("status"),
                     "date": o.get("createdAt", "")[:16], "value": round(insights.order_value(o, self.cat.by_id))}
                    for o in out[: int(args.get("limit") or 8)]]
        return {"error": f"unknown tool {tool}"}


def owner_chat(messages, view):
    """messages: [{role: user|assistant, text}] -> (reply, tools_used)"""
    system = (f"You are Munim-ji, the AI munim (accounts clerk) of {view.profile.get('name')}, a fashion & lifestyle wholesaler in "
              f"{view.profile.get('address', 'India')}. Reply in the owner's language (Hindi, Hinglish or English). "
              "Always call a tool for any number, shop, stock or order fact; never guess numbers. Keep answers short and "
              "scannable, use ₹ with Indian digit grouping (₹1,23,456). Suggest one useful next action when relevant.")
    convo = []
    for m in messages[-12:]:
        if m.get("text"):
            convo.append({"role": "assistant" if m.get("role") == "assistant" else "user", "content": [{"text": m["text"]}]})
    while convo and convo[0]["role"] != "user":
        convo.pop(0)
    used = []
    try:
        for _ in range(5):
            resp, _model = llm.converse(system, convo, max_tokens=700, temperature=0.2, tools=TOOLS)
            msg = resp["output"]["message"]
            convo.append(msg)
            calls = [c["toolUse"] for c in msg.get("content", []) if "toolUse" in c]
            if resp.get("stopReason") != "tool_use" or not calls:
                return llm.text_of(resp).strip() or "…", used
            results = []
            for c in calls:
                used.append(c["name"])
                try:
                    data = view.run(c["name"], c.get("input"))
                    results.append({"toolResult": {"toolUseId": c["toolUseId"], "content": [{"json": {"result": data}}]}})
                except Exception as e:  # tool bug should not kill the chat
                    results.append({"toolResult": {"toolUseId": c["toolUseId"], "status": "error",
                                                   "content": [{"text": f"tool failed: {e}"}]}})
            convo.append({"role": "user", "content": results})
        return "Main abhi yeh nahi nikaal paaya, thodi der baad poochhiye.", used
    except llm.LLMUnavailable as e:
        log("owner_chat_fallback", error=str(e)[:200])
        return fallback_owner(messages[-1].get("text", "") if messages else "", view), ["rules"]


def fallback_owner(q, view):
    t = matcher.normalize(q)
    if any(w in t for w in ("baaki", "outstanding", "due", "udhaar", "बाकी", "पैसा")):
        rs = view.run("top_outstanding", {"limit": 5})
        return "Sabse zyada baaki:\n" + "\n".join(f"• {r['shop']}: ₹{inr(r['outstanding'])}" for r in rs)
    if any(w in t for w in ("stock", "maal", "khatam", "स्टॉक")):
        rs = view.run("stock_lookup", {})
        return ("Stock jaldi khatam hoga:\n" + "\n".join(f"• {r['name']}: {r['stock']} pcs ({r['daysCover']} din)" for r in rs)) if rs else "Sab stock theek hai."
    if any(w in t for w in ("loading", "gaadi", "van", "dispatch", "गाड़ी")):
        ls = view.run("loading_sheet", {})
        return f"Kal ki gaadi: {ls['orders']} bill{'' if ls['orders'] == 1 else 's'}, ₹{inr(ls['value'])}. Areas: {', '.join(ls['areas'])}."
    s = view.run("business_summary", {})
    if any(w in t for w in ("quiet", "chup", "band", "gayab", "silent", "nahi aaya", "चुप")):
        qs = s.get("quiet_shops") or []
        if not qs:
            return "Sab dukaanein time pe order kar rahi hain."
        return "Yeh dukaanein chup hain:\n" + "\n".join(
            f"• {q['name']}: {q['daysSince']} din se order nahi (aam taur pe har {q['usualEvery']} din)" for q in qs)
    d = s["today"]
    return (f"Aaj {d['orders']} orders aaye, {d['billed']} bill bane (₹{inr(d['value'])}). "
            f"{d['pendingReview']} check karne baaki. Market mein kul baaki ₹{inr(s['outstanding_total'])}.")


# ---------------------------------------------------------------- shop Munim-ji (BazaarVaani)

def _shop_facts(home):
    keep = ("today", "kpis", "dead", "reorder", "fast", "trending", "festival", "credit", "commission")
    facts = {k: home.get(k) for k in keep}
    facts["shop"] = {k: (home.get("shop") or {}).get(k) for k in ("name", "owner", "area", "categories")}
    for k in ("dead", "reorder", "fast"):
        facts[k] = [{x: r.get(x) for x in ("title", "stock", "price", "sold30", "daysSinceSale", "suggest", "forecast14")}
                    for r in facts.get(k) or []]
    return facts


def shop_chat(messages, home):
    """Munim-ji for the shopkeeper: answers from the shop's own analysis."""
    q = (messages[-1].get("text") if messages else "") or ""
    system = ("You are Munim-ji, the shop assistant inside BazaarVaani for a small fashion & lifestyle shop in Indore. "
              "Answer ONLY from FACTS (sales, stock, dead stock, reorder suggestions, trending searches, credit offer). "
              "Reply in the shopkeeper's language (Hinglish by default), max 5 short lines, use ₹ with Indian grouping. "
              "Suggest one concrete next step in the app when useful.")
    try:
        convo = [{"role": "user" if m.get("role") == "user" else "assistant", "content": [{"text": m.get("text") or ""}]}
                 for m in messages[-6:] if m.get("text")]
        convo[-1]["content"][0]["text"] = f"FACTS: {json.dumps(_shop_facts(home), ensure_ascii=False, default=str)}\n\nQUESTION: {q}"
        resp, model = llm.converse(system, convo, max_tokens=400, temperature=0.3)
        text = llm.text_of(resp).strip()
        if text:
            return {"reply": text, "tools": ["shop_facts"], "model": model}
    except (llm.LLMUnavailable, IndexError) as e:
        log("shop_chat_fallback", error=str(e)[:200])
    return shop_fallback(q, home)


def shop_fallback(q, h):
    t = matcher.normalize(q)
    f = lambda x: f"₹{inr(x)}"
    if any(w in t for w in ("dead", "nahi bik", "pada", "purana", "stuck")):
        d = h["dead"]
        return {"tools": ["dead_stock"], "reply": ("Yeh maal 60+ din se nahi bika:\n" + "\n".join(
            f"• {x['title']}: {x['stock']} pcs ({f(x['stock'] * x['price'])})" for x in d)
            + "\nStock page se 20% sale laga sakti hain.") if d else "Sab maal bik raha hai, koi dead stock nahi."}
    if any(w in t for w in ("mangwa", "reorder", "khatam", "restock", "order kar")):
        r = h["reorder"]
        fest = f" ({h['festival']['name']} chal raha hai)" if h.get("festival") else ""
        return {"tools": ["reorder"], "reply": (f"Agle 2 hafte ke liye yeh mangwa lijiye{fest}:\n" + "\n".join(
            f"• {x['title']}: {x['suggest']} pcs (abhi {x['stock']})" for x in r[:4])) if r else "Abhi stock theek hai."}
    if any(w in t for w in ("loan", "credit", "udhaar", "capital", "paisa chahiye")):
        c = h["credit"]
        return {"tools": ["credit_offer"], "reply": (f"Aapko {f(c['limit'])} tak {c['days']} din ka bina byaaj credit mil sakta hai "
                                                    f"(fee {c['feePct']}%). Money page se apply karein.") if c["eligible"]
                else "Abhi credit offer nahi ban raha. Har hafte bikri aur time pe payment se score badhega."}
    if any(w in t for w in ("trend", "chal raha", "demand", "search", "kya bikega")):
        return {"tools": ["trending"], "reply": "Indore mein abhi yeh dhoondha ja raha hai:\n" + "\n".join(
            f"• {x['term']} (+{x['growthPct']}%)" + ("" if x["stocked"] else " — aapke paas nahi hai") for x in h["trending"])}
    d, k = h["today"], h["kpis"]
    pack = f"{d['toPack']} order pack karne baaki. " if d["toPack"] else ""
    return {"tools": ["today"], "reply": f"Aaj dukaan mein {d['walkinUnits']} piece bike ({f(d['walkinValue'])}), online {d['onlineOrders']} order. "
                                         f"{pack}Pichhle 30 din: {f(k['sales30'])}, online hissa {k['onlineShare']}%."}
