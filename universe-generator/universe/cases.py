"""Case engine: arrivals, attributes, routing and per-case timelines (events), from which status,
first response and resolution emerge. Text is rendered later from the events."""
from collections import defaultdict
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

from . import config as C
from . import text as T

DAY = timedelta(days=1)
SNAP = datetime.fromisoformat(C.SNAPSHOT)
ECOMMERCE = {"US", "GB", "FR", "DE", "IT", "ES", "CH", "JP", "AT", "NL", "BE", "IE", "CA", "KR", "AU", "SG", "HK", "CN", "AE"}
REGION_CHANNEL_SEED = {
    "_default":       {"Boutique Visit": .45, "Email": .25, "Web Form": .18, "WeChat": 0, "WhatsApp": .07, "Other Messaging": .05},
    "Greater China":  {"Boutique Visit": .40, "Email": .08, "Web Form": .10, "WeChat": .35, "WhatsApp": .02, "Other Messaging": .05},
    "Middle East":    {"Boutique Visit": .40, "Email": .20, "Web Form": .12, "WeChat": 0, "WhatsApp": .25, "Other Messaging": .03},
    "Russian-speaking & CIS": {"Boutique Visit": .15, "Email": .35, "Web Form": .20, "WeChat": 0, "WhatsApp": .25, "Other Messaging": .05},
    "Japan & Korea":  {"Boutique Visit": .45, "Email": .25, "Web Form": .18, "WeChat": 0, "WhatsApp": 0, "Other Messaging": .12},
}
CHANNELS = list(C.CHANNEL_TARGET)
WECHAT_COUNTRIES = {"CN", "HK", "MO", "TW", "SG", "MY"}
HOLIDAY_KEY = {"01": "01", "02": "_eu", "03": "_eu", "04": "_eu", "05": "_eu", "06": "_eu", "07": "07", "10": "10", "11": "11", "12": "12"}
STAFF_LANG = {"01": "fr", "02": "fr", "03": "de", "05": "it", "10": "ja", "12": "zh_CN"}


def ipf(seed: np.ndarray, rows: np.ndarray, cols: np.ndarray, iters: int = 200) -> np.ndarray:
    m = seed.astype(float) + 1e-12 * (seed > 0)
    for _ in range(iters):
        m *= (rows / np.maximum(m.sum(1), 1e-12))[:, None]
        m *= (cols / np.maximum(m.sum(0), 1e-12))[None, :]
    return m


def lognormal(rng, median, sigma, size=None):
    return median * np.exp(sigma * rng.standard_normal(size))


def event_bump(days: pd.DatetimeIndex, region: str | None) -> np.ndarray:
    out = np.zeros(len(days))
    for e in C.EVENTS:
        if e.kind != "demand" or e.amp == 0 or (e.regions and region not in e.regions):
            continue
        s, t = pd.Timestamp(e.start), pd.Timestamp(e.end)
        mid, sd = s + (t - s) / 2, max((t - s).days / 4, 2)
        out += e.amp * np.exp(-0.5 * (((days - mid).days.to_numpy()) / sd) ** 2)
    return out


def in_event(ts: datetime, eid: str) -> bool:
    e = next(x for x in C.EVENTS if x.id == eid)
    return e.start <= ts.date().isoformat() <= e.end


# ---------------------------------------------------------------- business-hours clock

class Clock:
    def __init__(self):
        self.hol = {k: set(v) for k, v in C.HOLIDAYS.items()}

    def _off(self, d, kind, sub):
        if kind == "boutique":
            return d.weekday() == 6 or d.date().isoformat() in self.hol["_eu"] & {"2025-12-25", "2026-01-01"}
        key = HOLIDAY_KEY.get(sub, "_asia")
        return d.weekday() >= 5 or d.date().isoformat() in self.hol.get(key, set())

    def add(self, t: datetime, hours: float, tz: int, kind: str, sub: str) -> datetime:
        start_h, end_h = (10, 19) if kind == "boutique" else (9, 18)
        loc = t + timedelta(hours=tz)
        rem = hours
        for _ in range(400):
            day0 = loc.replace(hour=0, minute=0, second=0, microsecond=0)
            ws, we = day0 + timedelta(hours=start_h), day0 + timedelta(hours=end_h)
            if self._off(day0, kind, sub) or loc >= we:
                loc = day0 + DAY + timedelta(hours=start_h)
                continue
            loc = max(loc, ws)
            avail = (we - loc).total_seconds() / 3600
            if rem <= avail:
                return loc + timedelta(hours=rem) - timedelta(hours=tz)
            rem -= avail
            loc = day0 + DAY + timedelta(hours=start_h)
        return loc - timedelta(hours=tz)

    def next_weekday_at(self, t: datetime, weekday: int, hour: int, tz: int) -> datetime:
        loc = t + timedelta(hours=tz)
        d = loc.replace(hour=hour, minute=0, second=0, microsecond=0)
        while d.weekday() != weekday or d <= loc:
            d += DAY
        return d - timedelta(hours=tz)


