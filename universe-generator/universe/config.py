"""Single source of truth for the synthetic Chopard customer care universe.

Numbers tagged [Profile] come from datashape-context/CASE-PROFILE.md (measured on the real
2026 CASE table). [Datashape] = datashape-context/README.md. [Handover] = account-context.
Everything else is an [Assumption] of the synthetic world.
"""
from dataclasses import dataclass
from datetime import date

SEED = 20261203

# ---------------------------------------------------------------- scope [Profile]
START = date(2025, 11, 12)
END = date(2026, 11, 13)
SNAPSHOT = "2026-11-13 23:59:59"
N_CASES = 50_965
N_OWNERS = 647
N_OPEN = 6_997
CLOSED_IRRELEVANT_SHARE = 0.21
SLA_HOURS = 48
SLA_TARGET_HOURS = 24
CASE_NUMBER_START = 351_207  # ~400k historical cases already exist [Handover]

# Open statuses (share of open cases). Names from the handover, split assumed.
OPEN_STATUS_SPLIT = {"New": 0.947, "Pending Customer": 0.026, "Pending Internally": 0.017, "In Progress": 0.010}

# Spam composition: spam that is caught, spam missed by agents, real cases closed as spam.
SPAM_MISSED_SHARE = 0.04
REAL_MISCLOSED_SHARE = 0.008

# ---------------------------------------------------------------- Type codes [Profile]
# The 16 codes seen in the real Salesforce extract. The five large ones are modelled by intent;
# the 11 minor codes share the "X*" pool and are drawn with their observed case counts as weights
# (CHOPARD-P01 DEV_DB.AI_CUSTOMER_SERVICE.CASE). Meanings beyond AS / PI / OT are not confirmed.
MINOR_TYPES = {"RYI": 1019, "OI": 889, "PR": 495, "BS": 448, "RO": 422, "CA": 184,
               "CP": 30, "PS": 27, "PY": 20, "CM": 14, "CMB": 3}
PLACEHOLDER_TYPES = list(MINOR_TYPES)
TYPE_CODES = ["AS", "SP", "BA", "PI", "OT"] + PLACEHOLDER_TYPES
TYPE_TARGET = {"AS": 0.49, "SP": 0.19, "BA": 0.10, "PI": 0.09, "OT": 0.04, "X*": 0.09}
SPAM_TYPE = {"AS": 0.40, "SP": 0.20, "BA": 0.10, "PI": 0.05, "OT": 0.15, "X*": 0.10}
# P(Type | intent group) seed for real cases; refined by IPF to hit TYPE_TARGET.
TYPE_GIVEN_INTENT = {
    "price":         {"AS": 50, "SP": 20, "BA": 8,  "PI": 14, "OT": 1, "X*": 7},
    "availability":  {"AS": 52, "SP": 22, "BA": 12, "PI": 6,  "OT": 1, "X*": 7},
    "specs":         {"AS": 45, "SP": 18, "BA": 10, "PI": 17, "OT": 1, "X*": 9},
    "photos":        {"AS": 48, "SP": 20, "BA": 14, "PI": 8,  "OT": 1, "X*": 9},
    "customization": {"AS": 50, "SP": 15, "BA": 14, "PI": 6,  "OT": 2, "X*": 13},
    "other":         {"AS": 75, "SP": 6,  "BA": 2,  "PI": 1,  "OT": 2, "X*": 14},
}
TYPE_RANDOM_NOISE = 0.03
# SP is the spam code in the real extract: 87.5% of Closed-Irrelevant cases are SP and 95% of SP cases are spam.
# Applied after the Type draw with its own random stream (TYPE_RECODE_SEED), so every other field is unchanged.
SPAM_TYPE_OBSERVED = {"AS": 0.001, "SP": 0.875, "BA": 0.020, "PI": 0.005, "OT": 0.091, "X*": 0.008}
SP_SHARE_OF_GENUINE = 0.012  # real: 473 of 40,347 genuine cases are SP
TYPE_RECODE_SEED = 20260917

