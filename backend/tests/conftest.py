import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "src"))

import fakeaws  # noqa: E402

fakeaws.install()

os.environ.setdefault("TABLE_NAME", "test")
os.environ.setdefault("MEDIA_BUCKET", "media")
os.environ.setdefault("APP_URL", "https://app.example")

import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_aws():
    a = fakeaws.AWS
    a.table.items.clear()
    a.s3.clear()
    a.bedrock_script.clear()
    a.bedrock_calls.clear()
    a.transcribe_jobs.clear()
    a.lambda_invokes.clear()
    a.sns.clear()
    a.polly_calls.clear()
    a.translate_calls.clear()
    a.canvas_calls.clear()
    a.canvas_ok = True
    a.textract_text = "Toor dal - 5"
    a.speech_text = None
    a.speech_calls.clear()
    a.textract_ok = True
    a.translate_ok = True
    from bazaarvaani import llm, ocr, voice
    llm._working.update(text=None, image=None)
    ocr._denied["textract"] = False
    ocr._cache.clear()
    voice._speech["working"] = None
    voice._translate_denied["v"] = False
    yield a