# ---------------------------------------------------------------- generation

def build_cases(scale: float, rng: np.random.Generator, ref: dict) -> pd.DataFrame:
    ctry, btq, own, prod, cont, belong = ref["countries"], ref["boutiques"], ref["owners"], ref["products"], ref["contacts"], ref["belongings"]
    N = int(round(C.N_CASES * scale))
    n_ci = int(round(C.CLOSED_IRRELEVANT_SHARE * N))
    n_spam = int(round(0.2122 * N))
    n_real_mis = int(round(C.REAL_MISCLOSED_SHARE * (N - n_spam)))
    n_spam_caught = n_ci - n_real_mis
    n_real = N - n_spam
    days = pd.date_range(C.START, C.END, freq="D")
    wd = np.array([C.WEEKDAY_FACTOR[d.weekday()] for d in days])

    # --- real arrivals: (day, region) with regional seasonality
    regions = ctry.groupby("region").weight.sum()
    V = np.stack([wd * (1 + event_bump(days, r)) * w for r, w in regions.items()], axis=1)
    sync = days.get_loc(pd.Timestamp("2026-10-06"))
    n_dup = int(round(0.04 * n_real))
    n_base = n_real - n_dup
    flat = rng.choice(V.size, size=n_base, p=(V / V.sum()).ravel())
    day_idx, reg_idx = np.divmod(flat, V.shape[1])
    reg_names = regions.index.to_numpy()[reg_idx]
    iso = np.empty(n_base, dtype=object)
    for r in regions.index:
        m = reg_names == r
        sub = ctry[ctry.region == r]
        iso[m] = rng.choice(sub.iso, size=m.sum(), p=sub.weight / sub.weight.sum())

    # --- spam arrivals and channels
    spam_w = np.ones(len(days))
    for eid in ("spam-wave-1", "spam-wave-2"):
        e = next(x for x in C.EVENTS if x.id == eid)
        spam_w[(days >= e.start) & (days <= e.end)] *= 3
    spam_day = rng.choice(len(days), size=n_spam, p=spam_w / spam_w.sum())
    spam_ch = rng.choice(list(C.SPAM_CHANNEL), size=n_spam, p=list(C.SPAM_CHANNEL.values()))

    # --- real channels via IPF over country x channel
    ciso = ctry.iso.to_numpy()
    seed = np.zeros((len(ctry), len(CHANNELS)))
    for i, c in ctry.iterrows():
        prof = REGION_CHANNEL_SEED.get(c.region, REGION_CHANNEL_SEED["_default"]).copy()
        if not c.boutique_cities:
            prof["Boutique Visit"] = 0
        prof["WeChat"] = prof["WeChat"] if c.iso in WECHAT_COUNTRIES else 0
        if c.iso in WECHAT_COUNTRIES and c.region != "Greater China":
            prof["WeChat"] = .08
        seed[i] = [prof[ch] for ch in CHANNELS]
    row_counts = pd.Series(iso).value_counts().reindex(ciso).fillna(0).to_numpy()
    spam_counts = pd.Series(spam_ch).value_counts()
    col_t = np.array([C.CHANNEL_TARGET[ch] * N - spam_counts.get(ch, 0) for ch in CHANNELS])
    col_t = col_t / col_t.sum() * row_counts.sum()
    fit = ipf(seed, row_counts, np.maximum(col_t, 0))
    pch = fit / np.maximum(fit.sum(1, keepdims=True), 1e-12)
    pos = {c: i for i, c in enumerate(ciso)}
    channel = np.array([CHANNELS[rng.choice(len(CHANNELS), p=pch[pos[c]])] for c in iso], dtype=object)

    base = pd.DataFrame(dict(day=days[day_idx], country=iso, channel=channel, is_spam=False))
    spam = pd.DataFrame(dict(day=days[spam_day], country=None, channel=spam_ch, is_spam=True))
    df = pd.concat([base, spam], ignore_index=True)
    cinfo = ctry.set_index("iso")
    df["region"] = df.country.map(cinfo.region)
    df["subsidiary"] = df.country.map(cinfo.subsidiary)
    df["market_group"] = df.country.map(cinfo.market_group)
    df["currency"] = df.country.map(cinfo.currency)
    df["utc_offset"] = df.country.map(cinfo.utc_offset).fillna(1).astype(int)

    # --- intent (real)
    real = ~df.is_spam
    groups = list(C.INTENT_GROUPS)
    W = np.tile(np.array(list(C.INTENT_GROUPS.values())), (len(df), 1))
    mods = {"Boutique Visit": [1, 1.12, .95, .55, 1.3, 1.1], "WeChat": [1.2, 1, .8, 2.2, .8, .6], "WhatsApp": [1.2, 1, .8, 2.0, .9, .8],
            "Other Messaging": [1.1, 1, .8, 2.0, .8, .7], "Email": [.95, .95, 1.05, .8, .9, 1.6], "Web Form": [1, 1, 1.1, .7, .8, 1.3]}
    for ch, m in mods.items():
        W[df.channel.to_numpy() == ch] *= m
    d = df.day
    W[((d >= "2026-01-02") & (d <= "2026-01-12")).to_numpy(), 5] *= 2.2
    W[((d >= "2026-05-12") & (d <= "2026-05-24")).to_numpy(), 3] *= 1.6
    cum = (W / W.sum(1, keepdims=True)).cumsum(1)
    gi = (rng.random(len(df))[:, None] > cum).sum(1)
    df["intent_group"] = np.where(real, np.array(groups)[np.minimum(gi, 5)], "spam")
    sub_keys, sub_p = list(C.OTHER_SUB), np.array(list(C.OTHER_SUB.values()))
    intent = df.intent_group.to_numpy().astype(object)
    for i in np.where(intent == "other")[0]:
        p = sub_p.copy()
        if df.channel.iat[i] == "Boutique Visit":
            p[[0, 6]] *= 2.2
        if df.country.iat[i] not in ECOMMERCE:
            p[[2, 3]] = 0
        if "2026-01-02" <= str(df.day.iat[i].date()) <= "2026-01-12":
            p[[2, 3]] *= 3
        intent[i] = sub_keys[rng.choice(len(p), p=p / p.sum())]
    df["intent"] = intent
    sec = np.where(real & (rng.random(len(df)) < C.SECONDARY_INTENT_SHARE), rng.choice(C.PRE_SALES, len(df)), None)
    df["secondary_intent"] = [s if s != i else None for s, i in zip(sec, df.intent)]

    # --- Type via IPF on intent group x type
    tcols = list(C.TYPE_TARGET)
    seed_t = np.array([[C.TYPE_GIVEN_INTENT[g][t] for t in tcols] for g in groups], dtype=float)
    rows_t = df[real].intent_group.value_counts().reindex(groups).to_numpy()
    spam_t = np.array([C.SPAM_TYPE[t] for t in tcols]) * n_spam
    nz = C.TYPE_RANDOM_NOISE  # pre-compensate for uniform Type noise so observed marginals hit target
    pre_noise = np.array([(C.TYPE_TARGET[t] - nz * (11 if t == "X*" else 1) / 16) / (1 - nz) for t in tcols])
    cols_t = pre_noise * N - spam_t
    cols_t = np.maximum(cols_t, 1) / np.maximum(cols_t, 1).sum() * rows_t.sum()
    pt = ipf(seed_t, rows_t, cols_t)
    pt = pt / pt.sum(1, keepdims=True)
    xw = np.array(list(C.MINOR_TYPES.values()), dtype=float)
    xw /= xw.sum()
    tg = np.empty(len(df), dtype=object)
    for g_i, g in enumerate(groups):
        m = (df.intent_group == g).to_numpy()
        tg[m] = rng.choice(tcols, size=m.sum(), p=pt[g_i])
    m = df.is_spam.to_numpy()
    tg[m] = rng.choice(tcols, size=m.sum(), p=np.array([C.SPAM_TYPE[t] for t in tcols]))
    tg = np.array([rng.choice(C.PLACEHOLDER_TYPES, p=xw) if t == "X*" else t for t in tg], dtype=object)
    noise_t = rng.random(len(df)) < C.TYPE_RANDOM_NOISE
    tg[noise_t] = rng.choice(C.TYPE_CODES, size=noise_t.sum())
    df["Type"] = tg
    df["n_type_random"] = noise_t

    # --- duplicates (same customer re-submits), then the 6 Oct sync incident
    dup_src = rng.choice(np.where(real)[0], size=n_dup, replace=False)
    dups = df.iloc[dup_src].copy()
    dups["dup_of"] = dup_src
    df["dup_of"] = -1
    df = pd.concat([df, dups], ignore_index=True)
    df["is_duplicate"] = df.dup_of >= 0
    df["created"] = [d.to_pydatetime() for d in df.day]
    return _attributes(df, rng, ref, N, n_spam_caught, n_real_mis, sync_day=days[sync])


