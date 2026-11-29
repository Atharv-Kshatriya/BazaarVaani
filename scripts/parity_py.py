"""Prints the Lambda engine's reading of every demo sample as JSON (see parity.mjs)."""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))
from bazaarvaani import matcher  # noqa: E402

seed = json.loads((ROOT / "backend/src/bazaarvaani/data/seed.json").read_text())
cat = matcher.Catalog(seed["catalog"])
rets = {r["id"]: r for r in seed["retailers"]}
print(json.dumps({s["id"]: matcher.local_parse(s["text"], cat, rets[s["retailer"]].get("aliases", {})) for s in seed["samples"]}))
