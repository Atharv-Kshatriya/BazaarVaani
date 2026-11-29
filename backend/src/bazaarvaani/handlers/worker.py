"""Async worker: invoked with {tenant, orderId} by the API and the webhook."""
from .. import pipeline
from ..web import log


def handler(event, context):
    tenant, oid = event.get("tenant"), event.get("orderId")
    if not tenant or not oid:
        log("worker_bad_event", payload=str(event)[:300])
        return {"ok": False}
    order = pipeline.process(tenant, oid)
    return {"ok": True, "status": (order or {}).get("status")}
