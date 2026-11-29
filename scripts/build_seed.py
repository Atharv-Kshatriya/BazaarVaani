#!/usr/bin/env python3
"""Generates the BazaarVaani demo dataset used by both the AWS backend seeder and
the browser preview, so the two can never drift apart.

Run:  python3 scripts/build_seed.py
Writes seed.json and lexicon.json to backend/src/bazaarvaani/data and
frontend/assets/data.

One city network (Indore): a fashion & lifestyle wholesaler, the shops it
supplies (who also sell on the BazaarVaani marketplace) and their customers.
All businesses, people and phone numbers are fictional demo data.
Prices are indicative. GST follows the structure in force from 22 Sep 2025:
apparel and footwear 5% up to Rs 2,500 per piece and 18% above; imitation
jewellery 3%; textile home furnishings 5%; clocks 18%.
"""
import json
import os
import random
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IST = timezone(timedelta(hours=5, minutes=30))
NOW = datetime(2026, 11, 27, 9, 30, tzinfo=IST)

APPAREL_SIZES = ["S", "M", "L", "XL", "XXL"]
SHOE_W = ["4", "5", "6", "7", "8"]
SHOE_M = ["6", "7", "8", "9", "10"]
BANGLE = ["2.4", "2.6", "2.8"]

# ---------------------------------------------------------------------------
# Wholesale catalogue. rate = price to the shop EXCLUDING GST (about half of
# MRP, typical for unbranded lifestyle goods). caseSize = pieces in a "set" /
# "bundle" / "dibba". art = how the browser draws a product picture.
# ---------------------------------------------------------------------------
C = []


def sku(id, name, cat, mrp, gst, hsn, case, stock, aliases, art, sizes=None, colors=None,
        rule=None, scheme=None, unit="pc", share=0.5, velocity=3):
    rate = round(mrp * share / (1 + gst / 100), 2)
    C.append({
        "id": id, "name": name, "brand": "", "category": cat, "mrp": mrp, "rate": rate,
        "gst": gst, "gstRule": rule, "hsn": hsn, "unit": unit, "caseSize": case, "stock": stock,
        "sizes": sizes or [], "colors": colors or [], "aliases": aliases, "scheme": scheme,
        "art": art, "velocity": velocity,
    })


AP = "apparel"   # 5% up to Rs 2,500 per piece, 18% above
# Ethnic wear
sku("KURTI-RAYON", "Rayon printed kurti", "Ethnic wear", 599, 5, "6204", 5, 400,
    ["rayon kurti", "printed kurti", "kurti", "kurtiyan", "kurtis", "कुर्ती", "रेयॉन कुर्ती", "rayon"],
    {"kind": "kurti", "color": "#2b5fa8", "accent": "#f3c34a"}, APPAREL_SIZES,
    ["Blue", "Maroon", "Mustard", "Green"], AP, velocity=9)
sku("KURTI-ANARKALI", "Cotton Anarkali kurti", "Ethnic wear", 899, 5, "6204", 5, 220,
    ["anarkali", "anarkali kurti", "cotton anarkali", "cotton kurti", "अनारकली"],
    {"kind": "anarkali", "color": "#b8336a", "accent": "#ffd27a"}, APPAREL_SIZES,
    ["Pink", "Blue", "White"], AP, velocity=5)
sku("KURTA-SET-3PC", "Kurta, pant and dupatta set", "Ethnic wear", 1499, 5, "6204", 5, 160,
    ["kurta set", "suit set", "teen piece set", "3 piece set", "kurta pant dupatta", "सूट", "कुर्ता सेट", "suit"],
    {"kind": "kurtaset", "color": "#0f7a6c", "accent": "#f0e1b0"}, APPAREL_SIZES,
    ["Teal", "Peach", "Lavender"], AP, velocity=4)
sku("CO-ORD-SET", "Printed co-ord set", "Western & daily wear", 1199, 5, "6204", 5, 90,
    ["co ord", "coord", "co-ord set", "coord set", "को-ऑर्ड"],
    {"kind": "coord", "color": "#e07a2e", "accent": "#fff1e0"}, APPAREL_SIZES,
    ["Orange", "Olive", "Black"], AP, velocity=3)
sku("SAREE-GEORGETTE", "Georgette printed saree", "Ethnic wear", 999, 5, "5407", 10, 200,
    ["georgette saree", "georgette", "printed saree", "saree", "sari", "साड़ी", "जॉर्जेट"],
    {"kind": "saree", "color": "#7b2fa0", "accent": "#f6c453"}, None,
    ["Purple", "Red", "Rani pink", "Bottle green"], AP, velocity=4)
