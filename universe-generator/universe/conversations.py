"""Render case timelines into Salesforce-shaped text records: Subject/Description, EmailMessage,
messaging entries, CaseComment, CaseHistory, and the EmailTemplate corpus."""
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

from . import config as C
from . import text as T
from .salesforce import PREFIX, IdFactory, sf_date

LATIN = {"en", "fr", "de", "it", "es"}
MESSAGING = {"WeChat", "WhatsApp", "Other Messaging"}
FIELD_MAP = {"{p}": "{{Product.Name}}", "{price}": "{{Price}}", "{b}": "{{Boutique.Name}}", "{lead}": "{{LeadTimeDays}}", "{size}": "{{Product.CaseSize}}",
             "{wr}": "{{Product.WaterResistance}}", "{pr}": "{{Product.PowerReserve}}", "{mvt}": "{{Product.Movement}}", "{mat}": "{{Product.Material}}",
             "{order}": "{{Order.Number}}", "{rma}": "{{RMA.Number}}"}


def answer_key(intent: str, category: str | None, in_stock: bool) -> str:
    if intent == "availability":
        return "availability_yes" if in_stock else "availability_no"
    if intent == "specs":
        return "specs" if category == "watch" else "specs_jewellery"
    return intent


def templates(rng: np.random.Generator) -> pd.DataFrame:
    ids = IdFactory(PREFIX["template"], rng)
    rows = []
    for key, by_lang in T.A_ANSWER.items():
        for lang, body in by_lang.items():
            merged = body
            for k, v in FIELD_MAP.items():
                merged = merged.replace(k, v)
            full = f"{T.A_GREET[lang].replace('{name}', '{{Contact.Name}}').replace('{last}', '{{Contact.LastName}}')}\n\n{T.A_THANKS[lang]} {merged}\n\n{T.A_CLOSE[lang]}"
            created = datetime(2019, 3, 1) + timedelta(days=int(rng.integers(0, 1800)))
            rows.append(dict(Id=ids.new(), Name=f"CC {key.replace('_', ' ').title()} ({lang})", DeveloperName=f"CC_{key.upper()}_{lang.upper()}_v3",
                             FolderName="Client Care Templates", TemplateType="text", IsActive=True, intent_key=key, language=lang, Body=full,
                             CreatedDate=sf_date(created), LastModifiedDate=sf_date(created + timedelta(days=int(rng.integers(30, 900))))))
            if key == "price" and lang in ("en", "fr", "de"):  # superseded wording still in the folder
                rows.append(dict(rows[-1], Id=ids.new(), DeveloperName=f"CC_PRICE_{lang.upper()}_v2", IsActive=False,
                                 Body=full.replace("{{Price}}", "{{Price}} (prices valid until 31 December)"), Name=rows[-1]["Name"] + " [old]"))
    return pd.DataFrame(rows)


