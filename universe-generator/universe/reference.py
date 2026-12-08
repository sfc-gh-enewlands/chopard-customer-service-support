"""Reference world: geography, boutiques, owners, product catalogue, prices, stock, assets, customers."""
from datetime import date, timedelta

import numpy as np
import pandas as pd

from . import config as C
from .salesforce import PREFIX, IdFactory

# ---------------------------------------------------------------- geography

def countries() -> pd.DataFrame:
    rows = []
    for line in C.COUNTRIES_TSV.strip().splitlines():
        iso, name, region, sub, cur, tz, w, langs, btq = line.split("|")
        lang = {k: float(v) for k, v in (p.split(":") for p in langs.split(","))}
        rows.append(dict(iso=iso, name=name, region=region, subsidiary=sub, currency=cur, utc_offset=int(tz),
                         weight=float(w), languages=lang, boutique_cities=[c for c in btq.split(";") if c],
                         market_group="Geneva-served" if sub == "01" and iso != "CH" else "Local team"))
    df = pd.DataFrame(rows)
    df["weight"] = df["weight"] / df["weight"].sum()
    df.insert(2, "name_fr", df.iso.map(french_country_names()).fillna(df.name))
    return df


def french_country_names() -> dict[str, str]:
    """French country names from CLDR (via Babel); Chopard's users are largely French-speaking."""
    from babel import Locale
    return dict(Locale("fr").territories)


def subsidiaries() -> pd.DataFrame:
    return pd.DataFrame([dict(code=k, name=v[0], utc_offset=v[1]) for k, v in C.SUBSIDIARIES.items()])


