"""Case Support API: the product-information queue, one case with everything the agent used, and reviewer
actions. Reads the gold support model built by sql/03_support.sql and writes decisions to {{gld}}CASE_ACTION.

Values from the app are always bound parameters; object names come only from targets.toml.
"""
import datetime as dt
import decimal
import re

import threading

import targets

TOPICS = ["price", "availability", "specifications", "photos", "customization", "other"]
POOLS = ["answered", "could_not_answer"]
AWAITING = "Awaiting customer"


class SupportUnavailable(targets.TargetError):
    pass


def _clean(v):
    if isinstance(v, decimal.Decimal):
        return float(v) if v % 1 else int(v)
    if isinstance(v, (dt.datetime, dt.date)):
        return v.isoformat()
    return v


def _rows(cur, sql: str, params=()) -> list[dict]:
    cur.execute(sql, params)
    cols = [c[0].lower() for c in cur.description]
    return [{k: _clean(v) for k, v in zip(cols, r)} for r in cur.fetchall()]


_connections: dict[str, object] = {}
_lock = threading.Lock()


def _cursor(t: targets.Target, fact_only_ok: bool = False):
    """A cursor on a connection cached per target (logging in per request makes the console sluggish).

    Case Support needs its support model (the demo star schema, or the customer_pi objects built by
    sql/run_customer_support.py); read-only pages that work from the case fact alone pass fact_only_ok.
    """
    if t.support_model is None and not (fact_only_ok and t.gold_model == "fact_only"):
        raise SupportUnavailable(f"{t.label} has no Case Support model yet (gold_model = {t.gold_model}).")
    with _lock:
        con = _connections.get(t.name)
        if con is None or con.is_closed():
            con = _connections[t.name] = t.connect()
    return con.cursor()


# Left-panel filters: query-string key -> queue view column. Values are always bound parameters.
FILTERS = {"topic": "topic", "lang": "lang", "channel": "channel", "country": "country_iso"}


def queue(t: targets.Target, filters: dict, search: str | None, limit: int = 150) -> dict:
    """Newest cases first, at most `limit` per pool, after the left-panel filters.

    `counts` are the full totals per pool for the filtered queue. `facets` list each filter's values with
    counts, computed with every other filter applied (so a facet shows what selecting it would leave).
    """
    cur = _cursor(t)
    view = t.render("{{gld}}V_PRODUCT_INFO_QUEUE")
    active = {k: v for k, v in filters.items() if k in FILTERS and v}
    if active.get("topic") and active["topic"] not in TOPICS:
        raise targets.TargetError(f"unknown subcategory '{active['topic']}'")

    def where(skip: str | None = None, with_search: bool = True) -> tuple[str, list]:
        parts, params = [], []
        for k, v in active.items():
            if k != skip:
                # cases are multi-tagged: a subcategory matches any case carrying that tag
                parts.append("array_contains(%s::variant, labels)" if k == "topic" else f"{FILTERS[k]} = %s"); params.append(v)
        if with_search and search:
            parts.append("(title ilike %s or title_en ilike %s or title_fr ilike %s or case_number ilike %s or product_ref ilike %s)")
            params += [f"%{search}%"] * 5
        return (f"where {' and '.join(parts)}" if parts else ""), params

    clause, params = where()
    cases = _rows(cur, f"""
        select case_number, title, title_en, title_fr, topic, labels, pool, reason, created_ts, channel, country_iso, country_name_en, country_name_fr,
               lang, product_ref, price_list, last_action
        from {view} {clause}
        qualify row_number() over (partition by pool order by created_ts desc) <= {int(limit)}
        order by pool, created_ts desc""", params)
    counts = _rows(cur, f"select pool, topic, count(*) as n from {view} {clause} group by 1, 2", params)
    facets = {}
    for key, col in FILTERS.items():
        fclause, fparams = where(skip=key)
        extra = ", max(country_name_en) as name_en, max(country_name_fr) as name_fr" if key == "country" else ""
        if key == "topic":  # a case counts once under each of its tags
            facets[key] = _rows(cur, f"""select l.value::string as value, count(*) as n
                from (select * from {view} {fclause}) q, lateral flatten(q.labels) l group by 1 order by n desc""", fparams)
            continue
        facets[key] = _rows(cur, f"select {col} as value, count(*) as n{extra} from {view} {fclause} group by 1 order by n desc", fparams)
    return {"target": t.name, "cases": cases, "counts": counts, "facets": facets, "filters": active, "limit": limit,
            # stored English / French translations exist only in the demo model
            "translations": t.support_model == "demo"}


