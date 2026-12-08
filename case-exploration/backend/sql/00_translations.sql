-- =====================================================================================
-- Chopard Customer Care · Stored translations (Snowflake SQL)
--
-- {{slv}}TEXT_TRANSLATION   one row per distinct customer-written text, translated to English
--                           and French with AI_TRANSLATE (source language auto-detected, so mixed-
--                           language messages work). Keyed by SHA-256 of the original text.
--
-- In production this would be on demand (AI_TRANSLATE when a reviewer asks); for the synthetic
-- set the translations are stored once. The table is incremental and never rebuilt: re-running
-- only translates texts that are not in it yet, so rebuilding the pipeline costs nothing extra.
-- Texts longer than 4,000 characters (long quoted e-mail threads) are translated on their first
-- 4,000 characters; text_truncated marks them.
--
-- Sources: case subject and description, inbound e-mails, customer messaging entries.
-- Run before 01_silver.sql (silver joins the translations onto each case).
-- =====================================================================================

create table if not exists {{slv}}TEXT_TRANSLATION (
    text_hash       varchar not null,
    source_text     varchar,
    text_en         varchar,
    text_fr         varchar,
    text_truncated  boolean,
    translated_at   timestamp_ntz,
    method          varchar
);

insert into {{slv}}TEXT_TRANSLATION (text_hash, source_text, text_en, text_fr, text_truncated, translated_at, method)
with texts as (
    -- workshop repair records (Subject SR-...) are staff intake notes, not customer text: not translated
    select "Subject" as txt from {{src.case}} where not startswith(coalesce("Subject", ''), 'SR-')
    union select "Description" from {{src.case}} where not startswith(coalesce("Subject", ''), 'SR-')
    union select "TextBody" from {{src.email_message}} where "Incoming"
    union select "Message" from {{src.messaging_entry}} where "ActorType" = 'EndUser'
),
pending as (
    select
        sha2(txt, 256) as text_hash,
        txt,
        -- chopard.com web forms: English field labels, then the customer's own message. Auto-detection on
        -- the whole text sees English and leaves the message untranslated, so the two parts are translated
        -- separately and only the message is auto-detected.
        startswith(txt, 'Subject type:') and position('Message: ' in txt) > 0 as is_form,
        iff(is_form, left(txt, position('Message: ' in txt) + 8), null) as form_head,
        iff(is_form, substr(txt, position('Message: ' in txt) + 9), left(txt, 4000)) as body
    from texts
    where txt is not null and trim(txt) <> ''
      and sha2(txt, 256) not in (select text_hash from {{slv}}TEXT_TRANSLATION)
)
select
    text_hash,
    txt,
    iff(is_form, form_head || coalesce(ai_translate(left(body, 4000), '', 'en'), body), ai_translate(body, '', 'en')),
    iff(is_form, coalesce(ai_translate(form_head, 'en', 'fr'), form_head) || ' ' || coalesce(ai_translate(left(body, 4000), '', 'fr'), body),
        ai_translate(body, '', 'fr')),
    length(iff(is_form, body, txt)) > 4000,
    current_timestamp(),
    iff(is_form, 'AI_TRANSLATE (form labels and message separately)', 'AI_TRANSLATE')
from pending;