# After-sales workshop service records [Profile]: 92% of real AS cases are boutique repair intake records
# (Subject 'SR-<number>', Origin Boutique Visit 88% / WeChat 12%), written by staff when a piece is taken in,
# closed when it comes back from the workshop (median ~30 days). They are not customer contacts: no message
# thread, no product reference or serial in the case fields, and the 48h care SLA does not apply.
# Applied after the conversations are rendered, on its own random stream (WORKSHOP_SEED).
WORKSHOP_SEED = 20261204
WORKSHOP_CHANNELS = ("Boutique Visit", "WeChat")
WORKSHOP_SR_START = 238_000
WORKSHOP_CLOSE_MEDIAN_D = 30
WORKSHOP_CLOSE_SIGMA = 0.35
WORKSHOP_CLOSE_RANGE_D = (7, 90)

# ---------------------------------------------------------------- intents [Datashape]
INTENT_GROUPS = {"price": 0.30, "availability": 0.25, "specs": 0.20, "photos": 0.10, "customization": 0.08, "other": 0.07}
OTHER_SUB = {
    "repair": 0.29, "warranty": 0.14, "order_status": 0.14, "returns": 0.11, "authenticity": 0.09,
    "care": 0.07, "boutique": 0.07, "complaint": 0.06, "privacy_press_safety": 0.03,
}
AFTER_SALES = {"repair", "warranty", "authenticity", "care", "complaint"}
SECONDARY_INTENT_SHARE = 0.25
PRE_SALES = ["price", "availability", "specs", "photos", "customization"]

# ---------------------------------------------------------------- channels [Profile, Handover]
CHANNEL_TARGET = {"Boutique Visit": 0.40, "Email": 0.21, "Web Form": 0.17, "WeChat": 0.09, "WhatsApp": 0.08, "Other Messaging": 0.05}
SPAM_CHANNEL = {"Email": 0.70, "Web Form": 0.25, "WhatsApp": 0.05}
RAW_ORIGIN_VARIANTS = {
    "Boutique Visit": {"Boutique Visit": 0.94, "Boutique": 0.04, "In Store": 0.02},
    "Email": {"Email": 0.90, "E-mail": 0.05, "Email - Client Service": 0.05},
    "WeChat": {"WeChat": 1.0},
    "WhatsApp": {"WhatsApp": 0.93, "Whatsapp": 0.07},
}
OTHER_MESSAGING_BY_REGION = {
    "Japan & Korea": {"LINE": 0.5, "KakaoTalk": 0.4, "Instagram": 0.1},
    "Greater China": {"LINE": 0.4, "Instagram": 0.3, "Live Chat": 0.3},
    "_default": {"Instagram": 0.5, "Facebook": 0.2, "Live Chat": 0.3},
}
# chopard.com site locales appearing as Origin for web-form cases [Profile: locale codes in Origin]
SITE_LOCALES = (
    "en-us en-ca fr-ca es-mx en-gb en-ie fr-fr fr-be nl-be fr-ch de-ch it-ch en-ch de-de de-at nl-nl "
    "it-it es-es pt-pt en-int ar-ae en-ae ar-sa en-sa ar-qa en-qa ar-kw ru-ru ru-kz en-in ja-jp ko-kr "
    "zh-cn zh-hk en-hk zh-mo zh-tw en-sg en-au th-th"
).split()

# ---------------------------------------------------------------- languages [Profile: 15 codes]
LANG_FIELD = {
    "en": "en_US", "ja": "ja", "fr": "fr", "de": "de", "zh_CN": "zh_CN", "zh_TW": "zh_TW", "it": "it",
    "es": "es", "ko": "ko", "ar": "ar", "ru": "ru", "pt": "pt_PT", "nl": "nl_NL", "tr": "tr", "th": "th",
}
TEXT_LANGS = ["en", "fr", "de", "it", "es", "ja", "zh_CN", "zh_TW", "ko", "ar", "ru"]  # others write in English

