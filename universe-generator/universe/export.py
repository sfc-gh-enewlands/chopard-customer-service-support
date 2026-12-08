"""Salesforce-shaped export: the exact CASE DDL (all text), with the profile's null rates and messy
values applied by exact-count weighted blanking. Ground truth keeps the clean values."""
from datetime import datetime

import numpy as np
import pandas as pd

from . import config as C
from .salesforce import sf_date

SNAP = datetime.fromisoformat(C.SNAPSHOT)
CASE_COLUMNS = ["Subject", "Description", "Boutique_for_Appointment__c", "CaseNumber", "OwnerId", "Boutique_Name__c", "PreferredLanguage__c",
                "Subsidiary__c", "ContactId", "AccountId", "Account_Address__c", "Case_Country__c", "Type", "Origin", "Status", "First_Update_On__c",
                "CreatedDate", "ClosedDate", "Age__c", "Pending_Customer_days__c", "Item_Serial_Number__c", "ContactEmail", "Product_Reference__c"]
# [Profile] share empty per column
PROFILE_EMPTY = {"Subject": .169, "Description": .035, "AccountId": .199, "ContactId": .200, "Boutique_Name__c": .428, "PreferredLanguage__c": .473,
                 "Case_Country__c": .622, "Product_Reference__c": .871, "Boutique_for_Appointment__c": .885, "Pending_Customer_days__c": .980,
                 "Item_Serial_Number__c": .984, "Account_Address__c": 1.0, "ContactEmail": 1.0}
CLOSED_KINDS = ("close", "close_irrelevant", "close_in_person", "close_noreply")


def link_belongings(df: pd.DataFrame, belong: pd.DataFrame, rng: np.random.Generator, ref_products: pd.DataFrame | None = None) -> None:
    """After-sales cases refer to a piece the customer actually owns (ref + serial)."""
    watch_refs = set(ref_products.ref[ref_products.category == "watch"]) if ref_products is not None else None
    by_c = {c: g for c, g in belong.groupby("contact_id")}
    by_c_w = {c: g for c, g in belong[belong.ref.isin(watch_refs)].groupby("contact_id")} if watch_refs else by_c
    serial = np.empty(len(df), dtype=object)
    for i in np.where(df.intent.isin(list(C.AFTER_SALES)).to_numpy())[0]:
        watch_only = df.intent.iat[i] in ("repair", "care", "complaint")
        g = (by_c_w if watch_only else by_c).get(df.contact_id.iat[i])
        if g is None and watch_only and watch_refs and df.product_ref.iat[i] not in watch_refs:
            df.at[i, "product_ref"] = str(rng.choice(sorted(watch_refs)))
        if g is not None:
            b = g.iloc[int(rng.integers(len(g)))]
            df.at[i, "product_ref"], serial[i] = b.ref, b.serial
        else:
            serial[i] = str(int(rng.integers(1_000_000, 99_999_999)))
    df["serial_number"] = serial


def _exact_blank(rng, mask_space: np.ndarray, rate: float, w: np.ndarray, n_total: int) -> np.ndarray:
    k = int(round(rate * n_total))
    w = np.where(mask_space, w, 0.0)
    out = np.zeros(n_total, dtype=bool)
    k = min(k, int((w > 0).sum()))
    if k > 0:
        out[rng.choice(n_total, size=k, replace=False, p=w / w.sum())] = True
    return out


def _messy_ref(ref: str, rng) -> str:
    k = rng.random()
    if k < .70:
        return ref
    if k < .80:
        return "##"
    if k < .88:
        return "\u200b\u200bFW17 " + ref if rng.random() < .5 else "\ufeffFW17"
    if k < .95:
        return ref.translate(str.maketrans("0123456789-", "０１２３４５６７８９－"))
    return rng.choice(["Happy Sport ?", "voir photo", "AE 41 bleu", "n/a"])