def _attributes(df, rng, ref, N, n_spam_caught, n_real_mis, sync_day):
    ctry, btq, own, prod, cont, belong = ref["countries"], ref["boutiques"], ref["owners"], ref["products"], ref["contacts"], ref["belongings"]
    lang_map = ctry.set_index("iso").languages
    n = len(df)
    # language
    lang = []
    for c in df.country:
        if c is None:
            lang.append(str(rng.choice(["ru", "de", "en"], p=[.4, .3, .3])))
            continue
        L = lang_map[c]
        lang.append(str(rng.choice(list(L), p=np.array(list(L.values())) / sum(L.values()))))
    df["language"] = lang
    df["text_lang"] = [l if l in C.TEXT_LANGS else "en" for l in lang]

    # created time-of-day (customer local) -> UTC; boutique visits logged with lag
    hrs = np.where(df.channel == "Boutique Visit", rng.uniform(11, 19, n),
                   np.where(rng.random(n) < .55, rng.normal(11.5, 2.2, n), rng.normal(20.5, 1.8, n)))
    hrs = np.clip(hrs, 0, 23.98)
    created, visit = [], []
    for i in range(n):
        loc = df.created.iat[i] + timedelta(hours=float(hrs[i]))
        if df.channel.iat[i] == "Boutique Visit":
            visit.append(loc - timedelta(hours=int(df.utc_offset.iat[i])))
            r = rng.random()
            lag = rng.uniform(0.1, 3) if r < .6 else (rng.uniform(14, 40) if r < .9 else rng.uniform(48, 120))
            loc += timedelta(hours=float(lag))
        else:
            visit.append(None)
        if df.is_duplicate.iat[i]:
            loc += timedelta(hours=float(rng.uniform(2, 72)))
        created.append(loc - timedelta(hours=int(df.utc_offset.iat[i])))
    t_start = datetime.combine(C.START, datetime.min.time())
    created = [c if c >= t_start else t_start + timedelta(minutes=float(rng.uniform(1, 360))) for c in created]
    df["created"] = created
    df["visit_time"] = visit
    df["boutique_logging_lag"] = [(c - v).total_seconds() > 12 * 3600 if v else False for c, v in zip(created, visit)]
    # sync incident: 6 Oct cases land on 7 Oct at load time, ~2% duplicated
    sd = sync_day.date()
    hit = np.array([c.date() == sd for c in df.created])
    for i in np.where(hit)[0]:
        df.at[i, "created"] = datetime.combine(sd + DAY, datetime.min.time()) + timedelta(hours=float(rng.uniform(3, 5)))
    df["sync_moved"] = hit
    extra = df[hit].sample(frac=0.02, random_state=int(rng.integers(1e9))) if hit.sum() > 20 else df.iloc[0:0]
    if len(extra):
        extra = extra.assign(sync_duplicate=True)
        drop = rng.choice(np.where(~df.is_spam & ~df.is_duplicate & ~hit)[0], size=len(extra), replace=False)
        df = pd.concat([df.drop(index=drop), extra], ignore_index=True)
    df["sync_duplicate"] = df.get("sync_duplicate", False)
    df["sync_duplicate"] = df.sync_duplicate.fillna(False).astype(bool)
    df = df[df.created <= SNAP].sort_values("created").reset_index(drop=True)
    while len(df) < N:  # top-up after trimming beyond snapshot
        df = pd.concat([df, df[~df.is_spam].sample(1, random_state=int(rng.integers(1e9))).assign(created=SNAP - timedelta(hours=float(rng.uniform(1, 60))))], ignore_index=True)
    df = df.iloc[:N].sort_values("created").reset_index(drop=True)
    n = len(df)

    # product, identifiers
    _products(df, rng, prod, belong, cont)
    # contact, boutique, owner
    _people(df, rng, ctry, btq, own, cont)
    df["webform_misfiled"] = (df.channel == "Web Form") & ~df.is_spam & (rng.random(n) < np.where(df.created < datetime(2026, 6, 1), .18, .08))
    df["mixed_language"] = ~df.is_spam & (df.text_lang != "en") & (rng.random(n) < .06)
    df["long_description"] = ~df.is_spam & (rng.random(n) < .003)
    _timelines(df, rng, own, n_spam_caught, n_real_mis)
    return df


