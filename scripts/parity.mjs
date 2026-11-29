// Checks that the browser engine reads every sample exactly like the Lambda engine.
// Usage: python3 scripts/parity_py.py > /tmp/py.json && node scripts/parity.mjs /tmp/py.json
import { readFileSync } from "node:fs";
import { Catalog, localParse, setLexicon } from "../frontend/assets/js/engine/matcher.js";

const seed = JSON.parse(readFileSync(new URL("../frontend/assets/data/seed.json", import.meta.url)));
setLexicon(JSON.parse(readFileSync(new URL("../frontend/assets/data/lexicon.json", import.meta.url))));
const py = JSON.parse(readFileSync(process.argv[2]));
const cat = new Catalog(seed.catalog);
let bad = 0;
for (const s of seed.samples) {
  const r = seed.retailers.find((x) => x.id === s.retailer);
  const js = localParse(s.text, cat, r?.aliases || {});
  const a = js.items.map((i) => `${i.sku}:${i.qty}:${i.unit}:${i.variant || ""}`).join(" ");
  const b = py[s.id].items.map((i) => `${i.sku}:${i.qty}:${i.unit}:${i.variant || ""}`).join(" ");
  const same = a === b && js.repeat_last === py[s.id].repeat_last && Boolean(js.question) === Boolean(py[s.id].question);
  if (!same) bad++;
  console.log(`${same ? "ok  " : "DIFF"} ${s.id}  ${a}${same ? "" : `\n      py: ${b}`}`);
}
process.exit(bad ? 1 : 0);
