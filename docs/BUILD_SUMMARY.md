# BazaarVaani — Build Summary

**Campus to Cloud Hackathon · Techfest 2026-27 · sponsored by AWS**

BazaarVaani is a fully serverless AWS application in Asia Pacific (Sydney). It serves three people from one deployment:
- the **wholesaler** (billing console);
- the **shopkeeper** (WhatsApp plus a shop app);
- the **customer** (marketplace).

One AWS SAM template (20 resources) and one script deploy it from AWS CloudShell in about 10 minutes.

![Architecture](architecture.png)

## How the pieces connect

1. **Every shop message goes through one pipeline.**
   - A WhatsApp message (or the in-app simulator) reaches the webhook Lambda through CloudFront and API Gateway.
   - The Lambda checks Meta's signature, de-duplicates retries with a DynamoDB conditional write, and invokes the worker asynchronously.
2. **Voice and photos.**
   - Voice notes go to S3, and a Bedrock speech model, **Mistral Voxtral**, turns them into text in the worker (no separate transcription job).
   - Photos are read by **Bedrock vision** (Nova Lite), which also copies their text lines.
3. **Intent router** (`intent.py`). The worker decides what the shopkeeper wants:
   - **sale** ("bik gayi"), **packed** ("pack ho gaya"), **listing** (product photo), or **restock / question**;
   - a photo without a caption counts as a list if its OCR has several lines with numbers; otherwise it is a product.
4. **Restock: the BoloBill flow.**
   - **Amazon Bedrock (Nova)** reads the order against the wholesaler's catalogue, including sizes ("saat number", "M size"), colours ("neeli"), jodi/set/darjan, and each shop's own words.
   - A deterministic matcher validates every item; if Bedrock is unavailable, the rule engine reads the whole order.
   - Billing code applies schemes, the **apparel GST rule** (5% up to ₹2,500 per piece, 18% above), 3% imitation jewellery, CGST/SGST or IGST, and stock and credit-limit checks.
5. **Confirm.**
   - Invoice number, stock and khata update; the shop gets the bill text and a signed bill link.
   - **Amazon Polly** sends a Hindi voice note; **Bedrock** translates the reply for shops that use 8 other Indian languages.
   - The shop's **listings get the stock automatically**. New products arrive as drafts to publish.
6. **Shop billing** (`retail.py`): every sale the shop makes is a bill, and the bills run the stock.
   - **In the shop:** the Billing counter in the shop app (tap products, size, price, Cash/UPI/Card/udhaar), a one-line quick bill, or a sale said on WhatsApp ("do rayon kurti 599 wali bik gayi"). The rule parser matches the shop's own listings and spoken prices.
   - **Online:** each marketplace order gets its bill automatically; cash-on-delivery bills turn paid when the rider delivers.
   - Shelf prices include GST, so the bill works the tax back out per piece. A shop with a GSTIN issues a **tax invoice** with CGST/SGST; one without issues a **bill of supply**. Numbers run per shop and financial year (`NF/26-27/0001`). The receipt prints on a till printer or goes to the customer on WhatsApp.
   - Saving a bill records the sale in the listing's 90-day series and lowers stock; cancelling a bill puts the pieces back.
   - **Auto-restock:** after each bill, products that will run out within two weeks are ordered from the wholesaler through the normal restock pipeline, in case sizes. The product is marked "restock coming" so it is not ordered twice; the wholesaler's confirmed bill raises the stock and clears the mark. Shops can switch it off.
7. **Cloud Studio** (`studio.py`):
   - **Bedrock vision** returns structured JSON: title, category, colours, material, occasion, English and Hindi descriptions, price, sizes and the closest catalogue match.
   - **Amazon Nova Canvas** `BACKGROUND_REMOVAL` returns a transparent PNG, called cross-region (default us-east-1) because it isn't offered in Sydney.
   - If either is unavailable, the listing is still made from the note and catalogue, with the original photo kept.
8. **Marketplace** (`market.py`):
   - live listings minus a **3-unit safety buffer**;
   - next four **3-hour slots** (a slot closes 60 minutes before it starts);
   - orders record online sales; the shop is told on WhatsApp;
   - **rider batching** cuts each slot into trips of up to 6 drops and routes them nearest-stop-first, with pickups always before drops;
   - commission is 0% for a shop's first 3 months, then 12%.
9. **Shop analytics** (`shop.py`), computed from each listing's 90-day walk-in and online series:
   - dead stock (60+ days unsold);
   - a two-week forecast with festival boosts and reorder quantities in case sizes;
   - city search trends;
   - an **indicative credit offer** scored on weekly sales consistency, trend, wholesaler repayment, dead-stock share and buying regularity.
10. **Munim-ji.**
    - For the **wholesaler**: Bedrock tool use over six data tools.
    - For the **shop**: Bedrock answers from the shop's computed facts.
    - Both have a rules fallback, so numbers are never invented.
11. **08:00 IST.** EventBridge Scheduler runs the morning brief, and SNS emails the owner.

## Why each AWS service

