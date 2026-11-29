# BazaarVaani — Tier 2 shops, run by voice

*Bazaar ki vaani: the voice of the market.*

**Campus to Cloud Hackathon (Techfest 2026-27, sponsored by AWS)**

BazaarVaani joins two ideas:
- **BoloBill:** WhatsApp voice orders become GST bills.
- **Cartigo:** free tools for Tier 2 lifestyle shops plus a marketplace that delivers from those shops.

It works as one network for a city, used by three people.

| Who | What they do | What BazaarVaani does |
|---|---|---|
| **Shopkeeper** (kurtis, sarees, jewellery, footwear, home decor) | Sends WhatsApp voice notes and photos, as today, and bills walk-in customers at the shop app's counter | Restock orders go to the wholesaler. **Every sale is a bill**: made at the counter, said on WhatsApp ("2 kurti bik gayi"), or made by itself for an online order. Bills lower the stock, and products that run low are **reordered from the wholesaler by themselves**. A photo becomes a marketplace listing (Cloud Studio). "Pack ho gaya" readies an order. |
| **Wholesaler** | Confirms draft bills | Every voice note or list photo becomes a GST bill. On confirm, **the shop's stock goes up by itself**. |
| **Customer** | Shops nearby stores online | Gets same-day delivery in 3-hour slots. Riders batch up to 6 drops per trip. A 3-unit safety buffer stops overselling. |

With these numbers the shop gets:
- dead-stock alerts (60+ days unsold);
- reorder suggestions with a festival boost;
- city search trends ("co-ord set +210%, you don't stock it");
- an indicative **14-day interest-free credit offer** from a lending partner;
- a QR code for the counter;
- **Munim-ji**, a Hindi/English assistant.

![Architecture](docs/architecture.png)

## Why the two ideas need each other

Cartigo's hardest problems are getting shopkeepers to adopt it and getting **true stock data** from them. Shopkeepers under-report stock, and they won't type.

BoloBill solves both:
- **Adoption:** the wholesaler already gets every restock order on WhatsApp, so one wholesaler brings their shops onto the network.
- **Stock in:** each confirmed bill puts goods into the shop's stock.
- **Stock out:** each bill takes them out, whether it was made at the counter, by voice, or by itself for a marketplace order.
- **Auto-restock:** when a bill leaves a product low (the same two-week forecast as the reorder list), the order goes to the wholesaler by itself, once, until their confirmed bill brings the stock back.

The marketplace, analytics and credit all run on data nobody had to type.

## AWS services

