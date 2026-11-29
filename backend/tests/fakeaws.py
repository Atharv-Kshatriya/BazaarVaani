"""Minimal in-memory stand-ins for boto3/botocore so the backend can be
tested end-to-end without AWS. Installed into sys.modules by conftest.py."""
import copy
import decimal
import io
import json
import re
import sys
import types


# ---------------------------------------------------------------- botocore

class ClientError(Exception):
    def __init__(self, error_response, operation_name="op"):
        super().__init__(f"{error_response.get('Error', {}).get('Code')}: {operation_name}")
        self.response = error_response


class Config:
    def __init__(self, **kw):
        self.kw = kw


# ---------------------------------------------------------------- dynamodb conditions

class _Cond:
    def __init__(self, kind, name=None, value=None, parts=None):
        self.kind, self.name, self.value, self.parts = kind, name, value, parts or []

    def __and__(self, other):
        return _Cond("and", parts=[self, other])

    def test(self, item):
        if self.kind == "and":
            return all(p.test(item) for p in self.parts)
        v = item.get(self.name)
        if self.kind == "eq":
            return v == self.value
        if self.kind == "begins_with":
            return isinstance(v, str) and v.startswith(self.value)
        raise NotImplementedError(self.kind)


class Key:
    def __init__(self, name):
        self.name = name

    def eq(self, v):
        return _Cond("eq", self.name, v)

    def begins_with(self, v):
        return _Cond("begins_with", self.name, v)


# ---------------------------------------------------------------- dynamodb table

def _check_no_floats(obj, path="item"):
    if isinstance(obj, float):
        raise TypeError(f"Float types are not supported. Use Decimal types instead ({path})")
    if isinstance(obj, dict):
        for k, v in obj.items():
            _check_no_floats(v, f"{path}.{k}")
    if isinstance(obj, list):
        for i, v in enumerate(obj):
            _check_no_floats(v, f"{path}[{i}]")


class FakeTable:
    def __init__(self):
        self.items = {}

    def _k(self, key):
        return (key["PK"], key["SK"])

    def get_item(self, Key):
        it = self.items.get(self._k(Key))
        return {"Item": copy.deepcopy(it)} if it else {}

    def put_item(self, Item, ConditionExpression=None, **kw):
        _check_no_floats(Item)
        k = self._k(Item)
        if ConditionExpression and "attribute_not_exists" in ConditionExpression and k in self.items:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.items[k] = dict(Item)
        return {}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues=None, ReturnValues=None,
                    ExpressionAttributeNames=None, **kw):
        for ph, real in (ExpressionAttributeNames or {}).items():
            UpdateExpression = UpdateExpression.replace(ph, real)
        k = self._k(Key)
        it = self.items.setdefault(k, {"PK": Key["PK"], "SK": Key["SK"]})
        vals = ExpressionAttributeValues or {}
        for clause in re.findall(r"(ADD|SET)\s+(.+?)(?=\s+(?:ADD|SET)\s+|$)", UpdateExpression):
            verb, body = clause
            for part in body.split(","):
                part = part.strip()
                if verb == "ADD":
                    name, ph = part.split()
                    it[name] = decimal.Decimal(str(it.get(name, 0))) + vals[ph]
                else:
                    name, ph = [x.strip() for x in part.split("=")]
                    it[name] = vals[ph]
        return {"Attributes": dict(it)}

    def query(self, KeyConditionExpression, ScanIndexForward=True, Limit=None, ExclusiveStartKey=None, **kw):
        rows = [v for v in self.items.values() if KeyConditionExpression.test(v)]
        rows.sort(key=lambda r: r["SK"], reverse=not ScanIndexForward)
        if Limit:
            rows = rows[:Limit]
        return {"Items": [copy.deepcopy(r) for r in rows]}

    class _BW:
        def __init__(self, t):
            self.t = t

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def put_item(self, Item):
            self.t.put_item(Item=Item)

    def batch_writer(self, **kw):
        return FakeTable._BW(self)


# ---------------------------------------------------------------- service clients

class FakeAWS:
    def __init__(self):
        self.table = FakeTable()
        self.s3 = {}
        self.bedrock_script = []      # list of callables(kwargs) -> response, or Exception
        self.bedrock_calls = []
        self.transcribe_jobs = {}
        self.lambda_invokes = []
        self.sns = []
        self.polly_calls = []
        self.translate_calls = []
        self.textract_text = "Toor dal - 5"
        self.canvas_ok = True
        self.canvas_calls = []
        self.speech_text = None       # what the Bedrock speech model "hears"; None = model unavailable
        self.speech_calls = []
        self.textract_ok = True
        self.translate_ok = True


AWS = FakeAWS()


class _Body:
    def __init__(self, b):
        self._b = b

    def read(self):
        return self._b


