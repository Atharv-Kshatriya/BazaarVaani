# BazaarVaani — Idea Brief

**Campus to Cloud Hackathon · Techfest 2026-27 · sponsored by AWS**

BazaarVaani digitises Tier 2 lifestyle retail through the channel shopkeepers already use: WhatsApp voice notes. One network connects the wholesaler, the shop and the customer:
- the wholesaler's bills put stock in, and the shop's own bills (in the shop and online) take it out;
- the shop's sales and photos power an online marketplace;
- the shop's real numbers unlock credit.

## The problem

Tier 2 cities like Indore and Nagpur have thousands of small fashion, jewellery, footwear and home-decor shops. Three problems compound for them:

1. **No visibility into their own stock.**
   - Nobody types sales into software, so dead stock (60+ days unsold) quietly ties up money.
   - Restocking is guesswork, done over WhatsApp voice notes to the wholesaler.
2. **No affordable way to sell online.**
   - Studio photography and catalogue work are too costly at this scale.
   - Marketplaces need clean listings and accurate stock.
3. **No working-capital credit.**
   - Lenders have no data to underwrite these shops, so they treat them as high risk by default.

The wholesaler has the mirror-image problem. A clerk listens to every voice note ("rayon kurti M size dus piece, L size dus…"), converts sizes and dozens, and types a GST bill by hand.

Digital tools already exist. They fail here because they ask the shopkeeper to change, by downloading an app and typing in stock. The shopkeeper won't, so the data never exists.

## The insight

**The data already flows. It just isn't captured.** Every restock is a WhatsApp message to the wholesaler. If AI turns that message into a GST bill, three things follow:
- the wholesaler saves clerk time and pays for the tool;
- the shop's **stock-in** is recorded with no typing;
- the wholesaler brings their shops onto the network.

After that, every voice note like "do kurti bik gayi" records **stock-out**. True stock makes a marketplace possible without overselling, and true sales make credit possible.

## The solution

**For the shopkeeper**, a free app that mostly lives on WhatsApp:

| They send | BazaarVaani does |
|---|---|
| Voice note: "Rayon kurti M size dus piece, do darjan jhumke…" | Restock order to the wholesaler. When the bill is confirmed, stock goes up automatically. |
| "Aaj do kurti 599 wali bik gayi" | Makes the walk-in bill at the spoken price and lowers stock. |
| Photo of a new product + "online daal do, 749" | **Cloud Studio:** Bedrock writes the listing in English and Hindi; Nova Canvas removes the background. |
| "Order pack ho gaya" | Marks the online order packed for the rider. |

In the app the shopkeeper sees:
- a **billing counter**: tap products, take cash, UPI, card or udhaar, and print or WhatsApp a GST bill. Online orders are billed automatically. Every bill lowers stock, and anything left running low is **reordered from the wholesaler by itself**;
- today's sales and online orders to pack;
- **dead stock** with a one-tap 20% sale;
- **reorder suggestions** with a festival boost, sent to the wholesaler in one tap;
- **what Indore is searching for**, flagged when they don't stock it;
- a **credit offer** explained factor by factor;
- their **QR code**;
- **Munim-ji**, who answers in Hinglish.

**For the wholesaler**, the BoloBill console:
- every voice note, list photo or text becomes a draft GST bill;
- sizes, colours, jodi, set and darjan are understood;
- the apparel GST rule (5% up to ₹2,500 a piece, 18% above) is applied;
- schemes, credit limits and khata are handled;
- the shop gets a Hindi voice-note reply.

**For the customer**, a marketplace of nearby shops:
- same-day delivery in **3-hour slots**;
- riders batch **up to 6 drops per trip**; in the demo, batching saves 36–43% of distance;
- a **3-unit safety buffer** on every listing, so a shop that forgot to log a sale doesn't oversell.

## What makes it different

