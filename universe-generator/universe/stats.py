"""Measure the generated universe (for the Docs page) and validate it against the real-data profile."""
from datetime import datetime

import numpy as np
import pandas as pd

from . import config as C
from .export import CASE_COLUMNS, PROFILE_EMPTY

# [Profile] "Always filled" columns and ClosedDate (13.7% empty = open cases); three columns were not profiled.
PROFILE_FULL = {**PROFILE_EMPTY, **{c: 0.0 for c in ["CaseNumber", "OwnerId", "Status", "Origin", "CreatedDate", "Age__c"]}, "ClosedDate": 0.137}
NOT_PROFILED = {"Type": "not profiled", "Subsidiary__c": "not profiled", "First_Update_On__c": "not profiled"}
GROUPS = [("Volume & keys", ("Row count", "CaseNumber", "Distinct owners", "Salesforce ID", "Created range")),
          ("Status", ("Open cases", "Status ")), ("Type codes", ("Type ",)), ("Channel & origin", ("Boutique Visit", "Email share", "Origin")),
          ("Intent mix", ("Intent ",)), ("Geography & language", ("Countries", "Languages")), ("Field completeness", ("Empty ", "Always-filled")),
          ("Integrity rules", ("ClosedDate", "First update", "Pre-sales refs")), ("Behaviour", ("48h breach", "Geneva-served")), ("After-sales workshop", ("Workshop ",)), ("Privacy", ("No real",))]
SOURCE = {"Volume & keys": "Profile", "Status": "Profile", "Type codes": "Profile", "Channel & origin": "Profile", "Intent mix": "Chopard analysis",
          "Geography & language": "Profile", "Field completeness": "Profile", "Integrity rules": "Profile / rules", "Behaviour": "Assumption", "After-sales workshop": "Profile", "Privacy": "Policy"}


def _group(name: str) -> str:
    return next((g for g, keys in GROUPS if any(name.startswith(k) for k in keys)), "Other")
from .salesforce import checksum

FMT = "%m/%d/%Y %H:%M:%S.%f"
BUCKETS = [0, 4, 12, 24, 48, 72, 120, 240, np.inf]
BUCKET_LABELS = ["<4h", "4-12h", "12-24h", "24-48h", "48-72h", "3-5d", "5-10d", ">10d"]
NOISE_COLUMN = {"type_miscoding": "noise_type_miscoding", "type_random": "noise_type_random", "multi_intent": "noise_multi_intent", "webform_misfiled": "noise_webform_misfiled",
                "ambiguous_product": "noise_ambiguous_product", "ref_typo": "noise_ref_typo", "missing_identifier": "noise_missing_identifier",
                "lang_mismatch": "lang_field_mismatch", "mixed_language": "noise_mixed_language", "duplicate_case": "noise_is_duplicate",
                "sync_duplicate": "noise_sync_duplicate", "reopened": "noise_reopened", "spam_missed": "noise_spam_missed", "real_misclosed": "noise_real_misclosed",
                "batch_closure": "noise_batch_closure", "boutique_logging_lag": "noise_boutique_logging_lag", "outdated_price": "noise_outdated_price",
                "long_description": "noise_long_description", "stale_open": "noise_stale_open", "owner_reassigned": "noise_owner_reassigned"}


def _share(s: pd.Series, top: int | None = None) -> list[dict]:
    v = s.value_counts(normalize=True, dropna=False)
    if top:
        v = v.head(top)
    return [{"label": "(empty)" if pd.isna(k) else str(k), "share": round(float(x), 4), "count": int(round(x * len(s)))} for k, x in v.items()]


def _r(x, d=4):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), d)


