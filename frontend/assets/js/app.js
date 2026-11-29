import { makeApi } from "./api.js";
import { esc, icon, logo, toast, $, awsRegionName, wordmark } from "./ui.js";
import { t, setUiLang, uiLang } from "./i18n.js";
import { renderLanding } from "./views/landing.js";
import { renderOrders } from "./views/orders.js";
import { renderLoading } from "./views/loading.js";
import { renderKhata } from "./views/khata.js";
import { renderInsights } from "./views/insights.js";
import { renderCatalog } from "./views/catalog.js";
import { renderSettings } from "./views/settings.js";
import { renderBill } from "./views/bill.js";
import { renderShop, shopTitle } from "./views/shop.js";
import { renderBazaar, bazaarTitle } from "./views/bazaar.js";
import { storeHeader, bindStoreHeader } from "./views/storehead.js";
import { signInDialog } from "./views/landing.js";
import { mountPhone } from "./dock/phone.js";
import { mountMunim } from "./dock/munim.js";
import { local } from "./storage.js";

const WORKING = new Set(["received", "transcribing", "transcribed", "reading"]);

const state = {
  api: null, key: null, profile: null, catalog: [], retailers: [], samples: [], whatsapp: {}, languages: {},
  orders: [], filter: "active", selectedId: null, dockTab: "phone", phoneRetailer: "R01", munim: [], dockOpen: false,
  role: "wholesaler", shopId: "R01", customerId: "C03", cart: { shopId: null, lines: [] }, network: {}, customers: [],
  justSent: new Set(), writtenIn: new Set(),
  wish: new Set((() => { try { return JSON.parse(localStorage.getItem("bv-wish") || "[]"); } catch { return []; } })()),
};

const ctx = {
  state,
  t,
  toast,
  go: (hash) => { if (location.hash !== hash) location.hash = hash; else route(); },
  async refreshOrders() {
    try {
      const { orders } = await state.api.orders();
      state.orders = orders;
      updateBadge();
      return orders;
    } catch (e) { if (e.status === 401) return signOut(); throw e; }
  },
  async refreshMaster() {
    const b = await state.api.bootstrap();
    Object.assign(state, { profile: b.profile, catalog: b.catalog, retailers: b.retailers, samples: b.samples || [], whatsapp: b.whatsapp || {}, languages: b.languages || {},
      network: b.network || {}, customers: b.customers || [] });
    if (!state.customers.find((c) => c.id === state.customerId)) state.customerId = state.customers[0]?.id;
  },
  retailer: (id) => state.retailers.find((r) => r.id === id),
  sku: (id) => state.catalog.find((s) => s.id === id),
  openDock(tab) { state.dockTab = tab || state.dockTab; state.dockOpen = true; renderDock(); $(".shell")?.classList.add("dock-open"); },
  closeDock() { state.dockOpen = false; $(".shell")?.classList.remove("dock-open"); },
  rerender: () => route(),
  signOut: () => signOut(),
  // From the home page: sign in to the demo network if needed, then open a screen.
  async enter(hash) {
    if (!state.profile) await signIn("demo", true);
    ctx.go(hash);
  },
  signInWith: (key) => signIn(key),
  async ensureSession() { if (!state.profile) await signIn("demo", true); },
  toggleWish(id) {
    if (state.wish.has(id)) state.wish.delete(id); else state.wish.add(id);
    try { localStorage.setItem("bv-wish", JSON.stringify([...state.wish])); } catch { /* storage blocked: keep it for this visit */ }
    ctx.refreshHeader();
  },
  // Update the cart and wishlist counts in whichever header is on screen.
  refreshHeader() {
    const bag = (state.cart?.lines || []).reduce((a, l) => a + l.qty, 0);
    const set = (sel, n) => document.querySelectorAll(sel).forEach((a) => { let i = a.querySelector("i"); if (!n) { i?.remove(); return; } if (!i) { i = document.createElement("i"); a.querySelector("svg").after(i); } i.textContent = n; });
    set('.sh__icon[href="#/bazaar/cart"]', bag);
    set('.sh__icon[href="#/bazaar/wishlist"]', state.wish.size);
    document.querySelectorAll("[data-bag]").forEach((b) => { b.hidden = !bag; b.textContent = bag; });
  },
};
window.__bazaarvaani = ctx; // handy for debugging in the console