def _products(df, rng, prod, belong, cont):
    n = len(df)
    pop = prod.popularity.to_numpy()
    fam = prod.collection.to_numpy()
    launch = prod.launch_date.to_numpy()
    disc = prod.discontinued.to_numpy()
    cat = prod.category.to_numpy()
    refs = prod.ref.to_numpy()
    out = np.empty(n, dtype=object)
    for i in range(n):
        if df.is_spam.iat[i] or df.intent.iat[i] in ("boutique", "privacy_press_safety", "order_status", "returns") and rng.random() < .5:
            continue
        t = df.created.iat[i]
        w = pop.copy() * (launch <= t.date().isoformat())
        w *= np.where(disc, .3 if df.intent.iat[i] not in C.AFTER_SALES else 1.5, 1)
        if df.intent.iat[i] in C.AFTER_SALES:
            w *= np.where(cat == "accessory", 0, 1)
        if "2026-02-02" <= t.date().isoformat() <= "2026-02-14":
            w *= np.where(fam == "Happy Hearts", 3, 1)
        if in_event(t, "cannes"):
            w *= np.where(np.isin(fam, ["High Jewellery", "L'Heure du Diamant"]), 5, 1)
        if t.date().isoformat() >= "2026-04-15":
            w *= np.where(launch == "2026-04-15", 6 if t.date().isoformat() <= "2026-06-15" else 2, 1)
        out[i] = refs[rng.choice(len(w), p=w / w.sum())]
    df["product_ref"] = out
    pre = df.intent.isin(C.PRE_SALES).to_numpy()
    has = pd.notna(df.product_ref).to_numpy()
    df["ambiguous_product"] = pre & has & (rng.random(n) < .08)
    df["ref_in_message"] = has & ~df.ambiguous_product & (rng.random(n) < np.where(pre, .55, .4))
    df["ref_typo"] = df.ref_in_message & (rng.random(n) < .04)
    df["missing_identifier"] = ~df.is_spam & ~df.ref_in_message & df.intent.isin(C.PRE_SALES + ["repair", "warranty", "authenticity", "order_status", "returns"])
    df["order_number"] = [f"CH{c}{int(rng.integers(1e6, 9.99e6))}" if i in ("order_status", "returns") and c else None for i, c in zip(df.intent, df.country)]