sku("SAREE-BANARASI", "Banarasi art silk saree", "Ethnic wear", 2999, 5, "5007", 5, 80,
    ["banarasi", "banarasi saree", "silk saree", "art silk", "बनारसी", "बनारसी साड़ी"],
    {"kind": "saree", "color": "#9b1c2e", "accent": "#e8b84a"}, None,
    ["Red", "Maroon", "Royal blue"], AP, share=0.5, velocity=2)
sku("DUPATTA-CHIFFON", "Chiffon dupatta", "Ethnic wear", 249, 5, "6214", 10, 500,
    ["dupatta", "chunni", "chiffon dupatta", "odhni", "दुपट्टा", "चुन्नी"],
    {"kind": "dupatta", "color": "#e8618c", "accent": "#ffe08a"}, None,
    ["Pink", "Yellow", "Green", "Assorted"], AP, velocity=6)
sku("LEGGINGS-COTTON", "Cotton leggings", "Western & daily wear", 299, 5, "6104", 5, 600,
    ["leggings", "legging", "legi", "लेगिंग"],
    {"kind": "leggings", "color": "#1f2a44", "accent": "#3b4b70"}, APPAREL_SIZES,
    ["Black", "White", "Navy", "Maroon"], AP, velocity=8)
sku("NIGHTY-COTTON", "Cotton nighty", "Western & daily wear", 399, 5, "6108", 5, 140,
    ["nighty", "nightie", "gown", "maxi", "नाइटी"],
    {"kind": "nighty", "color": "#6aa6c8", "accent": "#ffffff"}, ["M", "L", "XL", "XXL"],
    ["Sky blue", "Pink", "Mint"], AP, velocity=2)
sku("SHIRT-MEN-COTTON", "Men's cotton shirt", "Western & daily wear", 799, 5, "6205", 5, 180,
    ["shirt", "cotton shirt", "gents shirt", "mens shirt", "शर्ट"],
    {"kind": "shirt", "color": "#e9eef5", "accent": "#2b5fa8"}, ["M", "L", "XL", "XXL"],
    ["White", "Sky blue", "Checks"], AP, velocity=4)
sku("FROCK-GIRLS", "Girls' party frock", "Kids", 699, 5, "6209", 5, 120,
    ["frock", "party frock", "baby frock", "girls frock", "फ्रॉक"],
    {"kind": "frock", "color": "#f28ab2", "accent": "#fff3a8"}, ["2-3Y", "4-5Y", "6-7Y", "8-9Y"],
    ["Pink", "Peach", "Lilac"], AP, velocity=3)

# Imitation jewellery (3%)
sku("JHUMKA-OXI", "Oxidised jhumka earrings", "Jewellery", 199, 3, "7117", 12, 900,
    ["jhumka", "jhumke", "oxidised jhumka", "oxidized", "oxidised", "earrings", "baali", "झुमका", "झुमके", "kaan ke"],
    {"kind": "jhumka", "color": "#8a8f98", "accent": "#5b616b"}, None, ["Silver"], None,
    {"type": "free", "buy": 12, "get": 1, "label": "12 + 1 free"}, velocity=12)
sku("JHUMKA-GOLD", "Gold-plated jhumka", "Jewellery", 349, 3, "7117", 12, 500,
    ["gold jhumka", "golden jhumka", "gold plated jhumka", "sone wale jhumke", "गोल्डन झुमका"],
    {"kind": "jhumka", "color": "#d4a72c", "accent": "#a8321f"}, None, ["Golden"], None, velocity=7)
sku("NECKSET-KUNDAN", "Kundan necklace set", "Jewellery", 1299, 3, "7117", 6, 150,
    ["kundan", "kundan set", "necklace set", "haar", "necklace", "कुंदन", "हार", "नेकलेस"],
    {"kind": "necklace", "color": "#d4a72c", "accent": "#2e8b57"}, None, ["Green stone", "Red stone", "White stone"], None,
    velocity=3)
sku("BANGLE-SET-GOLD", "Gold-plated bangle set (4 pcs)", "Jewellery", 499, 3, "7117", 6, 300,
    ["bangle", "bangles", "kangan", "chudi", "chudiyan", "kada", "कंगन", "चूड़ी", "चूड़ियाँ"],
    {"kind": "bangles", "color": "#d4a72c", "accent": "#b33a3a"}, BANGLE, ["Golden"], None, velocity=5)
sku("PAYAL-OXI", "Oxidised payal (anklets)", "Jewellery", 249, 3, "7117", 12, 400,
    ["payal", "anklet", "pajeb", "paayal", "पायल"],
    {"kind": "payal", "color": "#8a8f98", "accent": "#5b616b"}, None, ["Silver"], None, velocity=5)