async function boot() {
  document.documentElement.lang = uiLang() === "hi" ? "hi" : "en";
  state.api = await makeApi();
  window.addEventListener("hashchange", route);
  const m = location.hash.match(/^#\/bill\/([^/]+)\/([^/]+)\/([^/]+)/);
  if (m) return renderBill(document.getElementById("app"), ctx, m[1], m[2], m[3]);
  const saved = local.get("bazaarvaani-key");
  if (saved) {
    try { await signIn(saved, true); } catch { local.del("bazaarvaani-key"); }
  }
  route();
}

async function signIn(key, quiet = false) {
  const res = await state.api.session(key);
  state.key = res.key;
  state.api.setKey?.(res.key);
  local.set("bazaarvaani-key", res.key);
  await ctx.refreshMaster();
  await ctx.refreshOrders();
  if (!state.retailers.find((r) => r.id === state.phoneRetailer)) state.phoneRetailer = state.retailers[0]?.id;
  startPolling();
  if (!quiet) toast(`Signed in to ${state.profile.name}`);
}

function signOut() {
  local.del("bazaarvaani-key");
  stopPolling();
  state.profile = null;
  ctx.go("#/home");
}

const NAV = {
  wholesaler: [["orders", "inbox"], ["loading", "truck"], ["khata", "book"], ["insights", "chart"], ["catalog", "box"], ["settings", "gear"]],
  shop: [["shop", "home", "Today"], ["shop/billing", "receipt", "Billing"], ["shop/stock", "box", "Stock"], ["shop/studio", "sparkle", "Studio"], ["shop/money", "rupee", "Money"], ["shop/deliveries", "truck", "Deliveries"]],
  customer: [["home", "home", "Home"], ["bazaar", "store", "Shop"], ["bazaar/wishlist", "heart", "Wishlist"], ["bazaar/cart", "bag", "Cart"], ["bazaar/orders", "truck", "Orders"]],
};
const ROLES = [["customer", "Shop online", "Shop", "#/bazaar", "bag"], ["shop", "My shop", "My shop", "#/shop", "store"], ["wholesaler", "Wholesale", "Wholesale", "#/orders", "book"]];
const roleOf = (name) => (name === "shop" ? "shop" : name === "bazaar" ? "customer" : "wholesaler");

function renderShell() {
  const app = document.getElementById("app");
  const demo = state.api.mode === "demo";
  const bagN = (state.cart?.lines || []).reduce((a, l) => a + l.qty, 0);
  const store = state.role === "customer";
  const biz = state.role === "wholesaler" ? `${esc(state.profile.name)}${state.profile.tagline || state.profile.address ? `, ${esc(state.profile.tagline || state.profile.address)}` : ""}`
    : state.role === "shop" ? "Shop app" : `Delivering in ${esc(state.network?.city || "Indore")}`;
  app.innerHTML = `
  <div class="shell ${store ? "shell--store no-dock" : ""}">
    ${store ? `<div class="shellhead">${storeHeader(ctx)}</div>` : `<header class="appbar">
      <a class="appbar__brand" href="#/home" aria-label="BazaarVaani home">${wordmark()}</a>
      <nav class="roles" aria-label="Choose an app">${ROLES.map(([r, label, short, href, ic]) => `<a href="${href}" class="roles__btn" aria-current="${state.role === r}">${icon(ic)}<span class="roles__long">${label}</span><span class="roles__short">${short}</span></a>`).join("")}</nav>
      <div class="topbar__right">
        <span class="mode-pill ${demo ? "mode-pill--demo" : ""}" title="${demo ? "Running on this device without AWS" : `Connected to AWS (${awsRegionName()})`}">${demo ? "Preview mode" : "Live on AWS"}</span>
        <button class="btn btn--sm btn--quiet" id="langBtn" title="Interface language">${uiLang() === "hi" ? "English" : "हिंदी"}</button>
        <button class="btn btn--sm dock-toggle" data-dock="phone" title="Shop WhatsApp simulator">${icon("whatsapp")}<span>${t("phone")}</span></button>
        <button class="btn btn--sm dock-toggle" data-dock="munim" title="Munim-ji assistant">${icon("chat")}<span>${t("munim")}</span></button>
      </div>
    </header>`}
    <nav class="rail" aria-label="Sections">
      <h1 id="viewTitle" class="sr-only">${t("orders")}</h1>
      <div class="rail__links">${NAV[state.role].map(([k, ic, label]) => `<a class="navlink ${k === "settings" ? "navlink--extra" : ""}" href="#/${k}" data-nav="${k}">${icon(ic)}<span>${label || t(k)}</span>${k === "orders" ? '<span class="badge" id="navBadge" hidden></span>' : ""}${k === "bazaar/cart" ? `<span class="badge" data-bag ${bagN ? "" : "hidden"}>${bagN}</span>` : ""}</a>`).join("")}</div>
      <span class="topbar__biz">${biz}</span>
    </nav>
    <div class="body">
      <div class="main"><section class="view" id="view" tabindex="-1"></section></div>
      <aside class="dock" aria-label="Side panel">
        <div class="dock__tabs" role="tablist">
          <button class="dock__tab" role="tab" data-tab="phone">${icon("whatsapp")}${t("phone")}</button>
          <button class="dock__tab" role="tab" data-tab="munim">${icon("chat")}${t("munim")}</button>
          <button class="iconbtn dock-toggle" data-close-dock aria-label="Close panel">${icon("x")}</button>
        </div>
        <div class="dock__body" id="dockBody"></div>
      </aside>
    </div>
  </div>`;
  if (store) bindStoreHeader(app.querySelector(".shell"), ctx, { onSignIn: () => signInDialog(ctx) });
  app.querySelector("#langBtn")?.addEventListener("click", () => { setUiLang(uiLang() === "hi" ? "en" : "hi"); renderShell(); route(); });
  app.querySelectorAll("[data-dock]").forEach((b) => (b.onclick = () => ctx.openDock(b.dataset.dock)));
  app.querySelector("[data-close-dock]").onclick = () => ctx.closeDock();
  app.querySelectorAll(".dock__tab").forEach((b) => (b.onclick = () => { state.dockTab = b.dataset.tab; renderDock(); }));
  renderDock();
  updateBadge();
}

function renderDock() {
  const body = document.getElementById("dockBody");
  if (!body) return;
  document.querySelectorAll(".dock__tab").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === state.dockTab)));
  if (state.dockTab === "munim") mountMunim(body, ctx); else mountPhone(body, ctx);
}