def _people(df, rng, ctry, btq, own, cont):
    n = len(df)
    spam_c = cont[cont.get("spam_sender", False) == True].ContactId.to_numpy() if "spam_sender" in cont else np.array([])
    by_c = {c: g for c, g in cont[cont.get("spam_sender", False) != True].groupby("country")}
    contact = np.empty(n, dtype=object)
    for i in range(n):
        if df.is_spam.iat[i]:
            if rng.random() < .45 and len(spam_c):
                contact[i] = spam_c[int(rng.integers(len(spam_c)))]
            continue
        if df.is_duplicate.iat[i]:
            contact[i] = contact[df.dup_of.iat[i]] if df.dup_of.iat[i] < i and contact[df.dup_of.iat[i]] else None
        if contact[i] is None:
            g = by_c.get(df.country.iat[i])
            if g is not None:
                contact[i] = g.ContactId.iat[int(rng.choice(len(g), p=(g.repeat_propensity / g.repeat_propensity.sum()).to_numpy()))]
    df["contact_id"] = contact
    b_by_c = {c: g for c, g in btq.groupby("country")}
    b_by_r = {r: g for r, g in btq.groupby("region")}
    boutique = np.empty(n, dtype=object)
    appt = np.empty(n, dtype=object)
    for i in range(n):
        if df.is_spam.iat[i]:
            continue
        g = b_by_c.get(df.country.iat[i])
        if g is None and rng.random() < .9:
            g = b_by_r.get(df.region.iat[i])
        if g is None:
            continue
        pick = g.AccountId.iat[int(rng.choice(len(g), p=(g.share_in_country / g.share_in_country.sum()).to_numpy()))]
        if df.channel.iat[i] == "Boutique Visit" or rng.random() < .68:
            boutique[i] = pick
        if df.intent.iat[i] in ("availability", "boutique", "customization") and rng.random() < .45:
            appt[i] = pick
    df["boutique_id"] = boutique
    df["appointment_boutique_id"] = appt

    # routing: boutique staff / local team / Geneva catch-all
    teams = {"geneva": own[own.team_kind == "geneva"]}
    for sub, g in own[own.team_kind == "local"].groupby("subsidiary"):
        teams[sub] = g
    staff = {b: g for b, g in own[own.team_kind == "boutique"].groupby("boutique")}
    owner, initial = np.empty(n, dtype=object), np.empty(n, dtype=object)

    def draw(g):
        return g.Id.iat[int(rng.choice(len(g), p=(g.weight / g.weight.sum()).to_numpy()))]

    for i in range(n):
        ch, sub = df.channel.iat[i], df.subsidiary.iat[i]
        if ch == "Boutique Visit" and boutique[i] in staff:
            g = staff[boutique[i]]
        elif df.is_spam.iat[i]:
            g = teams["geneva"] if rng.random() < .35 else teams[str(rng.choice([k for k in teams if k != "geneva"]))]
        elif sub in teams:
            g = teams[sub]
        else:
            g = teams["geneva"]
        owner[i] = draw(g)
        initial[i] = owner[i]
        if not df.is_spam.iat[i] and rng.random() < C.REASSIGN_SHARE:
            alt = teams["geneva"] if g is not teams["geneva"] else teams[str(rng.choice([k for k in teams if k != "geneva"]))]
            initial[i] = draw(alt)
    # every owner gets at least one case
    counts = pd.Series(owner).value_counts().to_dict()
    for _, o in own[~own.Id.isin(set(owner))].iterrows():
        cand = np.where((df.boutique_id == o.boutique).to_numpy())[0] if o.boutique else np.where((df.subsidiary == o.subsidiary).to_numpy())[0]
        cand = [j for j in cand if counts.get(owner[j], 0) > 1] or [j for j in range(n) if counts.get(owner[j], 0) > 1]
        j = int(rng.choice(cand))
        counts[owner[j]] -= 1
        owner[j] = initial[j] = o.Id
        counts[o.Id] = 1
    df["owner_id"] = owner
    df["initial_owner_id"] = initial
    df["owner_reassigned"] = df.owner_id != df.initial_owner_id


