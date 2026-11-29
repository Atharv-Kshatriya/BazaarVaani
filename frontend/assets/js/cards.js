// The product card used on the home page, the storefront and the wishlist.
import { esc, icon, rs } from "./ui.js";
import { productPic } from "./images.js";

const NEW_DAYS = 7;

/** Badges come from real data only: bestseller rank, the discount, how new it is, how many are left. */
export function badgesFor(item, { rank = 99 } = {}) {
  const off = item.off ?? (item.mrp > item.price ? Math.round(100 - (100 * item.price) / item.mrp) : 0);
  const out = [];
  if (rank < 6) out.push(["teal", "Bestseller"]);
  if (off >= 12) out.push(["deal", "Hot deal"]);
  const listed = item.listedAt ? (Date.now() - new Date(item.listedAt).getTime()) / 864e5 : 999;
  if (item.studio || listed < NEW_DAYS) out.push(["orange", "New"]);
  const left = item.available ?? null;
  if (left !== null && left > 0 && left <= 3) out.push(["ink", `Only ${left} left`]);
  return out.slice(0, 2);
}

export function productCard(item, { rank = 99, wished = false, href } = {}) {
  const off = item.off ?? (item.mrp > item.price ? Math.round(100 - (100 * item.price) / item.mrp) : 0);
  const shop = item.shopName || item.shop?.name || "";
  const area = item.area || item.shop?.area || "";
  const soldOut = item.available !== undefined && item.available <= 0;
  return `<article class="pc">
    <a class="pc__link" href="${esc(href || `#/bazaar/item/${item.id}`)}" data-item="${esc(item.id)}">
      <span class="pc__img">${productPic(item, { w: 480, h: 600 })}
        <span class="pc__badges">${badgesFor(item, { rank }).map(([k, t]) => `<em class="badge badge--${k}">${esc(t)}</em>`).join("")}</span>
      </span>
      <span class="pc__shop">${esc(shop)}${area ? `, ${esc(area)}` : ""}</span>
      <span class="pc__title">${esc(item.title)}</span>
      <span class="pc__price"><b>${rs(item.price)}</b>${off ? `<s>${rs(item.mrp)}</s><i>${off}% off</i>` : ""}</span>
      <span class="pc__when ${soldOut ? "is-out" : ""}">${soldOut ? "Sold out online" : `${icon("clock")}Delivered today`}</span>
    </a>
    <button class="pc__wish" type="button" data-wish="${esc(item.id)}" aria-pressed="${wished}" aria-label="${wished ? "Remove from wishlist" : "Save to wishlist"}">${icon("heart")}</button>
  </article>`;
}
