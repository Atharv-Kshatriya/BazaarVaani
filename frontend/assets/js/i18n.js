import { local } from "./storage.js";
// Interface strings. The owner can switch the dashboard to Hindi.
const S = {
  en: {
    orders: "Orders", loading: "Loading", khata: "Khata", insights: "Insights", catalog: "Catalogue", settings: "Settings",
    phone: "Shop WhatsApp", munim: "Munim-ji",
    open: "Open", all: "All", review: "Needs check", ready: "Ready", billed: "Billed", questions: "Questions",
    confirm: "Confirm & send bill", ask: "Ask retailer", cancel: "Cancel order", addItem: "Add item",
    heard: "What they sent", ledger: "Bill draft", total: "Total",
  },
  hi: {
    orders: "ऑर्डर", loading: "गाड़ी", khata: "खाता", insights: "हिसाब", catalog: "माल सूची", settings: "सेटिंग",
    phone: "दुकान का WhatsApp", munim: "मुनीम जी",
    open: "खुले", all: "सब", review: "जाँच बाकी", ready: "तैयार", billed: "बिल बना", questions: "सवाल",
    confirm: "पक्का करें, बिल भेजें", ask: "दुकानदार से पूछें", cancel: "ऑर्डर रद्द", addItem: "आइटम जोड़ें",
    heard: "दुकानदार ने भेजा", ledger: "बिल का ड्राफ़्ट", total: "कुल",
  },
};
let lang = local.get("bazaarvaani-ui-lang") || "en";
export const t = (k) => (S[lang] && S[lang][k]) || S.en[k] || k;
export const uiLang = () => lang;
export const setUiLang = (l) => { lang = l; local.set("bazaarvaani-ui-lang", l); document.documentElement.lang = l === "hi" ? "hi" : "en"; };