def _timelines(df, rng, own, n_spam_caught, n_real_mis):
    clock = Clock()
    oi = own.set_index("Id")
    vol = df.groupby(df.created.map(lambda t: t.date())).size()
    load = (vol / vol.rolling(28, min_periods=1, center=True).mean()).to_dict()
    spam_idx = np.where(df.is_spam)[0]
    rng.shuffle(spam_idx)
    caught = set(spam_idx[:n_spam_caught])
    missed = set(spam_idx[n_spam_caught:].tolist())
    missed_new = set(sorted(missed)[: int(len(missed) * .4)])
    real_idx = np.where(~df.is_spam)[0]
    misclosed = set(rng.choice(real_idx, size=n_real_mis, replace=False).tolist())
    events, flags = [], defaultdict(list)
    for i in range(len(df)):
        o = oi.loc[df.owner_id.iat[i]]
        kind, sub, tz = o.team_kind, o.subsidiary, int(o.utc_offset)
        t0 = df.created.iat[i]
        ev = [(t0, "inbound")]
        lf = load.get(t0.date(), 1.0)
        if i in caught or i in misclosed:
            close = clock.next_weekday_at(t0, 0, 9, tz) + timedelta(hours=float(rng.uniform(0, 3))) if (i in caught and rng.random() < .65) else clock.add(t0, float(lognormal(rng, 4, .9)), tz, kind, sub)
            ev.append((close, "close_irrelevant"))
            events.append(ev); flags["batch"].append(False); flags["reopen"].append(False); flags["price_stale"].append(False)
            continue
        if i in missed:
            if i not in missed_new:
                ev.append((clock.add(t0, float(lognormal(rng, 6, .9)), tz, kind, sub), "close"))
            events.append(ev); flags["batch"].append(False); flags["reopen"].append(False); flags["price_stale"].append(False)
            continue
        intent = df.intent.iat[i]
        med = C.FIRST_RESPONSE_MEDIAN_BH[kind] * (lf ** {"geneva": 1.2, "local": .6, "boutique": .3}[kind])
        if kind == "geneva" and in_event(t0, "geneva-summer-cover"):
            med *= 1.8
        if df.market_group.iat[i] == "Geneva-served" and df.region.iat[i] == "Middle East":
            med *= 1.15
        if df.webform_misfiled.iat[i]:
            med *= 1.6
        if df.channel.iat[i] == "Boutique Visit" and intent not in C.AFTER_SALES and rng.random() < C.BOUTIQUE_RESOLVED_IN_PERSON:
            c = t0 + timedelta(minutes=float(rng.uniform(1, 120)))
            ev += [(c, "close_in_person")]
            events.append(ev); flags["batch"].append(False); flags["reopen"].append(False); flags["price_stale"].append(False)
            continue
        fr = clock.add(t0, float(lognormal(rng, med, C.FIRST_RESPONSE_SIGMA)), tz, kind, sub)
        p_clar = .7 if df.ambiguous_product.iat[i] else (.4 if df.missing_identifier.iat[i] else .04)
        t = fr
        if rng.random() < p_clar:
            ev.append((fr, "agent_clarify"))
            if rng.random() < C.CUSTOMER_NO_REPLY:
                ev.append((fr + timedelta(days=float(rng.uniform(7, 14))), "close_noreply"))
                events.append(ev); flags["batch"].append(False); flags["reopen"].append(False); flags["price_stale"].append(False)
                continue
            rep = fr + timedelta(hours=float(lognormal(rng, C.CUSTOMER_REPLY_MEDIAN_H, 1.1)))
            ev.append((rep, "customer_give_ref"))
            t = clock.add(rep, float(lognormal(rng, med * .6, .8)), tz, kind, sub)
        p_int = C.INTERNAL_CHECK_PROB.get(intent, 0) + (.15 if df.secondary_intent.iat[i] else 0)
        if rng.random() < p_int:
            ev.append((t, "agent_checking"))
            wait = float(lognormal(rng, C.INTERNAL_WAIT_MEDIAN_H.get(intent, 24), .8))
            ev.append((t + timedelta(hours=wait * float(rng.uniform(.2, .8))), "comment"))
            t = clock.add(t + timedelta(hours=wait), float(lognormal(rng, 1.5, .7)), tz, kind, sub)
        ev.append((t, "agent_answer"))
        stale = intent == "price" and in_event(t, "price-revision") and rng.random() < .03 * 2.5
        r = rng.random()
        if o.batch_closer:
            close = clock.next_weekday_at(t, 4, 17, tz)
        elif r < .82:
            close = t + timedelta(minutes=float(rng.uniform(1, 30)))
        elif r < .95:
            th = t + timedelta(hours=float(lognormal(rng, 10, 1)))
            ev.append((th, "customer_thanks"))
            close = clock.add(th, float(rng.uniform(.1, 4)), tz, kind, sub)
        else:
            close = t + timedelta(days=float(rng.uniform(2, 7)))
        ev.append((close, "close"))
        reopen = rng.random() < C.REOPEN_SHARE
        if reopen:
            ro = close + timedelta(days=float(rng.uniform(1, 20)))
            a2 = clock.add(ro, float(lognormal(rng, med, .9)), tz, kind, sub)
            ev += [(ro, "customer_reopen"), (a2, "agent_answer"), (a2 + timedelta(minutes=float(rng.uniform(1, 60))), "close")]
        events.append(ev); flags["batch"].append(bool(o.batch_closer)); flags["reopen"].append(reopen); flags["price_stale"].append(bool(stale))
    df["events"] = events
    df["batch_closure"] = flags["batch"]
    df["reopened"] = flags["reopen"]
    df["outdated_price"] = flags["price_stale"]
    df["spam_missed"] = [i in missed for i in range(len(df))]
    df["real_misclosed"] = [i in misclosed for i in range(len(df))]
    _status(df, rng, missed_new)