def case(t: targets.Target, case_number: str) -> dict:
    if t.support_model == "customer_pi":
        return _case_customer(t, case_number)
    cur = _cursor(t)
    r = t.render
    draft = _rows(cur, r("select * from {{gld}}AGENT_DRAFT where case_number = %s"), (case_number,))
    if not draft:
        raise targets.TargetError(f"case {case_number} is not in the product-information queue")
    d = draft[0]
    header = _rows(cur, r("""
        select b."CaseNumber" as case_number, b."Subject" as subject, b."Status" as status, b."Origin" as origin,
               b."ContactEmail" as contact_email, b."PreferredLanguage__c" as preferred_language, b."Case_Country__c" as case_country,
               s.channel, s.country_iso, s.country_name_en, s.country_name_fr, s.country_method, s.product_ref, s.product_method, s.created_ts,
               s.subject_en, s.subject_fr,
               k."Name" as contact_name, k."language" as contact_language, k."country" as contact_country,
               u."Name" as owner_name, u."team" as owner_team
        from {{src.case}} b
        join {{slv}}CASE s on s.case_number = b."CaseNumber"
        left join {{src.contact}} k on k."ContactId" = b."ContactId"
        left join {{src.user}} u on u."Id" = b."OwnerId"
        where b."CaseNumber" = %s
        qualify row_number() over (order by b."CreatedDate") = 1"""), (case_number,))[0]
    # Customer messages carry the stored English / French translations (SLV.TEXT_TRANSLATION).
    thread = _rows(cur, r("""
        with m as (
            select 'email' as kind, iff("Incoming", 'customer', 'agent') as author, "FromAddress" as sender, "Subject" as subject,
                   "TextBody" as body, try_to_timestamp("MessageDate", 'MM/DD/YYYY HH24:MI:SS.FF6') as at
            from {{src.email_message}} where "CaseNumber" = %s
            union all
            select lower("Channel"), iff("ActorType" = 'EndUser', 'customer', 'agent'), "Channel", null,
                   "Message", try_to_timestamp("EntryTime", 'MM/DD/YYYY HH24:MI:SS.FF6')
            from {{src.messaging_entry}} where "CaseNumber" = %s
        )
        select m.*, iff(m.author = 'customer', t.text_en, null) as body_en, iff(m.author = 'customer', t.text_fr, null) as body_fr,
               coalesce(t.text_truncated, false) as body_truncated
        from m left join {{slv}}TEXT_TRANSLATION t on t.text_hash = sha2(m.body, 256)
        order by m.at"""), (case_number, case_number))
    if not thread:  # boutique visits and web forms: the case description is the request
        desc = _rows(cur, r("""
            select s.description as body, s.description_en as body_en, s.description_fr as body_fr, coalesce(t.text_truncated, false) as body_truncated
            from {{slv}}CASE s left join {{slv}}TEXT_TRANSLATION t on t.text_hash = sha2(s.description, 256)
            where s.case_number = %s"""), (case_number,))
        if desc and desc[0]["body"]:
            thread = [{"kind": "description", "author": "customer", "sender": header["origin"], "subject": header["subject"], "at": header["created_ts"], **desc[0]}]

    ref = d.get("product_ref")
    product = _rows(cur, r("""
        select pm."ref" as product_ref, pm."family" as name, pm."collection" as collection, pm."category" as category,
               pm."material" as material, pm."colour" as colour, pm."case_size_mm" as case_size_mm, pm."movement" as movement,
               s.product_model_id, s.lifecycle_code, s.lifecycle_name, s.inventory_status_code, s.is_high_jewellery,
               s.first_production_date, s.image_url, s.had_duplicate_id
        from {{src.product_master}} pm
        left join {{slv}}PRODUCT_SKU s on s.product_sku_id = upper(pm."ref")
        where upper(pm."ref") = %s"""), (ref,)) if ref else []
    prices = _rows(cur, r("""
        select price_id, price_list, currency, price_type, price, is_placeholder, valid_from, in_history_extract
        from {{slv}}PRICE_CURRENT where product_sku_id = %s and price_type = 'Retail'
        order by price_list"""), (ref,)) if ref else []
    history = _rows(cur, r("""
        select PRICE_ID as price_id, PRICE as price, iff(START_DATE = '1900-01-01', null, START_DATE) as start_date,
               END_DATE as end_date, IS_CURRENT as is_current
        from {{src.price_history}}
        where upper(PRODUCT_SKU_ID) = %s and CURRENCY_ISO_3 = %s and PRICE_TYPE = 'Retail'
        order by coalesce(END_DATE, '9999-12-31') desc"""), (ref, d.get("price_list"))) if ref and d.get("price_list") else []
    market = _rows(cur, r("select price_list, priority, rule from {{gld}}MAP_MARKET_PRICE where country_iso = %s order by priority"),
                   (d.get("country_iso"),)) if d.get("country_iso") else []
    variants = _rows(cur, r("""
        select upper(v."ref") as product_ref, v."colour" as colour, v."material" as material, p.price, p.is_placeholder
        from {{src.product_master}} pm
        join {{src.product_master}} v on v."family" = pm."family"
        left join {{slv}}PRICE_CURRENT p on p.product_sku_id = upper(v."ref") and p.price_list = %s and p.price_type = 'Retail'
        where upper(pm."ref") = %s
        order by 1"""), (d.get("price_list"), ref)) if ref and d.get("product_method") == "Model name" else []
    actions = _rows(cur, r("""
        select action, reply_body, was_edited, reject_reason, new_status, acted_by, acted_at
        from {{gld}}CASE_ACTION where case_number = %s order by acted_at"""), (case_number,))
    status = next((a["new_status"] for a in reversed(actions) if a["new_status"]), header["status"])
    return {
        "target": t.name, "header": {**header, "status": status}, "thread": thread,
        "draft": {k: d.get(k) for k in ["topic", "pool", "reason_code", "reason", "draft_body", "lang", "named_currency", "generated_at"]},
        "grounding": {
            "request_excerpt": d.get("request_excerpt"),
            "product_method": d.get("product_method"), "country_method": d.get("country_method"),
            "product": product[0] if product else None, "sku_found": d.get("sku_found"),
            "price": {k: d.get(k) for k in ["price_id", "price_list", "price_list_rule", "currency", "price", "is_placeholder", "valid_from"]},
            "prices": prices, "history": history, "market_lists": market, "variants": variants,
            "template": {k: d.get(k) for k in ["template_id", "template_name", "template_body", "template_fallback_en"]},
            # what the case itself says about product and market (SLV.CASE price signals)
            "signals": {k: d.get(k) for k in ["pi_source", "pi_labels", "site_locale", "locale_language", "locale_country_iso", "locale_is_international",
                                              "product_ref_field", "product_ref_field_valid", "subject_ref", "form_reference", "form_country",
                                              "named_currency", "market_iso"]},
        },
        "actions": actions,
    }