def compute(case, gt, df, ref, tables, sizes, meta) -> dict:
    n = len(case)
    created = pd.to_datetime(case.CreatedDate, format=FMT)
    closed = pd.to_datetime(case.ClosedDate, format=FMT)
    genuine = ~gt.is_spam
    workshop = gt.is_workshop_service.astype(bool)
    # care metrics are about customer contacts: workshop repair records (staff intake, ~30-day cycle) are reported apart
    real = genuine & ~workshop
    is_open = case.Status.isin(["New", "Pending Customer", "Pending Internally", "In Progress"])
    closed_real = real & case.Status.eq("Closed") & gt.resolution_hours.notna()
    res = gt.resolution_hours
    breach = res > C.SLA_HOURS
    tg = case.Type.where(~case.Type.isin(C.PLACEHOLDER_TYPES), "Minor codes")
    week = created.dt.to_period("W-SUN").dt.start_time

    # ---------------------------------------------------------- weekly trends
    w = pd.DataFrame({"week": week, "real": real, "spam": gt.is_spam, "channel": gt.channel, "mg": gt.market_group, "res": res, "fr": gt.first_response_hours,
                      "closed_real": closed_real, "breach": breach, "ref": case.Product_Reference__c.notna(), "open": is_open, "misfiled": gt.noise_webform_misfiled,
                      "web": gt.channel.eq("Web Form"), "stale": gt.noise_outdated_price})
    weekly = []
    for wk, g in w.groupby("week"):
        cr = g[g.closed_real]
        weekly.append({
            "week": wk.date().isoformat(), "cases": int(len(g)), "spam": int(g.spam.sum()),
            **{f"ch_{c}": int((g.channel == c).sum()) for c in C.CHANNEL_TARGET},
            "breach_rate": _r(cr.breach.mean()), "breach_geneva": _r(cr[cr.mg == "Geneva-served"].breach.mean()), "breach_local": _r(cr[cr.mg == "Local team"].breach.mean()),
            "median_resolution_h": _r(cr.res.median(), 1), "median_first_response_h": _r(g[g.real].fr.median(), 1),
            "ref_capture_rate": _r(g[g.real].ref.mean()), "webform_misfiled_rate": _r(g[g.web & g.real].misfiled.mean()),
            "still_open": int(g.open.sum()), "outdated_price_replies": int(g.stale.sum()),
        })
    weekly = weekly[:-1] if weekly and weekly[-1]["cases"] < np.median([x["cases"] for x in weekly]) * .4 else weekly  # partial last week

    # ---------------------------------------------------------- distributions
    gt_real = gt[real]
    groups = list(C.INTENT_GROUPS)
    tcols = ["AS", "SP", "BA", "PI", "OT", "Minor codes"]
    ct = pd.crosstab(gt.true_intent_group[real], tg[real], normalize="index").reindex(index=groups, columns=tcols).fillna(0)
    dist = {
        "status": _share(case.Status), "type": _share(case.Type), "intent_group": _share(gt_real.true_intent_group),
        "other_sub_intent": _share(gt_real[gt_real.true_intent_group == "other"].true_intent), "channel": _share(gt.channel),
        "origin_raw": _share(case.Origin, 15), "origin_distinct": int(case.Origin.nunique()), "region": _share(gt_real.region),
        "market_group": _share(gt_real.market_group), "language_true": _share(gt_real.true_language, 12), "language_field": _share(case.PreferredLanguage__c, 16),
        "country_top": _share(gt_real.true_country, 15), "secondary_intent_share": _r(gt_real.true_secondary_intent.notna().mean()),
        "type_by_intent": {"rows": groups, "cols": tcols, "values": [[_r(x, 3) for x in row] for row in ct.to_numpy()]},
        "product_collection": _share(gt_real.true_product_ref.dropna().map(ref["products"].set_index("ref").collection), 12),
    }

    # ---------------------------------------------------------- resolution and SLA
    cr = gt[closed_real].assign(breach=breach[closed_real], created=created[closed_real])
    hist = {}
    for g_ in groups:
        x = cr[cr.true_intent_group == g_].resolution_hours
        h = pd.cut(x, BUCKETS, labels=BUCKET_LABELS, right=False).value_counts(normalize=True).reindex(BUCKET_LABELS).fillna(0)
        hist[g_] = [_r(v, 3) for v in h]
    sla = {
        "buckets": BUCKET_LABELS, "histogram_by_intent": hist,
        "breach_overall": _r(cr.breach.mean()), "median_resolution_h": _r(cr.resolution_hours.median(), 1),
        "median_first_response_h": _r(gt[real].first_response_hours.median(), 1), "within_24h": _r((cr.resolution_hours <= 24).mean()),
        "breach_by_intent": [{"label": k, "breach": _r(v.breach.mean()), "median_h": _r(v.resolution_hours.median(), 1), "count": int(len(v))}
                             for k, v in cr.groupby("true_intent")],
        "breach_by_region": [{"label": k, "breach": _r(v.breach.mean()), "count": int(len(v))} for k, v in cr.groupby("region")],
        "breach_by_channel": [{"label": k, "breach": _r(v.breach.mean()), "median_h": _r(v.resolution_hours.median(), 1),
                               "median_first_response_h": _r(v.first_response_hours.median(), 1)} for k, v in cr.groupby("channel")],
        "breach_by_market_group": [{"label": k, "breach": _r(v.breach.mean())} for k, v in cr.groupby("market_group")],
        "breach_by_team": [{"label": k, "breach": _r(v.breach.mean()), "count": int(len(v))} for k, v in cr.groupby("owner_team_kind")],
        "breach_by_weekday": [{"label": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][k], "breach": _r(v.breach.mean())} for k, v in cr.groupby(cr.created.dt.weekday)],
        "breach_reasons": _share(gt.breach_reason.dropna()),
        "spam_effect": {"with_spam_breach": _r((res[case.Status.isin(["Closed", "Closed-Irrelevant"])] > 48).mean()), "without_spam_breach": _r(cr.breach.mean())},
    }

    # ---------------------------------------------------------- owners
    own = ref["owners"].set_index("Id")
    load = case.OwnerId.value_counts()
    lorenz = np.cumsum(np.sort(load.to_numpy())[::-1]) / load.sum()
    owners = {"distinct": int(case.OwnerId.nunique()), "mean_cases": _r(load.mean(), 1),
              "top": [{"label": own.loc[i].label, "team": own.loc[i].team, "cases": int(c)} for i, c in load.head(10).items()],
              "by_team_kind": [{"label": k, "owners": int(v.OwnerId.nunique()), "cases": int(len(v))} for k, v in case.assign(k=case.OwnerId.map(own.team_kind)).groupby("k")],
              "top_10pct_share": _r(lorenz[max(int(len(lorenz) * .1) - 1, 0)])}

    # ---------------------------------------------------------- noise and completeness
    noise = []
    for nid, label, pop, tests in C.NOISE:
        if nid in ("email_cruft", "informal_text"):
            continue
        col = NOISE_COLUMN[nid]
        pop_mask = {"all real cases": real, "real cases": real, "all cases": pd.Series(True, index=gt.index), "web-form cases": real & gt.channel.eq("Web Form"),
                    "pre-sales cases": real & gt.true_intent.isin(C.PRE_SALES), "cases quoting a ref": gt.noise_ref_typo | (real & gt.true_product_ref.notna()),
                    "cases with a language": case.PreferredLanguage__c.notna() | True, "email cases": gt.channel.eq("Email"),
                    "messaging cases": gt.channel.isin(["WeChat", "WhatsApp", "Other Messaging"]), "closed real cases": closed_real, "spam cases": gt.is_spam,
                    "boutique cases": gt.channel.eq("Boutique Visit"), "price replies Mar-Apr": gt.true_intent.eq("price") & created.between("2026-03-01", "2026-04-15"),
                    "open cases": is_open}[pop]
        flag = gt[col].astype(bool)
        noise.append({"id": nid, "label": label, "population": pop, "tests": tests, "count": int((flag & pop_mask).sum()), "rate": _r((flag & pop_mask).sum() / max(pop_mask.sum(), 1))})
    desc = case.Description.fillna("")
    em = gt.channel.eq("Email") & real
    noise.append({"id": "email_cruft", "label": "Signatures, quoted threads, disclaimers, HTML entities", "population": "real email cases", "tests": "Text cleaning before classification",
                  "count": int((em & desc.str.contains("iPhone|Outlook|Galaxy|confidential|&nbsp;|&#39;|wrote:|a écrit|schrieb", regex=True)).sum()),
                  "rate": _r((em & desc.str.contains("iPhone|Outlook|Galaxy|confidential|&nbsp;|&#39;|wrote:|a écrit|schrieb", regex=True)).sum() / max(em.sum(), 1))})
    msg = gt.channel.isin(["WeChat", "WhatsApp", "Other Messaging"]) & real
    inf = msg & desc.str.contains("|".join(["🙏", "😊", "💎", "👍", "❤️", "✨", "🥰", r"\[image\]"]), regex=True)
    noise.append({"id": "informal_text", "label": "Emoji, [image] placeholders, lowercase and typos", "population": "messaging cases", "tests": "Robust classification of informal text",
                  "count": int(inf.sum()), "rate": _r(inf.sum() / max(msg.sum(), 1))})

    completeness = []
    for c in CASE_COLUMNS:
        syn, prof = float(case[c].isna().mean()), PROFILE_FULL.get(c)
        completeness.append({"column": c, "synthetic_empty": _r(syn), "profile_empty": prof,
                             "delta_pp": None if prof is None else _r((syn - prof) * 100, 2),
                             "note": NOT_PROFILED.get(c) if prof is None else ("always filled" if prof == 0 else None)})
    devs = [abs(x["delta_pp"]) for x in completeness if x["delta_pp"] is not None]
    fidelity = {"profiled_columns": len(devs), "total_columns": len(CASE_COLUMNS), "mean_abs_dev_pp": _r(float(np.mean(devs)), 2),
                "max_abs_dev_pp": _r(float(np.max(devs)), 2), "within_half_pp": int(sum(d <= .5 for d in devs))}

    # ---------------------------------------------------------- samples
    samples = []
    msgs = pd.concat([tables["emails"].assign(t=lambda d: d.MessageDate, who=lambda d: np.where(d.Incoming, "Customer", "Agent"), body=lambda d: d.TextBody)[["CaseNumber", "t", "who", "body"]],
                      tables["messaging"].assign(t=lambda d: d.EntryTime, who=lambda d: np.where(d.ActorType == "Agent", "Agent", "Customer"), body=lambda d: d.Message)[["CaseNumber", "t", "who", "body"]]])
    msgs["ts"] = pd.to_datetime(msgs.t, format=FMT)
    by_case = {k: g.sort_values("ts") for k, g in msgs.groupby("CaseNumber")}
    picks = [("Email", "en", "price"), ("WeChat", "zh_CN", None), ("Web Form", None, "availability"), ("Boutique Visit", None, None), ("WhatsApp", "ar", None), ("Email", None, "repair"), (None, None, "spam")]
    rs = np.random.default_rng(7)
    for ch, lg, it in picks:
        m = pd.Series(True, index=gt.index)
        if ch:
            m &= gt.channel.eq(ch)
        if lg:
            m &= gt.true_language.eq(lg)
        if it == "spam":
            m &= gt.is_spam
        elif it:
            m &= gt.true_intent.eq(it) & case.Status.eq("Closed")
        else:
            m &= real & case.Status.eq("Closed")
        idx = np.where(m.to_numpy())[0]
        if not len(idx):
            continue
        j = int(rs.choice(idx))
        cn = case.CaseNumber.iat[j]
        conv = by_case.get(cn)
        samples.append({"case": {k: (None if pd.isna(case[k].iat[j]) else str(case[k].iat[j])[:900]) for k in ["CaseNumber", "Subject", "Description", "Origin", "Type", "Status", "CreatedDate", "ClosedDate", "Case_Country__c", "PreferredLanguage__c", "Product_Reference__c"]},
                        "truth": {k: (None if pd.isna(gt[k].iat[j]) else (gt[k].iat[j] if isinstance(gt[k].iat[j], (str, bool)) else _r(gt[k].iat[j], 1))) for k in ["true_intent", "true_secondary_intent", "true_product_ref", "true_language", "market_group", "resolution_hours", "breach_reason"]},
                        "conversation": [] if conv is None else [{"who": r.who, "at": r.t, "body": str(r.body)[:700]} for r in conv.head(6).itertuples()]})

    return {
        "meta": {**meta, "generated_at": datetime.now().isoformat(timespec="seconds"), "period": [C.START.isoformat(), C.END.isoformat()], "snapshot": C.SNAPSHOT,
                 "sla_hours": C.SLA_HOURS, "sla_target_hours": C.SLA_TARGET_HOURS},
        "totals": {"cases": n, "real": int(genuine.sum()), "customer_contacts": int(real.sum()), "workshop_service": int(workshop.sum()), "spam": int(gt.is_spam.sum()), "closed_irrelevant": int(case.Status.eq("Closed-Irrelevant").sum()), "open": int(is_open.sum()),
                   "owners": int(case.OwnerId.nunique()), "countries": int(gt.true_country.nunique()), "countries_in_field": int(case.Case_Country__c.nunique()),
                   "languages_in_field": int(case.PreferredLanguage__c.nunique()), "boutiques": len(ref["boutiques"]), "products": len(ref["products"]),
                   "customers": int(case.ContactId.nunique()), "emails": len(tables["emails"]), "messaging_entries": len(tables["messaging"]),
                   "comments": len(tables["comments"]), "history_rows": len(tables["history"]), "templates": sizes.get("bronze.EMAIL_TEMPLATE"),
                   "total_rows": int(sum(sizes.values()))},
        "workshop": _workshop(case, gt, workshop),
        "tables": sizes, "weekly": weekly, "distributions": dist, "sla": sla, "owners": owners, "noise": noise, "completeness": completeness, "fidelity": fidelity,
        "events": [e.__dict__ | {"regions": list(e.regions)} for e in C.EVENTS], "samples": samples,
        "validation": validate(case, gt, ref, created, closed, is_open),
    }