Everything runs on the **AWS Free plan** (the hackathon's rule): no Paid Plan services are needed.

**Storefront:** "Shop your voice". Shoppers tap the mic and say "jhumke 300 ke andar"; the browser's speech recognition (or Bedrock Voxtral via `/api/voice-search` on AWS) turns it into a search with a price limit. Product photos are free Unsplash photos loaded from Unsplash's image CDN, with the drawings underneath as a fallback.

| Service | Job |
|---|---|
| Amazon Bedrock: Nova Lite | Reads orders (text, transcripts, photos of handwritten lists). Writes listings from product photos (vision). Translates replies into 8 more Indian languages. Answers shop questions. Runs Munim-ji for wholesaler (tool use) and shop. |
| Amazon Bedrock: Mistral Voxtral | Hears Hindi/Hinglish voice notes (speech to text), synchronously in the worker. |
| Amazon Nova Canvas | Cloud Studio background removal (`BACKGROUND_REMOVAL`), called cross-region (default us-east-1). |
| Amazon Polly | Hindi voice replies. |
| AWS Lambda, API Gateway, DynamoDB, S3, CloudFront | Serverless app: 6 functions, single-table data, media, HTTPS web app. |
| SNS, CloudWatch, X-Ray, Budgets, SSM | 08:00 IST brief, alarms, tracing, cost guardrail, config. |

## Deploy (about 10 minutes, from AWS CloudShell)

1. In the AWS Console, open **CloudShell**. It deploys to the console's current Region. On the new AWS experience (Google/GitHub sign-up) that is your project's fixed Region, such as **Asia Pacific (Sydney) ap-southeast-2**. On other accounts, Mumbai (ap-south-1) is a good choice for India.
2. Upload `bazaarvaani.zip` (Actions → Upload file), then run:
   ```bash
   unzip -o bazaarvaani.zip && cd bazaarvaani
   OWNER_EMAIL=you@example.com bash deploy.sh
   ```
3. Open the **App** URL and click **Open the demo**. The demo access key is `demo`.
4. Use the role switch at the top (**Wholesaler · Shop · Customer**) to see each side.

The demo network is entirely fictional: Rangrez Wholesale, 10 Indore shops, 28 products, 90 days of sales and 10 customers.

**Bedrock notes**
- Text and vision use `amazon.nova-lite-v1:0` in-Region (Sydney, Tokyo, Stockholm and others). In Mumbai the fallback chain moves on to `apac.amazon.nova-lite-v1:0`.
- Voice notes use `mistral.voxtral-small-24b-2507`, then `mistral.voxtral-mini-3b-2507` (template parameter `SpeechModelIds`). The browser records 16 kHz WAV for them.
- Amazon Transcribe, Textract and Translate are optional: the code uses them only if the account's plan already includes them, and falls back to Bedrock otherwise. They are not available on the AWS Free plan and BazaarVaani doesn't need them.
- Cloud Studio uses `amazon.nova-canvas-v1:0` in `STUDIO_REGION` (template parameter `StudioRegion`).
- If a model isn't available, orders are read by the built-in rule engine. Studio keeps the original photo.

**WhatsApp (optional):** create a Meta app with WhatsApp and add a test number. Then deploy with:

`WA_TOKEN=… WA_PHONE_ID=… WA_VERIFY=bazaarvaani-verify OWNER_EMAIL=… bash deploy.sh`

Set the webhook to the `WebhookUrl` output and subscribe to **messages**. To enable signature checks, also set `WA_APP_SECRET`.

Remove everything: `bash destroy.sh`

## Try it without AWS

```bash
cd frontend && python3 -m http.server 8080    # http://localhost:8080
```

The web app runs the same engine on-device: matching, billing, shop analytics, marketplace and rider batching, ported to JavaScript. Parity scripts check it against the Lambda code.

## Repository

```
template.yaml            AWS SAM (20 resources)          deploy.sh / destroy.sh
backend/src/bazaarvaani/
  intent.py              restock / sale / listing / packed / question routing
  matcher.py             Hinglish + Devanagari numbers, sizes ("saat number", "M size"), colours, jodi/set/darjan
  billing.py             schemes, GST incl. the Rs 2,500-per-piece apparel rule, credit checks
  shop.py                stock in/out, 90-day sales series, dead stock, reorder, trends, credit offer
  studio.py              Cloud Studio (Bedrock vision + Nova Canvas)
  market.py              marketplace, safety buffer, 3-hour slots, rider trip batching
  pipeline.py            WhatsApp/simulator -> Bedrock (Voxtral speech, Nova vision/text) -> bill or shop action -> reply
  assistant.py           Munim-ji for wholesaler (tool use) and shop
backend/tests/           44 end-to-end tests with fake AWS
frontend/                vanilla JS PWA: wholesaler console, shop app, customer marketplace, shop WhatsApp simulator
scripts/                 build_seed.py (demo data), parity checks, template checker
docs/                    idea brief, build summary, demo script, architecture
```

Run the checks:

```bash
cd backend && python3 -m pytest -q && cd ..
python3 scripts/parity_py.py > /tmp/a.json && node scripts/parity.mjs /tmp/a.json
python3 scripts/parity_shop.py > /tmp/b.json && node scripts/parity_shop.mjs /tmp/b.json
```

## Notes

- All businesses, people, phone numbers and GSTINs in the demo are fictional. Prices are indicative.
- GST follows the rates in force from 22 Sep 2025:
  - apparel and footwear: 5% up to ₹2,500 per piece, 18% above;
  - imitation jewellery: 3%;
  - textile furnishings: 5%;
  - clocks: 18%.
  Check with a CA before real use.
- The credit offer is indicative. A lending partner (NBFC) would decide and carry the risk.
