// Real product photos for the demo catalogue, from Unsplash (free to use under
// the Unsplash License), loaded from Unsplash's image CDN. A shop's own Cloud
// Studio photo always wins. If a photo can't load (offline, blocked), the flat
// drawing of the product underneath shows instead, so nothing ever looks broken.
import { artSvg } from "./art.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const SKU_PHOTO = {
  "KURTI-RAYON": "1760287364219-160c234ded00",
  "KURTI-ANARKALI": "1760287364328-e30221615f2e",
  "KURTA-SET-3PC": "1741847639057-b51a25d42892",
  "CO-ORD-SET": "1763818104121-7d63caa456f1",
  "SAREE-GEORGETTE": "1641699862936-be9f49b1c38d",
  "SAREE-BANARASI": "1610030469983-98e550d6193c",
  "DUPATTA-CHIFFON": "1787220272461-2c53528c9349",
  "LEGGINGS-COTTON": "1523654999808-59842135e652",
  "NIGHTY-COTTON": "1763559031256-7cb09353b583",
  "SHIRT-MEN-COTTON": "1602810318383-e386cc2a3ccf",
  "FROCK-GIRLS": "1760287363879-6012adab292c",
  "JHUMKA-OXI": "1714733831162-0a6e849141be",
  "JHUMKA-GOLD": "1762686130435-897de4b26aac",
  "NECKSET-KUNDAN": "1738754719555-05aca36707b1",
  "BANGLE-SET-GOLD": "1690175867343-2af70ea57537",
  "PAYAL-OXI": "1774978237834-237b7aa7bd6c",
  "MAANG-TIKKA": "1762708594532-46345d574457",
  "JUTTI-PUNJABI": "1777980158663-eb1a4fdd230b",
  "KOLHAPURI": "1765961999112-7aea89449b62",
  "SANDAL-HEEL": "1630386474440-8f2e6d752a98",
  "SLIPPER-EVA": "1617370653117-ff3a94af6cef",
  "SNEAKER-CANVAS": "1676379760823-ebf91f45de0b",
  "BEDSHEET-DOUBLE": "1638878468165-a974415fed4f",
  "CUSHION-COVER-5": "1531592762598-58a792d73aed",
  "CURTAIN-DOOR": "1628428988931-14bc33099075",
  "TABLE-RUNNER": "1763659411533-66ab57c6d81b",
  "WALL-CLOCK": "1563861826100-9cb868fdbe1c",
  "DOORMAT-3": "1549295265-b0c1f7fb6147",
};

// Category and banner pictures.
export const SCENE = {
  ethnic: "1679006831648-7c9ea12e5807",      // woman in a green sari
  western: "1763719161838-da20920db2de",     // pink floral co-ord
  jewellery: "1762686130435-897de4b26aac",   // rows of jhumkas
  footwear: "1770049770706-6fc82ab583d8",    // rows of embroidered juttis
  home: "1553114552-c4ece3a33c93",           // throw pillows on a sofa
  kids: "1760287363879-6012adab292c",        // children's clothes on racks
  sari: "1617627143750-d86bc21e42bb",        // pink and orange sari
  bangles: "1761721133695-e7558dce99c4",     // glass bangles in a shop
  bridal: "1760080839074-07e553b0565e",      // bride with traditional jewellery
};

export const photoUrl = (id, w = 600, h = 0) => id
  ? `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}${h ? `&h=${h}` : ""}&q=70`
  : "";

/** Photo URL for a listing or catalogue item: the shop's own photo first, then the stock photo for its SKU. */
export function photoFor(item, w = 600, h = 0) {
  const own = item?.photo?.studio || item?.photo?.orig || (typeof item?.photo === "string" ? item.photo : "");
  if (own) return { src: own, own: true, cut: !!item?.photo?.studio };
  const id = SKU_PHOTO[item?.skuId || item?.id];
  return id ? { src: photoUrl(id, w, h), own: false, cut: false } : null;
}

/**
 * A product picture: the drawing sits underneath and the photo covers it once it loads.
 * cls is added to the wrapper; label is used as alt text.
 */
export function productPic(item, { cls = "", w = 600, h = 0, label, eager = false } = {}) {
  const p = photoFor(item, w, h);
  const alt = esc(label ?? item?.title ?? item?.name ?? "");
  return `<span class="ppic ${p?.cut ? "ppic--cut" : ""} ${cls}">${artSvg(item?.art, { label: "", backdrop: "soft" })}${p
    ? `<img src="${esc(p.src)}" alt="${alt}" ${eager ? "" : 'loading="lazy"'} decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`
    : ""}</span>`;
}

// Drawings shown behind category photos, in case a photo can't load.
const SCENE_ART = {
  ethnic: { kind: "anarkali", color: "#b8336a", accent: "#f3c34a" }, western: { kind: "coord", color: "#e07a2e", accent: "#ffffff" },
  jewellery: { kind: "necklace", color: "#d4a72c", accent: "#b8336a" }, footwear: { kind: "jutti", color: "#a8321f", accent: "#f3c34a" },
  home: { kind: "cushion", color: "#c0623a", accent: "#f3c34a" }, kids: { kind: "frock", color: "#f28ab2", accent: "#ffffff" },
  sari: { kind: "saree", color: "#e8618c", accent: "#f3c34a" }, bangles: { kind: "bangles", color: "#d4a72c", accent: "#b8336a" },
  bridal: { kind: "necklace", color: "#d4a72c", accent: "#0f9d96" },
};

/** A scene photo (category, banner) with a drawing behind it. */
export function scenePic(key, { cls = "", w = 700, h = 0, art = SCENE_ART[key] || null, label = "" } = {}) {
  const id = SCENE[key] || SKU_PHOTO[key];
  return `<span class="ppic ${cls}">${art ? artSvg(art, { backdrop: "soft" }) : ""}${id
    ? `<img src="${esc(photoUrl(id, w, h))}" alt="${esc(label)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`
    : ""}</span>`;
}
