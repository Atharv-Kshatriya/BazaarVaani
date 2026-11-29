"""HTTP helpers for API Gateway HTTP API (payload v2) events."""
import base64
import decimal
import json
import re
import time
import traceback


class HttpError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def _default(o):
    if isinstance(o, decimal.Decimal):
        return int(o) if o == o.to_integral_value() else float(o)
    if isinstance(o, (set, frozenset)):
        return list(o)
    if isinstance(o, bytes):
        return base64.b64encode(o).decode()
    raise TypeError(f"not serialisable: {type(o)}")


def dumps(obj):
    return json.dumps(obj, default=_default, ensure_ascii=False)


CORS = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type,x-bazaarvaani-key",
    "access-control-allow-methods": "GET,POST,OPTIONS",
}


def respond(status, body=None, headers=None, raw=None, content_type="application/json"):
    h = {"content-type": content_type, "cache-control": "no-store", **CORS}
    if headers:
        h.update(headers)
    return {
        "statusCode": status,
        "headers": h,
        "body": raw if raw is not None else dumps(body if body is not None else {}),
    }


def ok(body=None):
    return respond(200, body or {"ok": True})


def method(event):
    return (event.get("requestContext", {}).get("http", {}).get("method") or event.get("httpMethod") or "GET").upper()


def path(event):
    return event.get("rawPath") or event.get("path") or "/"


def header(event, name):
    hs = event.get("headers") or {}
    name = name.lower()
    for k, v in hs.items():
        if k.lower() == name:
            return v
    return None


def query(event):
    return event.get("queryStringParameters") or {}


def raw_body(event):
    body = event.get("body") or ""
    if event.get("isBase64Encoded"):
        return base64.b64decode(body)
    return body.encode("utf-8") if isinstance(body, str) else body


def json_body(event, max_bytes=8_000_000):
    raw = raw_body(event)
    if len(raw) > max_bytes:
        raise HttpError(413, "too_large", "Request body is too large.")
    if not raw:
        return {}
    try:
        data = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise HttpError(400, "bad_json", "Request body must be JSON.")
    if not isinstance(data, dict):
        raise HttpError(400, "bad_json", "Request body must be a JSON object.")
    return data


class Router:
    """Tiny path router: add('GET', '/api/orders/{id}', fn)."""

    def __init__(self):
        self.routes = []

    def add(self, verb, pattern, fn):
        regex = "^" + re.sub(r"\{(\w+)\}", r"(?P<\1>[^/]+)", pattern) + "/?$"
        self.routes.append((verb, re.compile(regex), fn))

    def route(self, verb, pattern):
        def deco(fn):
            self.add(verb, pattern, fn)
            return fn
        return deco

    def dispatch(self, event, context=None, **extra):
        verb, p = method(event), path(event)
        if verb == "OPTIONS":
            return respond(204, raw="")
        started = time.time()
        allowed = False
        for v, rx, fn in self.routes:
            m = rx.match(p)
            if not m:
                continue
            allowed = True
            if v != verb:
                continue
            try:
                result = fn(event, **m.groupdict(), **extra)
                if isinstance(result, dict) and "statusCode" in result:
                    return result
                return ok(result)
            except HttpError as e:
                log("http_error", path=p, status=e.status, code=e.code, msg=e.message)
                return respond(e.status, {"error": e.code, "message": e.message})
            except Exception as e:  # noqa: BLE001 - last-resort guard
                log("unhandled", path=p, error=repr(e), trace=traceback.format_exc()[-2000:])
                return respond(500, {"error": "server_error", "message": "Something went wrong on our side. Please try again."})
            finally:
                log("request", method=verb, path=p, ms=int((time.time() - started) * 1000))
        if allowed:
            return respond(405, {"error": "method_not_allowed", "message": f"{verb} is not supported here."})
        return respond(404, {"error": "not_found", "message": "No such endpoint."})


def log(event, **fields):
    try:
        print(dumps({"evt": event, **fields}))
    except Exception:  # pragma: no cover
        print(event, fields)