def export(df: pd.DataFrame, rng: np.random.Generator, ref: dict, gaps: str = "profile") -> tuple[pd.DataFrame, pd.DataFrame]:
    n = len(df)
    cont = ref["contacts"].set_index("ContactId")
    ctry = ref["countries"].set_index("iso")
    own = ref["owners"].set_index("Id")
    region_other = {"Japan & Korea": ["LINE", "KakaoTalk", "Instagram"], "Greater China": ["LINE", "Instagram", "Live Chat"]}

    # CaseNumber: increasing with CreatedDate, small autonumber gaps
    steps = np.where(rng.random(n) < .01, rng.integers(2, 5, n), 1)
    case_no = [f"{x:08d}" for x in C.CASE_NUMBER_START + np.cumsum(steps)]

    origin = []
    for row in df.itertuples():
        if row.channel == "Web Form":
            lg = (row.language or "en").split("_")[0]
            loc = f"{lg}-{(row.country or 'int').lower()}"
            if loc not in C.SITE_LOCALES:
                loc = {"ar": "ar-ae", "ru": "ru-ru", "zh": "zh-cn", "fr": "fr-fr", "de": "de-de", "es": "es-es", "it": "it-it", "ja": "ja-jp"}.get(lg, "en-int")
            origin.append(loc)
        elif row.channel == "Other Messaging":
            origin.append(str(rng.choice(region_other.get(row.region, ["Instagram", "Facebook", "Live Chat"]))))
        else:
            v = C.RAW_ORIGIN_VARIANTS[row.channel]
            origin.append(str(rng.choice(list(v), p=list(v.values()))))

    def pending_days(ev, status):
        wait = 0.0
        for (t1, k1), (t2, _) in zip(ev, ev[1:]):
            if k1 == "agent_clarify":
                wait += (t2 - t1).total_seconds() / 86400
        if status == "Pending Customer":
            wait += (SNAP - ev[-1][0]).total_seconds() / 86400
        return wait

    first_upd, closed, pend = [], [], []
    for row in df.itertuples():
        ev = row.events
        fu = next((t for t, k in ev[1:] if k != "comment"), None)
        cl = [t for t, k in ev if k in CLOSED_KINDS]
        is_closed = row.Status in ("Closed", "Closed-Irrelevant")
        first_upd.append(fu)
        closed.append(cl[-1] if is_closed and cl else None)
        # workshop records keep the pending days of the rendered timeline, so the gap draws and the profile rate are unchanged
        pend.append(pending_days(row.events_rendered if row.is_workshop_service else ev, row.Status))
    end = [c or SNAP for c in closed]
    age = [f"{float(int((e - c).total_seconds() // 86400)):.1f}" for e, c in zip(end, df.created)]

    lang_field = df.language.map(C.LANG_FIELD).to_numpy().astype(object)
    mism = rng.random(n) < .05
    lang_field[mism] = rng.choice(list(C.LANG_FIELD.values()), size=mism.sum())

    case = pd.DataFrame({
        "Subject": df.subject_text, "Description": df.description_text,
        "Boutique_for_Appointment__c": df.appointment_boutique_id, "CaseNumber": case_no, "OwnerId": df.owner_id,
        "Boutique_Name__c": df.boutique_id, "PreferredLanguage__c": lang_field,
        "Subsidiary__c": df.subsidiary.where(df.subsidiary.notna(), df.owner_id.map(own.subsidiary)),
        "ContactId": df.contact_id, "AccountId": df.contact_id.map(cont.AccountId),
        "Account_Address__c": [f"{int(rng.integers(1, 200))} Example Street, {ctry.loc[c, 'name']}" if c else None for c in df.country],
        "Case_Country__c": df.country, "Type": df.Type, "Origin": origin, "Status": df.Status,
        "First_Update_On__c": [sf_date(t) for t in first_upd], "CreatedDate": [sf_date(t) for t in df.created],
        "ClosedDate": [sf_date(t) for t in closed], "Age__c": age,
        "Pending_Customer_days__c": [f"{float(int(p)):.1f}" if p >= 1 else None for p in pend],
        "Item_Serial_Number__c": df.serial_number, "ContactEmail": df.contact_id.map(cont.Email), "Product_Reference__c": df.product_ref,
    })

    if gaps == "profile":
        spam = df.is_spam.to_numpy()
        ch = df.channel.to_numpy()
        boutique = ch == "Boutique Visit"
        msg = np.isin(ch, ["WeChat", "WhatsApp", "Other Messaging"])
        web = ch == "Web Form"
        after_june = (df.created >= datetime(2026, 6, 1)).to_numpy()
        workshop = df.is_workshop_service.to_numpy()
        allrows = np.ones(n, dtype=bool)
        W = {
            "Subject": np.select([boutique, msg, spam], [4, 3, 1], .3),
            "Description": np.select([boutique, msg], [3, 1], .3),
            "ContactId": np.select([spam, web, boutique], [4, 1.5, .3], 1),
            "Boutique_Name__c": np.where(boutique, 0, 1.0),
            "PreferredLanguage__c": np.select([spam, boutique], [4, 1.2], 1),
            "Case_Country__c": np.select([spam, web, boutique], [5, .3, 1], 1.5),
            "Item_Serial_Number__c": np.where(df.intent.isin(list(C.AFTER_SALES)), .02, 1),
            "Boutique_for_Appointment__c": np.ones(n),
            "Pending_Customer_days__c": np.ones(n),
        }
        for col, w in W.items():
            if col in ("Boutique_for_Appointment__c", "Item_Serial_Number__c", "Pending_Customer_days__c"):
                have = case[col].notna().to_numpy()
                keep = _exact_blank(rng, have, 1 - PROFILE_EMPTY[col], np.where(df.intent.isin(list(C.AFTER_SALES)), 50, 1.0) if col == "Item_Serial_Number__c" else np.ones(n), n)
                case.loc[~keep, col] = None
                continue
            have = case[col].notna().to_numpy()
            need = int(round(PROFILE_EMPTY[col] * n)) - int((~have).sum())
            if need > 0:
                blank = _exact_blank(rng, have, need / n, w.astype(float), n)
                case.loc[blank, col] = None
        acc_blank = case.ContactId.isna().to_numpy() & (rng.random(n) > (.001 / .2))
        case.loc[acc_blank, "AccountId"] = None
        case.loc[case.ContactId.isna() & ~acc_blank, "AccountId"] = df.contact_id.map(cont.AccountId)
        # Product_Reference__c: filled 12.9%, mostly web form after the June redesign
        have = df.product_ref.notna().to_numpy()
        w = np.select([web & after_june, web, boutique], [8, 2, 1.5], .4) * np.where(df.ref_in_message, 2, 1)
        keep = _exact_blank(rng, have, 1 - PROFILE_EMPTY["Product_Reference__c"], w.astype(float), n)
        case["Product_Reference__c"] = [(_messy_ref(r, rng) if k else None) for r, k in zip(df.product_ref, keep)]
        sn = case.Item_Serial_Number__c.to_numpy()
        case["Item_Serial_Number__c"] = [(s if rng.random() < .8 else rng.choice(["##", f"N° {s}", s.translate(str.maketrans('0123456789', '０１２３４５６７８９')) if s else s])) if s else None for s in sn]
        neg = case.Pending_Customer_days__c.notna().to_numpy() & (rng.random(n) < .15)
        case.loc[neg, "Pending_Customer_days__c"] = "-1.0"
        case["Account_Address__c"] = None
        case["ContactEmail"] = None
        fu_missing = case.First_Update_On__c.notna().to_numpy() & (rng.random(n) < .03)
        case.loc[fu_missing, "First_Update_On__c"] = None
        _move_workshop_gaps(case, df, workshop, W["Subject"])

    # workshop repair records: SR- number and staff intake note in place of the rendered contact text
    ws = df.is_workshop_service.to_numpy()
    case.loc[ws, "Subject"] = df.ws_subject[ws]
    case.loc[ws & case.Description.notna().to_numpy(), "Description"] = df.ws_note[ws & case.Description.notna().to_numpy()]
    case = case[CASE_COLUMNS].astype(object).where(case[CASE_COLUMNS].notna(), None)

    # ground truth (hidden from pipelines)
    fr_h = [(f - c).total_seconds() / 3600 if f else None for f, c in zip(first_upd, df.created)]
    res_h = [(e - c).total_seconds() / 3600 if e and s in ("Closed", "Closed-Irrelevant") else None for e, c, s in zip(closed, df.created, df.Status)]
    noise_cols = ["n_type_random", "webform_misfiled", "ambiguous_product", "ref_typo", "missing_identifier", "mixed_language", "is_duplicate", "sync_duplicate",
                  "reopened", "spam_missed", "real_misclosed", "batch_closure", "boutique_logging_lag", "outdated_price", "long_description", "stale_open", "owner_reassigned"]
    gt = pd.DataFrame({"CaseNumber": case_no, "case_id": df.case_id, "is_spam": df.is_spam, "is_workshop_service": df.is_workshop_service, "true_intent_group": df.intent_group, "true_intent": df.intent,
                       "true_secondary_intent": df.secondary_intent, "true_product_ref": df.product_ref, "true_serial": df.serial_number, "true_language": df.language,
                       "true_country": df.country, "region": df.region, "market_group": df.market_group, "channel": df.channel, "owner_team_kind": df.owner_id.map(own.team_kind),
                       "ideal_template_id": df.ideal_template_id, "template_id_used": df.template_id_used, "price_list_version_quoted": df.price_list_version_quoted,
                       "in_stock_at_reply": df.in_stock_at_reply, "first_response_hours": fr_h, "resolution_hours": res_h,
                       "sla_48h_breached": [h > C.SLA_HOURS if h is not None else None for h in res_h],
                       "lang_field_mismatch": mism, "duplicate_of_case": [case_no[j] if j >= 0 and j < n else None for j in df.dup_of]})
    for c in noise_cols:
        gt["noise_" + c.replace("n_", "", 1) if c.startswith("n_") else "noise_" + c] = df[c].astype(bool).to_numpy()
    gt["noise_type_miscoding"] = (~df.is_spam & _type_mismatch(df)).to_numpy()
    gt["noise_multi_intent"] = df.secondary_intent.notna().to_numpy()
    gt["breach_reason"] = [_reason(r, h) for r, h in zip(df.itertuples(), res_h)]
    # workshop repair records: the truth is a repair taken in at the boutique, whatever the rendered contact was
    gt.loc[ws, ["true_intent_group", "true_intent"]] = ["other", "repair"]
    gt.loc[ws, ["true_secondary_intent", "true_serial"]] = None
    gt.loc[ws, ["noise_type_miscoding", "noise_multi_intent", "noise_reopened", "noise_batch_closure"]] = False
    gt.loc[ws, "breach_reason"] = None
    return case, gt