# ---------------------------------------------------------------- product catalogue
# family | category | code(s) | sizes | variant materials | colours | movement | WR m | PR h | base CHF (steel/entry)
FAMILIES = [
    ("Alpine Eagle 41", "watch", "Alpine Eagle", "298600", 41, ["steel", "titanium", "rose gold"], ["blue", "grey", "green", "black"], "Chopard 01.01-C automatic", 100, 60, 14_600, "2019-09-01"),
    ("Alpine Eagle 36", "watch", "Alpine Eagle", "298601", 36, ["steel", "steel and rose gold", "rose gold"], ["blue", "silver", "pink", "grey"], "Chopard 09.01-C automatic", 100, 42, 12_900, "2019-09-01"),
    ("Alpine Eagle 33", "watch", "Alpine Eagle", "298617", 33, ["steel", "rose gold"], ["blue", "silver", "pink"], "Chopard 09.01-C automatic", 100, 42, 11_800, "2021-03-01"),
    ("Alpine Eagle XL Chrono", "watch", "Alpine Eagle", "298609", 44, ["steel", "titanium"], ["blue", "grey", "black"], "Chopard 03.05-M chronograph", 100, 60, 19_900, "2020-04-01"),
    ("Alpine Eagle Cadence 8HF", "watch", "Alpine Eagle", "298624", 41, ["titanium"], ["grey", "blue"], "Chopard 01.12-C high-frequency", 100, 60, 22_400, "2021-11-01"),
    ("Alpine Eagle 38", "watch", "Alpine Eagle", "298627", 38, ["steel", "rose gold"], ["blue", "green", "ice"], "Chopard 01.15-C automatic", 100, 60, 13_900, "2026-04-15"),
    ("Happy Sport 33", "watch", "Happy Sport", "278559", 33, ["steel", "rose gold", "steel and rose gold"], ["white", "pink", "blue", "mother-of-pearl"], "Chopard 09.01-C automatic", 30, 42, 9_600, "2019-01-01"),
    ("Happy Sport 30", "watch", "Happy Sport", "278602", 30, ["steel", "rose gold"], ["white", "pink", "mother-of-pearl"], "quartz", 30, 0, 7_400, "2018-01-01"),
    ("Happy Sport 36", "watch", "Happy Sport", "278582", 36, ["steel", "rose gold"], ["white", "blue", "pink"], "Chopard 09.01-C automatic", 30, 42, 10_900, "2020-01-01"),
    ("Happy Diamonds 25", "watch", "Happy Diamonds", "204369", 25, ["white gold", "rose gold"], ["white", "mother-of-pearl"], "quartz", 30, 0, 16_500, "2016-01-01"),
    ("L.U.C XPS", "watch", "L.U.C", "168573", 40, ["rose gold", "Lucent Steel"], ["silver", "green", "blue"], "L.U.C 96.40-L automatic", 30, 65, 17_900, "2018-01-01"),
    ("L.U.C 1860", "watch", "L.U.C", "161948", 36, ["rose gold", "white gold"], ["silver", "salmon"], "L.U.C 96.40-L automatic", 30, 65, 24_500, "2021-01-01"),
    ("L.U.C Quattro", "watch", "L.U.C", "161926", 43, ["rose gold", "platinum"], ["silver", "grey"], "L.U.C 98.01-L manual, 9-day", 30, 216, 38_500, "2017-01-01"),
    ("L.U.C Full Strike", "watch", "L.U.C", "161947", 42, ["rose gold", "Fairmined gold"], ["sapphire"], "L.U.C 08.01-L minute repeater", 30, 60, 285_000, "2016-01-01"),
    ("Mille Miglia Classic Chronograph", "watch", "Mille Miglia", "168589", 42, ["steel"], ["silver", "black", "blue"], "chronograph automatic", 50, 48, 6_900, "2017-01-01"),
    ("Mille Miglia GTS", "watch", "Mille Miglia", "168511", 44, ["steel", "steel and rose gold"], ["black", "grey"], "chronograph automatic", 100, 48, 8_200, "2016-01-01"),
    ("Imperiale 36", "watch", "Imperiale", "384319", 36, ["steel", "rose gold"], ["blue", "white", "purple"], "Chopard 09.01-C automatic", 50, 42, 9_900, "2018-01-01"),
    ("L'Heure du Diamant", "watch", "L'Heure du Diamant", "13A386", 26, ["white gold", "rose gold"], ["white", "mother-of-pearl"], "quartz", 30, 0, 42_000, "2019-01-01"),
    ("Happy Hearts Bracelet", "jewellery", "Happy Hearts", "85A082", 0, ["rose gold", "white gold"], ["red stone", "mother-of-pearl", "diamond"], "", 0, 0, 1_490, "2018-01-01"),
    ("Happy Hearts Ring", "jewellery", "Happy Hearts", "82A086", 0, ["rose gold", "white gold"], ["red stone", "diamond"], "", 0, 0, 2_350, "2018-01-01"),
    ("Happy Hearts Pendant", "jewellery", "Happy Hearts", "79A082", 0, ["rose gold", "white gold"], ["onyx", "mother-of-pearl", "diamond"], "", 0, 0, 1_950, "2018-01-01"),
    ("Happy Diamonds Icons Ring", "jewellery", "Happy Diamonds", "82A611", 0, ["rose gold", "white gold", "yellow gold"], ["diamond"], "", 0, 0, 2_150, "2017-01-01"),
    ("Happy Diamonds Icons Earrings", "jewellery", "Happy Diamonds", "83A017", 0, ["rose gold", "white gold"], ["diamond"], "", 0, 0, 3_400, "2017-01-01"),
    ("Ice Cube Ring", "jewellery", "Ice Cube", "82A702", 0, ["rose gold", "white gold", "Fairmined gold"], ["plain", "diamond"], "", 0, 0, 1_850, "2016-01-01"),
    ("Ice Cube Bracelet", "jewellery", "Ice Cube", "85A702", 0, ["rose gold", "white gold"], ["plain", "diamond"], "", 0, 0, 6_900, "2016-01-01"),
    ("True Love Engagement Ring", "jewellery", "Bridal", "82A616", 0, ["platinum", "white gold"], ["diamond"], "", 0, 0, 9_800, "2019-01-01"),
    ("Precious Lace Necklace", "jewellery", "Precious Lace", "81A024", 0, ["white gold", "rose gold"], ["diamond", "emerald"], "", 0, 0, 24_000, "2020-01-01"),
    ("Red Carpet High Jewellery Necklace", "jewellery", "High Jewellery", "81A900", 0, ["white gold"], ["diamond", "ruby", "emerald"], "", 0, 0, 420_000, "2024-05-01"),
    ("Happy Sport Bangle", "jewellery", "Happy Sport", "85A607", 0, ["rose gold", "steel"], ["diamond"], "", 0, 0, 3_900, "2021-01-01"),
    ("Chopard Classic Cufflinks", "accessory", "Accessories", "95013", 0, ["steel", "silver"], ["black", "blue"], "", 0, 0, 690, "2015-01-01"),
    ("Mille Miglia Sunglasses", "accessory", "Accessories", "95021", 0, ["titanium"], ["black", "brown"], "", 0, 0, 590, "2022-01-01"),
    ("Happy Diamonds Eau de Parfum", "accessory", "Haute Parfumerie", "95117", 0, ["glass"], ["pink"], "", 0, 0, 240, "2020-01-01"),
]
MATERIAL_CODE = {"steel": "3", "titanium": "3", "Lucent Steel": "3", "steel and rose gold": "6", "rose gold": "5",
                 "white gold": "1", "yellow gold": "0", "platinum": "9", "Fairmined gold": "5", "silver": "8", "glass": "0"}