def _case_customer(t: targets.Target, case_number: str) -> dict:
    """One case in the customer account: everything comes from GLD_AGENT_DRAFT (built from EXPLORE_PI_SUBCATEGORIES,
    PRODUCT_SKU and PRICE). No contacts, messages or translations exist there: the case description is the request."""
    cur = _cursor(t)
    r = t.render
    draft = _rows(cur, r("select * from {{gld}}AGENT_DRAFT where case_number = %s"), (case_number,))
    if not draft:
        raise targets.TargetError(f"case {case_number} is not in the product-information queue")
    d = draft[0]
    header = {k: d.get(k) for k in ["case_number", "subject", "status", "origin", "contact_email", "preferred_language", "channel",
                                    "country_iso", "country_name_en", "country_name_fr", "country_method", "product_ref", "product_method", "created_ts"]}
    header.update(case_country=d.get("country_iso"), subject_en=None, subject_fr=None, contact_name=None, contact_language=None,
                  contact_country=None, owner_name=None, owner_team=None)
    thread = [{"kind": "description", "author": "customer", "sender": d.get("origin"), "subject": d.get("subject"), "at": d.get("created_ts"),
               "body": d.get("description"), "body_en": None, "body_fr": None, "body_truncated": False}] if d.get("description") else []

    sku, currency = d.get("product_sku_id"), d.get("currency")
    product = {
        "product_ref": sku, "name": f"Ref. {sku}" if d.get("has_exact") else f"Model {d.get('product_ref')}",
        "collection": None, "category": "High jewellery" if d.get("is_high_jewellery") else None, "material": None, "colour": None,
        "case_size_mm": None, "movement": None,
        **{k: d.get(k) for k in ["product_model_id", "lifecycle_code", "lifecycle_name", "inventory_status_code", "is_high_jewellery",
                                 "first_production_date", "image_url", "had_duplicate_id"]},
    } if sku else None
    prices = _rows(cur, r("""
        select PRICE_ID as price_id, CURRENCY_ISO_3 as price_list, CURRENCY_ISO_3 as currency, 'Retail' as price_type, PRICE as price,
               PRICE <= 1 as is_placeholder, null as valid_from, null as in_history_extract
        from {{src.price}} where PRODUCT_SKU_ID = %s and PRICE_TYPE = 'Retail Price' order by CURRENCY_ISO_3"""), (sku,)) if sku else []
    history = _rows(cur, r("""
        select PRICE_ID as price_id, PRICE as price, iff(START_DATE = '1900-01-01', null, START_DATE) as start_date,
               END_DATE as end_date, IS_CURRENT as is_current
        from {{src.price_history}}
        where PRODUCT_SKU_ID = %s and CURRENCY_ISO_3 = %s and PRICE_TYPE = 'Retail Price'
        order by coalesce(END_DATE, '9999-12-31') desc limit 40"""), (sku, currency)) if sku and currency else []
    # the currencies the agent tries, in order (see sql/customer/03_support.sql)
    market = []
    if d.get("named_currency"):
        market.append({"price_list": d["named_currency"], "priority": 0, "rule": "Currency named by the customer"})
    for prio, iso, label in [(10, d.get("locale_country_iso"), f"Web locale {d.get('site_locale')}"), (20, d.get("country_iso"), "Case country")]:
        if iso:
            m = _rows(cur, r("select price_currency, is_fallback, currency_iso3 from {{gld}}MAP_COUNTRY_CURRENCY where country_iso2 = %s"), (iso,))
            if m:
                market.append({"price_list": m[0]["price_currency"], "priority": prio,
                               "rule": f"{label} {iso}" + (f": no {m[0]['currency_iso3']} price list, CHF" if m[0]["is_fallback"] else "")})
    market.append({"price_list": "CHF", "priority": 90, "rule": "CHF fallback"})
    variants = _rows(cur, r("""
        select s.product_sku_id as product_ref, s.lifecycle_name as colour, null as material, p.PRICE as price, p.PRICE <= 1 as is_placeholder
        from {{slv}}PRODUCT_SKU s
        left join {{src.price}} p on p.PRODUCT_SKU_ID = s.product_sku_id and p.CURRENCY_ISO_3 = %s and p.PRICE_TYPE = 'Retail Price'
        where s.product_model_id = %s or s.product_model_id = '@' || %s
        order by 1 limit 60"""), (currency, d.get("product_ref"), d.get("product_ref"))) if d.get("product_ref") and (not d.get("has_exact") or d.get("is_model_head")) else []
    actions = _rows(cur, r("""
        select action, reply_body, was_edited, reject_reason, new_status, acted_by, acted_at
        from {{gld}}CASE_ACTION where case_number = %s order by acted_at"""), (case_number,))
    status = next((a["new_status"] for a in reversed(actions) if a["new_status"]), header["status"])
    return {
        "target": t.name, "support_model": t.support_model, "header": {**header, "status": status}, "thread": thread,
        "draft": {k: d.get(k) for k in ["topic", "pool", "reason_code", "reason", "draft_body", "lang", "named_currency", "generated_at"]},
        "grounding": {
            "request_excerpt": d.get("request_excerpt"),
            "product_method": d.get("product_method"), "country_method": d.get("country_method"),
            "product": product, "sku_found": d.get("sku_found"),
            "price": {**{k: d.get(k) for k in ["price_id", "price_list", "price_list_rule", "currency", "price", "is_placeholder"]},
                      "valid_from": None, "is_fallback": d.get("price_is_fallback")},
            "prices": prices, "history": history, "market_lists": market, "variants": variants,
            # a website model reference names one SKU of a model whose variants (often sizes) can be priced differently
            "model": {"is_model_head": d.get("is_model_head"), "n_variants": d.get("n_variants"), "n_prices": d.get("n_prices"),
                      "min_price": d.get("variant_min_price"), "max_price": d.get("variant_max_price"), "selected_sku": sku},
            "template": {**{k: d.get(k) for k in ["template_id", "template_name", "template_body", "template_fallback_en"]},
                         "is_placeholder": d.get("template_is_placeholder")},
            "signals": {**{k: d.get(k) for k in ["pi_source", "pi_labels", "site_locale", "locale_language", "locale_country_iso",
                                                 "locale_is_international", "product_ref_field", "subject_ref", "named_currency", "market_iso"]},
                        "product_ref_field_valid": bool(d.get("sku_found")) and (d.get("product_method") or "").startswith("Product_Reference__c"),
                        "form_reference": None, "form_country": None},
        },
        "actions": actions,
    }