def _move_workshop_gaps(case: pd.DataFrame, df: pd.DataFrame, workshop: np.ndarray, subject_w: np.ndarray) -> None:
    """Workshop repair records always carry their SR- number and never a product reference or serial [Profile].

    The gap draws above run on the original fields (same random stream, same picks for every other case); this
    moves the blanks that landed on workshop records to other cases, on the workshop step's own stream, so the
    profile rates hold. PI cases are never picked, so their AI_CLASSIFY input text stays the same.
    """
    rng = np.random.default_rng(C.WORKSHOP_SEED + 1)
    eligible = ~workshop & (df.Type != "PI").to_numpy()
    n = len(case)
    # Subject: workshop subjects are restored afterwards; blank as many subjects elsewhere, same weights as the profile draw
    lost = int((workshop & case.Subject.isna().to_numpy()).sum())
    space = eligible & case.Subject.notna().to_numpy()
    k = min(lost, int(space.sum()))
    if k:
        w = np.where(space, subject_w, 0.0)
        case.loc[rng.choice(n, size=k, replace=False, p=w / w.sum()), "Subject"] = None
    # Product reference and serial: not on the workshop record; their kept slots go to other cases that have one
    for col, truth in (("Product_Reference__c", df.product_ref), ("Item_Serial_Number__c", df.serial_number)):
        kept = workshop & case[col].notna().to_numpy()
        case.loc[kept, col] = None
        space = eligible & case[col].isna().to_numpy() & truth.notna().to_numpy()
        k = min(int(kept.sum()), int(space.sum()))
        if k:
            pick = rng.choice(np.where(space)[0], size=k, replace=False)
            case.loc[pick, col] = truth.iloc[pick].to_numpy()

def _type_mismatch(df: pd.DataFrame) -> np.ndarray:
    """Real codes with a known meaning: AS = after-sales, PI = product info [Profile]."""
    pre = df.intent.isin(C.PRE_SALES)
    return ((df.Type == "AS") & pre) | ((df.Type == "PI") & ~pre)


def _reason(r, h):
    if h is None or h <= C.SLA_HOURS:
        return None
    kinds = [k for _, k in r.events]
    if r.batch_closure:
        return "batch closure"
    if r.intent in C.AFTER_SALES:
        return "after-sales dependency"
    if "agent_clarify" in kinds:
        return "waiting for customer (missing identifier)"
    if "agent_checking" in kinds:
        return "internal check (stock/workshop/logistics)"
    if r.webform_misfiled:
        return "misfiled web form"
    if r.created.weekday() >= 4:
        return "weekend / out of hours"
    if r.market_group == "Geneva-served":
        return "Geneva catch-all workload"
    return "queue delay"
