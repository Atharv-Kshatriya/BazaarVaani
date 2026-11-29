// The storefront header used by the home page and every shopper screen:
// promo bar, logo, search with a mic, Voice Shop / Cart / Wishlist / Profile,
// and the Categories / Deals / New Arrivals menus.
import { esc, icon, toast, wordmark } from "../ui.js";
import { scenePic } from "../images.js";
import { presetBazaar } from "./bazaar.js";
import { openVoiceSearch } from "../voicesearch.js";

export const CATS = [
  ["Ethnic wear", "ethnic"], ["Western & daily wear", "western"], ["Jewellery", "jewellery"],
  ["Footwear", "footwear"], ["Home decor", "home"], ["Kids", "kids"],
];
const SHORT = { "Western & daily wear": "Western" };

export function storeHeader(ctx, { active = "" } = {}) {
  const { state } = ctx;
  const bag = (state.cart?.lines || []).reduce((a, l) => a + l.qty, 0);
  const wish = state.wish?.size || 0;
  const signedIn = !!state.profile;
  const me = signedIn ? (state.customers || []).find((c) => c.id === state.customerId) : null;
  return `
  <div class="sh-promo"><div class="wrap sh-promo__in">
    <span>${icon("truck")}<span>Same-day delivery in Indore: order by <b>3 pm</b>, get it by <b>7 pm</b>.</span></span>
    <a href="#/bazaar" data-go="#/bazaar">Shop now</a>
  </div></div>
  <header class="sh">
    <div class="wrap sh__in">
      <a class="sh__logo" href="#/home" aria-label="BazaarVaani home">${wordmark()}</a>
      <form class="sh__search" role="search" data-search>
        <label class="sr-only" for="shq">Search products</label>
        <input id="shq" name="q" placeholder="Search kurtis, jhumkas, shops… or just say it" autocomplete="off">
        <button type="button" class="sh__mic" data-voice aria-label="Search by voice">${icon("mic")}</button>
        <span class="sh__div" aria-hidden="true"></span>
        <button type="submit" class="sh__go" aria-label="Search">${icon("search")}</button>
      </form>
      <nav class="sh__icons" aria-label="Your account">
        <button class="sh__icon sh__icon--voice" type="button" data-voice>${icon("mic")}<span>Voice Shop</span></button>
        <a class="sh__icon ${active === "cart" ? "is-on" : ""}" href="#/bazaar/cart" data-go="#/bazaar/cart">${icon("bag")}${bag ? `<i>${bag}</i>` : ""}<span>Cart</span></a>
        <a class="sh__icon ${active === "wishlist" ? "is-on" : ""}" href="#/bazaar/wishlist" data-go="#/bazaar/wishlist">${icon("heart")}${wish ? `<i>${wish}</i>` : ""}<span>Wishlist</span></a>
        <div class="dd dd--right">
          <button class="sh__icon ${active === "orders" ? "is-on" : ""}" type="button" data-menu aria-expanded="false">${icon("user")}<span>Profile</span></button>
          <div class="dd__panel dd__panel--profile" role="menu">
            ${signedIn ? `<p class="dd__who">${icon("user")}<span><small>Shopping as</small><b>${esc(me?.name || "Guest")}</b>${me ? `<small>${esc(me.area)}</small>` : ""}</span></p>
              ${(state.customers || []).length > 1 ? `<label class="dd__pick"><span>Switch shopper (demo)</span><select class="select" data-customer>${state.customers.map((c) => `<option value="${c.id}" ${c.id === state.customerId ? "selected" : ""}>${esc(c.name)}, ${esc(c.area)}</option>`).join("")}</select></label>` : ""}`
              : `<p class="dd__who">${icon("user")}<span><b>Welcome</b><small>Sign in or just start shopping</small></span></p>`}
            <a href="#/bazaar/orders" data-go="#/bazaar/orders">${icon("truck")}My orders</a>
            <a href="#/bazaar/wishlist" data-go="#/bazaar/wishlist">${icon("heart")}Wishlist</a>
            <hr>
            <a href="#/shop" data-go="#/shop">${icon("store")}My shop <small>for shopkeepers</small></a>
            <a href="#/orders" data-go="#/orders">${icon("book")}Wholesale billing <small>for wholesalers</small></a>
            <hr>
            ${signedIn ? `<button type="button" data-signout>${icon("lock")}Sign out</button>` : `<button type="button" data-signin>${icon("lock")}Sign in with an access key</button>`}
          </div>
        </div>
      </nav>
    </div>
    <nav class="wrap sh__nav" aria-label="Shop">
      <div class="dd">
        <button type="button" data-menu aria-expanded="false">${icon("grid")}Categories${icon("chev")}</button>
        <div class="dd__panel dd__panel--cats" role="menu">
          ${CATS.map(([c, key]) => `<button type="button" data-cat="${esc(c)}">${scenePic(key, { cls: "dd__pic", w: 160, h: 160 })}<span>${esc(SHORT[c] || c)}</span></button>`).join("")}
        </div>
      </div>
      <div class="dd">
        <button type="button" data-menu aria-expanded="false">Deals${icon("chev")}</button>
        <div class="dd__panel" role="menu">
          <button type="button" data-filter='{"maxPrice":299}'>Under ₹299</button>
          <button type="button" data-filter='{"maxPrice":499}'>Under ₹499</button>
          <button type="button" data-filter='{"minOff":10}'>10% off or more</button>
          <button type="button" data-filter='{"category":"Jewellery","minOff":1}'>Jewellery deals</button>
        </div>
      </div>
      <div class="dd">
        <button type="button" data-menu aria-expanded="false">New Arrivals${icon("chev")}</button>
        <div class="dd__panel" role="menu">
          <button type="button" data-filter='{"sort":"new"}'>Newest first</button>
          <button type="button" data-filter='{"sort":"new","studio":true}'>Fresh from shop phones (Cloud Studio)</button>
        </div>
      </div>
      <a class="sh__navlink" href="#/bazaar" data-go="#/bazaar">All products</a>
      <a class="sh__navlink sh__navlink--sell" href="#/shop" data-go="#/shop">${icon("store")}Sell on BazaarVaani</a>
    </nav>
  </header>`;
}