# Structured reasons a reviewer can give for discarding a draft; the free-text reason is kept too.
REJECT_CODES = ["wrong_product", "wrong_price", "wrong_variant", "not_price_question", "tone_template", "other"]


def act(t: targets.Target, case_number: str, action: str, body: str | None = None, reason: str | None = None,
        reject_code: str | None = None, review_seconds: int | None = None) -> dict:
    if action not in ("approved", "rejected", "replied"):
        raise targets.TargetError(f"unknown action '{action}'")
    if action in ("approved", "replied") and not (body or "").strip():
        raise targets.TargetError("a reply cannot be empty")
    if reject_code is not None and reject_code not in REJECT_CODES:
        raise targets.TargetError(f"unknown reject reason '{reject_code}'")
    if review_seconds is not None:
        review_seconds = max(0, int(review_seconds))
    cur = _cursor(t)
    if not _rows(cur, t.render("select 1 as x from {{gld}}AGENT_DRAFT where case_number = %s"), (case_number,)):
        raise targets.TargetError(f"case {case_number} is not in the product-information queue")
    new_status = AWAITING if action in ("approved", "replied") else None
    # The review is measured in Snowflake against the draft as the agent wrote it: approve/reject of an
    # agent draft carries the agent, its version, the draft and how far the sent reply moved from it.
    cur.execute(t.render("""
        insert into {{gld}}CASE_ACTION (case_number, action, reply_body, was_edited, reject_reason, reject_code, new_status,
            agent_id, agent_version, draft_body, draft_lang, draft_length, edit_distance, price_kept, review_seconds)
        select r.case_number, r.action, r.reply,
            iff(r.action = 'approved' and agent, editdistance(d.draft_body, r.reply) > 0, null),
            r.reason, r.code, r.status,
            iff(agent, d.agent_id, null), iff(agent, d.agent_version, null), iff(agent, d.draft_body, null),
            iff(agent, d.lang, null), iff(agent, length(d.draft_body), null),
            iff(r.action = 'approved' and agent, editdistance(d.draft_body, r.reply), null),
            iff(r.action = 'approved' and agent, contains(r.reply, d.price_text), null),
            r.secs
        from (select %(n)s as case_number, %(action)s as action, %(reply)s as reply, %(reason)s as reason,
                     %(code)s as code, %(status)s as status, %(secs)s::number as secs) r
        join (select *, pool = 'answered' and agent_id is not null as has_agent from {{gld}}AGENT_DRAFT) d
          on d.case_number = r.case_number,
        lateral (select d.has_agent and r.action in ('approved', 'rejected') as agent)"""),
        {"n": case_number, "action": action, "reply": body.replace("\r", "") if body else None,
         "reason": (reason or "").strip() or None, "code": reject_code if action == "rejected" else None,
         "status": new_status, "secs": review_seconds})
    return {"ok": True, "case_number": case_number, "action": action, "new_status": new_status}


def _rate(n, d):
    return round(n / d, 4) if d else None


