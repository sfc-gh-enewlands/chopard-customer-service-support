"""Silver-layer derivations over the raw Salesforce CASE export.

Uses only what a real pipeline would have: the CASE table plus reference dimensions
(countries, boutiques, product master). Never reads the synthetic ground truth, so the
same logic can later run against real data (or be ported to SQL views in SLV).
"""
import re

import numpy as np
import pandas as pd

FMT = "%m/%d/%Y %H:%M:%S.%f"
SLA_HOURS = 48
OPEN = {"New", "Pending Customer", "Pending Internally", "In Progress"}

CHANNEL_OF_ORIGIN = {
    "Boutique Visit": "Boutique Visit", "Boutique": "Boutique Visit", "In Store": "Boutique Visit",
    "Email": "Email", "E-mail": "Email", "Email - Client Service": "Email",
    "WeChat": "WeChat", "WhatsApp": "WhatsApp", "Whatsapp": "WhatsApp",
    "LINE": "Other Messaging", "KakaoTalk": "Other Messaging", "Instagram": "Other Messaging",
    "Facebook": "Other Messaging", "Live Chat": "Other Messaging",
}
LOCALE = re.compile(r"^[a-z]{2}-[a-z]{2,3}$")
FULLWIDTH = str.maketrans("０１２３４５６７８９－", "0123456789-")
INVISIBLE = re.compile(r"[\u200b\u200c\u200d\ufeff]")
REF_PATTERNS = [re.compile(p, re.I) for p in (r"\b(\d{6})[-\s]?(\d{4})\b", r"\b(\d{2}A\d{3})[-\s]?(\d{4})\b", r"\b(9\d{4})-(\d{4})\b")]


def channel_of(origin: str | None) -> str:
    if origin is None:
        return "Unknown"
    if origin in CHANNEL_OF_ORIGIN:
        return CHANNEL_OF_ORIGIN[origin]
    return "Web Form" if LOCALE.match(origin) else "Unknown"


def clean_text(s: str | None) -> str:
    return INVISIBLE.sub("", (s or "").translate(FULLWIDTH))


def derive(case: pd.DataFrame, countries: pd.DataFrame, boutiques: pd.DataFrame, products: pd.DataFrame) -> pd.DataFrame:
    df = pd.DataFrame(index=case.index)
    df["case_number"] = case.CaseNumber
    df["status"] = case.Status
    df["type"] = case.Type
    df["origin"] = case.Origin
    df["channel"] = case.Origin.map(channel_of)
    df["locale"] = case.Origin.where(case.Origin.fillna("").str.match(LOCALE.pattern))
    df["created"] = pd.to_datetime(case.CreatedDate, format=FMT)
    df["closed"] = pd.to_datetime(case.ClosedDate, format=FMT)
    df["is_irrelevant"] = case.Status.eq("Closed-Irrelevant")
    df["is_open"] = case.Status.isin(OPEN)
    df["ttr_h"] = np.where(case.Status.eq("Closed"), (df.closed - df.created).dt.total_seconds() / 3600, np.nan)
    df["breach"] = np.where(df.ttr_h.notna(), df.ttr_h > SLA_HOURS, np.nan)
    df["language"] = case.PreferredLanguage__c

    # Country resolution chain: field -> boutique -> web locale -> local subsidiary -> unknown
    ctry = countries.set_index("iso")
    btq_country = boutiques.set_index("AccountId").country
    home = countries.sort_values("weight", ascending=False).drop_duplicates("subsidiary").set_index("subsidiary").iso
    from_locale = df.locale.str.split("-").str[1].str.upper()
    candidates = [
        ("Case_Country__c", case.Case_Country__c),
        ("Boutique account", case.Boutique_Name__c.map(btq_country)),
        ("Web locale", from_locale.where(from_locale.isin(ctry.index))),
        ("Local subsidiary", case.Subsidiary__c.where(case.Subsidiary__c.ne("01")).map(home)),
    ]
    country = pd.Series(None, index=case.index, dtype=object)
    method = pd.Series("Unresolved", index=case.index, dtype=object)
    for name, values in candidates:
        take = country.isna() & values.notna()
        country[take] = values[take]
        method[take] = name
    df["country"] = country
    df["country_method"] = method
    df["region"] = country.map(ctry.region).fillna("Unknown")
    df["market_group"] = country.map(ctry.market_group).fillna("Unknown")

    # Product resolution: clean field -> ref in text -> fuzzy ref (model code) -> name in text -> none
    refs = set(products.ref)
    by_code = products.assign(code=products.ref.str.split("-").str[0].str.upper()).groupby("code").ref.first().to_dict()
    names = sorted(products.family.unique(), key=len, reverse=True)
    family_ref = products.groupby("family").ref.first().to_dict()
    collections = sorted(products.collection.unique(), key=len, reverse=True)
    coll_ref = products.groupby("collection").ref.first().to_dict()

    def resolve(field, subject, desc):
        f = clean_text(field).replace("FW17", "").strip().lstrip("#").upper()
        if f in refs:
            return f, "Product_Reference__c"
        text = clean_text(f"{subject or ''} {desc or ''}")
        for pat in REF_PATTERNS:
            for m in pat.finditer(text):
                ref = f"{m.group(1).upper()}-{m.group(2)}"
                if ref in refs:
                    return ref, "Ref in message"
                if m.group(1).upper() in by_code:
                    return by_code[m.group(1).upper()], "Fuzzy ref (model code)"
        low = text.lower()
        for n in names:
            if n.lower() in low:
                return family_ref[n], "Model name in message"
        for c in collections:
            if c.lower() in low and c not in ("Accessories",):
                return coll_ref[c], "Collection name only"
        return None, "Unresolved"

    res = [resolve(a, b, c) for a, b, c in zip(case.Product_Reference__c, case.Subject, case.Description)]
    df["product_ref"] = [r for r, _ in res]
    df["product_method"] = [m for _, m in res]
    pm = products.set_index("ref")
    df["family"] = df.product_ref.map(pm.family)
    df["collection"] = df.product_ref.map(pm.collection)
    df["category"] = df.product_ref.map(pm.category).fillna("Unresolved")
    # collection-only matches don't identify the model
    df.loc[df.product_method.eq("Collection name only"), "family"] = None
    return df