# ---------------------------------------------------------------- geography
# iso|name|region|subsidiary|currency|utc_offset|weight|languages|boutiques
# subsidiary 01 = Geneva HQ; any non-CH country on 01 is a Geneva catch-all market [Handover].
COUNTRIES_TSV = """
CH|Switzerland|Europe|01|CHF|1|9|fr:.5,de:.35,it:.05,en:.1|Geneva;Zurich;Lucerne;Gstaad;St. Moritz;Lugano
FR|France|Europe|02|EUR|1|6|fr:.9,en:.1|Paris Vendome;Paris Saint-Honore;Cannes;Courchevel
MC|Monaco|Europe|02|EUR|1|1|fr:.5,en:.4,it:.1|Monte-Carlo
BE|Belgium|Europe|02|EUR|1|.8|fr:.6,nl:.3,en:.1|Brussels
LU|Luxembourg|Europe|02|EUR|1|.25|fr:.6,de:.2,en:.2|
DE|Germany|Europe|03|EUR|1|5|de:.9,en:.1|Munich;Berlin;Frankfurt;Dusseldorf
AT|Austria|Europe|03|EUR|1|.7|de:.9,en:.1|Vienna
NL|Netherlands|Europe|03|EUR|1|.8|nl:.6,en:.4|Amsterdam
GB|United Kingdom|Europe|04|GBP|0|7|en:1|London New Bond Street;London Harrods;London Sloane Street
IE|Ireland|Europe|04|EUR|0|.3|en:1|
IT|Italy|Europe|05|EUR|1|4|it:.9,en:.1|Milan;Rome;Venice
ES|Spain|Europe|06|EUR|1|2|es:.9,en:.1|Madrid;Marbella
PT|Portugal|Europe|06|EUR|0|.4|pt:.7,en:.3|
GR|Greece|Europe|01|EUR|2|.4|en:1|Mykonos
SE|Sweden|Europe|01|EUR|1|.3|en:1|
DK|Denmark|Europe|01|EUR|1|.25|en:1|
NO|Norway|Europe|01|EUR|1|.2|en:1|
FI|Finland|Europe|01|EUR|2|.15|en:1|
PL|Poland|Europe|01|EUR|1|.3|en:1|
CZ|Czechia|Europe|01|EUR|1|.25|en:1|Prague
HU|Hungary|Europe|01|EUR|1|.15|en:1|
RO|Romania|Europe|01|EUR|2|.2|en:1|
BG|Bulgaria|Europe|01|EUR|2|.1|en:.7,ru:.3|
HR|Croatia|Europe|01|EUR|1|.1|en:1|
SI|Slovenia|Europe|01|EUR|1|.05|en:1|
SK|Slovakia|Europe|01|EUR|1|.05|en:1|
MT|Malta|Europe|01|EUR|1|.05|en:1|
CY|Cyprus|Europe|01|EUR|2|.2|en:.6,ru:.4|
IS|Iceland|Europe|01|EUR|0|.03|en:1|
EE|Estonia|Europe|01|EUR|2|.05|en:.6,ru:.4|
LV|Latvia|Europe|01|EUR|2|.05|en:.5,ru:.5|
LT|Lithuania|Europe|01|EUR|2|.05|en:.6,ru:.4|
RS|Serbia|Europe|01|EUR|1|.08|en:1|
TR|Turkey|Europe|01|EUR|3|.8|tr:.6,en:.4|Istanbul
AD|Andorra|Europe|01|EUR|1|.05|es:.5,fr:.5|
LI|Liechtenstein|Europe|01|CHF|1|.1|de:1|
SM|San Marino|Europe|01|EUR|1|.02|it:1|
AL|Albania|Europe|01|EUR|1|.03|en:1|
MK|North Macedonia|Europe|01|EUR|1|.03|en:1|
BA|Bosnia and Herzegovina|Europe|01|EUR|1|.03|en:1|
ME|Montenegro|Europe|01|EUR|1|.05|en:.7,ru:.3|
AE|United Arab Emirates|Middle East|01|AED|4|4|ar:.3,en:.6,ru:.1|Dubai Mall;Mall of the Emirates;Abu Dhabi
SA|Saudi Arabia|Middle East|01|SAR|3|2.5|ar:.6,en:.4|Riyadh;Jeddah
QA|Qatar|Middle East|01|USD|3|1|ar:.4,en:.6|Doha
KW|Kuwait|Middle East|01|USD|3|.8|ar:.5,en:.5|Kuwait City
BH|Bahrain|Middle East|01|USD|3|.3|ar:.5,en:.5|
OM|Oman|Middle East|01|USD|4|.3|ar:.5,en:.5|
LB|Lebanon|Middle East|01|USD|2|.4|ar:.3,fr:.4,en:.3|Beirut
JO|Jordan|Middle East|01|USD|3|.3|ar:.5,en:.5|
IL|Israel|Middle East|01|USD|2|.4|en:.8,ru:.2|
IQ|Iraq|Middle East|01|USD|3|.1|ar:.7,en:.3|
EG|Egypt|Africa|01|USD|2|.5|ar:.5,en:.5|
MA|Morocco|Africa|01|EUR|1|.5|fr:.7,ar:.3|Marrakech
DZ|Algeria|Africa|01|EUR|1|.3|fr:.7,ar:.3|
TN|Tunisia|Africa|01|EUR|1|.3|fr:.7,ar:.3|
LY|Libya|Africa|01|USD|2|.05|ar:1|
ZA|South Africa|Africa|01|USD|2|.6|en:1|Johannesburg
NG|Nigeria|Africa|01|USD|1|.5|en:1|Lagos
KE|Kenya|Africa|01|USD|3|.2|en:1|
GH|Ghana|Africa|01|USD|0|.1|en:1|
CI|Cote d'Ivoire|Africa|01|EUR|0|.1|fr:1|
SN|Senegal|Africa|01|EUR|0|.1|fr:1|
MU|Mauritius|Africa|01|EUR|4|.15|en:.5,fr:.5|
AO|Angola|Africa|01|USD|1|.05|pt:1|
TZ|Tanzania|Africa|01|USD|3|.05|en:1|
ET|Ethiopia|Africa|01|USD|3|.03|en:1|
RU|Russia|Russian-speaking & CIS|01|EUR|3|3|ru:.95,en:.05|
KZ|Kazakhstan|Russian-speaking & CIS|01|USD|5|.8|ru:.9,en:.1|Almaty
UA|Ukraine|Russian-speaking & CIS|01|EUR|2|.5|en:.5,ru:.5|
AZ|Azerbaijan|Russian-speaking & CIS|01|USD|4|.4|ru:.5,en:.5|Baku
GE|Georgia|Russian-speaking & CIS|01|USD|4|.2|ru:.5,en:.5|
AM|Armenia|Russian-speaking & CIS|01|USD|4|.2|ru:.6,en:.4|
UZ|Uzbekistan|Russian-speaking & CIS|01|USD|5|.3|ru:.9,en:.1|
BY|Belarus|Russian-speaking & CIS|01|EUR|3|.2|ru:1|
KG|Kyrgyzstan|Russian-speaking & CIS|01|USD|6|.05|ru:1|
MD|Moldova|Russian-speaking & CIS|01|EUR|2|.05|ru:.6,en:.4|
MN|Mongolia|Russian-speaking & CIS|01|USD|8|.05|ru:.3,en:.7|
IN|India|South & Southeast Asia|01|USD|5|1.5|en:1|Mumbai;New Delhi
PK|Pakistan|South & Southeast Asia|01|USD|5|.4|en:1|
BD|Bangladesh|South & Southeast Asia|01|USD|6|.05|en:1|
LK|Sri Lanka|South & Southeast Asia|01|USD|5|.05|en:1|
NP|Nepal|South & Southeast Asia|01|USD|5|.02|en:1|
MV|Maldives|South & Southeast Asia|01|USD|5|.05|en:1|
SG|Singapore|South & Southeast Asia|15|SGD|8|2|en:.7,zh_CN:.3|Marina Bay Sands;ION Orchard
MY|Malaysia|South & Southeast Asia|15|USD|8|.6|en:.7,zh_CN:.3|Kuala Lumpur
TH|Thailand|South & Southeast Asia|15|USD|7|.6|th:.5,en:.5|Bangkok
ID|Indonesia|South & Southeast Asia|15|USD|7|.4|en:1|Jakarta
PH|Philippines|South & Southeast Asia|15|USD|8|.3|en:1|
VN|Vietnam|South & Southeast Asia|15|USD|7|.3|en:1|
KH|Cambodia|South & Southeast Asia|15|USD|7|.05|en:1|
MM|Myanmar|South & Southeast Asia|15|USD|7|.03|en:1|
BN|Brunei|South & Southeast Asia|15|USD|8|.05|en:1|
CN|China|Greater China|12|CNY|8|8|zh_CN:1|Shanghai;Beijing;Chengdu;Shenzhen;Hangzhou
HK|Hong Kong|Greater China|13|HKD|8|5|zh_TW:.6,en:.3,zh_CN:.1|Canton Road;Landmark;Pacific Place
MO|Macau|Greater China|13|HKD|8|1|zh_TW:.7,zh_CN:.2,en:.1|Wynn Macau
TW|Taiwan|Greater China|14|TWD|8|2|zh_TW:1|Taipei 101
JP|Japan|Japan & Korea|10|JPY|9|7|ja:.95,en:.05|Ginza;Omotesando;Osaka;Nagoya
KR|South Korea|Japan & Korea|11|KRW|9|2|ko:.9,en:.1|Seoul Cheongdam;Busan
US|United States|Americas|07|USD|-5|8|en:.9,es:.1|New York Fifth Avenue;Beverly Hills;Miami Bal Harbour;Las Vegas;Houston
CA|Canada|Americas|07|CAD|-5|1|en:.75,fr:.25|Toronto;Vancouver
MX|Mexico|Americas|07|USD|-6|.6|es:.9,en:.1|Mexico City
PR|Puerto Rico|Americas|07|USD|-4|.05|en:.5,es:.5|
BR|Brazil|Americas|01|USD|-3|.5|pt:.8,en:.2|Sao Paulo
AR|Argentina|Americas|01|USD|-3|.2|es:1|
CL|Chile|Americas|01|USD|-4|.15|es:1|
CO|Colombia|Americas|01|USD|-5|.15|es:1|
PE|Peru|Americas|01|USD|-5|.1|es:1|
PA|Panama|Americas|01|USD|-5|.1|es:1|Panama City
DO|Dominican Republic|Americas|01|USD|-4|.05|es:1|
CR|Costa Rica|Americas|01|USD|-6|.05|es:1|
UY|Uruguay|Americas|01|USD|-3|.05|es:1|
VE|Venezuela|Americas|01|USD|-4|.05|es:1|
BS|Bahamas|Americas|01|USD|-5|.05|en:1|
KY|Cayman Islands|Americas|01|USD|-5|.05|en:1|
AU|Australia|Oceania|16|AUD|10|1.2|en:1|Sydney;Melbourne
NZ|New Zealand|Oceania|16|AUD|12|.3|en:1|
FJ|Fiji|Oceania|16|AUD|12|.02|en:1|
"""