def academy(t: targets.Target) -> dict:
    """Agent Academy: how reviewers treat each agent's drafts, and how close each agent is to auto-send."""
    cur = _cursor(t)
    agents = _rows(cur, t.render("select * from {{gld}}DIM_AGENT order by stage <> 'planned' desc, agent_id"))
    built = [a["agent_id"] for a in agents if a["stage"] != "planned"]
    outcome_cols = """count(*) as drafts,
        count_if(outcome <> 'pending') as reviewed,
        count_if(outcome = 'approved_unedited') as approved_unedited,
        count_if(outcome = 'approved_edited') as approved_edited,
        count_if(outcome = 'rejected') as rejected,
        count_if(outcome = 'pending') as pending"""
    totals = {r["agent_id"]: r for r in _rows(cur, t.render(f"""
        select agent_id, {outcome_cols},
            median(iff(outcome = 'approved_edited', edit_ratio, null)) as median_edit_ratio,
            count_if(outcome = 'approved_edited' and not price_kept) as price_changed,
            median(review_seconds) as median_review_seconds,
            min(decided_at) as first_review, max(decided_at) as last_review
        from {{{{gld}}}}V_AGENT_REVIEW group by agent_id"""))}
    # Promotion is judged on the agent's recent reviews only, so an improved version is not held back by old ones.
    window = {r["agent_id"]: r for r in _rows(cur, t.render(f"""
        select v.agent_id, {outcome_cols}
        from {{{{gld}}}}V_AGENT_REVIEW v join {{{{gld}}}}DIM_AGENT a on a.agent_id = v.agent_id
        where v.outcome <> 'pending' and v.decided_at >= dateadd(day, -a.window_days, current_timestamp())
        group by v.agent_id"""))}
    coverage = {r["agent_id"]: r for r in _rows(cur, t.render("""
        select a.agent_id, count(d.case_number) as routed, count_if(d.pool = 'answered') as drafted
        from {{gld}}DIM_AGENT a left join {{gld}}AGENT_DRAFT d on d.topic = a.topic
        group by a.agent_id"""))}
    for a in agents:
        tot = totals.get(a["agent_id"], {})
        win = window.get(a["agent_id"], {})
        cov = coverage.get(a["agent_id"], {})
        reviewed = tot.get("reviewed", 0)
        a["metrics"] = {
            **{k: tot.get(k, 0) for k in ("drafts", "reviewed", "approved_unedited", "approved_edited", "rejected", "pending", "price_changed")},
            "median_edit_ratio": tot.get("median_edit_ratio"),
            "median_review_seconds": tot.get("median_review_seconds"),
            "first_review": tot.get("first_review"), "last_review": tot.get("last_review"),
            "unedited_rate": _rate(tot.get("approved_unedited", 0), reviewed),
            "edited_rate": _rate(tot.get("approved_edited", 0), reviewed),
            "reject_rate": _rate(tot.get("rejected", 0), reviewed),
            "routed": cov.get("routed", 0), "drafted": cov.get("drafted", 0),
            "coverage": _rate(cov.get("drafted", 0), cov.get("routed", 0)),
        }
        wr = win.get("reviewed", 0)
        a["promotion"] = {
            "reviewed": wr,
            "unedited_rate": _rate(win.get("approved_unedited", 0), wr),
            "reject_rate": _rate(win.get("rejected", 0), wr),
        }
        p = a["promotion"]
        p["ready"] = bool(wr >= a["min_reviews"] and (p["unedited_rate"] or 0) >= a["min_unedited_rate"]
                          and (p["reject_rate"] or 0) <= a["max_reject_rate"])

    detail = {}
    for agent_id in built:
        q = lambda sql: _rows(cur, t.render(sql), (agent_id,))
        seg = lambda col: q(f"""select coalesce({col}::varchar, 'Unknown') as key, {outcome_cols}
            from {{{{gld}}}}V_AGENT_REVIEW where agent_id = %s group by 1 order by drafts desc limit 12""")
        detail[agent_id] = {
            "daily": q("""select to_date(decided_at) as day,
                    count_if(outcome = 'approved_unedited') as approved_unedited,
                    count_if(outcome = 'approved_edited') as approved_edited,
                    count_if(outcome = 'rejected') as rejected
                from {{gld}}V_AGENT_REVIEW where agent_id = %s and outcome <> 'pending'
                group by 1 order by 1"""),
            "segments": {"lang": seg("lang"), "channel": seg("channel"), "country": seg("country_name_en")},
            "reject_codes": q("""select coalesce(reject_code, 'unspecified') as code, count(*) as n
                from {{gld}}V_AGENT_REVIEW where agent_id = %s and outcome = 'rejected' group by 1 order by 2 desc"""),
            "declined": q("""select d.reason_code as code, count(*) as n from {{gld}}AGENT_DRAFT d
                join {{gld}}DIM_AGENT a on a.topic = d.topic
                where a.agent_id = %s and d.pool = 'could_not_answer' group by 1 order by 2 desc"""),
            "recent": q("""select case_number, outcome, lang, channel, country_name_en, edit_distance, edit_ratio, price_kept,
                    reject_code, reject_reason, review_seconds, reviewer, decided_at,
                    left(draft_body, 1200) as draft_body, left(reply_body, 1200) as reply_body
                from {{gld}}V_AGENT_REVIEW where agent_id = %s and outcome <> 'pending'
                order by decided_at desc limit 25"""),
        }
    return {"agents": agents, "detail": detail, "reject_codes": REJECT_CODES}



