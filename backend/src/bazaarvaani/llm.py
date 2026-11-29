"""Amazon Bedrock (Converse API) wrapper with a model fallback chain.

Model ids differ by Region and account, so we try MODEL_ID first and then
FALLBACK_MODEL_IDS, caching the first one that works for the life of the
Lambda container.
"""
import json
import re
import time

from botocore.exceptions import ClientError

from . import config
from .awsclients import bedrock
from .web import log

_working = {"text": None, "image": None}
_RETRYABLE = {"ThrottlingException", "ServiceUnavailableException", "ModelNotReadyException",
              "InternalServerException", "ModelTimeoutException"}
_TRY_NEXT = {"ValidationException", "AccessDeniedException", "ResourceNotFoundException",
             "ModelErrorException", "UnrecognizedClientException"} | _RETRYABLE


class LLMUnavailable(Exception):
    pass


def candidates(needs_image=False):
    ids = [config.MODEL_ID] + [m for m in config.FALLBACK_MODEL_IDS if m != config.MODEL_ID]
    if needs_image:
        ids = [m for m in ids if not any(t in m for t in config.TEXT_ONLY_MODELS)]
    cached = _working["image" if needs_image else "text"]
    if cached in ids:
        ids.remove(cached)
        ids.insert(0, cached)
    return ids


def converse(system, messages, max_tokens=1500, temperature=0.1, tools=None, needs_image=False):
    """Returns (response, model_id). Raises LLMUnavailable if every model fails."""
    errors = []
    for model in candidates(needs_image):
        kwargs = {
            "modelId": model,
            "system": [{"text": system}],
            "messages": messages,
            "inferenceConfig": {"maxTokens": max_tokens, "temperature": temperature},
        }
        if tools:
            kwargs["toolConfig"] = tools
        for attempt in range(2):
            t0 = time.time()
            try:
                resp = bedrock().converse(**kwargs)
                _working["image" if needs_image else "text"] = model
                log("bedrock_ok", model=model, ms=int((time.time() - t0) * 1000),
                    usage=resp.get("usage"))
                return resp, model
            except ClientError as e:
                code = e.response.get("Error", {}).get("Code", "")
                errors.append(f"{model}: {code}")
                log("bedrock_error", model=model, code=code, msg=str(e)[:300])
                if code in _RETRYABLE and attempt == 0:
                    time.sleep(0.6)
                    continue
                if code in _TRY_NEXT:
                    break
                raise
            except Exception as e:  # network etc.
                errors.append(f"{model}: {e!r}")
                log("bedrock_exception", model=model, error=repr(e)[:300])
                break
    raise LLMUnavailable("; ".join(errors[-4:]))


def text_of(resp):
    parts = resp.get("output", {}).get("message", {}).get("content", [])
    return "".join(p.get("text", "") for p in parts if "text" in p)


def extract_json(text):
    """Pull the first JSON object out of a model reply (handles ```json fences)."""
    if not text:
        raise ValueError("empty model reply")
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    start = text.find("{")
    if start < 0:
        raise ValueError("no JSON object in reply")
    depth, in_str, esc = 0, False, False
    for i in range(start, len(text)):
        c = text[i]
        if in_str:
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = False
            continue
        if c == '"':
            in_str = True
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return json.loads(text[start:i + 1])
    raise ValueError("unterminated JSON in reply")


def ask_json(system, user_content, max_tokens=1500, needs_image=False):
    resp, model = converse(system, [{"role": "user", "content": user_content}],
                           max_tokens=max_tokens, needs_image=needs_image)
    return extract_json(text_of(resp)), model