sku("MAANG-TIKKA", "Kundan maang tikka", "Jewellery", 299, 3, "7117", 12, 240,
    ["maang tikka", "mang tika", "tikka", "tika", "मांग टीका"],
    {"kind": "tikka", "color": "#d4a72c", "accent": "#c0392b"}, None, ["Golden"], None, velocity=3)

# Footwear (5% up to Rs 2,500)
sku("JUTTI-PUNJABI", "Embroidered Punjabi jutti", "Footwear", 699, 5, "6403", 6, 180,
    ["jutti", "juti", "punjabi jutti", "mojari", "जूती", "पंजाबी जूती"],
    {"kind": "jutti", "color": "#a8321f", "accent": "#e8b84a"}, SHOE_W, ["Maroon", "Golden", "Black"], AP,
    unit="pair", velocity=4)
sku("KOLHAPURI", "Kolhapuri chappal", "Footwear", 599, 5, "6403", 6, 240,
    ["kolhapuri", "kolapuri", "kolhapuri chappal", "कोल्हापुरी", "कोल्हापुरी चप्पल"],
    {"kind": "kolhapuri", "color": "#8b5a2b", "accent": "#c98b4a"}, SHOE_W + ["9"], ["Tan", "Brown"], AP,
    unit="pair", velocity=5)
sku("SANDAL-HEEL", "Women's block-heel sandal", "Footwear", 899, 5, "6402", 6, 150,
    ["sandal", "sandals", "heel", "heels", "block heel", "सैंडल"],
    {"kind": "sandal", "color": "#1f2a44", "accent": "#c98b4a"}, SHOE_W, ["Black", "Tan", "Beige"], AP,
    unit="pair", velocity=4)
sku("SLIPPER-EVA", "Daily-wear EVA slippers", "Footwear", 199, 5, "6402", 12, 800,
    ["slipper", "slippers", "chappal", "hawai", "hawai chappal", "चप्पल", "स्लीपर"],
    {"kind": "slipper", "color": "#2b5fa8", "accent": "#ffffff"}, SHOE_M, ["Blue", "Black", "Grey"], AP,
    unit="pair", velocity=10)
sku("SNEAKER-CANVAS", "Men's canvas sneakers", "Footwear", 999, 5, "6404", 6, 120,
    ["sneaker", "sneakers", "canvas", "canvas shoes", "joote", "joota", "shoes", "जूते", "कैनवास"],
    {"kind": "sneaker", "color": "#ffffff", "accent": "#1f2a44"}, SHOE_M, ["White", "Navy", "Black"], AP,
    unit="pair", velocity=3)

# Home decor (textile furnishings 5%, clocks 18%)
sku("BEDSHEET-DOUBLE", "Printed double bedsheet with 2 pillow covers", "Home decor", 799, 5, "6304", 10, 260,
    ["bedsheet", "bed sheet", "chadar", "double bedsheet", "चादर", "बेडशीट"],
    {"kind": "bedsheet", "color": "#3c8d93", "accent": "#f7d488"}, None, ["Floral", "Geometric", "Jaipuri"], None,
    {"type": "pct", "pct": 5, "label": "5% off"}, velocity=4)
sku("CUSHION-COVER-5", "Cushion covers, set of 5", "Home decor", 499, 5, "6304", 10, 200,
    ["cushion cover", "cushion", "kushan", "takiya cover", "कुशन"],
    {"kind": "cushion", "color": "#c0623a", "accent": "#f4e3c1"}, None, ["Rust", "Mustard", "Teal"], None, velocity=3)
sku("CURTAIN-DOOR", "Door curtain, 7 ft", "Home decor", 449, 5, "6303", 10, 220,
    ["curtain", "parda", "parde", "door curtain", "पर्दा", "पर्दे"],
    {"kind": "curtain", "color": "#6b8f3a", "accent": "#e9e2c9"}, None, ["Green", "Beige", "Maroon"], None, velocity=3)
sku("TABLE-RUNNER", "Embroidered table runner", "Home decor", 349, 5, "6304", 10, 120,
    ["table runner", "runner", "table cover", "टेबल रनर"],
    {"kind": "runner", "color": "#a8321f", "accent": "#e8b84a"}, None, ["Red", "Cream"], None, velocity=1)
sku("WALL-CLOCK", "Designer wall clock", "Home decor", 699, 18, "9105", 4, 60,
    ["wall clock", "clock", "ghadi", "deewar ghadi", "घड़ी", "दीवार घड़ी"],
    {"kind": "clock", "color": "#1f2a44", "accent": "#d4a72c"}, None, ["Black", "Wooden"], None, velocity=1)
sku("DOORMAT-3", "Cotton doormats, set of 3", "Home decor", 299, 5, "5705", 10, 300,
    ["doormat", "door mat", "paydan", "पायदान"],
    {"kind": "doormat", "color": "#8b5a2b", "accent": "#e9c46a"}, None, ["Brown", "Multicolour"], None, velocity=2)