# Workbench categories in display order; the tool path is set in the frontend navigation.
CATEGORIES = ["product_information", "after_sales", "after_sales_workshop", "order_information", "returns", "other", "uncategorised"]


# Open cases for fact_only targets (customer account): the case fact for ages and SLA position, the raw case
# for Type, Origin and Status. Type meanings must match SLV.CASE_TYPE_MAP in sql/01_silver.sql; there is no
# web-form subject or AI classification here, so the Type code is the only category signal.
OPEN_FROM_FACT = """
    select
        f.case_number,
        case when c."Type" = 'AS' and startswith(c."Subject", 'SR-') then 'after_sales_workshop'
            when c."Type" = 'PI' then 'product_information' when c."Type" = 'AS' then 'after_sales' when c."Type" = 'OT' then 'other'
            when c."Type" = 'OI' then 'order_information' when c."Type" = 'RO' then 'returns' when c."Type" = 'SP' then 'spam'
            else 'uncategorised' end as workbench_category,
        coalesce(c."Type" = 'AS' and startswith(c."Subject", 'SR-'), false) as is_workshop_service,
        c."Type" as type_code,
        replace(replace(f.status, 'Pending - Customer', 'Pending Customer'), 'Pending - Internal', 'Pending Internally') as status,
        iff(regexp_like(c."Origin", '^[a-z]{2}-[a-z]{2,4}$'), 'Web Form', coalesce(c."Origin", 'Unknown')) as channel,
        f.created_ts,
        f.as_of_ts,
        f.open_age_hours,
        f.open_overdue_count = 1 as is_over_sla,
        f.created_ts >= dateadd(day, -7, f.as_of_ts) as is_new_7d
    from {{gld}}FCT_CASE f
    join {{src.case}} c on c."CaseNumber" = f.case_number
    where f.open_count = 1
"""


# The enriched customer fact (sql/customer/GLD_FCT_CASE.sql) carries category, channel and status group itself.
OPEN_FROM_ENRICHED_FACT = """
    select
        case_number, workbench_category, type_code,
        replace(replace(status, 'Pending - Customer', 'Pending Customer'), 'Pending - Internal', 'Pending Internally') as status,
        channel, created_ts, as_of_ts, open_age_hours,
        open_overdue_count = 1 as is_over_sla,
        {workshop} as is_workshop_service,
        created_ts >= dateadd(day, -7, as_of_ts) as is_new_7d
    from {{{{gld}}}}FCT_CASE
    where open_count = 1 and is_genuine
"""
ENRICHED_COLUMNS = {"WORKBENCH_CATEGORY", "CHANNEL", "IS_GENUINE", "TYPE_CODE"}


def _fact_columns(cur, t: targets.Target) -> set[str]:
    return {r["name"].upper() for r in _rows(cur, t.render("describe table {{gld}}FCT_CASE"))}


def workbench_overview(t: targets.Target) -> dict:
    """Open genuine cases at the extract date by workbench category, with ages, SLA position and status."""
    cur = _cursor(t, fact_only_ok=True)
    star = t.gold_model == "star"
    if star:
        src = "{{gld}}V_WORKBENCH_OPEN"
    elif ENRICHED_COLUMNS <= (cols := _fact_columns(cur, t)):
        src = "(" + OPEN_FROM_ENRICHED_FACT.format(workshop="is_workshop_service" if "IS_WORKSHOP_SERVICE" in cols else "false") + ")"
    else:  # the original slim fact: take Type, Origin and Status from the raw case
        src = f"({OPEN_FROM_FACT})"
    rows = _rows(cur, t.render(f"""
        select workbench_category as category,
            count(*) as open,
            -- every open case is in exactly one of: under 48h, over 48h, pending customer (waiting on the customer,
            -- not the team) or no SLA (after-sales workshop repair records: the care SLA does not apply)
            count_if(is_workshop_service) as no_sla,
            count_if(status = 'Pending Customer' and not is_workshop_service) as awaiting_customer,
            count_if(is_over_sla and status is distinct from 'Pending Customer' and not is_workshop_service) as over_sla,
            count_if(not is_over_sla and status is distinct from 'Pending Customer' and not is_workshop_service) as under_sla,
            count_if(is_new_7d) as new_7d,
            median(open_age_hours) / 24 as median_age_days,
            count_if(open_age_hours < 48) as age_lt_2d,
            count_if(open_age_hours >= 48 and open_age_hours < 168) as age_2_7d,
            count_if(open_age_hours >= 168 and open_age_hours < 720) as age_7_30d,
            count_if(open_age_hours >= 720) as age_gt_30d,
            count_if(status = 'New') as st_new,
            count_if(status = 'In Progress') as st_in_progress,
            count_if(status = 'Pending Internally') as st_pending_internal,
            count_if(status = 'Pending Customer') as st_pending_customer,
            max(as_of_ts) as as_of
        from {src} group by 1"""))
    # Open cases coded SP (spam) are reported apart: they are most likely spam nobody has closed yet.
    spam_open = next((r["open"] for r in rows if r["category"] == "spam"), 0)
    rows = [r for r in rows if r["category"] != "spam"]
    by = {r["category"]: r for r in rows}
    channels = _rows(cur, t.render(f"""
        select workbench_category as category, channel, count(*) as n from {src} w
        group by 1, 2 qualify row_number() over (partition by category order by n desc) <= 3"""))
    for c in channels:
        by.get(c["category"], {}).setdefault("top_channels", []).append({"channel": c["channel"], "n": c["n"]})
    # The Product Information tool's own queue: drafts waiting for approval and cases it could not answer.
    pi = {r["pool"]: r["n"] for r in _rows(cur, t.render("select pool, count(*) as n from {{gld}}V_PRODUCT_INFO_QUEUE where topic in ('price') group by 1"))} \
        if t.support_model else None
    unknown_types = _rows(cur, t.render(f"""
        select coalesce(type_code, 'blank') as type_code, count(*) as n from {src} w
        where workbench_category = 'uncategorised' group by 1 order by 2 desc"""))
    cats = [{"category": k, **{kk: v for kk, v in by.get(k, {"open": 0}).items() if kk not in ("category", "as_of")}} for k in CATEGORIES]
    return {
        "target": t.name,
        "target_label": t.label,
        "gold_model": t.gold_model,
        "as_of": max((r["as_of"] for r in rows), default=None),
        "sla_hours": 48,
        "total": {k: sum(r.get(k, 0) or 0 for r in rows) for k in ("open", "no_sla", "awaiting_customer", "over_sla", "under_sla", "new_7d")},
        "categories": cats,
        "spam_open": spam_open,
        "product_information_queue": {"needs_approval": pi.get("answered", 0), "could_not_answer": pi.get("could_not_answer", 0)} if pi is not None else None,
        "uncategorised_types": unknown_types,
    }


