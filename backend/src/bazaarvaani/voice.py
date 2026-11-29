"""Voice notes in, voice replies out, and replies in the shop's own language.

- Speech to text: a Bedrock speech model (Mistral Voxtral) reads the voice note
  directly. This works on the AWS Free plan. Amazon Transcribe is a fallback
  for accounts whose plan includes it.
- Amazon Polly speaks the bill back in Hindi.
- Translation: Amazon Translate when the plan includes it, otherwise Bedrock.
"""
import base64
import json
import re

from . import config
from .awsclients import client, s3
from .web import log

FORMATS = {"ogg": "ogg", "opus": "ogg", "oga": "ogg", "webm": "webm", "mp3": "mp3", "mpeg": "mp3",
           "mp4": "mp4", "m4a": "m4a", "aac": "mp4", "wav": "wav", "amr": "amr", "flac": "flac"}


def media_format(mime_or_ext):
    s = (mime_or_ext or "").lower()
    for k, v in FORMATS.items():
        if k in s:
            return v
    return "ogg"


# ---------------------------------------------------------------- Bedrock speech (Free plan)

SPEECH_PROMPT = (
    "Transcribe this WhatsApp voice note exactly as spoken. The speaker is a shopkeeper in India ordering or "
    "talking about clothes, footwear, jewellery or home textiles, usually in {lang}, Hinglish or English. "
    "Write Hindi words in Roman letters the way they sound (for example: 'do darjan jhumke, M size dus piece'). "
    "Write numbers as digits. Output only the words spoken: no translation, no notes, no quotes. "
    "If there is no speech, output nothing."
)
_speech = {"working": None}          # (model, style) that last worked in this container


def _speech_text(raw):
    """Text from a Voxtral InvokeModel reply (OpenAI chat format, or Mistral's older outputs format)."""
    try:
        data = json.loads(raw)
    except Exception:
        return None
    msg = ((data.get("choices") or [{}])[0] or {}).get("message") or {}
    content = msg.get("content")
    if isinstance(content, list):
        content = "".join(p.get("text", "") for p in content if isinstance(p, dict))
    if content is None and data.get("outputs"):
        content = data["outputs"][0].get("text")
    if content is None and data.get("output", {}).get("message"):
        content = "".join(p.get("text", "") for p in data["output"]["message"].get("content", []))
    return content


def _speech_call(model, style, audio, fmt, prompt):
    br = client("bedrock-runtime")
    if style == "converse":
        resp = br.converse(modelId=model, messages=[{"role": "user", "content": [
            {"audio": {"format": fmt, "source": {"bytes": audio}}}, {"text": prompt}]}],
            inferenceConfig={"maxTokens": 800, "temperature": 0})
        return "".join(p.get("text", "") for p in resp.get("output", {}).get("message", {}).get("content", []))
    b64 = base64.b64encode(audio).decode()
    part = {"type": "input_audio", "input_audio": {"data": b64, "format": fmt} if style == "invoke" else b64}
    body = {"messages": [{"role": "user", "content": [part, {"type": "text", "text": prompt}]}],
            "max_tokens": 800, "temperature": 0}
    resp = br.invoke_model(modelId=model, contentType="application/json", accept="application/json",
                           body=json.dumps(body))
    return _speech_text(resp["body"].read())


def bedrock_transcribe(audio, fmt, lang="hi"):
    """(text, model) from a Bedrock speech model, or (None, errors) if none answered."""
    if not config.SPEECH_MODEL_IDS or not audio:
        return None, ["no speech model configured"]
    prompt = SPEECH_PROMPT.format(lang=config.LANGS.get(lang, config.LANGS["hi"])[0])
    tries = [(m, s) for m in config.SPEECH_MODEL_IDS for s in ("invoke", "invoke_str", "converse")]
    if _speech["working"] in tries:
        tries.remove(_speech["working"])
        tries.insert(0, _speech["working"])
    errors = []
    for model, style in tries:
        try:
            text = _speech_call(model, style, audio, fmt, prompt)
        except Exception as e:  # access, format, or this request style not accepted by the model
            errors.append(f"{model}/{style}: {repr(e)[:160]}")
            log("speech_try_failed", model=model, style=style, error=repr(e)[:300])
            continue
        if text is None:
            errors.append(f"{model}/{style}: unreadable reply")
            continue
        _speech["working"] = (model, style)
        text = text.strip().strip('"').strip()
        log("speech_ok", model=model, style=style, chars=len(text))
        return text, model
    return None, errors


# ---------------------------------------------------------------- Transcribe (fallback)

def job_name(tenant, order_id):
    safe = re.sub(r"[^0-9A-Za-z._-]", "-", f"bb-{tenant}-{order_id}")
    return safe[:190]


def parse_job_name(name):
    """bb-<tenant>-<orderId> -> (tenant, orderId). orderId never contains '-'."""
    if not name.startswith("bb-"):
        return None, None
    rest = re.sub(r"-r\d+$", "", name[3:])
    tenant, _, oid = rest.rpartition("-")
    return tenant, oid


