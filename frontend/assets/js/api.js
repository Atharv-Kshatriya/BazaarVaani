// API client. LiveApi talks to the AWS backend (API Gateway -> Lambda);
// DemoApi (engine/demo-api.js) runs the same logic in the browser.
import { DemoApi } from "./engine/demo-api.js";
import { local } from "./storage.js";

class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export class LiveApi {
  constructor(base, key) { this.mode = "live"; this.base = base.replace(/\/$/, ""); this.key = key || ""; }
  setKey(k) { this.key = k; }
  async req(method, path, body, { timeout = 30000, auth = true } = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(this.base + path, {
        method, signal: ctl.signal,
        headers: { "content-type": "application/json", ...(auth && this.key ? { "x-bazaarvaani-key": this.key } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(data.message || `Request failed (${res.status}).`, res.status, data.error);
      return data;
    } catch (e) {
      if (e.name === "AbortError") throw new ApiError("The server took too long to answer. Check your connection and try again.", 0, "timeout");
      if (e instanceof ApiError) throw e;
      throw new ApiError("Can't reach BazaarVaani right now. Check your internet connection.", 0, "network");
    } finally { clearTimeout(t); }
  }
  health() { return this.req("GET", "/health", undefined, { timeout: 4000, auth: false }); }
  session(key) { return this.req("POST", "/session", { key }, { auth: false }); }
  signup(b) { return this.req("POST", "/signup", b, { auth: false }); }
  bootstrap() { return this.req("GET", "/bootstrap"); }
  orders({ status, shop } = {}) {
    const p = new URLSearchParams(Object.entries({ status, shop }).filter(([, v]) => v));
    return this.req("GET", "/orders" + (p.toString() ? `?${p}` : ""));
  }
  order(id) { return this.req("GET", `/orders/${id}`); }
  inbound(b) { return this.req("POST", "/inbound", b, { timeout: 45000 }); }
  updateOrder(id, b) { return this.req("POST", `/orders/${id}/update`, b); }
  confirmOrder(id) { return this.req("POST", `/orders/${id}/confirm`, {}, { timeout: 45000 }); }
  cancelOrder(id) { return this.req("POST", `/orders/${id}/cancel`, {}); }
  clarifyOrder(id, message) { return this.req("POST", `/orders/${id}/clarify`, { message }); }
  dispatchOrder(id) { return this.req("POST", `/orders/${id}/dispatch`, {}); }
  dispatchAll() { return this.req("POST", "/loading/dispatch-all", {}); }
  thread(rid) { return this.req("GET", `/threads/${rid}`); }
  retailers() { return this.req("GET", "/retailers"); }
  upsertRetailer(b) { return this.req("POST", "/retailers", b); }
  payment(rid, b) { return this.req("POST", `/retailers/${rid}/payment`, b); }
  deleteAlias(rid, phrase) { return this.req("POST", `/retailers/${rid}/aliases/delete`, { phrase }); }
  messageRetailer(rid, b) { return this.req("POST", `/retailers/${rid}/message`, b, { timeout: 40000 }); }
  catalog() { return this.req("GET", "/catalog"); }
  upsertSku(b) { return this.req("POST", "/catalog", b); }
  importCsv(csv) { return this.req("POST", "/catalog/import", { csv }); }
  insights() { return this.req("GET", "/insights"); }
  loading() { return this.req("GET", "/loading"); }
  assistant(messages) { return this.req("POST", "/assistant", { messages }, { timeout: 45000 }); }
  tts(text, lang) { return this.req("POST", "/tts", { text, lang }); }
  settings(fields) { return this.req("POST", "/settings", fields); }
  resetDemo() { return this.req("POST", "/demo/reset", {}, { timeout: 60000 }); }
  // shop app
  shopHome(rid) { return this.req("GET", `/shops/${rid}/home`); }
  updateListing(rid, lid, b) { return this.req("POST", `/shops/${rid}/listings/${lid}`, b); }
  shopSale(rid, b) { return this.req("POST", `/shops/${rid}/sale`, b); }
  shopBills(rid) { return this.req("GET", `/shops/${rid}/bills`); }
  makeBill(rid, b) { return this.req("POST", `/shops/${rid}/bills`, b); }
  voidBill(rid, bid) { return this.req("POST", `/shops/${rid}/bills/${bid}/void`, {}); }
  setAutoRestock(rid, on) { return this.req("POST", `/shops/${rid}/autorestock`, { on }); }
  studio(rid, { photo, caption }) {
    const [head, b64] = String(photo || "").split(",");
    return this.req("POST", `/shops/${rid}/studio`, { imageBase64: b64, mediaType: (head.match(/data:([^;]+)/) || [])[1] || "image/jpeg", caption }, { timeout: 60000 });
  }
  restock(rid, b) { return this.req("POST", `/shops/${rid}/restock`, b); }
  packed(rid, oid) { return this.req("POST", `/shops/${rid}/orders/${oid}/packed`, {}); }
  creditApply(rid, amount) { return this.req("POST", `/shops/${rid}/credit/apply`, { amount }); }
  joinMarket(rid) { return this.req("POST", `/shops/${rid}/join`, {}); }
  shopAssistant(rid, messages) { return this.req("POST", `/shops/${rid}/assistant`, { messages }, { timeout: 45000 }); }
  // marketplace
  market({ q, category, shop } = {}) {
    const p = new URLSearchParams(Object.entries({ q, category, shop }).filter(([, v]) => v));
    return this.req("GET", "/market" + (p.toString() ? `?${p}` : ""));
  }
  placeOrder(b) { return this.req("POST", "/market/orders", b); }
  voiceSearch(b) { return this.req("POST", "/voice-search", b, { timeout: 30000 }); }
  myOrders(customer) { return this.req("GET", "/market/orders" + (customer ? `?customer=${encodeURIComponent(customer)}` : "")); }
  advanceOrder(oid) { return this.req("POST", `/market/orders/${oid}/advance`, {}); }
  batches(date) { return this.req("GET", "/market/batches" + (date ? `?date=${date}` : "")); }
  publicBill(tenant, id, token) { return this.req("GET", `/public/bill/${tenant}/${id}/${token}`, undefined, { auth: false }); }
}

export async function makeApi() {
  const cfg = window.BAZAARVAANI_CONFIG || { apiBase: "/api", mode: "auto" };
  const loadDemo = async () => {
    const [seed, lex] = await Promise.all([
      fetch(new URL("../data/seed.json", import.meta.url)).then((r) => r.json()),
      fetch(new URL("../data/lexicon.json", import.meta.url)).then((r) => r.json()),
    ]);
    return new DemoApi(seed, lex);
  };
  if (cfg.mode === "demo") return loadDemo();
  const live = new LiveApi(cfg.apiBase || "/api", local.get("bazaarvaani-key"));
  try {
    const h = await live.health();
    if (h && h.ok) return live;
  } catch { /* fall through */ }
  if (cfg.mode === "live") return live; // deployed: surface errors instead of silently switching
  return loadDemo();
}
