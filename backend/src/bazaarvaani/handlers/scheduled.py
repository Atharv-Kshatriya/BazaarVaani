"""08:00 IST morning brief for the distributor (EventBridge schedule -> SNS email)."""
from .. import config, insights, store
from ..awsclients import client
from ..billing import inr
from ..web import log


def brief(tenant):
    p = store.get_profile(tenant) or {}
    orders, rets, skus = store.list_orders(tenant, limit=400), store.list_retailers(tenant), store.list_skus(tenant)
    ins = insights.compute(orders, rets, skus, store.list_payments(tenant))
    ls = insights.loading_sheet(orders, skus)
    lines = [f"Good morning from BazaarVaani — {p.get('name', '')}", "",
             f"Van loading: {ls['orders']} bill{'' if ls['orders'] == 1 else 's'}, ₹{inr(ls['value'])} to deliver ({', '.join(s['area'] for s in ls['stops']) or 'none'}).",
             f"Waiting for your check: {ins['today']['pendingReview']} orders.",
             f"Market outstanding: ₹{inr(ins['collections']['totalOutstanding'])}."]
    if ins["collections"]["overLimit"]:
        lines.append("Over credit limit: " + ", ".join(f"{r['name']} (₹{inr(r['outstanding'])})" for r in ins["collections"]["overLimit"]))
    if ins["quietShops"]:
        lines.append("Gone quiet: " + ", ".join(f"{q['name']} ({q['daysSince']} days)" for q in ins["quietShops"][:4]))
    if ins["stockRisk"]:
        lines.append("Reorder soon: " + ", ".join(f"{s['name']} ({s['daysCover']} days left)" for s in ins["stockRisk"][:4]))
    if config.app_url():
        lines += ["", f"Open BazaarVaani: {config.app_url()}"]
    return "\n".join(lines)


def handler(event, context):
    text = brief(config.DEMO_TENANT)
    if config.OWNER_TOPIC_ARN:
        client("sns").publish(TopicArn=config.OWNER_TOPIC_ARN, Subject="BazaarVaani morning brief", Message=text)
    log("morning_brief", sent=bool(config.OWNER_TOPIC_ARN))
    return {"ok": True, "brief": text}
