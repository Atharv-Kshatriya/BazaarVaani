// The public home page, styled as a storefront: "Shop your voice". It reads the
// static demo catalogue, so it works before anyone signs in, and every product
// shows a real photo (Unsplash) with the drawing as a fallback.
import { esc, icon, toast, drawer, rs, waveBars, wordmark } from "../ui.js";
import { productPic, scenePic } from "../images.js";
import { productCard } from "../cards.js";
import { presetBazaar } from "./bazaar.js";
import { storeHeader, bindStoreHeader, CATS } from "./storehead.js";
import { openVoiceSearch, parseVoiceQuery } from "../voicesearch.js";

const SHORT = { "Western & daily wear": "Western" };
const AVATAR = ["#0f9d96", "#f47a1f", "#ef5a3c", "#2f55a4", "#7a4bb3", "#16794f", "#c98208"];

let seedCache = null;
async function loadSeed() {
  if (seedCache) return seedCache;
  const res = await fetch("assets/data/seed.json", { cache: "force-cache" });
  if (!res.ok) throw new Error("Could not load the shop catalogue.");
  seedCache = await res.json();
  return seedCache;
}

const sum = (a) => (a || []).reduce((x, y) => x + Number(y || 0), 0);

function showcase(seed) {
  const buffer = seed.network?.safetyBuffer ?? 3;
  const shops = Object.fromEntries(seed.retailers.map((r) => [r.id, r]));
  const live = seed.listings
    .filter((l) => l.status === "live" && shops[l.shopId]?.market?.live && l.stock > buffer)
    .map((l) => ({ ...l, shop: shops[l.shopId], shopName: shops[l.shopId].name, area: shops[l.shopId].area, available: l.stock - buffer,
      off: l.mrp > l.price ? Math.round(100 - (100 * l.price) / l.mrp) : 0,
      sold: sum(l.series?.walkin?.slice(-30)) + sum(l.series?.online?.slice(-30)) }));
  const bySku = {};
  for (const l of live) if (!bySku[l.skuId] || l.sold > bySku[l.skuId].sold) bySku[l.skuId] = l;
  const lowest = (sku) => live.filter((l) => l.skuId === sku).sort((a, b) => a.price - b.price)[0];
  const best = Object.values(bySku).sort((a, b) => b.sold - a.sold);
  const groups = CATS.map(([c]) => best.filter((l) => l.category === c));
  const trending = [];
  for (let i = 0; trending.length < 12 && i < 6; i++) for (const g of groups) if (g[i] && trending.length < 12) trending.push(g[i]);
  const liveShops = seed.retailers.filter((r) => r.market?.live).map((r) => ({ ...r, count: live.filter((l) => l.shopId === r.id).length }));
  const bestRank = Object.fromEntries(best.slice(0, 6).map((l, k) => [l.id, k]));
  return { live, trending, lowest, liveShops, bestRank, catalog: Object.fromEntries(seed.catalog.map((c) => [c.id, c])) };
}

const tile = (cls, inner, extra = "") => `<span class="hm__tile ${cls}" ${extra}>${inner}</span>`;