def _status(df, rng, missed_new):
    """Truncate timelines at the snapshot, then force exactly N_OPEN open cases (stale 'New')."""
    n_open_target = int(round(C.N_OPEN * len(df) / C.N_CASES))
    state = []
    for ev in df.events:
        past = [e for e in ev if e[0] <= SNAP]
        state.append(past)
    df["events"] = state
    closed_kinds = {"close", "close_irrelevant", "close_in_person", "close_noreply"}
    is_open = np.array([not any(k in closed_kinds for _, k in ev) or ev[-1][1] in ("customer_reopen",) for ev in state])
    for i in missed_new:
        is_open[i] = True
    need = n_open_target - is_open.sum()
    if need > 0:
        age = np.array([(SNAP - t).days for t in df.created])
        w = np.ones(len(df)) * (1 + 6 * np.exp(-age / 45))
        w *= np.where(df.Type == "OT", 4, 1) * np.where(df.intent_group == "other", 2, 1)
        w *= np.where(df.owner_id.isin(df[df.market_group == "Geneva-served"].owner_id.unique()), 2.5, 1)
        w *= np.where(df.channel == "Boutique Visit", 1.5, 1) * np.where(df.is_duplicate, 3, 1)
        w *= np.where(df.is_spam | df.real_misclosed | is_open, 0, 1)
        pick = rng.choice(len(df), size=need, replace=False, p=w / w.sum())
        for i in pick:
            df.at[i, "events"] = [df.events.iat[i][0]]
            is_open[i] = True
    status = []
    for i, ev in enumerate(df.events):
        last = ev[-1][1]
        if last == "close_irrelevant":
            status.append("Closed-Irrelevant")
        elif not is_open[i]:
            status.append("Closed")
        elif last == "inbound" or last == "customer_reopen":
            status.append("New")
        elif last in ("agent_clarify",):
            status.append("Pending Customer")
        elif last in ("agent_checking", "comment"):
            status.append("Pending Internally")
        else:
            status.append("In Progress")
    df["Status"] = status
    df["stale_open"] = df.Status.isin(["New", "Pending Customer", "Pending Internally", "In Progress"]) & ((SNAP - df.created).dt.days > 200)