function updateBadge() {
  const b = document.getElementById("navBadge");
  if (!b) return;
  const n = state.orders.filter((o) => o.status === "review" || o.status === "ready").length;
  b.hidden = !n; b.textContent = n;
}

const VIEWS = { orders: renderOrders, loading: renderLoading, khata: renderKhata, insights: renderInsights, catalog: renderCatalog, settings: renderSettings,
  shop: renderShop, bazaar: renderBazaar };

async function route() {
  const hash = location.hash || "#/home";
  const bill = hash.match(/^#\/bill\/([^/]+)\/([^/]+)\/([^/]+)/);
  if (bill) { stopPolling(); return renderBill(document.getElementById("app"), ctx, bill[1], bill[2], bill[3]); }
  const [, name = "home", arg] = hash.match(/^#\/(\w+)(?:\/(.+))?/) || [];
  if (name === "home" || name === "gate" || (!state.profile && name !== "bazaar")) {
    document.documentElement.classList.add("on-home");
    window.scrollTo(0, 0);
    return renderLanding(document.getElementById("app"), ctx);
  }
  document.documentElement.classList.remove("on-home");
  if (!state.profile) {   // a shop's QR link opens the storefront straight away
    try { await signIn("demo", true); } catch (e) { toast(e.message, true); return ctx.go("#/home"); }
  }
  if (!document.querySelector(".shell")) { renderShell(); startPolling(); }
  const view = VIEWS[name] || renderOrders;
  const role = roleOf(VIEWS[name] ? name : "orders");
  if (role !== state.role) { state.role = role; renderShell(); }
  const navKey = name === "shop" || name === "bazaar" ? (arg && !arg.startsWith("item") && !arg.startsWith("shop") ? `${name}/${arg.split("/")[0]}` : name) : name;
  document.querySelectorAll("[data-nav]").forEach((a) => a.setAttribute("aria-current", a.dataset.nav === navKey ? "page" : "false"));
  document.querySelectorAll("[data-bag]").forEach((b) => { const n = (state.cart?.lines || []).reduce((a, l) => a + l.qty, 0); b.hidden = !n; b.textContent = n; });
  const title = document.getElementById("viewTitle");
  if (title) title.textContent = name === "shop" ? shopTitle(arg) : name === "bazaar" ? bazaarTitle(arg) : t(VIEWS[name] ? name : "orders");
  if (name === "orders") state.selectedId = arg || null;
  view(document.getElementById("view"), ctx, arg);
}

// ------------------------------------------------------------------ polling
let pollTimer = null;
function startPolling() {
  stopPolling();
  const tick = async () => {
    try {
      const before = JSON.stringify(state.orders.map((o) => [o.id, o.status, o.updatedAt]));
      await ctx.refreshOrders();
      const after = JSON.stringify(state.orders.map((o) => [o.id, o.status, o.updatedAt]));
      if (before !== after) document.dispatchEvent(new CustomEvent("bazaarvaani:orders"));
      document.dispatchEvent(new CustomEvent("bazaarvaani:tick"));
    } catch { /* offline: try again next tick */ }
    const busy = state.orders.some((o) => WORKING.has(o.status)) || state.justSent.size;
    pollTimer = setTimeout(tick, busy ? 1500 : 6000);
  };
  pollTimer = setTimeout(tick, 1500);
}
function stopPolling() { clearTimeout(pollTimer); pollTimer = null; }
ctx.kick = () => { stopPolling(); startPolling(); };

try { if (window.self !== window.top) document.documentElement.classList.add("is-framed"); } catch { document.documentElement.classList.add("is-framed"); }
try { if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {}); } catch { /* blocked in sandboxed frames */ }
// A stock photo that can't load (offline, blocked) quietly leaves the drawing underneath.
document.addEventListener("error", (e) => { const t = e.target; if (t?.tagName === "IMG" && t.closest(".ppic")) t.remove(); }, true);
boot().catch((e) => {
  document.getElementById("app").innerHTML = `<div class="empty" style="padding-top:20vh">${icon("alert")}<strong>BazaarVaani could not start</strong><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Try again</button></div>`;
});