export async function renderLanding(root, ctx) {
  const { state } = ctx;
  const demo = state.api?.mode === "demo";
  let data;
  try { data = showcase(await loadSeed()); } catch { data = { live: [], trending: [], lowest: () => null, liveShops: [], bestRank: {}, catalog: {} }; }
  const { trending, lowest, liveShops, bestRank, catalog } = data;
  const sku = (id) => catalog[id] ? { ...catalog[id], skuId: id, title: catalog[id].name } : null;
  const priceTag = (id) => { const l = lowest(id); return l ? `<b class="hm__price">${rs(l.price)}</b>` : ""; };
  const skuTile = (id, cls) => { const c = sku(id); const l = lowest(id); return c ? `<a class="hm__tile ${cls}" href="#/bazaar/item/${esc(l?.id || "")}" ${l ? `data-item="${esc(l.id)}"` : 'data-go="#/bazaar"'}>${productPic(c, { w: 420, h: 420, eager: true })}${priceTag(id)}</a>` : ""; };

  root.innerHTML = `
  <div class="lp">
    ${storeHeader(ctx)}
    <main>
      <section class="hero" aria-roledescription="carousel" aria-label="Highlights">
        <div class="hero__track">
          <article class="hero__slide is-on" aria-roledescription="slide" aria-label="1 of 3">
            <div class="wrap hero__in">
              <div class="hero__copy">
                <h1>Shop Your Voice.</h1>
                <p>Experience next-gen shopping with BazaarVaani. Simply speak to find what you love, in Hindi, Hinglish or English, from the shops you already trust.</p>
                <div class="hero__cta">
                  <button class="btn btn--primary btn--lg" data-voice>Start Voice Search${icon("mic")}</button>
                  <button class="btn btn--outline btn--lg" data-scroll="cats">Explore Categories</button>
                </div>
                <p class="hero__note">${icon("clock")}Order by 3 pm, delivered by 7 pm from ${liveShops.length || 7} Indore shops</p>
              </div>
              <div class="hm" aria-hidden="false">
                ${skuTile("JHUMKA-GOLD", "hm__t1")}
                ${skuTile("KOLHAPURI", "hm__t2")}
                ${skuTile("BANGLE-SET-GOLD", "hm__t3")}
                <span class="hm__glow" aria-hidden="true"></span>
                ${skuTile("JUTTI-PUNJABI", "hm__center")}
                ${skuTile("NECKSET-KUNDAN", "hm__t4")}
                ${skuTile("SAREE-GEORGETTE", "hm__t5")}
                ${skuTile("CO-ORD-SET", "hm__t6")}
              </div>
            </div>
          </article>
          <article class="hero__slide" aria-roledescription="slide" aria-label="2 of 3">
            <div class="wrap hero__in">
              <div class="hero__copy">
                <h1>The Wedding Edit.</h1>
                <p>Kundan sets, jhumkas, bangles and Banarasi sarees from the jewellers and saree shops of Sarafa and Rajwada, at shop prices.</p>
                <div class="hero__cta">
                  <button class="btn btn--primary btn--lg" data-cat="Jewellery">Shop jewellery</button>
                  <button class="btn btn--outline btn--lg" data-filter='{"minOff":10}'>See all deals</button>
                </div>
              </div>
              <div class="hm hm--two">
                ${tile("hm__big", scenePic("bridal", { w: 700, h: 760, label: "Bride wearing traditional jewellery" }))}
                ${skuTile("SAREE-BANARASI", "hm__s1")}
                ${skuTile("JHUMKA-OXI", "hm__s2")}
                <span class="hm__glow hm__glow--orange" aria-hidden="true"></span>
              </div>
            </div>
          </article>
          <article class="hero__slide" aria-roledescription="slide" aria-label="3 of 3">
            <div class="wrap hero__in">
              <div class="hero__copy">
                <h1>Own a Shop? Run It by Voice.</h1>
                <p>Restock from your wholesaler, log a sale or put a product online by sending a WhatsApp voice note. No typing, no new app. New shops pay 0% commission for 3 months.</p>
                <div class="hero__cta">
                  <button class="btn btn--primary btn--lg" data-go="#/shop">Open the shop app</button>
                  <button class="btn btn--outline btn--lg" data-scroll="how">How it works</button>
                </div>
              </div>
              <div class="hm hm--two">
                ${tile("hm__big", scenePic("footwear", { w: 700, h: 760, label: "Embroidered juttis on a shop shelf" }))}
                <span class="hm__chat"><span class="hm__chatrow">${icon("mic")}${waveBars(20, 5)}<small>0:09</small></span><b>“Anarkali M size, das piece bhej do”</b><small>Neha Fashion, Rajwada</small></span>
                <span class="hm__bill"><small>Rangrez Wholesale</small><b>GST bill ready</b><span>10 × Cotton Anarkali (M)</span><b class="hm__bill-total">₹4,280</b></span>
                <span class="hm__glow" aria-hidden="true"></span>
              </div>
            </div>
          </article>
        </div>
        <div class="hero__dots" role="tablist" aria-label="Choose a slide">${[0, 1, 2].map((k) => `<button role="tab" aria-selected="${k === 0}" aria-label="Slide ${k + 1}" data-dot="${k}"></button>`).join("")}</div>
      </section>

      <section class="wrap sec" id="cats">
        <div class="secthead"><h2>Trending Categories</h2></div>
        <div class="tcats">${CATS.map(([c, key]) => `<button type="button" class="tcat" data-cat="${esc(c)}">${scenePic(key, { cls: "tcat__pic", w: 260, h: 260, label: c })}<span>${esc(SHORT[c] || c)}</span></button>`).join("")}</div>
      </section>

      <section class="wrap sec">
        <div class="secthead"><h2>Trending in Indore</h2><button class="more" data-go="#/bazaar">See all products</button></div>
        <div class="pgrid pgrid--home">${trending.map((l) => productCard(l, { rank: bestRank[l.id] ?? 99, wished: state.wish?.has(l.id) })).join("")}</div>
      </section>

      <section class="wrap sec">
        <div class="deals">
          <button class="deal deal--peach" data-filter='{"maxPrice":299}'><span class="deal__copy"><small>Deals</small><b>Under ₹299</b><span>Jhumkas, payals, dupattas</span></span>${productPic(sku("JHUMKA-OXI") || {}, { cls: "deal__pic", w: 300, h: 300 })}</button>
          <button class="deal deal--teal" data-filter='{"maxPrice":499}'><span class="deal__copy"><small>Deals</small><b>Under ₹499</b><span>Cushions, bangles, slippers</span></span>${productPic(sku("CUSHION-COVER-5") || {}, { cls: "deal__pic", w: 300, h: 300 })}</button>
          <button class="deal deal--orange" data-filter='{"minOff":10}'><span class="deal__copy"><small>Deals</small><b>10% off or more</b><span>Sarees, kurtis, footwear</span></span>${productPic(sku("SAREE-GEORGETTE") || {}, { cls: "deal__pic", w: 300, h: 300 })}</button>
        </div>
      </section>

      <section class="vband">
        <div class="wrap vband__in">
          <div class="vband__copy">
            <h2>Just say what you want.</h2>
            <p>BazaarVaani understands how Indore shops talk: Hindi, Hinglish and English, prices and all. Tap a phrase to try it, or tap the mic and say your own.</p>
          </div>
          <div class="vband__tries">
            ${["jhumke 300 ke andar", "red saree", "kolhapuri chappal", "cushion cover under 500", "bacchon ke kapde"].map((t) => `<button class="vtry" data-say="${esc(t)}">${icon("mic")}“${esc(t)}”</button>`).join("")}
            <button class="btn btn--light btn--lg vband__mic" data-voice>${icon("mic")}Speak now</button>
          </div>
        </div>
      </section>

      <section class="wrap sec">
        <div class="secthead"><h2>Shops near you</h2><span class="muted">Every order is packed by the shop itself</span></div>
        <div class="lp-shops">${liveShops.map((s, k) => `<a class="lp-shop" href="#/bazaar/shop/${esc(s.id)}" data-go="#/bazaar/shop/${esc(s.id)}">
          <span class="lp-shop__mark" style="background:${AVATAR[k % AVATAR.length]}">${esc(s.name.slice(0, 1))}</span>
          <span class="lp-shop__info"><b>${esc(s.name)}</b><small>${icon("pin")}${esc(s.area)}</small><small class="lp-shop__cats">${esc((s.categories || []).slice(0, 2).join(", "))}</small></span>
          <span class="lp-shop__n">${s.count} products</span></a>`).join("")}</div>
      </section>

      <section class="lp-three">
        <div class="wrap">
          <div class="secthead secthead--center"><h2>One bazaar, three apps</h2><p class="muted">The same orders, stock and bills flow between the shopper, the shop and its wholesaler.</p></div>
          <div class="lp-three__grid">
            <article class="lp-app">
              ${scenePic("sari", { cls: "lp-app__pic", w: 600, h: 340, label: "Shopper" })}
              <h3>Shop online</h3><p>For people in Indore who want their local shop's prices without the trip.</p>
              <ul><li>${icon("check")}Search by voice in Hindi or English</li><li>${icon("check")}Choose a 3-hour delivery slot</li><li>${icon("check")}Track your order to your door</li></ul>
              <button class="btn btn--primary" data-go="#/bazaar">Start shopping</button>
            </article>
            <article class="lp-app">
              ${scenePic("bangles", { cls: "lp-app__pic", w: 600, h: 340, label: "A bangle shop" })}
              <h3>Run your shop</h3><p>For shopkeepers who live on WhatsApp and don't have time to type.</p>
              <ul><li>${icon("check")}Restock and log sales by voice note</li><li>${icon("check")}A phone photo becomes a studio listing</li><li>${icon("check")}See dead stock, reorders and credit</li></ul>
              <button class="btn btn--outline" data-go="#/shop">Open the shop app</button>
            </article>
            <article class="lp-app">
              ${scenePic("kids", { cls: "lp-app__pic", w: 600, h: 340, label: "Clothes on wholesale racks" })}
              <h3>Wholesale billing</h3><p>For wholesalers whose clerks turn voice notes into GST bills by hand.</p>
              <ul><li>${icon("check")}Voice note to GST bill in seconds</li><li>${icon("check")}Sizes, dozens and schemes handled</li><li>${icon("check")}Khata, loading list and Munim-ji</li></ul>
              <button class="btn btn--outline" data-go="#/orders">Open the billing console</button>
            </article>
          </div>
        </div>
      </section>

      <section class="wrap sec lp-how" id="how">
        <div class="secthead"><h2>How one voice note becomes a sale</h2></div>
        <ol class="lp-steps">
          <li><span class="lp-step__n">1</span><h3>The shop speaks</h3><p>Neha Fashion sends a WhatsApp voice note to her wholesaler: “rayon kurti M size dus piece…”.</p>
            <span class="lp-step__vis lp-vn">${icon("play")}${waveBars(18, 3)}</span></li>
          <li><span class="lp-step__n">2</span><h3>The bill writes itself</h3><p>Amazon Bedrock hears and reads it. Rangrez Wholesale gets a GST bill with sizes, schemes and credit checked.</p>
            <span class="lp-step__vis lp-minibill"><span>Rayon kurti M × 10</span><b>₹2,995</b><span>Oxidised jhumka × 24</span><b>₹2,388</b></span></li>
          <li><span class="lp-step__n">3</span><h3>Stock goes online</h3><p>The shop's stock updates by itself, and a phone photo becomes a clean product listing.</p>
            <span class="lp-step__vis lp-stockup">${icon("box")}<b>+46 pieces</b><small>added to Neha Fashion</small></span></li>
          <li><span class="lp-step__n">4</span><h3>A neighbour orders</h3><p>A customer nearby orders the Anarkali. The shop packs it, and a rider batches it with 5 other drops.</p>
            <span class="lp-step__vis lp-stockup">${icon("truck")}<b>Today 4 – 7 pm</b><small>Anarkali, ${rs(lowest("KURTI-ANARKALI")?.price || 849)}</small></span></li>
        </ol>
      </section>
    </main>

    <footer class="lp-foot">
      <div class="wrap lp-foot__in">
        <div class="lp-foot__brand"><a class="lp-foot__logo" href="#/home">${wordmark()}</a>
          <p>Bazaar ki vaani: the voice of the market. Built for Tier 2 India, starting with Indore.</p></div>
        <nav class="lp-foot__links" aria-label="Footer">
          <div><b>Shop</b><button data-go="#/bazaar">All products</button><button data-filter='{"maxPrice":499}'>Deals</button><button data-filter='{"sort":"new"}'>New arrivals</button><button data-go="#/bazaar/orders">Track an order</button></div>
          <div><b>Business</b><button data-go="#/shop">Shop app</button><button data-go="#/orders">Wholesale billing</button>${state.profile ? "" : "<button data-signin>Sign in with a key</button>"}</div>
        </nav>
      </div>
      <div class="wrap lp-foot__small">
        <span>Demo network: Rangrez Wholesale, its shops and customers are fictional. Product photos from Unsplash.${demo ? " Preview mode: everything runs in your browser." : ""}</span>
        <span>Built on AWS (Free plan) for the Techfest 2026-27 Campus to Cloud Hackathon.</span>
      </div>
    </footer>
    <button class="vfab" data-voice aria-label="Search by voice">${icon("mic")}<span>Speak to shop</span></button>
  </div>`;

  const lp = root.querySelector(".lp");
  bindStoreHeader(lp, ctx, { onSignIn: () => signInDialog(ctx) });

  // hero carousel: one slide at a time, dots to choose, auto-advance unless the person prefers less motion
  const slides = [...lp.querySelectorAll(".hero__slide")];
  const dots = [...lp.querySelectorAll("[data-dot]")];
  let at = 0;
  const show = (k) => {
    at = (k + slides.length) % slides.length;
    slides.forEach((s, i) => { s.classList.toggle("is-on", i === at); s.setAttribute("aria-hidden", String(i !== at)); s.inert = i !== at; });
    dots.forEach((d, i) => d.setAttribute("aria-selected", String(i === at)));
  };
  show(0);
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  let timer = still ? null : setInterval(() => { if (!document.body.contains(lp)) return clearInterval(timer); if (!lp.querySelector(".hero:hover, .hero:focus-within")) show(at + 1); }, 6500);

  const go = async (hash, el) => {
    el && "disabled" in el && (el.disabled = true);
    try { await ctx.enter(hash); } catch (e) { toast(e.message, true); } finally { el && "disabled" in el && (el.disabled = false); }
  };
  lp.addEventListener("click", (e) => {
    if (e.target.closest(".sh, .sh-promo")) return;   // the header handles its own clicks
    const el = e.target.closest("[data-go],[data-cat],[data-item],[data-signin],[data-voice],[data-filter],[data-dot],[data-scroll],[data-say],[data-wish]");
    if (!el) return;
    e.preventDefault();
    if (el.dataset.dot) { clearInterval(timer); timer = null; return show(Number(el.dataset.dot)); }
    if (el.dataset.scroll) return document.getElementById(el.dataset.scroll)?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    if (el.dataset.wish) { ctx.toggleWish(el.dataset.wish); const on = state.wish.has(el.dataset.wish); el.setAttribute("aria-pressed", String(on)); el.setAttribute("aria-label", on ? "Remove from wishlist" : "Save to wishlist"); return; }
    if (el.hasAttribute("data-voice")) return openVoiceSearch(ctx);
    if (el.hasAttribute("data-signin")) return signInDialog(ctx);
    if (el.dataset.say) { const p = parseVoiceQuery(el.dataset.say); presetBazaar({ q: p.q, category: p.category, maxPrice: p.maxPrice, said: p.said }); return go("#/bazaar", el); }
    if (el.dataset.cat) { presetBazaar({ category: el.dataset.cat }); return go("#/bazaar", el); }
    if (el.dataset.filter) { presetBazaar(JSON.parse(el.dataset.filter)); return go("#/bazaar", el); }
    if (el.dataset.item) { presetBazaar({}); return go(`#/bazaar/item/${el.dataset.item}`, el); }
    if (el.dataset.go === "#/bazaar") presetBazaar({});
    go(el.dataset.go, el);
  });
}

