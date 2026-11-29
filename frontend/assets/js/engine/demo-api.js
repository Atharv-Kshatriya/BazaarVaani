// Preview backend that runs entirely in the browser. Same method surface as
// LiveApi in ../api.js, so every screen works without AWS. State is kept in
// localStorage per browser. The real product runs this logic on AWS Lambda.
import { setLexicon, Catalog, localParse } from "./matcher.js";
import { buildOrder, recompute, priceLines, compute as computeLines, invoiceNumber, rupeesInWords, inr } from "./billing.js";
import { compute as insightsCompute, loadingSheet } from "./insights.js";
import { retailerAnswer, ownerAnswer } from "./assistant.js";
import { freshMarket, shopMethods, isShopKind } from "./demo-shop.js";
import { intentOf, setIntents } from "./shop.js";

const KEY = "bazaarvaani-demo-v2";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => JSON.parse(JSON.stringify(x));
const nowIso = () => new Date().toISOString();
let seq = 0;
const newId = (p = "") => `${p}${String(Date.now()).padStart(13, "0")}${(seq++ % 1296).toString(36).padStart(2, "0")}`;
const firstName = (r) => (r.owner || r.name || "").split(" ")[0] || "Bhai";

export class DemoApi {
  constructor(seed, lexicon) {
    this.mode = "demo";
    this.seed = seed;
    setLexicon(lexicon);
    setIntents(lexicon);
    this.db = this._load() || this._fresh();
    this.listeners = new Set();
  }
  _fresh() {
    const s = clone(this.seed);
    const profile = { ...s.distributor, invoicePrefix: "RGZ", invoiceSeq: 0, autopilot: false, tenant: "demo" };
    const catalog = s.catalog.map((x) => ({ ...x, active: true }));
    const retailers = s.retailers.map((r) => ({ ...r, waVerified: false }));
    const cat = new Catalog(catalog);
    const anchor = new Date("2026-11-27T09:30:00+05:30").getTime();
    const shift = Date.now() - anchor;
    const today = new Date().toLocaleDateString("en-CA");
    const orders = [];
    let n = 0;
    for (const h of [...s.history].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const r = retailers.find((x) => x.id === h.retailerId);
      const [lines] = priceLines(h.lines.map((l) => ({ sku: l.skuId, qty: l.qty, unit: "pc", confidence: 0.97, phrase: cat.get(l.skuId).name, variant: l.variant || null })), cat);
      const [ls, totals] = computeLines(lines, cat, { ...r, outstanding: 0, creditLimit: 0 }, profile);
      const created = new Date(new Date(h.createdAt).getTime() + shift).toISOString();
      n++;
      orders.push({ id: "0" + h.id, retailerId: r.id, retailerName: r.name, area: r.area, channel: h.channel, status: "billed", kind: "order",
        lines: ls, totals, warnings: [], createdAt: created, billedAt: created, aiSeconds: h.aiSeconds, seeded: true,
        dispatched: new Date(created).toLocaleDateString("en-CA") !== today,
        invoice: { number: invoiceNumber("RGZ", n, new Date(created)), date: created, amountInWords: rupeesInWords(totals.grandTotal), by: "history" },
        input: { kind: h.channel.includes("voice") ? "voice" : "text", lang: r.lang } });
      r.lastOrderAt = created;
    }
    profile.invoiceSeq = n;
    orders.reverse();
    return { profile, catalog, retailers, orders, threads: {}, payments: [], ...freshMarket(s, shift, today, retailers) };
  }
  _load() { try { const d = JSON.parse(localStorage.getItem(KEY)); return d && d.profile ? d : null; } catch { return null; } }
  _save() { try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch { /* storage full or blocked: keep in memory */ } }
  _cat() { return new Catalog(this.db.catalog); }
  _ret(id) { const r = this.db.retailers.find((x) => x.id === id); if (!r) throw new Error("That shop is not in your list."); return r; }
  _ord(id) { const o = this.db.orders.find((x) => x.id === id); if (!o) throw new Error("That order no longer exists."); return o; }
  _msg(rid, dir, kind, text, extra = {}) {
    (this.db.threads[rid] ||= []).push({ id: newId("m"), retailerId: rid, dir, kind, text, at: nowIso(), ...extra });
  }