SUBSIDIARIES = {
    "01": ("Le Petit-Fils de L.-U. Chopard & Cie S.A. (Geneva HQ)", 1), "02": ("Chopard France", 1),
    "03": ("Chopard Deutschland", 1), "04": ("Chopard UK", 0), "05": ("Chopard Italia", 1),
    "06": ("Chopard Iberica", 1), "07": ("Chopard USA", -5), "10": ("Chopard Japan", 9),
    "11": ("Chopard Korea", 9), "12": ("Chopard China", 8), "13": ("Chopard Hong Kong", 8),
    "14": ("Chopard Taiwan", 8), "15": ("Chopard Asia Pacific (Singapore)", 8), "16": ("Chopard Australia", 10),
}
LOCAL_TEAM_SIZES = {"02": 6, "03": 5, "04": 6, "05": 4, "06": 3, "07": 8, "10": 7, "11": 3, "12": 8, "13": 5, "14": 3, "15": 4, "16": 3}
GENEVA_TEAM_WEIGHTS = [0.42, 0.05, 0.14, 0.12, 0.10, 0.08, 0.06, 0.03]  # GVA-CC-01 carries ~4k/yr [Handover]
# Currency multipliers vs CHF (incl. local taxes/positioning) and rounding step [Assumption]
CURRENCY = {
    "CHF": (1.0, 100), "EUR": (1.12, 100), "GBP": (0.98, 100), "USD": (1.20, 100), "JPY": (185, 10_000),
    "CNY": (9.6, 100), "HKD": (9.4, 100), "TWD": (39, 1_000), "SGD": (1.65, 100), "KRW": (1_750, 100_000),
    "AUD": (1.95, 100), "AED": (4.45, 100), "SAR": (4.55, 100), "CAD": (1.68, 100),
}
PRICE_REVISION = date(2026, 3, 1)
PRICE_REVISION_UPLIFT = {"watch": 0.05, "jewellery": 0.04, "accessory": 0.03}