MATERIAL_PRICE = {"steel": 1.0, "titanium": 1.15, "Lucent Steel": 1.1, "steel and rose gold": 1.45, "rose gold": 2.6,
                  "white gold": 2.7, "yellow gold": 2.5, "platinum": 3.2, "Fairmined gold": 2.9, "silver": 1.0, "glass": 1.0}
POPULARITY = {"Alpine Eagle": 3.2, "Happy Sport": 2.8, "Happy Hearts": 2.2, "Happy Diamonds": 1.8, "Ice Cube": 1.2,
              "L.U.C": 0.9, "Mille Miglia": 0.7, "Imperiale": 0.4, "L'Heure du Diamant": 0.4, "Bridal": 0.8,
              "Precious Lace": 0.3, "High Jewellery": 0.25, "Accessories": 0.4, "Haute Parfumerie": 0.3}


def products(rng: np.random.Generator) -> pd.DataFrame:
    rows = []
    for fam, cat, coll, code, size, mats, cols, mvt, wr, pr, base, launch in FAMILIES:
        seq = 0
        for mat in mats:
            for col in cols:
                if rng.random() < 0.25 and seq > 0:  # not every material x colour combination exists
                    continue
                seq += 1
                variant = f"{MATERIAL_CODE[mat]}{seq:03d}"
                ref = f"{code}-{variant}" if len(code) == 6 else f"{code}-{seq:04d}"
                price = base * MATERIAL_PRICE[mat] * (1.35 if col in {"diamond", "mother-of-pearl", "ice"} and cat == "watch" else 1.0)
                rows.append(dict(ref=ref, family=fam, collection=coll, category=cat, material=mat, colour=col,
                                 case_size_mm=size or None, movement=mvt or None, water_resistance_m=wr or None,
                                 power_reserve_h=pr or None, base_price_chf=round(price, -2) if price > 1000 else round(price, -1),
                                 launch_date=launch, popularity=POPULARITY[coll] * rng.uniform(0.5, 1.5),
                                 discontinued=bool(launch < "2018-06-01" and rng.random() < 0.25)))
    # Seed refs quoted in datashape-context README so examples resolve.
    df = pd.DataFrame(rows).drop_duplicates("ref")
    for ref, fam in [("298600-3001", "Alpine Eagle 41"), ("298600-3002", "Alpine Eagle 41"), ("298600-3005", "Alpine Eagle 41"),
                     ("298601-3001", "Alpine Eagle 36"), ("298601-3002", "Alpine Eagle 36"), ("298609-3004", "Alpine Eagle XL Chrono"),
                     ("278559-3003", "Happy Sport 33"), ("278602-3002", "Happy Sport 30"), ("168511-3036", "Mille Miglia GTS"),
                     ("168589-3002", "Mille Miglia Classic Chronograph"), ("82A086-5800", "Happy Hearts Ring"),
                     ("82A611-0000", "Happy Diamonds Icons Ring"), ("82A616-5000", "True Love Engagement Ring"), ("82A024-9000", "Precious Lace Necklace")]:
        if ref not in set(df.ref):
            tpl = df[df.family == fam].iloc[0].to_dict() if (df.family == fam).any() else df.iloc[0].to_dict()
            tpl.update(ref=ref, discontinued=False)
            df = pd.concat([df, pd.DataFrame([tpl])], ignore_index=True)
    return df.reset_index(drop=True)