  async health() { return { ok: true, mode: "demo" }; }
  async session(key) { if (key !== "demo") throw new Error("In preview mode only the demo key works. Deploy to AWS to create accounts."); return { key, tenant: "demo", profile: this.db.profile }; }
  async signup() { throw new Error("Creating accounts needs the AWS backend. Use the demo for now."); }
  async bootstrap() {
    return { tenant: "demo", profile: clone(this.db.profile), catalog: clone(this.db.catalog), retailers: clone(this.db.retailers), samples: this.seed.samples,
      whatsapp: { enabled: false, webhookPath: "/webhook/whatsapp", verifyToken: "bazaarvaani-verify" },
      network: clone(this.db.network), customers: clone(this.db.customers),
      languages: { hi: "Hindi", en: "English", mr: "Marathi", gu: "Gujarati", pa: "Punjabi", bn: "Bengali", ta: "Tamil", te: "Telugu", kn: "Kannada", ml: "Malayalam" } };
  }
  async orders({ status, shop } = {}) {
    let o = shop ? this.db.orders.filter((x) => x.retailerId === shop) : this.db.orders.filter((x) => !isShopKind(x));
    if (status) { const w = new Set(status.split(",")); o = o.filter((x) => w.has(x.status)); }
    return { orders: clone(o.slice(0, 160)) };
  }
  async order(id) { return { order: clone(this._ord(id)) }; }