WEEKDAY_FACTOR = [1.18, 1.12, 1.06, 1.02, 0.97, 0.90, 0.62]  # Mon..Sun

# ---------------------------------------------------------------- time model [Assumption, calibrated]
FIRST_RESPONSE_MEDIAN_BH = {"geneva": 3.0, "local": 1.0, "boutique": 0.8}
FIRST_RESPONSE_SIGMA = 0.8
INTERNAL_WAIT_MEDIAN_H = {
    "availability": 12, "customization": 48, "repair": 150, "warranty": 60, "authenticity": 260,
    "returns": 30, "complaint": 90, "order_status": 6, "privacy_press_safety": 60, "photos": 10,
}
INTERNAL_CHECK_PROB = {
    "availability": 0.35, "customization": 0.8, "repair": 1.0, "warranty": 0.9, "authenticity": 1.0,
    "returns": 0.6, "complaint": 0.8, "order_status": 0.5, "privacy_press_safety": 0.9, "photos": 0.12,
}
CUSTOMER_REPLY_MEDIAN_H = 12
CUSTOMER_NO_REPLY = 0.15
BOUTIQUE_RESOLVED_IN_PERSON = 0.55
BATCH_CLOSER_OWNER_SHARE = 0.10
REOPEN_SHARE = 0.02
REASSIGN_SHARE = 0.08