| Player | What it does | Gap BazaarVaani fills |
|---|---|---|
| Udaan (with ShopKirana, acquired July 2025) | eB2B supply and retail tools, strongest in FMCG | We don't hold inventory. We digitise the shop's *existing* wholesaler relationship and add a consumer marketplace on top. |
| Flipkart Wholesale WhatsApp bot | Voice ordering from Flipkart's own catalogue | Works for local wholesalers and their catalogues, then reuses the data for the shop's own growth. |
| Quick-fashion startups and quick commerce (as listed in the Cartigo report) | 30–90 minute delivery from dark stores, metro-first | No warehouses. Shops are the fulfilment points, and slots plus batching keep delivery cheap. Built for Tier 2. |
| Billing and inventory apps | Work if someone types | Nobody types: voice in, bills in, stock kept in sync automatically. |

The structural advantage is **wholesaler-led onboarding plus stock data nobody had to type**. Competitors start on one side (B2B *or* B2C). BazaarVaani starts on the wholesaler–shop edge that already exists and builds outward.

## Impact

- **Shopkeepers:**
  - see dead stock and act on it;
  - reorder before running out in the wedding season;
  - sell online without a photographer;
  - get credit based on real sales;
  - never type a stock register.
- **Wholesalers:** a voice note becomes a bill in about 15 seconds instead of minutes of typing, and they get fewer errors on sizes and schemes. These are our estimates, to be measured in pilots.
- **Customers:** local products from shops they trust, delivered the same day, with exchange at the shop.
- **Inclusion:**
  - Hindi and Hinglish voice first, with replies in 10 Indian languages.
  - No new app is needed for the shopkeeper's daily work.

## Business model

These follow the Cartigo model and add a wholesaler SaaS line. All figures are modelled estimates, not field results.

| Stream | Who pays | Terms |
|---|---|---|
| Wholesaler console (BoloBill) | Wholesaler | ₹999–2,499 a month by order volume |
| Marketplace commission | Shop | 0% for the first 3 months, then 12% of order value |
| Platform fee | Customer | ₹15 flat per order |
| Credit facilitation | Shop, via the NBFC partner | 1–2% of the credit used; BazaarVaani carries no balance-sheet risk |
| Ads | Brands, shops | Flat-price sponsored placement |

**Unit economics.** Cartigo's model assumes a ₹1,000 order: 12% commission is ₹120, against ₹20 delivery (batched) and ₹25 payment/ops, leaving ₹75 contribution from month 4. AWS AI cost per order is about ₹0.3–1.2 (our estimate at list prices).

**Go to market.**
- Start in one city (Indore) with 3–5 wholesalers, who bring their shops.
- Shops get the app free, with 0% commission for the first 3 months on the marketplace.
- Launch customer demand city by city once shop density is there.

## Why now

- WhatsApp voice is already how Tier 2 trade talks.
- Indian-language speech AI and vision models (Mistral Voxtral and Amazon Nova on Amazon Bedrock) now cost a rupee or less per order.
- Image models (Nova Canvas) make studio-quality listings possible from a phone photo.
- On serverless AWS, a student team can run a whole city at near-zero fixed cost.

## Sources

- Udaan acquires ShopKirana (July 2025) — Business Standard: https://www.business-standard.com/industry/news/udaan-acquires-shopkirana-ahead-of-ipo-125071800825_1.html
- Flipkart's voice-led WhatsApp wholesale ordering with Sarvam AI — MIT Sloan Management Review Middle East: https://www.mitsloanme.com/article/flipkart-brings-voice-led-wholesale-ordering-to-whatsapp-with-sarvam-ai/
- WhatsApp voice-note orders transcribed by staff (Ashokraj Transport case) — Speech Technology Magazine: https://www.speechtechmag.com/Articles/Editorial/Case-Studies/Unico-Connect-Builds-AI-Voice-to-Order-System-for-Ashokraj-Transport--Logistics-174957.aspx
- GST 2.0 rates (apparel and footwear 5% ≤ ₹2,500 per piece, 18% above; imitation jewellery 3%) — TaxGuru: https://taxguru.in/?p=985076 ; Tax2win: https://tax2win.in/guide/gst-2-0-key-changes-indian-consumers-must-know
- Amazon Nova Canvas background removal — AWS documentation: https://docs.aws.amazon.com/nova/latest/userguide/image-gen-access.html
- Cartigo business report (team document, 2026): market gap, competitor list, commission, fee and unit-economics model.