# ---------------------------------------------------------------------------
# Wholesaler and shops (fictional)
# ---------------------------------------------------------------------------
DISTRIBUTOR = {
    "name": "Rangrez Wholesale",
    "tagline": "Fashion & lifestyle wholesaler · Indore",
    "owner": "Suresh Bhatia",
    "gstin": "23AAAAA0000A1Z5",
    "stateCode": "23",
    "state": "Madhya Pradesh",
    "address": "Shop 21, Cloth Market, Indore 452002",
    "phone": "",
    "upi": "",
    "language": "hi",
    "creditDays": 30,
    "isDemo": True,
}

NETWORK = {
    "name": "BazaarVaani Indore",
    "city": "Indore",
    "launchedOn": "2026-09-01",
    "commissionFreeMonths": 3,
    "commissionPct": 12,
    "platformFee": 15,
    "safetyBuffer": 3,
    "slotHours": [[10, 13], [13, 16], [16, 19], [19, 22]],
    "tripSize": 6,
    "creditPartner": "Partner NBFC (demo)",
    "creditDays": 14,
    "creditFeePct": 1.5,
}

# id, shop, owner, area, lang, limit, outstanding, cadence, since, categories, on marketplace since, aliases
RETAILERS = [
    ("R01", "Neha Fashion", "Neha Sharma", "Rajwada", "hi", 60000, 22400, 10, 4,
     ["Ethnic wear", "Western & daily wear", "Jewellery"], "2026-09-01", {"neeli kurti": "KURTI-RAYON", "sone wale": "JHUMKA-GOLD"}),
    ("R02", "Shringar Collection", "Pooja Soni", "Sarafa", "hi", 40000, 11800, 8, 3,
     ["Jewellery"], "2026-09-01", {"chhote jhumke": "JHUMKA-OXI"}),
    ("R03", "Kadam Footwear", "Arif Khan", "Khajrana", "hi", 45000, 9600, 12, 5,
     ["Footwear"], "2026-09-05", {}),
    ("R04", "Ghar Sajavat", "Meena Patel", "Palasia", "gu", 35000, 4200, 14, 6,
     ["Home decor"], "2026-09-12", {}),
    ("R05", "Trendz Boutique", "Ankita Joshi", "Vijay Nagar", "en", 80000, 31000, 9, 2,
     ["Ethnic wear", "Western & daily wear", "Footwear"], "2026-09-01", {}),
    ("R06", "Saree Sadan", "Ramesh Agrawal", "Malhar Ganj", "hi", 50000, 51200, 15, 27,
     ["Ethnic wear"], None, {}),
    ("R07", "Little Stars Kidswear", "Simran Kaur", "Sudama Nagar", "pa", 25000, 3100, 14, 8,
     ["Kids", "Footwear"], None, {}),
    ("R08", "Marathe Dresses", "Sachin Marathe", "Annapurna", "mr", 30000, 8800, 10, 21,
     ["Ethnic wear", "Western & daily wear"], None, {}),
    ("R09", "Glamour Jewels", "Farah Qureshi", "Azad Nagar", "hi", 30000, 6400, 9, 3,
     ["Jewellery"], "2026-10-03", {}),
    ("R10", "Step Up Shoes", "Vikram Yadav", "Bhawarkuan", "hi", 40000, 12000, 11, 1,
     ["Footwear"], "2026-10-10", {}),
]


def demo_phone(i):
    return f"+9170000{10000 + i:05d}"[:13]