@dataclass(frozen=True)
class Event:
    id: str
    start: str
    end: str
    kind: str  # demand | operational | data
    title: str
    description: str
    tests: str
    amp: float = 0.0
    regions: tuple = ()


# Scenario timeline. Demand bumps are gaussian around the mid-point; dates are fictional.
EVENTS = [
    Event("festive-2025", "2025-11-28", "2025-12-24", "demand", "Festive gifting season",
          "Pre-Christmas gifting lifts volumes by ~45% at the peak; availability and price questions dominate.",
          "Seasonality detection; load-driven SLA degradation", 0.45),
    Event("holiday-closure", "2025-12-24", "2026-01-02", "operational", "Geneva and EU teams on holiday",
          "Reduced cover over Christmas and New Year; cases queue until 5 January.",
          "Business-hours vs calendar-hours SLA; backlog ageing", 0.0),
    Event("returns-jan", "2026-01-02", "2026-01-12", "demand", "Post-Christmas returns",
          "Returns, exchanges and order questions triple for two weeks.", "Intent mix shift detection", 0.15),
    Event("valentines", "2026-02-02", "2026-02-12", "demand", "Valentine's Day",
          "Happy Hearts and engagement jewellery enquiries rise.", "Product mix shift", 0.18),
    Event("lunar-new-year", "2026-02-08", "2026-02-22", "demand", "Lunar New Year",
          "Greater China volumes up ~40%; WeChat photo requests spike; CN team on holiday 16-22 Feb.",
          "Regional seasonality; channel mix by region", 0.40, ("Greater China",)),
    Event("price-revision", "2026-03-01", "2026-04-15", "data", "Price list revision (+3-5%)",
          "New price list from 1 March. For six weeks ~3% of replies still quote the old price.",
          "Grounding of drafts on the current price list", 0.0),
    Event("spam-wave-1", "2026-03-02", "2026-03-08", "data", "Spam wave (Russian/German promotions)",
          "Spam triples for a week.", "Spam filtering; SLA reporting with/without Closed-Irrelevant", 0.0),
    Event("eid-gifting", "2026-03-05", "2026-03-22", "demand", "Ramadan and Eid gifting",
          "Middle East volumes up ~45%, all routed to the Geneva team.",
          "Geneva catch-all overload; Middle East SLA breaches", 0.45, ("Middle East",)),
    Event("watches-and-wonders", "2026-04-14", "2026-04-20", "demand", "Watches and Wonders launches",
          "New Alpine Eagle references launched; specs and availability questions on refs unseen before.",
          "Unknown product refs; catalogue freshness", 0.20),
    Event("mothers-day", "2026-04-30", "2026-05-08", "demand", "Mother's Day", "Jewellery gifting.", "Product mix shift", 0.12),
    Event("cannes", "2026-05-12", "2026-05-24", "demand", "Cannes Film Festival",
          "High jewellery photo and price requests after red-carpet exposure.", "Photo-intent spikes", 0.15),
    Event("webform-redesign", "2026-06-01", "2026-11-13", "operational", "Web form redesign",
          "Contact form adds a mandatory product reference and fixes the topic list: ref capture up, misfiling down.",
          "Drift detection; before/after impact analysis", 0.0),
    Event("summer-lull", "2026-07-20", "2026-08-30", "demand", "European summer lull",
          "European volumes drop ~20%.", "Seasonality", -0.20, ("Europe",)),
    Event("geneva-summer-cover", "2026-08-01", "2026-08-31", "operational", "Geneva summer cover",
          "Geneva team at half strength; Geneva first responses take ~80% longer.",
          "Capacity-driven breaches; team-level analysis", 0.0),
    Event("spam-wave-2", "2026-09-21", "2026-09-27", "data", "Spam wave (crypto/SEO)", "Spam triples for a week.", "Spam filtering", 0.0),
    Event("golden-week", "2026-09-30", "2026-10-08", "demand", "China Golden Week",
          "Boutique visits in Greater China up ~30%.", "Channel seasonality", 0.30, ("Greater China",)),
    Event("sync-incident", "2026-10-06", "2026-10-07", "data", "Salesforce sync incident",
          "No cases recorded on 6 Oct; they are backfilled on 7 Oct with load-time CreatedDate and ~2% duplicates.",
          "Pipeline robustness; dedupe; gap detection", 0.0),
    Event("festive-2026", "2026-11-02", "2026-11-13", "demand", "Festive season ramp-up", "Early gifting enquiries.", "Seasonality", 0.20),
]

