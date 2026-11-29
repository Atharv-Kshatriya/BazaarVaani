"""Runtime configuration, read once from Lambda environment variables."""
import os


def _list(name, default=""):
    return [x.strip() for x in os.environ.get(name, default).split(",") if x.strip()]


REGION = os.environ.get("AWS_REGION", os.environ.get("AWS_DEFAULT_REGION", "ap-south-1"))
TABLE = os.environ.get("TABLE_NAME", "BazaarVaaniTable")
MEDIA_BUCKET = os.environ.get("MEDIA_BUCKET", "")
WORKER_FUNCTION = os.environ.get("WORKER_FUNCTION", "")
APP_URL_PARAM = os.environ.get("APP_URL_PARAM", "")
_app_url = {"v": os.environ.get("APP_URL", "").rstrip("/")}


def app_url():
    """Public web app URL for bill links. Read from SSM once per container
    (kept out of env vars to avoid a CloudFormation dependency cycle)."""
    if not _app_url["v"] and APP_URL_PARAM:
        try:
            from .awsclients import client
            _app_url["v"] = client("ssm").get_parameter(Name=APP_URL_PARAM)["Parameter"]["Value"].rstrip("/")
        except Exception:
            _app_url["v"] = ""
    return _app_url["v"]
LINK_SECRET = os.environ.get("LINK_SECRET", "bazaarvaani-local-secret")
OWNER_TOPIC_ARN = os.environ.get("OWNER_TOPIC_ARN", "")

# Bedrock. The first id that works is cached per container. In-region Nova Lite
# comes first (Sydney, where new-experience Asia Pacific projects live, plus Tokyo,
# Stockholm, London...); Mumbai falls through to the APAC/global inference profiles.
MODEL_ID = os.environ.get("MODEL_ID", "amazon.nova-lite-v1:0")
FALLBACK_MODEL_IDS = _list(
    "FALLBACK_MODEL_IDS",
    "apac.amazon.nova-lite-v1:0,global.amazon.nova-2-lite-v1:0,amazon.nova-pro-v1:0,apac.amazon.nova-pro-v1:0,amazon.nova-micro-v1:0,apac.amazon.nova-micro-v1:0",
)
TEXT_ONLY_MODELS = ("nova-micro",)

# Speech to text on Bedrock (Mistral Voxtral, in-Region in Sydney and Mumbai), so voice
# notes work on the AWS Free plan. Amazon Transcribe is only a fallback.
SPEECH_MODEL_IDS = _list("SPEECH_MODEL_IDS", "mistral.voxtral-small-24b-2507,mistral.voxtral-mini-3b-2507")

# Cloud Studio background removal (Amazon Nova Canvas). Not offered in Mumbai or
# Sydney, so it is called cross-region; if it is unavailable the original photo is kept.
STUDIO_MODEL_ID = os.environ.get("STUDIO_MODEL_ID", "amazon.nova-canvas-v1:0")
STUDIO_REGION = os.environ.get("STUDIO_REGION", "us-east-1")

# WhatsApp Cloud API (optional; the dashboard simulator works without it).
WA_TOKEN = os.environ.get("WHATSAPP_TOKEN", "")
WA_PHONE_NUMBER_ID = os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "")
WA_VERIFY_TOKEN = os.environ.get("WHATSAPP_VERIFY_TOKEN", "bazaarvaani-verify")
WA_APP_SECRET = os.environ.get("WHATSAPP_APP_SECRET", "")
GRAPH_VERSION = os.environ.get("GRAPH_API_VERSION", "v23.0")

DEMO_TENANT = "demo"
DEMO_KEY = "demo"

LANGS = {
    # code: (name, Transcribe code, Translate code, Polly language or None)
    "hi": ("Hindi", "hi-IN", "hi", "hi-IN"),
    "en": ("English", "en-IN", "en", "en-IN"),
    "mr": ("Marathi", "mr-IN", "mr", None),
    "gu": ("Gujarati", "gu-IN", "gu", None),
    "pa": ("Punjabi", "pa-IN", "pa", None),
    "bn": ("Bengali", "bn-IN", "bn", None),
    "ta": ("Tamil", "ta-IN", "ta", None),
    "te": ("Telugu", "te-IN", "te", None),
    "kn": ("Kannada", "kn-IN", "kn", None),
    "ml": ("Malayalam", "ml-IN", "ml", None),
}


def whatsapp_enabled():
    return bool(WA_TOKEN and WA_PHONE_NUMBER_ID)
