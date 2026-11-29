# BazaarVaani — Demo video script (2 min 55 s) and Demo Day plan

Record at 1440×900 on the deployed CloudFront URL (live mode), with **Shop WhatsApp** open on the right. Before recording: Settings → **Reset demo data**. Do one dry run so Bedrock, Polly and Nova Canvas are warm, then reset again.

## Video script

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:15 | Sign-in page: "Tier 2 shops, run by voice." | "Neha runs a kurti shop in Indore. She talks to her wholesaler on WhatsApp all day, but she has no stock register, no online store and no credit. BazaarVaani changes that, without asking her to type a single thing." |
| 0:15–0:45 | **Open the demo** → Shop. Tap **Neha: Restock · voice note**. Switch to **Wholesaler**: the draft bill with sizes M and L, 24 jhumkas +2 free, jutti size 7 | "She sends her usual voice note. A speech model on Amazon Bedrock hears the Hinglish, and Amazon Bedrock reads it against the wholesaler's catalogue: 'saat number' is a size, not a quantity, and 'M size dus, L size dus' is two lines. GST is applied per piece, and the jhumka scheme too." |
| 0:45–1:00 | **Confirm & send bill** → phone shows the bill, Hindi voice note and "stock updated: +54" | "The wholesaler confirms in one tap. Neha gets the bill and a Hindi voice note, and her shop's stock goes up by itself. Nobody typed it." |
| 1:00–1:25 | Phone: **Neha: New product · photo**. Shop → Studio: before/after, title, Hindi description. Enter stock 5 → **Publish** | "A new design arrives. She snaps it on the counter. Bedrock writes the listing in English and Hindi, and Amazon Nova Canvas removes the background. Set the stock, publish, and it's live." |
| 1:25–1:50 | **Customer** → Bazaar: search "anarkali" → product → Add to bag → pick slot → **Place order**. Phone shows the new order | "Customers nearby see it right away, with three pieces always held back so a walk-in sale never oversells. They pick a 3-hour slot. Neha gets the order on WhatsApp." |
| 1:50–2:10 | Phone: **Neha: Order packed**. Shop → Deliveries: trips with "saves 36%" | "'Pack ho gaya.' The rider batches six drops in one trip, a third of the distance of one-by-one delivery. That's why delivery stays free for the shop." |
| 2:10–2:35 | Shop → **Billing**: tap two kurtis, UPI, **Save bill** → GST receipt with "Auto-restock sent to Rangrez". Then Money (₹1,25,000 credit) | "A walk-in customer pays by UPI. Two taps make the GST bill, the stock goes down, and because that kurti is now running low, the restock order is already on its way to the wholesaler. Online orders bill themselves. Real bills mean real numbers, so a lending partner can offer 14 days of interest-free stock credit." |
| 2:35–2:55 | Munim-ji: "Kya mangwana chahiye?" → answer. End on the gate | "Ask Munim-ji anything, in Hindi. One WhatsApp habit becomes a stock register, an online store and a credit history, all serverless on AWS. BazaarVaani: Tier 2 shops, run by voice." |

**Tips**
- If the voice note takes more than 10 seconds to read, cut the wait in editing and say so honestly: "sped up".
- Add captions; judges may watch on mute.
- All shop names are fictional. Say so once in the description.

## Demo Day (Dec 17, IIT Bombay): 3-minute live demo + 2-minute Q&A

**Setup:** a laptop on the live URL, plus one phone registered as a WhatsApp test recipient (README → WhatsApp). A teammate holds the phone as "Neha".

1. **0:00–0:20.** The problem, told as Neha's day: voice notes, no register, no online store, no credit.
2. **0:20–1:10.** A live voice note from the phone: *"Rayon kurti XL size bees piece aur ek darjan kolhapuri aath number bhej do."* The draft bill appears with sizes. Confirm it; the bill and the Hindi voice note arrive on the phone. Show the stock-in note.
3. **1:10–1:50.** A live photo of a real dupatta or kurti with the caption *"online daal do, 499"*. Show Studio before/after, then publish.
4. **1:50–2:30.** The judge scans the shop QR on their own phone, sees the product, and places an order in the 3-hour slot. The phone receives the order; reply "pack ho gaya"; show the rider trip.
5. **2:30–3:00.** Money (credit factors) and the business model in one line each.

**Backups**
- The built-in Shop WhatsApp simulator uses the same pipeline.
- Offline: run `python3 -m http.server` in `frontend/` for the on-device preview.
- Keep the recorded video on the desktop.

## Likely questions and short answers

- **"How is this different from Udaan/ShopKirana?"** They supply goods. We don't hold inventory. We digitise the shop's *existing* wholesaler relationship, then add a consumer marketplace on top.
- **"Why would shopkeepers adopt it?"** They don't change anything. They keep sending WhatsApp voice notes, and the wholesaler, who pays for billing, brings them on.
- **"Isn't shop stock data unreliable?"** Stock-in comes from confirmed GST bills; stock-out comes from voice-logged and online sales. A 3-unit buffer absorbs anything missed.
- **"Why not 10-minute delivery?"** Dark stores cost crores per city. Our shops are the stores, and 3-hour slots let riders batch six orders. In the demo that saves 36–43% of distance.
- **"Credit risk?"** The NBFC partner lends and carries the risk. We supply sales data and earn a 1–2% facilitation fee.
- **"What if the AI is wrong?"** Bills are drafts until the wholesaler confirms, Studio listings are drafts until the shop publishes, and every amount is computed in code.
- **"Cost?"** Roughly ₹1 of AWS AI per voice order and about ₹4 per product photo, on a serverless stack with no fixed servers.