export function signInDialog(ctx) {
  const d = drawer(`<h2>Sign in</h2>
    <p class="muted">Wholesalers sign in with the access key they got when the account was created.</p>
    <form class="grid" data-f>
      <label class="field"><span>Access key</span><input class="input" name="k" autocomplete="off" required placeholder="bb_…"></label>
      <p class="hint">Just looking around? The demo key is <b>demo</b>.</p>
      <div class="lp-dialog__row"><button type="button" class="btn btn--quiet" data-signup>Create a wholesaler account</button><button class="btn btn--primary">Sign in</button></div>
    </form>`, { modal: true });
  d.panel.querySelector("[data-f]").onsubmit = async (e) => {
    e.preventDefault();
    const k = e.target.k.value.trim();
    try { await ctx.signInWith(k); d.close(); ctx.go(k === "demo" ? "#/bazaar" : "#/orders"); } catch (err) { toast(err.message, true); }
  };
  d.panel.querySelector("[data-signup]").onclick = () => { d.close(); signUpDialog(ctx); };
}

function signUpDialog(ctx) {
  const d = drawer(`<h2>Create your wholesaler account</h2><form class="grid" data-f>
    <label class="field"><span>Business name</span><input class="input" name="name" required minlength="3" placeholder="e.g. Om Sai Agencies"></label>
    <label class="field"><span>Owner name</span><input class="input" name="owner"></label>
    <div class="grid grid--2"><label class="field"><span>GSTIN (optional)</span><input class="input" name="gstin" maxlength="15"></label>
    <label class="field"><span>State code</span><input class="input" name="stateCode" value="23" maxlength="2" inputmode="numeric"></label></div>
    <p class="hint">You start with a sample lifestyle catalogue (stock 0). Edit prices and stock in Catalogue.</p>
    <div class="lp-dialog__row"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn--primary">Create account</button></div></form>`, { modal: true });
  d.panel.querySelector("[data-f]").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    try {
      const res = await ctx.state.api.signup(f);
      d.close();
      drawer(`<h2>Account created</h2><p>Save this access key somewhere safe. It's the only way to sign in on another device.</p><p class="code">${esc(res.key)}</p><button class="btn btn--primary" data-close>I've saved it</button>`,
        { modal: true, onClose: async () => { try { await ctx.signInWith(res.key); ctx.go("#/orders"); } catch (err) { toast(err.message, true); } } });
    } catch (err) { toast(err.message, true); }
  };
}