def recode_spam_type(df: pd.DataFrame) -> pd.DataFrame:
    """SP is the spam code [Profile]: spam takes its Type from the observed spam mix, and genuine SP cases
    are re-drawn from their intent's mix without SP, keeping SP_SHARE_OF_GENUINE of them as SP.

    Runs after the conversations are rendered, on its own random stream, so no other field changes.
    """
    rng = np.random.default_rng(C.TYPE_RECODE_SEED)
    minor = np.array(list(C.MINOR_TYPES.values()), dtype=float)
    minor /= minor.sum()
    pick_x = lambda t: rng.choice(C.PLACEHOLDER_TYPES, p=minor) if t == "X*" else t  # noqa: E731
    ty = df.Type.to_numpy(dtype=object).copy()

    spam = df.is_spam.to_numpy()
    cols = list(C.SPAM_TYPE_OBSERVED)
    p = np.array([C.SPAM_TYPE_OBSERVED[k] for k in cols])
    ty[spam] = [pick_x(t) for t in rng.choice(cols, size=spam.sum(), p=p / p.sum())]

    genuine_sp = ~spam & (ty == "SP") & (rng.random(len(df)) >= C.SP_SHARE_OF_GENUINE / max(1e-9, (ty[~spam] == "SP").mean()))
    for g, w in C.TYPE_GIVEN_INTENT.items():
        m = genuine_sp & (df.intent_group == g).to_numpy()
        cols = [k for k in w if k != "SP"]
        p = np.array([w[k] for k in cols], dtype=float)
        ty[m] = [pick_x(t) for t in rng.choice(cols, size=m.sum(), p=p / p.sum())]
    df["Type"] = ty
    return df


def make_workshop_service(df: pd.DataFrame, products: pd.DataFrame) -> pd.DataFrame:
    """After-sales workshop service records [Profile]: genuine AS cases logged at a boutique or on WeChat become
    repair intake records, as in the real extract: Subject 'SR-<number>', a staff intake note, taken in within
    hours and closed when the piece comes back from the workshop (median WORKSHOP_CLOSE_MEDIAN_D days).
    Status and Type are kept; open records stay open. The caller drops their message threads.

    Runs after the conversations are rendered, on its own random stream. The new subject and note are stored
    in ws_subject / ws_note and swapped in by export after its gap draws, which therefore see the same fields
    as before: no other case changes.
    """
    rng = np.random.default_rng(C.WORKSHOP_SEED)
    sel = ((df.Type == "AS") & df.channel.isin(C.WORKSHOP_CHANNELS) & ~df.is_spam & (df.Status != "Closed-Irrelevant")).to_numpy()
    family = products.set_index("ref").family
    idx = np.where(sel)[0]
    idx = idx[np.argsort(df.created.to_numpy()[idx], kind="stable")]  # SR numbers increase with intake date
    subject = np.full(len(df), None, dtype=object)
    note = np.full(len(df), None, dtype=object)
    events = list(df.events)
    lo, hi = C.WORKSHOP_CLOSE_RANGE_D
    for k, i in enumerate(idx):
        lang = df.language.iat[i] or "en"
        lg = lang if lang in T.WS_NOTE else "en"
        ref = df.product_ref.iat[i]
        piece = family.get(ref, "Chopard") if ref else "Chopard"
        subject[i] = f"SR-{C.WORKSHOP_SR_START + k:010d}"
        note[i] = T.WS_NOTE[lg].format(p=piece, work=T.pick(rng, T.WS_WORK[lg]), wear=T.pick(rng, T.WS_WEAR[lg]))
        created = df.created.iat[i]
        intake = min(created + timedelta(hours=float(rng.uniform(0.5, 6))), SNAP)
        ev = [(created, "inbound"), (intake, "agent_checking")]
        if df.Status.iat[i] == "Closed":
            days = float(np.clip(rng.lognormal(np.log(C.WORKSHOP_CLOSE_MEDIAN_D), C.WORKSHOP_CLOSE_SIGMA), lo, hi))
            close = created + timedelta(days=days)
            if close > SNAP:  # closed by the snapshot: the piece came back sooner
                close = created + (SNAP - created) * float(rng.uniform(.6, .95))
            intake = min(intake, created + (close - created) / 2)
            ev = [(created, "inbound"), (intake, "agent_checking"), (close, "close")]
        events[i] = ev
    df["events_rendered"] = list(df.events)  # export runs its gap draws on these, so other cases keep the same gaps
    df["ws_subject"], df["ws_note"], df["events"] = subject, note, events
    df["is_workshop_service"] = sel
    return df