def start_transcription(tenant, order_id, key, fmt, lang="hi"):
    tc = client("transcribe")
    name = job_name(tenant, order_id)
    preferred = config.LANGS.get(lang, config.LANGS["hi"])[1]
    base = {
        "TranscriptionJobName": name,
        "Media": {"MediaFileUri": f"s3://{config.MEDIA_BUCKET}/{key}"},
        "MediaFormat": fmt,
        "OutputBucketName": config.MEDIA_BUCKET,
        "OutputKey": f"transcripts/{tenant}/{order_id}.json",
    }
    attempts = []
    if preferred in ("hi-IN", "en-IN"):
        # Hindi model handles Hinglish (code-mixed) orders best.
        attempts.append({**base, "LanguageCode": "hi-IN" if preferred == "hi-IN" else "en-IN"})
    else:
        opts = list(dict.fromkeys([preferred, "hi-IN", "en-IN"]))
        attempts.append({**base, "IdentifyLanguage": True, "LanguageOptions": opts})
    attempts.append({**base, "LanguageCode": "hi-IN"})
    last = None
    for i, params in enumerate(attempts):
        try:
            if i:
                params["TranscriptionJobName"] = f"{name[:180]}-r{i}"
            tc.start_transcription_job(**params)
            return params["TranscriptionJobName"]
        except Exception as e:  # e.g. language not supported in Region
            last = e
            log("transcribe_start_retry", error=repr(e)[:300])
            if "AccessDenied" in repr(e):
                break
    if last is not None and "AccessDenied" in repr(last):
        # e.g. the new AWS experience's Free plan, which doesn't include Transcribe.
        raise RuntimeError(
            "This voice note couldn't be read: the Bedrock speech model didn't answer and Amazon Transcribe "
            "isn't on this AWS plan. Send the order as text or a photo, or try the voice note again."
        ) from last
    raise last


def transcription_status(name):
    job = client("transcribe").get_transcription_job(TranscriptionJobName=name)["TranscriptionJob"]
    return job["TranscriptionJobStatus"], job


def read_transcript(tenant, order_id):
    obj = s3().get_object(Bucket=config.MEDIA_BUCKET, Key=f"transcripts/{tenant}/{order_id}.json")
    data = json.loads(obj["Body"].read())
    items = data.get("results", {}).get("transcripts", [])
    return " ".join(t.get("transcript", "") for t in items).strip(), data.get("results", {}).get("language_code")


# ---------------------------------------------------------------- Polly

VOICES = {
    "hi-IN": [("Kajal", "neural"), ("Aditi", "standard")],
    "en-IN": [("Kajal", "neural"), ("Raveena", "standard"), ("Aditi", "standard")],
}


def synthesize(text, lang="hi"):
    """MP3 bytes, or None when Polly has no voice for that language."""
    plang = config.LANGS.get(lang, (None, None, None, None))[3]
    if not plang or not text:
        return None
    for voice, engine in VOICES[plang]:
        try:
            resp = client("polly").synthesize_speech(
                Text=text[:2900], OutputFormat="mp3", VoiceId=voice, Engine=engine, LanguageCode=plang)
            return resp["AudioStream"].read()
        except Exception as e:
            log("polly_retry", voice=voice, engine=engine, error=repr(e)[:200])
    return None


# ---------------------------------------------------------------- Translate

_translate_denied = {"v": False}


def _bedrock_translate(text, target, source):
    from . import llm
    names = {k: v[0] for k, v in config.LANGS.items()}
    system = (f"Translate the user's WhatsApp message from {names.get(source, 'English')} to "
              f"{names.get(target, target)}. Keep numbers, rupee amounts, invoice numbers, links, product "
              "names and line breaks exactly as they are. Output only the translation.")
    try:
        resp, _ = llm.converse(system, [{"role": "user", "content": [{"text": text[:6000]}]}],
                               max_tokens=1500, temperature=0)
        out = llm.text_of(resp).strip()
        return out or None
    except Exception as e:
        log("bedrock_translate_skip", target=target, error=repr(e)[:200])
        return None


def translate(text, target, source="en"):
    """Amazon Translate when the plan includes it; otherwise Bedrock; otherwise the original text."""
    if not text or target == source or target not in config.LANGS:
        return text
    if not _translate_denied["v"]:
        try:
            resp = client("translate").translate_text(
                Text=text[:9000], SourceLanguageCode=source, TargetLanguageCode=config.LANGS[target][2])
            return resp["TranslatedText"]
        except Exception as e:
            if "AccessDenied" in repr(e) or "SubscriptionRequired" in repr(e):
                _translate_denied["v"] = True
            log("translate_skip", target=target, error=repr(e)[:200])
    return _bedrock_translate(text, target, source) or text


def presign(key, seconds=3600):
    if not key:
        return None
    return s3().generate_presigned_url("get_object", Params={"Bucket": config.MEDIA_BUCKET, "Key": key},
                                       ExpiresIn=seconds)