# Confirmed Salesforce Type meanings; keep in line with SLV.CASE_TYPE_MAP and sql/customer/GLD_FCT_CASE.sql.
# AS is split in two: workshop repair records (Subject SR-...) are keyed AS-SR, so AS is the customer enquiries.
TYPE_LABELS = {"AS": "After Sales Enquiries", "AS-SR": "After Sales Services", "PI": "Product information", "OT": "Other",
               "OI": "Order information", "RO": "Return order", "SP": "Spam"}
WORKSHOP_KEY = "AS-SR"


def _workshop_sql(t: targets.Target, cur, alias: str = "f", raw: str | None = None) -> str:
    """SQL boolean: the case is an after-sales workshop repair record. Uses the fact flag when there is one,
    else the raw case (Type AS and Subject SR-...) through `raw`, the raw case alias."""
    if t.gold_model == "star" or "IS_WORKSHOP_SERVICE" in _fact_columns(cur, t):
        return f"{alias}.is_workshop_service"
    if raw:
        return f"""coalesce({raw}."Type" = 'AS' and startswith({raw}."Subject", 'SR-'), false)"""
    return "false"


ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def cases_received(t: targets.Target, start: str | None = None, end: str | None = None) -> dict:
    """Every case received (by Case Created Date), split by Salesforce Type, in total and per week.

    `start` / `end` are inclusive ISO dates; omit both for all time. Spam (SP) is included: this is what came in.
    """
    for v in (start, end):
        if v and not ISO_DATE.match(v):
            raise targets.TargetError(f"invalid date '{v}', expected YYYY-MM-DD")
    cur = _cursor(t, fact_only_ok=True)
    if t.gold_model == "star":
        src = f"""select iff(f.is_workshop_service, '{WORKSHOP_KEY}', ct.type_code) as key, f.created_ts from {{{{gld}}}}FCT_CASE f
                 join {{{{gld}}}}DIM_CASE_TYPE ct on ct.case_type_key = f.case_type_key"""
    elif "TYPE_CODE" in _fact_columns(cur, t):
        src = f"select iff({_workshop_sql(t, cur)}, '{WORKSHOP_KEY}', f.type_code) as key, f.created_ts from {{{{gld}}}}FCT_CASE f"
    else:  # the original slim fact has no Type: take it from the raw case
        src = f"""select iff({_workshop_sql(t, cur, raw='c')}, '{WORKSHOP_KEY}', c."Type") as key, f.created_ts
                  from {{{{gld}}}}FCT_CASE f join {{{{src.case}}}} c on c."CaseNumber" = f.case_number"""
    base = f"""with s as (select coalesce(nullif(trim(key), ''), 'blank') as key, created_ts from ({src}) where created_ts is not null)"""
    extent = _rows(cur, t.render(f"{base} select min(created_ts)::date as first, max(created_ts)::date as last, count(*) as n from s"))[0]
    parts, params = [], []
    if start:
        parts.append("created_ts >= %s::date"); params.append(start)
    if end:
        parts.append("created_ts < dateadd(day, 1, %s::date)"); params.append(end)
    w = f"{base}, w as (select * from s{' where ' + ' and '.join(parts) if parts else ''})"
    types = _rows(cur, t.render(f"{w} select key, count(*) as n from w group by 1 order by n desc"), params)
    weekly = _rows(cur, t.render(f"{w} select date_trunc('week', created_ts)::date as week, key, count(*) as n from w group by 1, 2 order by 1, 2"), params)
    for r in types:
        r["label"] = TYPE_LABELS.get(r["key"])
    return {
        "target": t.name, "target_label": t.label, "gold_model": t.gold_model,
        "extent": extent, "from": start, "to": end,
        "total": sum(r["n"] for r in types), "types": types, "weekly": weekly,
    }