/** Wire up a header rendered by storeHeader. Returns nothing; listeners die with the element. */
export function bindStoreHeader(root, ctx, { onSignIn } = {}) {
  const go = async (hash, el) => {
    el && (el.disabled = true);
    try { await ctx.enter(hash); } catch (e) { toast(e.message, true); } finally { el && (el.disabled = false); }
  };
  const closeMenus = (except) => root.querySelectorAll(".dd.is-open").forEach((d) => { if (d !== except) { d.classList.remove("is-open"); d.querySelector("[data-menu]")?.setAttribute("aria-expanded", "false"); } });
  root.querySelector("[data-search]")?.addEventListener("submit", (e) => {
    e.preventDefault();
    presetBazaar({ q: e.target.q.value.trim() });
    go("#/bazaar");
  });
  root.querySelector("[data-customer]")?.addEventListener("change", (e) => { ctx.state.customerId = e.target.value; closeMenus(); ctx.rerender(); });
  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-menu],[data-voice],[data-go],[data-cat],[data-filter],[data-signin],[data-signout]");
    if (!t || !root.contains(t) || !t.closest(".sh, .sh-promo")) { if (!e.target.closest(".dd")) closeMenus(); return; }
    if (t.hasAttribute("data-menu")) {
      const dd = t.closest(".dd"); const on = !dd.classList.contains("is-open");
      closeMenus(dd); dd.classList.toggle("is-open", on); t.setAttribute("aria-expanded", String(on)); return;
    }
    e.preventDefault();
    closeMenus();
    if (t.hasAttribute("data-voice")) return openVoiceSearch(ctx);
    if (t.hasAttribute("data-signin")) return onSignIn?.();
    if (t.hasAttribute("data-signout")) return ctx.signOut();
    if (t.dataset.cat) { presetBazaar({ category: t.dataset.cat }); return go("#/bazaar", t); }
    if (t.dataset.filter) { presetBazaar(JSON.parse(t.dataset.filter)); return go("#/bazaar", t); }
    if (t.dataset.go === "#/bazaar") presetBazaar({});
    go(t.dataset.go, t);
  });
  if (!keyBound) {
    keyBound = true;
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll(".dd.is-open").forEach((d) => d.classList.remove("is-open")); });
  }
}
let keyBound = false;