# ---------------------------------------------------------------------------
# What shopkeepers send on WhatsApp (shop phone simulator). BazaarVaani reads the
# intent: restock order to the wholesaler, a sale to log, a product photo to
# list, "packed" for a marketplace order, or a question.
# ---------------------------------------------------------------------------
SAMPLES = [
    {"id": "S1", "retailer": "R01", "kind": "voice", "lang": "hi", "intent": "restock",
     "label": "Restock · voice note",
     "text": "Bhaiya, Neha Fashion se bol rahi hoon. Rayon kurti M size dus piece aur L size dus piece, do darjan oxidised jhumke, aur chhe jodi Punjabi jutti saat number. Do Banarasi saree bhi bhej dena."},
    {"id": "S2", "retailer": "R03", "kind": "voice", "lang": "hi", "intent": "restock",
     "label": "Restock · Hindi voice",
     "text": "भैया, कोल्हापुरी चप्पल एक दर्जन आठ नंबर, दस जोड़ी स्लीपर और छह जोड़ी कैनवास जूते नौ नंबर भेज दो।"},
    {"id": "S3", "retailer": "R04", "kind": "parchi", "lang": "hi", "intent": "restock",
     "label": "Restock · photo of list",
     "text": "Ghar Sajavat\n1) Double bedsheet - 10\n2) Cushion cover set - 8\n3) Door parda 7 ft - 12\n4) Wall clock - 4\n5) Table runner - 6"},
    {"id": "S4", "retailer": "R01", "kind": "voice", "lang": "hi", "intent": "sale",
     "label": "Sale · voice note",
     "text": "Aaj do rayon kurti 599 wali bik gayi aur ek jodi jhumke 199 ke, cash mein."},
    {"id": "S5", "retailer": "R01", "kind": "product", "lang": "hi", "intent": "listing",
     "label": "New product · photo",
     "text": "Naya maal aaya hai, ise online daal do. 749 rupaye.",
     "art": {"kind": "anarkali", "color": "#1d6f8c", "accent": "#f3c34a"}},
    {"id": "S6", "retailer": "R01", "kind": "text", "lang": "hi", "intent": "ready",
     "label": "Order packed · text",
     "text": "Online wala order pack ho gaya, rider bhej do."},
    {"id": "S7", "retailer": "R02", "kind": "text", "lang": "hi", "intent": "restock",
     "label": "Restock · repeat",
     "text": "Pichhli baar jaisa order bhej do, bas jhumke double."},
    {"id": "S8", "retailer": "R05", "kind": "text", "lang": "en", "intent": "question",
     "label": "Question · text",
     "text": "What is my balance with Rangrez? And what's the rate for the kundan necklace set?"},
]

# ---------------------------------------------------------------------------
# Lexicon for the rule-based parser (backend + browser).
# ---------------------------------------------------------------------------
LEXICON = {
    "numbers": {
        "ek": 1, "ik": 1, "one": 1, "एक": 1, "do": 2, "doh": 2, "two": 2, "दो": 2,
        "teen": 3, "tin": 3, "three": 3, "तीन": 3, "char": 4, "chaar": 4, "four": 4, "चार": 4,
        "paanch": 5, "panch": 5, "paach": 5, "five": 5, "पांच": 5, "पाँच": 5,
        "chhe": 6, "chhah": 6, "che": 6, "six": 6, "छह": 6, "छः": 6, "छे": 6,
        "saat": 7, "seven": 7, "सात": 7, "aath": 8, "eight": 8, "आठ": 8, "nau": 9, "nine": 9, "नौ": 9,
        "das": 10, "dus": 10, "ten": 10, "दस": 10, "gyarah": 11, "eleven": 11, "ग्यारह": 11,
        "barah": 12, "baarah": 12, "twelve": 12, "बारह": 12, "pandrah": 15, "fifteen": 15, "पंद्रह": 15,
        "bees": 20, "twenty": 20, "बीस": 20, "pachees": 25, "pachchees": 25, "पच्चीस": 25,
        "tees": 30, "thirty": 30, "तीस": 30, "chalis": 40, "chaalis": 40, "forty": 40, "चालीस": 40,
        "pachas": 50, "pachaas": 50, "fifty": 50, "पचास": 50, "sau": 100, "hundred": 100, "सौ": 100,
        "aadha": 0.5, "adha": 0.5, "half": 0.5, "आधा": 0.5, "dedh": 1.5, "डेढ़": 1.5, "dhai": 2.5, "ढाई": 2.5,
    },
    "changeWords": {"double": "double", "dugna": "double", "दुगना": "double", "dabal": "double",
                    "hata": "remove", "hatao": "remove", "cancel": "remove", "nahi": "remove", "mat": "remove", "हटा": "remove",
                    "extra": "add", "aur": "add", "zyada": "add", "jyada": "add"},
    "units": {
        "case": ["peti", "petti", "case", "cases", "carton", "cartons", "box", "boxes", "dibba", "dabba",
                 "bundle", "bundles", "bandal", "पेटी", "डिब्बा", "बंडल"],
        "set": ["set", "sets", "सेट"],
        "dozen": ["darjan", "darjen", "dozen", "dozens", "dz", "दर्जन"],
        "pc": ["piece", "pieces", "pcs", "pc", "pis", "nag", "packet", "packets", "pkt", "jodi", "joda", "jode",
               "pair", "pairs", "पीस", "नग", "जोड़ी", "जोड़ा", "जोड़े", "wala", "wale", "waala"],
    },
    "sizeWords": ["size", "saiz", "sizes", "number", "no", "num", "साइज़", "साइज", "नंबर"],
    "apparelSizes": ["xs", "s", "m", "l", "xl", "xxl", "xxxl", "2xl", "3xl"],
    "colors": {
        "laal": "Red", "lal": "Red", "red": "Red", "लाल": "Red",
        "neela": "Blue", "neeli": "Blue", "neele": "Blue", "nila": "Blue", "blue": "Blue", "नीला": "Blue", "नीली": "Blue",
        "hara": "Green", "hari": "Green", "hare": "Green", "green": "Green", "हरा": "Green", "हरी": "Green",
        "peela": "Yellow", "peeli": "Yellow", "yellow": "Yellow", "पीला": "Yellow", "पीली": "Yellow",
        "kaala": "Black", "kala": "Black", "kaali": "Black", "kali": "Black", "black": "Black", "काला": "Black", "काली": "Black",
        "safed": "White", "white": "White", "सफेद": "White", "सफ़ेद": "White",
        "gulabi": "Pink", "pink": "Pink", "गुलाबी": "Pink", "maroon": "Maroon", "mehroon": "Maroon", "मैरून": "Maroon",
        "golden": "Golden", "sunehra": "Golden", "sunehri": "Golden", "गोल्डन": "Golden",
        "silver": "Silver", "chandi": "Silver", "चांदी": "Silver", "navy": "Navy", "purple": "Purple", "baingani": "Purple",
        "mustard": "Mustard", "orange": "Orange", "narangi": "Orange", "brown": "Brown", "bhura": "Brown",
        "tan": "Tan", "beige": "Beige", "teal": "Teal", "peach": "Peach", "mix": "Assorted", "mixed": "Assorted",
        "assorted": "Assorted", "alag alag": "Assorted",
    },
    "separators": [",", ";", "\n", " aur ", " and ", " और ", " phir ", " fir ", " plus ", " also ", " तथा "],
    "repeatPhrases": ["pichhli baar jaisa", "pichli baar jaisa", "same as last", "last time jaisa", "पिछली बार जैसा",
                      "wahi order", "same order", "repeat order"],
    "stopwords": ["bhaiya", "bhai", "ji", "please", "plz", "send", "bhej", "bhejo", "bhej dena", "dena", "de", "do", "dijiye",
                  "kar", "hai", "hain", "ka", "ki", "ke", "wala", "wali", "waala", "the", "of", "a", "an", "chahiye",
                  "भेज", "दो", "देना", "दीजिए", "का", "की", "के", "वाला", "भैया", "चाहिए", "namaste", "नमस्ते", "also", "aur",
                  "bhi", "भी", "se", "bol", "rahi", "raha", "hoon", "need", "send", "pls"],
    "intents": {
        "sale": ["bik", "bika", "biki", "bike", "bik gaya", "bik gayi", "becha", "bechi", "beche", "bech diya", "sold",
                 "sale hua", "बिक", "बिका", "बिकी", "बेचा", "बेची", "बेचे"],
        "ready": ["pack ho gaya", "pack ho gayi", "pack kar diya", "packed", "ready hai", "taiyar", "तैयार", "पैक हो गया",
                  "rider bhej", "pickup"],
        "listing": ["online daal", "online dal", "online laga", "list kar", "listing", "naya maal", "naya design",
                    "catalogue", "catalog", "ऑनलाइन", "नया माल"],
    },
}