class Renderer:
    def __init__(self, rng, ref, tmpl):
        self.rng = rng
        self.prod = ref["products"].set_index("ref")
        self.btq = ref["boutiques"].set_index("AccountId")
        self.btq_by_c = ref["boutiques"].groupby("country").Name.first().to_dict()
        self.cont = ref["contacts"].set_index("ContactId")
        self.ctry = ref["countries"].set_index("iso")
        self.own = ref["owners"].set_index("Id")
        pl = ref["price_list"]
        self.prices = {(r.ref, r.currency, r.price_list_version): r.price for r in pl.itertuples()}
        st = ref["stock"]
        self.stock = set(zip(st[st.on_hand > st.allocated].snapshot_month, st[st.on_hand > st.allocated].boutique_account_id, st[st.on_hand > st.allocated].ref))
        self.tmpl = {(r.intent_key, r.language): r.Id for r in tmpl[tmpl.IsActive].itertuples()}
        self.ids = {k: IdFactory(PREFIX[k], rng) for k in ("case", "email", "messaging", "comment", "history")}
        self.emails, self.msgs, self.comments, self.history, self.truth_extra = [], [], [], [], []

    # ------------------------------------------------------------ helpers
    def product_phrase(self, row, lang):
        if not row.product_ref:
            return {"en": "your watch", "fr": "votre montre", "de": "Ihre Uhr"}.get(lang, "Chopard")
        p = self.prod.loc[row.product_ref]
        if row.ambiguous_product:
            return f"{p.colour} {p.collection}" if lang == "en" else p.collection
        name = p.family
        if row.ref_in_message:
            ref = T.ref_noise(row.product_ref, self.rng) if row.ref_typo else row.product_ref
            name += T.REF_FMT[lang].format(ref=ref)
        return name

    def price_str(self, row, when, stale):
        cur = row.currency if row.currency in C.CURRENCY else "CHF"
        ver = "2025" if (when.date() < C.PRICE_REVISION or stale) else "2026"
        price = self.prices.get((row.product_ref, cur, ver)) or self.prices.get((row.product_ref, cur, "2026"))
        return (f"{cur} {price:,.0f}" if price else "on request"), ver

    def boutique_name(self, row):
        bid = row.appointment_boutique_id or row.boutique_id
        if bid and bid in self.btq.index:
            return self.btq.loc[bid].city, bid
        return (self.btq_by_c.get(row.country, "Chopard Boutique Geneva").replace("Chopard Boutique ", ""), None)

    def names(self, row):
        if row.contact_id and row.contact_id in self.cont.index:
            c = self.cont.loc[row.contact_id]
            return c.Name, c.last_name, c.first_name
        return "", "", ""

    # ------------------------------------------------------------ customer text
    def ask(self, intent, row, lang):
        key = "specs_watch" if intent == "specs" and row.product_ref and self.prod.loc[row.product_ref].category == "watch" else ("specs_jewellery" if intent == "specs" else intent)
        tab = T.ASK[key]
        lang_ = lang if lang in tab else "en"
        city, _ = self.boutique_name(row)
        return T.pick(self.rng, tab[lang_]).format(p=self.product_phrase(row, lang_), cur=row.currency or "CHF", city=city, when="15 June",
                                                    bought="in 2023", order=row.order_number or "", odate=(row.created - timedelta(days=4)).strftime("%d/%m")), lang_

    def subject(self, row, lang):
        if row.is_spam:
            return None
        if row.channel == "Boutique Visit":
            return f"Boutique visit - {self.prod.loc[row.product_ref].family}" if row.product_ref else "Boutique visit"
        tab = T.SUBJECT.get(row.intent, T.SUBJECT["price"])
        fam = self.prod.loc[row.product_ref].family if row.product_ref else "Chopard"
        return T.pick(self.rng, T.bank(tab, lang)).format(f=fam, order=row.order_number or "")

    def description(self, row):
        r, lang = self.rng, row.text_lang
        if row.is_spam:
            subj, body = T.SPAM[int(r.integers(len(T.SPAM)))]
            n = int(r.integers(3, 95))
            return subj.format(n=n), body.format(n=n)
        name, last, first = self.names(row)
        ask, used = self.ask(row.intent, row, lang)
        sec = ""
        if row.secondary_intent:
            s, _ = self.ask(row.secondary_intent, row, used)
            sec = " " + T.SECONDARY[used].format(s=s[0].lower() + s[1:] if used in LATIN else s)
        if row.mixed_language:
            sec += " " + T.pick(r, ["Please reply in English if possible.", "Thanks a lot!", "Sorry for my English."])
        if row.channel == "Boutique Visit":
            note_lang = "en" if r.random() < .7 else {"01": "fr", "02": "fr", "03": "de", "05": "it", "10": "ja", "12": "zh_CN"}.get(row.subsidiary, "en")
            body = T.BOUTIQUE_NOTE[note_lang].format(vdate=(row.visit_time or row.created).strftime("%d/%m/%Y"), p=self.product_phrase(row, "en"),
                                                     ask_short=T.ASK_SHORT.get(row.intent, "") if note_lang == "en" else "",
                                                     follow=T.pick(r, ["email", "WhatsApp", "phone", "WeChat"]))
            return self.subject(row, lang), body
        if row.channel in MESSAGING:
            body = ask + sec
            if used in LATIN or used == "en":
                body = T.typo(body, r, .03)
                if r.random() < .5:
                    body = body.lower().rstrip("?.!")
            if r.random() < .5:
                body += " " + T.pick(r, T.EMOJI)
            if r.random() < .25:
                body = "[image] " + body
            return self.subject(row, lang) if r.random() < .3 else None, body
        greet = T.pick(r, T.bank(T.C_GREET, used))
        ctx = T.pick(r, T.bank(T.C_CONTEXT, used))
        close = T.pick(r, T.bank(T.C_CLOSE, used))
        core = " ".join(x for x in (ctx, ask) if x) + sec
        if row.channel == "Web Form":
            topic = T.WEBFORM_TOPICS.get(row.intent, "Others")
            if row.webform_misfiled:
                topic = T.pick(r, [t for t in T.WEBFORM_ALL_TOPICS if t != topic])
            ref_field = row.product_ref if (row.ref_in_message and row.created >= datetime(2026, 6, 1)) else ""
            body = (f"Subject type: {topic}\nCountry: {self.ctry.loc[row.country, 'name'] if row.country else ''}\nReference number: {ref_field}\n"
                    f"Serial number: \nOrder number: {row.order_number or ''}\nMessage: {greet} {core} {close} {name}".strip())
            return self.subject(row, used), body
        body = f"{greet}\n\n{core}\n\n{close}\n{name}"
        if r.random() < .30:
            body += "\n\n" + T.pick(r, T.bank(T.SIGNATURE_CRUFT, used))
            if r.random() < .3:
                body += "\n\n" + T.DISCLAIMER
            if r.random() < .2:
                body = body.replace("'", "&#39;").replace(" ", "&nbsp;", 2)
        if row.long_description:
            quoted = f"\n\n{T.QUOTE_HDR.get(used, T.QUOTE_HDR['en']).format(d=row.created.strftime('%d/%m/%Y'))}\n> " + body.replace("\n", "\n> ")
            while len(body) < int(r.integers(18_000, 31_000)):
                body += quoted
            body = body[:31_900]
        return self.subject(row, used), body

    # ------------------------------------------------------------ agent text
    def reply(self, row, when, lang, stale, short=False):
        r = self.rng
        lang = lang if lang in T.A_GREET else "en"
        p = self.prod.loc[row.product_ref] if row.product_ref else None
        city, bid = self.boutique_name(row)
        month = when.date().replace(day=1).isoformat()
        in_stock = bool(bid and row.product_ref and (month, bid, row.product_ref) in self.stock)
        key = answer_key(row.intent, p.category if p is not None else None, in_stock)
        tab = T.A_ANSWER.get(key, T.A_ANSWER["privacy_press_safety"])
        alang = lang if lang in tab else "en"
        price, ver = self.price_str(row, when, stale) if p is not None else ("on request", "2026")
        fill = dict(p=p.family if p is not None else "", price=price, b=city, lead=int(r.integers(3, 22)), size=p.case_size_mm if p is not None else "",
                    wr=p.water_resistance_m if p is not None else "", pr=p.power_reserve_h if p is not None else "", mvt=p.movement if p is not None else "",
                    mat=p.material if p is not None else "", order=row.order_number or "", rma=f"RMA-{int(r.integers(1e5, 9e5))}")
        ans = tab[alang].format(**fill)
        if row.secondary_intent and not short:
            k2 = answer_key(row.secondary_intent, p.category if p is not None else None, in_stock)
            t2 = T.A_ANSWER.get(k2, {})
            if alang in t2:
                ans += " " + t2[alang].format(**fill)
        tid = self.tmpl.get((key, alang))
        if short:
            return ans, tid, key, ver, in_stock
        name, last, _ = self.names(row)
        greet = T.A_GREET[alang].format(name=name or "Client", last=last or "")
        verbatim = r.random() < .5
        mid = (T.A_THANKS[alang] + " " if verbatim or r.random() < .5 else "") + ans
        if not verbatim and alang == "en":
            mid += " " + T.pick(r, ["I have also added a note to your client file.", "Our boutique team will be happy to assist you further.", "I hope this helps."])
        return f"{greet}\n\n{mid}\n\n{T.A_CLOSE[alang]}", tid, key, ver, in_stock

    # ------------------------------------------------------------ records
    def render(self, df: pd.DataFrame) -> pd.DataFrame:
        r = self.rng
        subj, desc, case_ids, tpl_used, ideal_tpl, price_ver, in_stock_l = [], [], [], [], [], [], []
        for row in df.itertuples():
            cid = self.ids["case"].new()
            case_ids.append(cid)
            s, d = self.description(row)
            subj.append(s); desc.append(d)
            ch = row.channel
            used_tpl, ideal, ver, stock_flag = None, None, None, None
            lang = row.text_lang
            status = "New"
            self._hist(cid, row, row.created, "Created", None, None)
            self._hist(cid, row, row.created, "Status", None, "New")
            for t, kind in row.events:
                if kind == "inbound":
                    if ch == "Email":
                        self._email(cid, row, t, True, s, d)
                    elif ch in MESSAGING:
                        for part in self._split(d):
                            self._msg(cid, row, t, "EndUser", part); t += timedelta(seconds=float(r.uniform(5, 90)))
                elif kind in ("agent_clarify", "agent_checking", "agent_answer"):
                    if kind == "agent_clarify":
                        extra = {"repair": " and serial number", "warranty": " and serial number", "order_status": " and your order number", "returns": " and your order number"}.get(row.intent, "")
                        l2 = lang if lang in T.A_CLARIFY else "en"
                        body = T.A_CLARIFY[l2].format(extra=extra if l2 == "en" else "")
                        new_status = "Pending Customer"
                    elif kind == "agent_checking":
                        l2 = lang if lang in T.A_CHECKING else "en"
                        body = T.A_CHECKING[l2].format(team=T.TEAM_NAME.get(row.intent, "team"))
                        new_status = "Pending Internally"
                    else:
                        body, used_tpl, key, ver, stock_flag = self.reply(row, t, lang, row.outdated_price, short=ch in MESSAGING)
                        ideal = self.tmpl.get((key, lang if (key, lang) in self.tmpl else "en"))
                        new_status = "In Progress"
                    if status == "New" and row.owner_reassigned:
                        self._hist(cid, row, t - timedelta(minutes=float(r.uniform(5, 120))), "Owner", self.own.loc[row.initial_owner_id].label, self.own.loc[row.owner_id].label)
                    if ch in MESSAGING:
                        self._msg(cid, row, t, "Agent", body)
                    else:
                        self._email(cid, row, t, False, f"RE: {s or 'Your enquiry'}", body)
                    if new_status != status:
                        self._hist(cid, row, t, "Status", status, new_status); status = new_status
                elif kind == "customer_give_ref":
                    l2 = lang if lang in T.CUST_GIVE_REF else "en"
                    txt = T.CUST_GIVE_REF[l2].format(ref=row.product_ref or row.order_number or "—")
                    (self._msg(cid, row, t, "EndUser", txt) if ch in MESSAGING else self._email(cid, row, t, True, f"RE: {s or ''}", txt))
                    self._hist(cid, row, t, "Status", status, "In Progress"); status = "In Progress"
                elif kind in ("customer_thanks", "customer_reopen"):
                    txt = T.pick(r, T.bank(T.CUST_THANKS, lang)) if kind == "customer_thanks" else "Sorry, I still have a question about my request."
                    (self._msg(cid, row, t, "EndUser", txt) if ch in MESSAGING else self._email(cid, row, t, True, f"RE: {s or ''}", txt))
                    if kind == "customer_reopen":
                        self._hist(cid, row, t, "Status", status, "New"); status = "New"
                elif kind == "comment":
                    self._comment(cid, row, t, used_tpl)
                elif kind.startswith("close"):
                    new = "Closed-Irrelevant" if kind == "close_irrelevant" else "Closed"
                    self._hist(cid, row, t, "Status", status, new); status = new
            tpl_used.append(used_tpl); ideal_tpl.append(ideal); price_ver.append(ver); in_stock_l.append(stock_flag)
        df = df.copy()
        df["case_id"], df["subject_text"], df["description_text"] = case_ids, subj, desc
        df["template_id_used"], df["ideal_template_id"], df["price_list_version_quoted"], df["in_stock_at_reply"] = tpl_used, ideal_tpl, price_ver, in_stock_l
        return df

    def _split(self, text):
        parts = [p.strip() for p in text.replace("？", "？|").replace("? ", "?|").split("|") if p.strip()]
        return parts if len(parts) > 1 and self.rng.random() < .6 else [text]

    def _email(self, cid, row, t, incoming, subject, body):
        cust = self.cont.loc[row.contact_id].Email if row.contact_id and row.contact_id in self.cont.index else f"client{int(self.rng.integers(1e4, 9e4))}@example.net"
        team = "clientcare.geneva@chopard.example" if self.own.loc[row.owner_id].team_kind == "geneva" else "clientservice@chopard.example"
        self.emails.append(dict(Id=self.ids["email"].new(), ParentId=cid, CaseNumber=None, MessageDate=sf_date(t), Incoming=incoming,
                                FromAddress=cust if incoming else team, ToAddress=team if incoming else cust, Subject=subject, TextBody=body,
                                Status="0" if incoming else "3", CreatedById=None if incoming else row.owner_id))

    def _msg(self, cid, row, t, actor, body):
        sub = row.channel if row.channel != "Other Messaging" else "Messaging"
        self.msgs.append(dict(Id=self.ids["messaging"].new(), ParentId=cid, CaseNumber=None, Channel=sub, EntryTime=sf_date(t), ActorType=actor,
                              ActorId=row.owner_id if actor == "Agent" else row.contact_id, Message=body))

    def _comment(self, cid, row, t, tpl):
        lang = "fr" if self.own.loc[row.owner_id].team_kind == "geneva" and self.rng.random() < .6 else "en"
        city, _ = self.boutique_name(row)
        body = T.pick(self.rng, T.COMMENT[lang]).format(b=city, team=T.TEAM_NAME.get(row.intent, "team"), ver="2026" if t.date() >= C.PRICE_REVISION else "2025", tpl=tpl or "n/a")
        self.comments.append(dict(Id=self.ids["comment"].new(), ParentId=cid, CaseNumber=None, CreatedDate=sf_date(t), CreatedById=row.owner_id, CommentBody=body, IsPublished=False))

    def _hist(self, cid, row, t, field, old, new):
        self.history.append(dict(Id=self.ids["history"].new(), CaseId=cid, CaseNumber=None, CreatedDate=sf_date(t), Field=field, OldValue=old, NewValue=new,
                                 CreatedById=row.owner_id))
