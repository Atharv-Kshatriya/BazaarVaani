"""Lazily created boto3 clients, shared across warm invocations.

boto3 ships with the Lambda Python runtime, so the deployment package has
no third-party dependencies at all.
"""
import functools

from . import config


@functools.lru_cache(maxsize=None)
def client(name, region=None):
    import boto3
    from botocore.config import Config

    cfg = Config(
        retries={"max_attempts": 3, "mode": "standard"},
        connect_timeout=5,
        read_timeout=60 if name == "bedrock-runtime" else 20,
    )
    return boto3.client(name, region_name=region or config.REGION, config=cfg)


@functools.lru_cache(maxsize=None)
def table():
    import boto3

    return boto3.resource("dynamodb", region_name=config.REGION).Table(config.TABLE)


def s3():
    return client("s3")


def bedrock():
    return client("bedrock-runtime")