# Splits for the Time to Resolution page: label shown in the app, and the SQL that yields `key` per closed case.
TTR_DIMENSIONS = {"type": "Salesforce Type", "channel": "Channel"}
WEB_LOCALE = "'^[a-z]{2}-[a-z]{2,4}$'"


def ttr_breakdown(t: targets.Target, dim: str = "type", include_sr: bool = True) -> dict:
    """Genuine cases closed in the last 12 calendar months (to the extract date), by a dimension and month.

    include_sr=False leaves out the after-sales workshop repair records (AS-SR): with a ~30-day workshop
    cycle they dominate the totals; `sr_closed` reports how many were left out.

    Time to resolution is Case Closed Date minus Case Created Date: elapsed time, not agent handling time.
    """
    if dim not in TTR_DIMENSIONS:
        raise targets.TargetError(f"unknown split '{dim}'")
    cur = _cursor(t, fact_only_ok=True)
    # After-sales workshop repair records stay in every figure, as their own type (AS-SR). They have no care SLA,
    # so the within-48h share counts only cases with one.
    if t.gold_model == "star":
        ws = _workshop_sql(t, cur)
        key = {"type": f"iff({ws}, '{WORKSHOP_KEY}', t.type_code)", "channel": "o.channel"}[dim]
        src = f"""select {key} as key, {ws} as no_sla, f.closed_ts, f.resolution_hours, f.as_of_ts from {{{{gld}}}}FCT_CASE f
                  join {{{{gld}}}}DIM_CASE_TYPE t on t.case_type_key = f.case_type_key
                  join {{{{gld}}}}DIM_ORIGIN o on o.origin_key = f.origin_key where f.resolved_count = 1"""
    elif {"TYPE_CODE", "CHANNEL"} <= _fact_columns(cur, t):
        ws = _workshop_sql(t, cur)
        key = {"type": f"iff({ws}, '{WORKSHOP_KEY}', f.type_code)", "channel": "f.channel"}[dim]
        src = f"""select {key} as key, {ws} as no_sla, f.closed_ts, f.resolution_hours, f.as_of_ts from {{{{gld}}}}FCT_CASE f
                  where f.resolved_count = 1"""
    else:  # the original slim fact has neither: take Type and Origin from the raw case
        ws = _workshop_sql(t, cur, raw="c")
        key = {"type": f"""iff({ws}, '{WORKSHOP_KEY}', c."Type")""", "channel": f"""iff(regexp_like(c."Origin", {WEB_LOCALE}), 'Web Form', c."Origin")"""}[dim]
        src = f"""select {key} as key, {ws} as no_sla, f.closed_ts, f.resolution_hours, f.as_of_ts from {{{{gld}}}}FCT_CASE f
                  join {{{{src.case}}}} c on c."CaseNumber" = f.case_number where f.resolved_count = 1"""
    w = f"""with s as ({src}),
        a as (select coalesce(nullif(trim(key), ''), 'blank') as key, no_sla, closed_ts, resolution_hours, as_of_ts,
                     date_trunc('month', closed_ts)::date as month
              from s where closed_ts >= dateadd(month, -11, date_trunc('month', as_of_ts)) and resolution_hours is not null),
        w as (select * from a{'' if include_sr else ' where not no_sla'})"""
    stats = """count(*) as cases,
        count_if(no_sla) as no_sla,
        sum(resolution_hours) as total_h,
        median(resolution_hours) as median_h,
        avg(resolution_hours) as mean_h,
        percentile_cont(0.9) within group (order by resolution_hours) as p90_h,
        count_if(resolution_hours <= 48 and not no_sla) / nullif(count_if(not no_sla), 0) as within_48h"""  # null: no SLA
    overall = _rows(cur, t.render(f"{w} select {stats}, min(month) as from_month, max(closed_ts) as last_closed, max(as_of_ts) as as_of from w"))[0]
    groups = _rows(cur, t.render(f"{w} select key, {stats} from w group by 1 order by total_h desc"))
    monthly = _rows(cur, t.render(f"{w} select month, key, {stats} from w group by 1, 2 order by 1, 2"))
    months = [r["month"] for r in _rows(cur, t.render(f"""{w}
        select dateadd(month, seq4(), (select dateadd(month, -11, date_trunc('month', max(as_of_ts)))::date from w))::date as month
        from table(generator(rowcount => 12)) order by 1"""))]
    for r in groups:
        r["label"] = TYPE_LABELS.get(r["key"]) if dim == "type" else None
    sr_closed = _rows(cur, t.render(f"{w} select count_if(no_sla) as n from a"))[0]["n"]
    return {
        "target": t.name, "target_label": t.label, "gold_model": t.gold_model, "sla_hours": 48,
        "dim": dim, "dim_label": TTR_DIMENSIONS[dim], "dimensions": TTR_DIMENSIONS,
        "include_sr": include_sr, "sr_closed": sr_closed,
        "overall": overall, "groups": groups, "monthly": monthly, "months": months,
        # the extract month is only partly covered
        "partial_month": overall["as_of"][:7] + "-01" if overall.get("as_of") else None,
    }