def price_list(prod: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for _, p in prod.iterrows():
        for version, start, end, uplift in [("2025", "2025-01-01", "2026-02-28", 0.0),
                                            ("2026", C.PRICE_REVISION.isoformat(), "9999-12-31", C.PRICE_REVISION_UPLIFT[p.category])]:
            if p.launch_date > end:
                continue
            for cur, (mult, step) in C.CURRENCY.items():
                rows.append(dict(ref=p.ref, currency=cur, price=int(round(p.base_price_chf * (1 + uplift) * mult / step) * step),
                                 price_list_version=version, valid_from=max(start, p.launch_date), valid_to=end))
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- boutiques and owners

def boutiques(ctry: pd.DataFrame, acct: IdFactory) -> pd.DataFrame:
    rows = []
    for _, c in ctry.iterrows():
        for i, city in enumerate(c.boutique_cities):
            rows.append(dict(AccountId=acct.new(), Name=f"Chopard Boutique {city}", city=city, country=c.iso,
                             region=c.region, subsidiary=c.subsidiary, utc_offset=c.utc_offset,
                             share_in_country=1.0 / (i + 1.5)))
    df = pd.DataFrame(rows)
    df["share_in_country"] /= df.groupby("country").share_in_country.transform("sum")
    return df


def owners(ctry: pd.DataFrame, btq: pd.DataFrame, users: IdFactory, rng: np.random.Generator) -> pd.DataFrame:
    rows = []
    for i, w in enumerate(C.GENEVA_TEAM_WEIGHTS, 1):
        rows.append(dict(team="Geneva Client Care", team_kind="geneva", subsidiary="01", label=f"GVA-CC-{i:02d}",
                         utc_offset=1, weight=w, boutique=None))
    for sub, n in C.LOCAL_TEAM_SIZES.items():
        tz = C.SUBSIDIARIES[sub][1]
        ws = rng.dirichlet(np.ones(n) * 2)
        for i in range(n):
            rows.append(dict(team=f"{C.SUBSIDIARIES[sub][0]} Client Service", team_kind="local", subsidiary=sub,
                             label=f"CS{sub}-{i + 1:02d}", utc_offset=tz, weight=ws[i], boutique=None))
    n_btq_staff = C.N_OWNERS - len(rows)
    cw = ctry.set_index("iso").weight
    vol = btq.country.map(cw) * btq.share_in_country
    alloc = np.maximum(1, np.floor(vol / vol.sum() * n_btq_staff)).astype(int)
    while alloc.sum() < n_btq_staff:
        alloc[rng.choice(len(alloc), p=vol / vol.sum())] += 1
    while alloc.sum() > n_btq_staff:
        j = int(np.argmax(alloc)); alloc[j] -= 1
    for (_, b), k in zip(btq.iterrows(), alloc):
        ws = rng.pareto(1.6, k) + 1
        tag = "".join(ch for ch in b.city.upper() if ch.isalpha())[:6]
        for i in range(k):
            rows.append(dict(team=b.Name, team_kind="boutique", subsidiary=b.subsidiary, label=f"BTQ-{b.country}-{tag}-{i + 1:02d}",
                             utc_offset=b.utc_offset, weight=ws[i] / ws.sum(), boutique=b.AccountId))
    df = pd.DataFrame(rows)
    df.insert(0, "Id", users.many(len(df)))
    df["batch_closer"] = rng.random(len(df)) < C.BATCH_CLOSER_OWNER_SHARE
    df["IsActive"] = rng.random(len(df)) > 0.03  # a few owners left during the year
    return df


# ---------------------------------------------------------------- stock and assets

def stock(btq: pd.DataFrame, prod: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    months = pd.date_range(C.START.replace(day=1), C.END, freq="MS")
    rows = []
    pop = prod.popularity.to_numpy()
    for _, b in btq.iterrows():
        carry = rng.random(len(prod)) < np.clip(0.15 + 0.5 * b.share_in_country + 0.1 * pop, 0, 0.9)
        for m in months:
            live = carry & (prod.launch_date.to_numpy() <= m.date().isoformat())
            qty = rng.poisson(0.9 * pop[live])
            for ref, q in zip(prod.ref[live], qty):
                rows.append(dict(snapshot_month=m.date().isoformat(), boutique_account_id=b.AccountId, ref=ref,
                                 on_hand=int(q), allocated=int(min(q, rng.poisson(0.2)))))
    return pd.DataFrame(rows)


def assets(prod: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    kinds = ["packshot", "packshot_back", "wrist_shot", "lifestyle", "video_360", "size_comparison"]
    rows, n = [], 100_000
    for _, p in prod.iterrows():
        for k in kinds:
            if k in ("packshot",) or rng.random() < (0.75 if p.category != "accessory" else 0.3):
                n += int(rng.integers(1, 9))
                rows.append(dict(asset_id=f"DAM-{n:07d}", ref=p.ref, kind=k,
                                 file_name=f"{p.ref}_{k}.{'mp4' if k.startswith('video') else 'jpg'}",
                                 approved_for_clients=bool(rng.random() > 0.08)))
    return pd.DataFrame(rows)


# ---------------------------------------------------------------- customers

FIRST = {
    "en": "James Olivia William Emma Henry Charlotte Oliver Amelia George Sophie Arthur Grace Daniel Ella", "fr": "Camille Louis Chloé Hugo Léa Jules Manon Arthur Inès Gabriel Juliette Raphaël",
    "de": "Lukas Anna Maximilian Lea Felix Sophie Jonas Marie Paul Laura Leon Hannah", "it": "Giulia Lorenzo Sofia Matteo Aurora Leonardo Ginevra Francesco Alice Tommaso",
    "es": "Lucía Hugo Martina Mateo Sofía Daniel Valeria Pablo Carmen Alejandro", "pt": "Beatriz João Mariana Tiago Inês Rodrigo Ana Miguel",
    "nl": "Emma Daan Julia Sem Tess Lucas Sanne Bram", "ja": "陽菜 蓮 結衣 大翔 美咲 悠真 葵 湊 さくら 翔太",
    "zh_CN": "伟 芳 娜 敏 静 磊 洋 婷 杰 雪", "zh_TW": "怡君 志明 雅婷 冠宇 佳穎 承恩 詩涵 家豪", "ko": "서연 민준 지우 도윤 하은 서준 수아 예준",
    "ar": "محمد فاطمة أحمد مريم خالد نورة عبدالله سارة يوسف لينا", "ru": "Анна Дмитрий Мария Александр Екатерина Сергей Ольга Иван Наталья Михаил",
    "tr": "Elif Mehmet Zeynep Mustafa Ayşe Emre", "th": "Ananya Krit Pimchanok Thanawat Siriporn Nattapong",
}
LAST = {
    "en": "Smith Johnson Taylor Brown Wilson Clarke Patel Hughes Bennett Carter Shah Reid", "fr": "Martin Bernard Dubois Laurent Moreau Lefèvre Fournier Girard Mercier Blanc",
    "de": "Müller Schmidt Schneider Fischer Weber Wagner Becker Hoffmann Koch Richter", "it": "Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Conti",
    "es": "García Fernández López Martínez Sánchez Romero Navarro Torres Ruiz", "pt": "Silva Santos Ferreira Pereira Costa Oliveira",
    "nl": "de Jong Jansen de Vries van Dijk Bakker Visser", "ja": "佐藤 鈴木 高橋 田中 伊藤 渡辺 山本 中村 小林",
    "zh_CN": "王 李 张 刘 陈 杨 黄 赵 吴 周", "zh_TW": "陳 林 黃 張 李 王 吳 劉", "ko": "김 이 박 최 정 강 조 윤",
    "ar": "العتيبي الهاشمي المنصوري الكعبي الشمري الحربي القحطاني الزعابي", "ru": "Иванова Смирнов Кузнецова Попов Соколова Лебедев Козлова Новиков",
    "tr": "Yılmaz Kaya Demir Şahin Çelik", "th": "Saetang Wongsakul Chaiyaporn Srisuk",
}
CJK = {"ja", "zh_CN", "zh_TW", "ko"}
ROMAN = {"ja": "sato suzuki takahashi tanaka ito", "zh_CN": "wang li zhang liu chen", "zh_TW": "chen lin huang chang",
         "ko": "kim lee park choi jung", "ar": "alotaibi alhashimi almansouri alkaabi", "ru": "ivanova smirnov kuznetsova popov"}


def person_name(lang: str, rng: np.random.Generator) -> tuple[str, str]:
    f = rng.choice(FIRST.get(lang, FIRST["en"]).split())
    l = rng.choice(LAST.get(lang, LAST["en"]).split())
    return (str(f), str(l))


def contacts(ctry: pd.DataFrame, n: int, rng: np.random.Generator, ids_c: IdFactory, ids_a: IdFactory) -> pd.DataFrame:
    """Person accounts (Account + Contact). Fictitious; emails use reserved example domains."""
    iso = rng.choice(ctry.iso, size=n, p=ctry.weight)
    lang_map = ctry.set_index("iso").languages
    rows = []
    for i, c in enumerate(iso):
        langs = lang_map[c]
        lang = str(rng.choice(list(langs), p=np.array(list(langs.values())) / sum(langs.values())))
        first, last = person_name(lang, rng)
        local = (rng.choice(ROMAN[lang].split()) if lang in ROMAN else f"{first[0]}.{last}".lower().replace(" ", ""))
        email = f"{local}{int(rng.integers(1, 999))}@{rng.choice(['example.com', 'example.net', 'example.org', 'mail.example'])}"
        name = f"{last}{first}" if lang in CJK else f"{first} {last}"
        rows.append(dict(ContactId=ids_c.new(), AccountId=ids_a.new(), Name=name, first_name=first, last_name=last,
                         country=c, language=lang, Email=email,
                         vip=bool(rng.random() < 0.03), repeat_propensity=float(rng.pareto(2.2) + 1)))
    return pd.DataFrame(rows)


def belongings(cont: pd.DataFrame, prod: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    """Owned pieces for after-sales; serials are 7-8 digit numbers."""
    owners_ = cont.sample(frac=0.35, random_state=int(rng.integers(1e9)))
    w = prod.popularity / prod.popularity.sum()
    rows = []
    for _, c in owners_.iterrows():
        for _ in range(1 + int(rng.random() < 0.3)):
            p = prod.iloc[int(rng.choice(len(prod), p=w))]
            if p.category == "accessory":
                continue
            bought = date(2012, 1, 1) + timedelta(days=int(rng.integers(0, (date(2026, 10, 1) - date(2012, 1, 1)).days)))
            if bought.isoformat() < p.launch_date:
                bought = date.fromisoformat(p.launch_date) + timedelta(days=int(rng.integers(10, 400)))
            registered = bought >= date(2020, 7, 1) and rng.random() < 0.4
            rows.append(dict(contact_id=c.ContactId, ref=p.ref, serial=str(int(rng.integers(1_000_000, 99_999_999))),
                             purchase_date=bought.isoformat(), retailer=str(rng.choice(["Chopard boutique", "Authorised retailer", "chopard.com"], p=[.55, .35, .10])),
                             warranty_end=(bought + timedelta(days=365 * (5 if registered else 2))).isoformat(), extended_warranty=registered))
    return pd.DataFrame(rows)