HOLIDAYS = {  # team holiday calendars (subset) [Assumption]
    "01": ["2025-12-24", "2025-12-25", "2025-12-26", "2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02",
           "2026-04-03", "2026-04-06", "2026-05-14", "2026-05-25", "2026-08-01", "2026-09-10"],
    "_eu": ["2025-12-24", "2025-12-25", "2025-12-26", "2025-12-31", "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-01", "2026-05-25"],
    "07": ["2025-11-27", "2025-12-25", "2026-01-01", "2026-05-25", "2026-07-03", "2026-09-07"],
    "10": ["2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-04-29", "2026-05-04", "2026-05-05", "2026-05-06"],
    "11": ["2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-10-05"],
    "12": ["2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-10-01", "2026-10-02", "2026-10-05", "2026-10-06", "2026-10-07"],
    "_asia": ["2026-01-01", "2026-02-17", "2026-02-18"],
}

# Deliberate imperfections. rate = share of the relevant population.
NOISE = [
    ("type_miscoding", "Type code disagrees with true intent", "all real cases", "Intent classification vs weak labels"),
    ("type_random", f"Random Type code ({TYPE_RANDOM_NOISE:.0%})", "all cases", "Robustness to label noise"),
    ("webform_misfiled", "Web-form topic contradicts the message (18% before June, 8% after)", "web-form cases", "Re-triage and routing"),
    ("multi_intent", "Message carries a secondary intent", "real cases", "Multi-label classification; complete drafts"),
    ("missing_identifier", "First message lacks the product ref / serial / order number", "real cases", "Extraction and clarification loops"),
    ("ambiguous_product", "Product described vaguely ('the pink Happy Sport')", "pre-sales cases", "Entity resolution against the catalogue"),
    ("ref_typo", "Product ref mistyped (transposed digits, missing dash, full-width)", "cases quoting a ref", "Fuzzy ref matching"),
    ("lang_mismatch", "PreferredLanguage__c disagrees with the message language", "cases with a language", "Language detection over metadata"),
    ("mixed_language", "Message mixes two languages", "real cases", "Language detection; reply language choice"),
    ("email_cruft", "Signatures, quoted threads, disclaimers, HTML entities", "email cases", "Text cleaning before classification"),
    ("informal_text", "Lowercase, emoji, typos on messaging channels", "messaging cases", "Robust classification of informal text"),
    ("duplicate_case", "Same customer re-submits within 72h", "real cases", "Dedupe; multiple open cases per customer"),
    ("sync_duplicate", "Duplicate rows from the 7 Oct backfill", "all cases", "Pipeline dedupe"),
    ("reopened", "Case closed then reopened by the customer", "closed real cases", "Resolution definition; repeat contact"),
    ("spam_missed", "Spam not closed as Closed-Irrelevant", "spam cases", "Spam classifier recall"),
    ("real_misclosed", "Genuine question closed as Closed-Irrelevant", "real cases", "Spam classifier precision; lost customers"),
    ("batch_closure", "Owner closes cases in a weekly batch (reply was fast, closure late)", "closed real cases", "First response vs resolution"),
    ("boutique_logging_lag", "Boutique visit logged hours or days after it happened", "boutique cases", "Event time vs record time"),
    ("outdated_price", "Reply quotes the pre-revision price", "price replies Mar-Apr", "Grounding / hallucination checks"),
    ("long_description", "Description inflated by pasted threads (up to 32k chars)", "real cases", "Context window handling"),
    ("stale_open", "Open for more than 200 days", "open cases", "Backlog hygiene"),
    ("owner_reassigned", "Owner changed during the case", "real cases", "Handoff analysis"),
]