FESTIVALS = [
    {"name": "Wedding season", "from": "11-15", "to": "02-28",
     "boost": {"Ethnic wear": 1.35, "Jewellery": 1.4, "Footwear": 1.15}},
    {"name": "Makar Sankranti", "from": "01-08", "to": "01-15", "boost": {"Ethnic wear": 1.2, "Kids": 1.2}},
    {"name": "Winter", "from": "12-01", "to": "01-31", "boost": {"Home decor": 1.1}},
]

CUSTOMERS = [
    ("C01", "Priya Malviya", "Vijay Nagar"), ("C02", "Ritu Kushwaha", "Palasia"), ("C03", "Sneha Rathore", "Rajwada"),
    ("C04", "Anjali Dubey", "Sapna Sangeeta"), ("C05", "Kavita Solanki", "Bhawarkuan"), ("C06", "Rohit Bansal", "Annapurna"),
    ("C07", "Mansi Tiwari", "Sudama Nagar"), ("C08", "Zoya Sheikh", "Khajrana"), ("C09", "Deepika Chouhan", "Malhar Ganj"),
    ("C10", "Nikhil Jain", "Bengali Square"),
]

SEARCHES = [  # marketplace searches in Indore, last 14 days vs the 14 days before
    ("oxidised jhumka", 142, 88, "Jewellery"), ("co-ord set", 96, 31, "Western & daily wear"),
    ("banarasi saree", 64, 40, "Ethnic wear"), ("kundan set", 58, 35, "Jewellery"),
    ("kolhapuri", 77, 60, "Footwear"), ("kurta set", 81, 66, "Ethnic wear"),
    ("block heel sandal", 39, 41, "Footwear"), ("cushion cover", 22, 25, "Home decor"),
    ("party frock", 30, 19, "Kids"), ("sneakers", 40, 44, "Footwear"),
]


