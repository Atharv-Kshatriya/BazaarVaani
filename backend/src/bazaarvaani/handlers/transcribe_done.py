"""EventBridge target for 'Transcribe Job State Change' events (job names bb-*)."""
from .. import pipeline, store, voice
from ..web import log


def handler(event, context):
    detail = event.get("detail") or {}
    name = detail.get("TranscriptionJobName", "")
    status = detail.get("TranscriptionJobStatus")
    tenant, oid = voice.parse_job_name(name)
    if not tenant:
        return {"ignored": name}
    log("transcribe_event", job=name, status=status)
    if status == "COMPLETED":
        order = pipeline.continue_after_transcript(tenant, oid)
        return {"ok": True, "status": (order or {}).get("status")}
    if status == "FAILED":
        order = store.get_order(tenant, oid)
        if order:
            order.update(status="failed", error=detail.get("FailureReason") or "Transcription failed")
            store.put_order(tenant, order)
    return {"ok": True}