  async inbound({ retailerId, kind, text, sampleId, mediaBase64, mediaType, transcript, channel, intent }) {
    const r = this._ret(retailerId);
    const sample = this.seed.samples.find((s) => s.id === sampleId);
    const product = kind === "product" || sample?.kind === "product";
    const shownKind = sample?.kind === "parchi" || product ? "image" : kind;
    if (kind === "voice" && !sample && !transcript) throw new Error("Preview mode can't transcribe recordings. Try a sample voice note, or deploy to AWS so Amazon Bedrock can hear it.");
    if (kind === "image" && !sample) throw new Error("Preview mode can't read photos of lists. Try the sample, or deploy to AWS for Bedrock vision. To list a product, use Cloud Studio.");
    const id = newId();
    const photo = mediaBase64 ? `data:${mediaType};base64,${mediaBase64}` : null;
    const caption = product ? (text || sample?.text || "") : null;
    const o = { id, retailerId: r.id, retailerName: r.name, area: r.area, channel: channel || `simulator-${product ? "product" : shownKind}`, status: "received", kind: "order",
      input: { kind: shownKind, text: kind === "text" ? text : caption, sampleId, lang: r.lang, mediaUrl: photo, photo, art: sample?.art || null,
        intent: product ? "listing" : intent || null },
      createdAt: nowIso(), receivedAt: Date.now(), lines: [], warnings: [] };
    this.db.orders.unshift(o);
    this._msg(r.id, "in", shownKind, kind === "text" ? text : (caption ?? sample?.text ?? transcript ?? ""), { sampleId, parchi: sample?.kind === "parchi", product, photo, art: sample?.art || null });
    this._save();
    this._process(o.id, product ? caption : (sample?.text || transcript || text));
    return { order: clone(o) };
  }
  async _process(id, src) {
    const o = this._ord(id), r = this._ret(o.retailerId);
    await wait(500);
    if (o.input.kind === "voice") {
      o.status = "transcribing"; this._save(); await wait(1800);
      o.input.transcript = src;
    } else if (o.input.kind === "image") {
      o.status = "reading"; this._save(); await wait(1600);
      o.input.transcript = src;
    } else { o.status = "reading"; this._save(); await wait(700); }
    const want = o.input.intent || intentOf(src || "", o.input.kind);
    if (want === "sale" || want === "ready" || want === "listing") {
      await this._shopAction(o, r, want, src || "");
      o.ai = { engine: "rules (preview)", model: "on-device", ms: 1 };
      o.aiSeconds = Math.round((Date.now() - o.receivedAt) / 100) / 10;
      this._save(); return;
    }
    const cat = this._cat();
    const parsed = localParse(src, cat, r.aliases);
    o.ai = { engine: "rules (preview)", model: "on-device", ms: 1 };
    if (parsed.intent !== "order" && !parsed.items.length && !parsed.repeat_last) {
      const answer = retailerAnswer(parsed.question || src, r, this.db.catalog, r.lang);
      Object.assign(o, { status: "answered", kind: "question", answer, question: parsed.question || src });
      o.aiSeconds = Math.round((Date.now() - o.receivedAt) / 100) / 10;
      this._msg(r.id, "out", "text", answer);
      this._save(); return;
    }
    const last = this.db.orders.find((x) => x.retailerId === r.id && x.status === "billed" && x.id !== id);
    Object.assign(o, buildOrder(parsed, cat, r, this.db.profile, last?.lines), { kind: "order" });
    o.parsedItems = parsed.items;
    if (o.question) { o.answer = retailerAnswer(o.question, r, this.db.catalog, r.lang); this._msg(r.id, "out", "text", o.answer); }
    o.aiSeconds = Math.round((Date.now() - o.receivedAt) / 100) / 10;
    this._save();
    if (o.status === "ready" && this.db.profile.autopilot) await this.confirmOrder(id);
  }
  async updateOrder(id, { lines, unmatched, learn }) {
    const o = this._ord(id), r = this._ret(o.retailerId);
    if (o.status === "billed") throw new Error("This order is already billed.");
    const cat = this._cat();
    o.lines = (lines || []).filter((l) => cat.get(l.skuId)).map((l) => ({ ...l, qty: Number(l.qty || 0) }));
    o.unmatched = unmatched ?? o.unmatched;
    const learned = [];
    for (const a of learn || []) if (a.phrase && cat.get(a.skuId)) { (r.aliases ||= {})[a.phrase.toLowerCase().trim()] = a.skuId; learned.push(a); }
    recompute(o, cat, r, this.db.profile);
    o.learned = [...(o.learned || []), ...learned];
    this._save();
    return { order: clone(o), learned };
  }
  async confirmOrder(id) {
    const o = this._ord(id), r = this._ret(o.retailerId);
    if (o.status === "billed") return { order: clone(o) };
    recompute(o, this._cat(), r, this.db.profile);
    if (!o.lines.length) throw new Error("This order has no items to bill.");
    const p = this.db.profile; p.invoiceSeq += 1;
    o.invoice = { number: invoiceNumber(p.invoicePrefix || "SBT", p.invoiceSeq), date: nowIso(), amountInWords: rupeesInWords(o.totals.grandTotal), by: "dashboard" };
    o.status = "billed"; o.billedAt = nowIso();
    for (const l of o.lines) { const s = this.db.catalog.find((x) => x.id === l.skuId); if (s) s.stock -= Number(l.qty) + Number(l.freeQty || 0); }
    r.outstanding = Math.round((Number(r.outstanding || 0) + o.totals.grandTotal) * 100) / 100;
    r.lastOrderAt = o.billedAt;
    const link = `${location.origin}${location.pathname}#/bill/demo/${o.id}/preview`;
    o.stockIn = this._stockIn(r, o);
    const added = o.stockIn.reduce((a, c) => a + c.added, 0), fresh = o.stockIn.filter((c) => c.new).length;
    const body = o.lines.map((l) => `• ${l.name}${l.variant ? ` (${l.variant})` : ""} × ${l.qty}${l.freeQty ? ` (+${l.freeQty} free)` : ""} — ₹${inr(l.amount, true)}`).join("\n");
    const text = r.lang === "hi"
      ? `✅ *Order confirm* — Bill ${o.invoice.number}\n${firstName(r)} ji, aapka maal:\n${body}\n\n*Kul: ₹${inr(o.totals.grandTotal)}*\nIs bill ke baad baaki: ₹${inr(r.outstanding)}\nDelivery: kal subah\n📦 BazaarVaani stock apne aap update ho gaya: +${added} piece.${fresh ? ` ${fresh} naye product app mein publish karne ke liye taiyar hain.` : ""}`
      : `✅ *Order confirmed* — Bill ${o.invoice.number}\nHi ${firstName(r)}, here is your order:\n${body}\n\n*Total: ₹${inr(o.totals.grandTotal)}*\nOutstanding after this bill: ₹${inr(r.outstanding)}\nDelivery: tomorrow morning\n📦 Your BazaarVaani stock was updated automatically: +${added} pieces.`;
    const speech = r.lang === "en" ? `Hello ${firstName(r)}, your order is confirmed. ${o.lines.length} items, total ${o.totals.grandTotal} rupees. Delivery tomorrow morning. Thank you!`
      : `${firstName(r)} जी, नमस्ते। आपका ऑर्डर कन्फर्म हो गया है। ${o.lines.length} आइटम, कुल ${o.totals.grandTotal} रुपये। माल कल सुबह पहुँच जाएगा। धन्यवाद!`;
    this._msg(r.id, "out", "bill", text, { orderId: o.id, speech, speechLang: r.lang === "en" ? "en-IN" : "hi-IN" });
    this._save();
    return { order: clone(o), link };
  }
  async cancelOrder(id) { const o = this._ord(id); o.status = "cancelled"; this._save(); return { order: clone(o) }; }
  async clarifyOrder(id, message) {
    const o = this._ord(id), r = this._ret(o.retailerId);
    const phrases = (o.unmatched || []).map((u) => `"${u.phrase}"`).join(", ") || "kuch items";
    const msg = message || (r.lang === "hi" ? `${firstName(r)} ji, ${phrases} samajh nahi aaya. Kaunsa brand / size chahiye? 🙏` : `Hi ${firstName(r)}, we couldn't understand ${phrases}. Which brand / size?`);
    this._msg(r.id, "out", "text", msg); this._save(); return { sent: msg };
  }
  async dispatchOrder(id) { const o = this._ord(id); o.dispatched = true; this._save(); return { order: clone(o) }; }
  async dispatchAll() { let n = 0; for (const o of this.db.orders) if (o.status === "billed" && !o.dispatched) { o.dispatched = true; n++; } this._save(); return { dispatched: n }; }
  async thread(rid) { return { messages: clone(this.db.threads[rid] || []) }; }
  async retailers() { return { retailers: clone(this.db.retailers) }; }
  async upsertRetailer(b) {
    let r = b.id && this.db.retailers.find((x) => x.id === b.id);
    if (!r) { r = { id: newId("r"), outstanding: 0, aliases: {}, stateCode: "23" }; this.db.retailers.push(r); }
    Object.assign(r, { name: b.name, owner: b.owner || r.owner || "", area: b.area || r.area || "", phone: b.phone || r.phone || "", lang: b.lang || r.lang || "hi",
      creditLimit: Number(b.creditLimit ?? r.creditLimit ?? 0), cadenceDays: Number(b.cadenceDays || r.cadenceDays || 7) });
    this._save(); return { retailer: clone(r) };
  }
  async payment(rid, { amount, mode }) {
    const r = this._ret(rid); amount = Number(amount);
    if (!(amount > 0)) throw new Error("Enter an amount above ₹0.");
    const p = { id: newId("p"), retailerId: rid, amount, mode: mode || "cash", at: nowIso() };
    this.db.payments.unshift(p); r.outstanding = Math.round((r.outstanding - amount) * 100) / 100; this._save();
    return { payment: p, retailer: clone(r) };
  }
  async deleteAlias(rid, phrase) { const r = this._ret(rid); delete (r.aliases || {})[phrase]; this._save(); return { retailer: clone(r) }; }
  async messageRetailer(rid, { purpose, text, send }) {
    const r = this._ret(rid);
    const sch = this.db.catalog.filter((s) => s.scheme).slice(0, 2).map((s) => `${s.name} (${s.scheme.label})`).join(", ");
    const hi = r.lang === "hi";
    const draft = text || (purpose === "reminder"
      ? (hi ? `Namaste ${firstName(r)} ji 🙏 ${this.db.profile.name} ki taraf se yaad dilana tha — aapka ₹${inr(r.outstanding)} ka payment baaki hai. Is hafte UPI ya cash se clear kar dijiye. Dhanyavaad!`
        : `Hello ${firstName(r)}, a gentle reminder from ${this.db.profile.name}: ₹${inr(r.outstanding)} is pending. Please clear it this week. Thank you!`)
      : (hi ? `Namaste ${firstName(r)} ji 🙏 Is hafte ka order bhejna hai? Scheme chal rahi hai: ${sch}. Bas ek voice note bhej dijiye, bill hum bana denge.`
        : `Hello ${firstName(r)}, shall we send this week's stock? Running schemes: ${sch}. Just send a voice note.`));
    if (send) { this._msg(r.id, "out", "text", draft); this._save(); }
    return { text: draft, sent: !!send };
  }
  async catalog() { return { catalog: clone(this.db.catalog) }; }
  async upsertSku(b) {
    const id = b.id || b.name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 24);
    let s = this.db.catalog.find((x) => x.id === id);
    if (!s) { s = { id, active: true, unit: "pc" }; this.db.catalog.push(s); }
    Object.assign(s, { name: b.name, brand: b.brand || s.brand || "", category: b.category || s.category || "Other", mrp: +b.mrp || 0, rate: +b.rate || 0, gst: +b.gst || 0,
      hsn: b.hsn || "", caseSize: parseInt(b.caseSize) || 1, stock: +b.stock || 0, aliases: Array.isArray(b.aliases) ? b.aliases : String(b.aliases || "").split(",").map((x) => x.trim()).filter(Boolean), scheme: b.scheme ?? s.scheme ?? null });
    this._save(); return { sku: clone(s) };
  }
  async importCsv(csv) {
    const [head, ...rows] = csv.trim().split(/\r?\n/);
    const cols = head.split(",").map((c) => c.trim().toLowerCase());
    let n = 0;
    for (const row of rows) {
      const v = row.split(","); const o = Object.fromEntries(cols.map((c, i) => [c, (v[i] || "").trim()]));
      if (!o.name) continue;
      await this.upsertSku({ ...o, caseSize: o.casesize, aliases: (o.aliases || "").split("|") }); n++;
    }
    return { imported: n };
  }
  async insights() {
    return { insights: insightsCompute(this.db.orders, this.db.retailers, this.db.catalog, this.db.payments), loading: loadingSheet(this.db.orders, this.db.catalog) };
  }
  async loading() { return { loading: loadingSheet(this.db.orders, this.db.catalog) }; }
  async assistant(messages) {
    await wait(650);
    const q = messages[messages.length - 1]?.text || "";
    return ownerAnswer(q, this.db);
  }
  async tts() { return null; }
  async settings(fields) { Object.assign(this.db.profile, fields); this._save(); return { profile: clone(this.db.profile) }; }
  async resetDemo() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } this.db = this._fresh(); this._save(); return { seeded: true }; }
  async publicBill(tenant, id) {
    const o = this._ord(id); const r = this._ret(o.retailerId);
    return { order: clone(o), distributor: clone(this.db.profile), retailer: clone(r) };
  }
}

Object.assign(DemoApi.prototype, shopMethods);