def build_history(rng, by_id):
    """90 days of past wholesale bills (shop restocks) so khata and cadence look real."""
    orders, n = [], 0
    for (rid, shop, owner, area, lang, limit, out, cadence, since, cats, live, aliases) in RETAILERS:
        pool = [s["id"] for s in C if s["category"] in cats]
        day = since
        while day <= 90:
            n += 1
            ts = NOW - timedelta(days=day, hours=rng.randint(0, 8), minutes=rng.randint(0, 59))
            lines = []
            for sid in rng.sample(pool, min(len(pool), rng.randint(3, 6))):
                s = by_id[sid]
                qty = rng.choice([s["caseSize"], s["caseSize"] * 2, 12, 10, 6]) if s["mrp"] < 1000 else rng.choice([2, 3, 4, 5])
                line = {"skuId": sid, "qty": qty}
                if s["sizes"]:
                    line["variant"] = rng.choice(s["sizes"])
                lines.append(line)
            orders.append({"id": f"H{n:04d}", "retailerId": rid, "createdAt": ts.isoformat(),
                           "channel": rng.choice(["whatsapp-voice", "whatsapp-voice", "whatsapp-text", "whatsapp-photo"]),
                           "status": "billed", "lines": lines, "aiSeconds": rng.randint(9, 24)})
            day += max(2, cadence + rng.choice([-2, -1, 0, 1, 2]))
    return orders


DEAD = {("R01", "NIGHTY-COTTON"), ("R01", "SHIRT-MEN-COTTON"), ("R04", "WALL-CLOCK"), ("R04", "TABLE-RUNNER"),
        ("R05", "SNEAKER-CANVAS"), ("R03", "SANDAL-HEEL"), ("R02", "MAANG-TIKKA")}
NOT_STOCKED = {("R01", "CO-ORD-SET"), ("R05", "CO-ORD-SET")}


def slot_label(h):
    f = lambda x: f"{(x - 1) % 12 + 1}{'am' if x < 12 else 'pm'}"
    return f"{f(h[0])}–{f(h[1])}"


def build_market(rng, by_id):
    """Listings for every shop with 90-day daily sales series (index 0 = today,
    1 = yesterday ...), split walk-in / online, plus recent marketplace orders."""
    listings, corders, n_ord = [], [], 0
    cust_ids = [c[0] for c in CUSTOMERS]
    for (rid, shop, owner, area, lang, limit, out, cadence, since, cats, live, aliases) in RETAILERS:
        pool = [s for s in C if s["category"] in cats and (rid, s["id"]) not in NOT_STOCKED]
        joined_days = (NOW - datetime.fromisoformat(live + "T10:00:00+05:30")).days if live else 0
        for k, s in enumerate(pool):
            lid = f"{rid}-{k + 1:02d}"
            price = int(round(s["mrp"] * rng.choice([0.85, 0.9, 0.9, 0.95, 1.0]) / 10.0) * 10 - 1)
            dead = (rid, s["id"]) in DEAD
            stocked_days = rng.randint(100, 160) if dead else rng.randint(40, 120)
            stock = rng.randint(14, 30) if dead else rng.randint(4, 26)
            v = s["velocity"] * (1.0 if rid in ("R01", "R05") else 0.6)
            walkin, online = [0] * 90, [0] * 90
            last_dead_sale = rng.randint(64, 85)
            for d in range(0, 90):   # day 0 = this morning, before the demo starts
                if d > stocked_days or (dead and d < last_dead_sale):
                    continue
                lam = v / 7.0 * (0.35 if d == 0 else (1.25 if d < 14 else 1.0))
                q = 0
                while rng.random() < lam / (1 + q) and q < 4:
                    q += 1
                if q and live and d < joined_days and rng.random() < 0.3:
                    online[d] = q
                else:
                    walkin[d] = q
            listings.append({
                "id": lid, "shopId": rid, "skuId": s["id"], "title": s["name"], "category": s["category"],
                "price": price, "mrp": s["mrp"], "stock": stock, "sizes": s["sizes"], "colors": s["colors"],
                "unit": s["unit"], "art": dict(s["art"]), "status": "live" if live else "offline",
                "listedAt": (NOW - timedelta(days=stocked_days)).isoformat(), "studio": rng.random() < 0.6,
                "description": "", "discountPct": 0, "photo": None,
                "series": {"end": NOW.date().isoformat(), "walkin": walkin, "online": online},
            })
    by_shop = {}
    for l in listings:
        if (l["shopId"], l["skuId"]) not in DEAD:
            by_shop.setdefault(l["shopId"], []).append(l)
    # marketplace orders of the last 10 days (older ones live only in the series)
    for (rid, shop, owner, area, lang, limit, out, cadence, since, cats, live, aliases) in RETAILERS:
        if not live:
            continue
        for d in range(1, 11):
            for l in by_shop[rid]:
                q = l["series"]["online"][d]
                if not q:
                    continue
                n_ord += 1
                created = NOW - timedelta(days=d, hours=rng.randint(-1, 9), minutes=rng.randint(0, 59))
                corders.append({
                    "id": f"BV{n_ord:05d}", "customerId": rng.choice(cust_ids), "shopId": rid,
                    "lines": [{"listingId": l["id"], "title": l["title"], "qty": q, "price": l["price"],
                               "variant": rng.choice(l["sizes"]) if l["sizes"] else (l["colors"][0] if l["colors"] else None)}],
                    "slot": {"date": created.date().isoformat(), "index": rng.randrange(4)}, "status": "delivered",
                    "createdAt": created.isoformat(), "via": rng.choice(["app", "app", "shop-qr"]),
                    "payment": rng.choice(["upi", "upi", "cod"])})
    # today's live orders, for the delivery-slot demo (slot 4-7 pm)
    today = NOW.date().isoformat()
    todays = [("R05", "placed", "C01"), ("R01", "placed", "C03"), ("R02", "packed", "C02"), ("R03", "packed", "C08"),
              ("R10", "packed", "C05"), ("R09", "placed", "C10"), ("R05", "packed", "C04"), ("R04", "placed", "C06")]
    for rid, status, cid in todays:
        n_ord += 1
        l = rng.choice(by_shop[rid])
        corders.append({
            "id": f"BV{n_ord:05d}", "customerId": cid, "shopId": rid,
            "lines": [{"listingId": l["id"], "title": l["title"], "qty": 1, "price": l["price"],
                       "variant": ("M" if "M" in l["sizes"] else (l["sizes"][0] if l["sizes"] else None))}],
            "slot": {"date": today, "index": 2}, "status": status,
            "createdAt": (NOW - timedelta(minutes=rng.randint(20, 140))).isoformat(),
            "via": "shop-qr" if rid == "R01" else "app", "payment": "upi"})
    return listings, corders


