"""Invoked once by deploy.sh to create the demo tenant (force=true resets it)."""
from .. import seed


def handler(event, context):
    return seed.seed_demo(force=bool((event or {}).get("force")))