def _workshop(case, gt, ws) -> dict:
    """After-sales workshop repair records: how many, where from, how long the workshop takes."""
    closed = ws & case.Status.eq("Closed")
    d = gt[closed].resolution_hours / 24
    return {"records": int(ws.sum()), "share_of_as": _r(ws.sum() / max(1, (case.Type == "AS").sum())), "share_of_cases": _r(ws.mean()),
            "open": int((ws & case.Status.isin(["New", "Pending Customer", "Pending Internally", "In Progress"])).sum()),
            "channel": _share(gt[ws].channel), "median_close_days": _r(d.median(), 1), "p90_close_days": _r(d.quantile(.9), 1)}


def validate(case, gt, ref, created, closed, is_open) -> list[dict]:
    n = len(case)
    scale = n / C.N_CASES
    out = []

    def chk(name, expected, actual, ok):
        g = _group(name)
        out.append({"check": name, "group": g, "source": SOURCE.get(g, ""), "expected": expected, "actual": actual, "pass": bool(ok)})

    chk("Row count", f"{round(C.N_CASES * scale):,}", f"{n:,}", n == round(C.N_CASES * scale))
    chk("CaseNumber unique", "unique", f"{case.CaseNumber.nunique():,} distinct", case.CaseNumber.is_unique)
    chk("Distinct owners", f"{C.N_OWNERS}", f"{case.OwnerId.nunique()}", case.OwnerId.nunique() == C.N_OWNERS)
    chk("Open cases", f"{round(C.N_OPEN * scale):,} (13.7%)", f"{is_open.sum():,} ({is_open.mean():.1%})", abs(is_open.sum() - C.N_OPEN * scale) <= max(3, .002 * n))
    st = case.Status.value_counts(normalize=True)
    for s, target in [("Closed", .65), ("Closed-Irrelevant", .21), ("New", .13)]:
        chk(f"Status {s}", f"{target:.0%} ±1pp", f"{st.get(s, 0):.1%}", abs(st.get(s, 0) - target) <= .01)
    ty = case.Type.value_counts(normalize=True)
    for t, target in [("AS", .49), ("SP", .19), ("BA", .10), ("PI", .09)]:
        chk(f"Type {t}", f"{target:.0%} ±1.5pp", f"{ty.get(t, 0):.1%}", abs(ty.get(t, 0) - target) <= .015)
    chk("Type distinct codes", "16", f"{case.Type.nunique()}", case.Type.nunique() == 16)
    org = gt.channel.value_counts(normalize=True)
    chk("Boutique Visit share", "40% ±1.5pp", f"{org.get('Boutique Visit', 0):.1%}", abs(org.get("Boutique Visit", 0) - .40) <= .015)
    chk("Email share", "21% ±1.5pp", f"{org.get('Email', 0):.1%}", abs(org.get("Email", 0) - .21) <= .015)
    chk("Origin distinct values", "~54", f"{case.Origin.nunique()}", 45 <= case.Origin.nunique() <= 60)
    contact = ~gt.is_spam & ~gt.is_workshop_service.astype(bool)
    ig = gt[contact].true_intent_group.value_counts(normalize=True)
    for g_, target in C.INTENT_GROUPS.items():
        chk(f"Intent {g_}", f"{target:.0%} ±2pp", f"{ig.get(g_, 0):.1%}", abs(ig.get(g_, 0) - target) <= .02)
    chk("Countries in field", "117 (≥105 observed)", f"{case.Case_Country__c.nunique()}", case.Case_Country__c.nunique() >= (105 if scale > .99 else 60))
    chk("Languages in field", "15", f"{case.PreferredLanguage__c.nunique()}", case.PreferredLanguage__c.nunique() == 15)
    for c, target in PROFILE_EMPTY.items():
        a = case[c].isna().mean()
        chk(f"Empty {c}", f"{target:.1%} ±0.5pp", f"{a:.1%}", abs(a - target) <= .005)
    always = ["CaseNumber", "OwnerId", "Status", "Origin", "CreatedDate", "Age__c"]
    blanks = int(case[always].isna().sum().sum())
    chk("Always-filled columns", "0 blanks in 6 columns", f"{blanks} blanks", blanks == 0)
    a = case.ClosedDate.isna().mean()
    chk("Empty ClosedDate", "13.7% ±0.5pp", f"{a:.1%}", abs(a - .137) <= .005)
    closed_ok = (case.ClosedDate.isna() == is_open).all()
    chk("ClosedDate null iff open", "0 violations", f"{int((case.ClosedDate.isna() != is_open).sum())} violations", closed_ok)
    chk("ClosedDate >= CreatedDate", "0 violations", f"{int((closed < created).sum())} violations", (closed.dropna() >= created[closed.notna()]).all())
    fu = pd.to_datetime(case.First_Update_On__c, format=FMT)
    chk("First update within case window", "0 violations", f"{int(((fu < created) | (closed.notna() & (fu > closed))).sum())} violations", not ((fu < created) | (closed.notna() & (fu > closed))).any())
    ok = case.OwnerId.map(lambda s: checksum(s[:15]) == s[15:]).all()
    chk("Salesforce ID checksums", "all valid", "all valid" if ok else "invalid found", ok)
    chk("Created range", f"{C.START} → {C.END}", f"{created.min():%d %b %y} – {created.max():%d %b %y}", created.min().date() >= C.START and created.max().date() <= C.END)
    br = gt[contact & case.Status.eq("Closed")].sla_48h_breached.astype(float).mean()
    # customer contacts only (workshop records have no SLA); real extract: 30% of closed contacts breach 48h
    chk("48h breach (closed real)", "25-38% [Assumption; real contacts 30%]", f"{br:.1%}", .25 <= br <= .38)
    gv = gt[contact & case.Status.eq("Closed")].groupby("market_group").sla_48h_breached.mean()
    chk("Geneva-served breach > local", "higher", f"{gv.get('Geneva-served', 0):.0%} vs {gv.get('Local team', 0):.0%}", gv.get("Geneva-served", 0) > gv.get("Local team", 0))
    pre = gt.true_intent.isin(C.PRE_SALES) & gt.true_product_ref.notna()
    known = gt[pre].true_product_ref.isin(set(ref["products"].ref))
    chk("Pre-sales refs exist in catalogue", "100%", f"{known.mean():.1%}", known.all())
    real_names = ["Sandrine", "Kvicinsky", "Stanislas", "Rautureau", "Blanchet", "Quandalle", "Lainé", "Aubertin", "Argaud", "Charvet", "Bonell"]
    leak = case.Description.fillna("").str.contains("|".join(real_names)).sum()
    chk("No real stakeholder names", "0", f"{leak}", leak == 0)
    ws = gt.is_workshop_service.astype(bool)
    share = ws.sum() / max(1, (case.Type == "AS").sum())
    chk("Workshop service share of AS", "55-75% (real 92%)", f"{share:.1%}", .55 <= share <= .75)
    sr = case.Subject.fillna("").str.startswith("SR-")
    chk("Workshop records have an SR- subject", "all, and only them", f"{int((sr != ws).sum())} mismatches", bool((sr == ws).all()))
    wd = gt[ws & case.Status.eq("Closed")].resolution_hours.median() / 24
    chk("Workshop median close", "20-40 days (real ~30)", f"{wd:.1f} days", 20 <= wd <= 40)
    return out