# Two shops are GST-registered, so their bills are tax invoices; the rest issue bills of supply.
RETAIL_GSTIN = {"R01": "23AAAAN0001A1Z1", "R05": "23AAAAT0005A1Z5"}


def main():
    rng = random.Random(7)
    by_id = {s["id"]: s for s in C}
    retailers = []
    for i, (rid, shop, owner, area, lang, limit, out, cadence, since, cats, live, aliases) in enumerate(RETAILERS):
        retailers.append({
            "id": rid, "name": shop, "owner": owner, "area": area, "city": "Indore",
            "phone": demo_phone(i + 1), "lang": lang, "creditLimit": limit, "outstanding": out,
            "cadenceDays": cadence, "aliases": aliases, "stateCode": "23", "gstin": RETAIL_GSTIN.get(rid, ""), "priceTier": "standard",
            "categories": cats, "market": {"live": bool(live), "since": live, "qr": f"bv-{rid.lower()}"},
        })
    listings, corders = build_market(rng, by_id)
    seed = {
        "version": 2,
        "generatedFor": "BazaarVaani demo network",
        "now": NOW.isoformat(),
        "network": NETWORK,
        "distributor": DISTRIBUTOR,
        "catalog": C,
        "retailers": retailers,
        "samples": SAMPLES,
        "history": build_history(rng, by_id),
        "listings": listings,
        "customers": [{"id": c, "name": n, "area": a, "phone": demo_phone(50 + i)} for i, (c, n, a) in enumerate(CUSTOMERS)],
        "customerOrders": corders,
        "searches": [{"term": t, "count": c, "prev": p, "category": cat} for t, c, p, cat in SEARCHES],
        "festivals": FESTIVALS,
    }
    for rel in ("backend/src/bazaarvaani/data", "frontend/assets/data"):
        d = os.path.join(ROOT, rel)
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "seed.json"), "w", encoding="utf-8") as f:
            json.dump(seed, f, ensure_ascii=False, separators=(",", ":"))
        with open(os.path.join(d, "lexicon.json"), "w", encoding="utf-8") as f:
            json.dump(LEXICON, f, ensure_ascii=False, indent=1)
    print(f"catalog={len(C)} shops={len(retailers)} history={len(seed['history'])} listings={len(listings)} "
          f"customerOrders={len(corders)} samples={len(SAMPLES)}")


if __name__ == "__main__":
    main()
