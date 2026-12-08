-- =====================================================================================
-- Customer account · Product Information support, part 1: product and template reference.
-- Run by sql/run_customer_support.py after 01_map_country_currency.sql. Creates only new objects.
-- =====================================================================================

-- SLV_PRODUCT_SKU: one row per SKU id. Four ids appear twice in the extract; keep the row with a first
-- production date, then the lowest lifecycle code.
create or replace table {{slv}}PRODUCT_SKU as
select
    PRODUCT_SKU_ID                       as product_sku_id,
    PRODUCT_MODEL_ID                     as product_model_id,
    PRODUCT_LIFECYCLE_STATUS_NAME        as lifecycle_name,
    PRODUCT_LIFECYCLE_STATUS_CODE        as lifecycle_code,
    DATE_OF_FIRST_PRODUCTION             as first_production_date,
    PRODUCT_IMAGE_URL                    as image_url,
    INVENTORY_ITEM_STATUS_CODE           as inventory_status_code,
    HJ_TYPE = 'HJ_YES_IT_IS'             as is_high_jewellery,
    PRODUCT_EXCLUSIVITY                  as exclusivity,
    count(*) over (partition by PRODUCT_SKU_ID) > 1 as had_duplicate_id
from {{src.product_sku}}
where PRODUCT_SKU_ID is not null
qualify row_number() over (partition by PRODUCT_SKU_ID
                           order by DATE_OF_FIRST_PRODUCTION is null, PRODUCT_LIFECYCLE_STATUS_CODE) = 1;

-- GLD_EMAIL_TEMPLATE: price reply templates, loaded by the runner from sql/customer/price_templates.json.
-- These are placeholders (the demo account's synthetic templates) until Chopard shares its own.
create or replace table {{gld}}EMAIL_TEMPLATE (
    language        varchar,
    template_id     varchar,
    name            varchar,
    body            varchar,
    is_placeholder  boolean,
    source          varchar
);