| Service | Why it's here |
|---|---|
| **Amazon Bedrock: Nova Lite (+ fallback chain)** | Free-form Hinglish orders, handwriting and product photos (vision), translation, shop Q&A, Munim-ji tool use. The Converse API keeps the code model-agnostic. |
| **Amazon Bedrock: Mistral Voxtral** | Speech to text for Hindi/Hinglish voice notes, on the Free plan. |
| **Amazon Nova Canvas** | Studio-quality product photos from phone photos: the shopkeeper's catalogue cost becomes zero. |
| **Amazon Polly** | Hindi neural voice replies. |
| **AWS Lambda (Python 3.12, arm64, 6 functions)** | API, webhook, async worker, morning brief, seeder, and an optional transcription resume. No third-party dependencies. |
| **Amazon API Gateway (HTTP API)** | Cheapest API option, throttled at 20 req/s with a burst of 40. |
| **Amazon DynamoDB (on-demand, single table)** | Bills, shops, listings with their sales series, sales, customers, marketplace orders, search counters, learned words. |
| **Amazon S3 + CloudFront** | Private media (voice, photos, studio cut-outs) and an HTTPS web app with security headers. |
| **Amazon EventBridge Scheduler** | The 08:00 IST morning brief. |
| **SNS, CloudWatch, X-Ray, Budgets, SSM** | Owner emails, ops dashboard and alarm, tracing, cost alert, app URL config. |

## Cost and the AWS Free Tier

- **Fixed cost is close to zero.** There are no servers. Lambda (1M requests/month), DynamoDB (25 GB) and CloudFront have Always Free allowances that a demo or pilot stays inside ([AWS Free Tier](https://aws.amazon.com/free/)).
- **Free Tier credits cover the AI services.** New accounts (from 15 July 2025) get up to US$200 in credits: US$100 at sign-up and up to US$100 more for trying services such as Bedrock ([FAQs](https://aws.amazon.com/free/faqs/)).
- **AI cost per action** (our estimates at list prices):

| Action | Approx. cost |
|---|---|
| 30-second voice restock (Voxtral + Nova Lite + Polly reply) | about ₹0.4 |
| Restock list photo (Bedrock vision) | about ₹0.1 |
| Text message or sale log | ₹0.1–0.3 |
| Cloud Studio listing (Bedrock vision + Nova Canvas), once per product | about ₹4 |

- **Guardrails:**
  - token limits on every Bedrock call, plus API throttling;
  - 30-day expiry on inbound media;
  - Polly only for confirmed bills;
  - a budget alert;
  - `destroy.sh` removes everything.

## Security and privacy

- **Access:**
  - access keys are stored only as salted SHA-256 hashes;
  - bill links carry an HMAC token per order.
- **WhatsApp:**
  - webhook signature verification and de-duplication;
  - outbound messages only to numbers that messaged first;
  - demo shops use fictional numbers.
- **Secrets:** CloudFormation `NoEcho` parameters, never in code.
- **Least privilege:** IAM is scoped to this stack's table, bucket, topic and parameter.
- **Storage:** both buckets are private and encrypted; DynamoDB is encrypted at rest.
- **Model output is never trusted directly:**
  - every SKU and listing match is validated;
  - every amount is computed in code;
  - Studio listings are drafts until the shopkeeper sets stock and publishes;
  - credit offers are labelled indicative, with the lending partner deciding.

## Engineering quality

- **44 automated tests** run the real Lambda handlers end-to-end against in-memory fakes of every AWS service used. They cover:
  - sizes, colours and units in Hinglish and Devanagari;
  - the GST per-piece rule;
  - restock to bill to automatic stock-in;
  - voice notes heard by Bedrock, and photos and translation without Textract or Translate (the Free plan);
  - shop bills (tax invoice and bill of supply), voice sales billed, online orders billed by themselves, cancelling, and auto-restock through to the wholesaler's stock-in;
  - Cloud Studio with and without Nova Canvas;
  - publish with the safety buffer;
  - marketplace order, "pack ho gaya" and rider batching;
  - shop analytics, credit and Munim-ji;
  - webhook security; signup.
- **One engine, two runtimes.** The matcher, billing, shop analytics and marketplace batching are ported to JavaScript. `scripts/parity*.mjs` checks every shop's analysis, bills and auto-restock quantities plus every sample for identical results. The web app runs a full on-device preview when AWS is unreachable.
- **Frontend:**
  - installable PWA in vanilla JS with no build step;
  - role switch across wholesaler, shop and customer;
  - responsive from 360 px;
  - Hindi/English interface;
  - QR codes generated on-device (Arase's MIT-licensed encoder).

## What's next

- Pilot in Indore with 3 wholesalers and their shops. Measure clerk time per bill, shop dead-stock value, online share and delivery cost per order.
- Real NBFC partner integration for the credit offer; UPI collection with reconciliation.
- Returns flow (open-box check at the door, exchange at the shop), as planned in Cartigo.
- Tally export for wholesalers.

## Sources

- AWS Free Tier: https://aws.amazon.com/free/ · FAQs: https://aws.amazon.com/free/faqs/
- Amazon Nova Canvas image editing tasks: https://docs.aws.amazon.com/nova/latest/userguide/image-gen-access.html