class FakeClient:
    def __init__(self, name):
        self.name = name

    # bedrock-runtime
    def converse(self, **kw):
        if any("audio" in c for m in kw.get("messages", []) for c in m.get("content", [])):
            return self._speech(kw, converse=True)
        AWS.bedrock_calls.append(kw)
        if not AWS.bedrock_script:
            raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "Converse")
        step = AWS.bedrock_script.pop(0)
        if isinstance(step, Exception):
            raise step
        return step(kw) if callable(step) else step

    def _speech(self, kw, converse=False):
        AWS.speech_calls.append(kw)
        if AWS.speech_text is None:
            raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "InvokeModel")
        if converse:
            return {"output": {"message": {"role": "assistant", "content": [{"text": AWS.speech_text}]}}}
        return {"body": _Body(json.dumps({"choices": [{"message": {"role": "assistant",
                                                                     "content": AWS.speech_text}}]}).encode())}

    def invoke_model(self, **kw):   # Nova Canvas, or a Voxtral speech call
        if "voxtral" in kw.get("modelId", ""):
            return self._speech(kw)
        AWS.canvas_calls.append(kw)
        if not AWS.canvas_ok:
            raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "InvokeModel")
        import base64 as _b
        return {"body": _Body(json.dumps({"images": [_b.b64encode(b"PNG-CUTOUT").decode()]}).encode())}

    # s3
    def put_object(self, Bucket, Key, Body, ContentType=None):
        AWS.s3[Key] = Body if isinstance(Body, bytes) else Body.encode()
        return {}

    def get_object(self, Bucket, Key):
        if Key not in AWS.s3:
            raise ClientError({"Error": {"Code": "NoSuchKey"}}, "GetObject")
        return {"Body": _Body(AWS.s3[Key])}

    def head_object(self, Bucket, Key):
        if Key not in AWS.s3:
            raise ClientError({"Error": {"Code": "404"}}, "HeadObject")
        return {}

    def generate_presigned_url(self, op, Params, ExpiresIn=3600):
        return f"https://s3.example/{Params['Key']}?sig=1"

    # transcribe
    def start_transcription_job(self, **kw):
        AWS.transcribe_jobs[kw["TranscriptionJobName"]] = {"TranscriptionJobStatus": "IN_PROGRESS", **kw}
        return {}

    def get_transcription_job(self, TranscriptionJobName):
        return {"TranscriptionJob": AWS.transcribe_jobs[TranscriptionJobName]}

    # polly
    def synthesize_speech(self, **kw):
        AWS.polly_calls.append(kw)
        return {"AudioStream": io.BytesIO(b"ID3fake-mp3")}

    # translate
    def translate_text(self, Text, SourceLanguageCode, TargetLanguageCode):
        AWS.translate_calls.append(TargetLanguageCode)
        if not AWS.translate_ok:
            raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "TranslateText")
        return {"TranslatedText": f"[{TargetLanguageCode}] {Text}"}

    # textract
    def detect_document_text(self, Document):
        if not AWS.textract_ok:
            raise ClientError({"Error": {"Code": "AccessDeniedException"}}, "DetectDocumentText")
        return {"Blocks": [{"BlockType": "LINE", "Text": t} for t in AWS.textract_text.split("\n")]}

    # lambda
    def invoke(self, **kw):
        AWS.lambda_invokes.append(kw)
        return {"StatusCode": 202}

    # sns
    def publish(self, **kw):
        AWS.sns.append(kw)
        return {"MessageId": "1"}


class _Resource:
    def Table(self, name):
        return AWS.table


def install():
    boto3 = types.ModuleType("boto3")
    boto3.client = lambda name, **kw: FakeClient(name)
    boto3.resource = lambda name, **kw: _Resource()
    dyn = types.ModuleType("boto3.dynamodb")
    cond = types.ModuleType("boto3.dynamodb.conditions")
    cond.Key = Key
    boto3.dynamodb = dyn
    dyn.conditions = cond
    botocore = types.ModuleType("botocore")
    bexc = types.ModuleType("botocore.exceptions")
    bexc.ClientError = ClientError
    bcfg = types.ModuleType("botocore.config")
    bcfg.Config = Config
    sys.modules.update({"boto3": boto3, "boto3.dynamodb": dyn, "boto3.dynamodb.conditions": cond,
                        "botocore": botocore, "botocore.exceptions": bexc, "botocore.config": bcfg})


def bedrock_json(obj):
    """A scripted Bedrock reply that returns obj as JSON text."""
    return {"output": {"message": {"role": "assistant", "content": [{"text": "```json\n" + json.dumps(obj, ensure_ascii=False) + "\n```"}]}},
            "stopReason": "end_turn", "usage": {"inputTokens": 1, "outputTokens": 1}}


def bedrock_text(text):
    return {"output": {"message": {"role": "assistant", "content": [{"text": text}]}}, "stopReason": "end_turn"}


def bedrock_tool(name, args, tool_id="t1"):
    return {"output": {"message": {"role": "assistant", "content": [{"toolUse": {"toolUseId": tool_id, "name": name, "input": args}}]}},
            "stopReason": "tool_use"}
