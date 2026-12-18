-- Registers the second Satuu AI number (product: the Satuu AI sales bot, not the course).
-- Run AFTER migration 20261203000032_number_products.sql, as the database owner. Idempotent.
-- No secrets in here: only the public Cloud API / WABA ids.
--
-- Assumption to confirm: the existing number +996 700 264 555 belongs to WABA 1654892402994229
-- (the repo's scripts/create_template_for_review.sh defaults to 2138597716693128). waba_id is only a
-- label for humans and for the template checks; it does not change how messages are routed.

-- 1) record the WABA of the existing number (only fills a blank value)
update public.wa_numbers
   set waba_id = '1654892402994229'
 where phone_number_id = '1474878105703295' and waba_id is null;

-- 2) the new number, in the same business as the existing one. No owner = shared number (owner and
--    directors see all its chats, same as today's numbers).
-- workspace 'satuu' must be set on purpose: new numbers default to 'client' and stay out of the inbox (migration 069)
insert into public.wa_numbers (business_id, phone_number_id, display_phone, label, waba_id, product, workspace)
select business_id, '1464154476788690', '+996 555 493 974', 'Satuu AI', '1176806458137989', 'salesbot', 'satuu'
  from public.wa_numbers
 where phone_number_id = '1474878105703295'
on conflict (business_id, phone_number_id) do update set workspace = 'satuu'; -- also fixes a row auto-registered as 'client'

-- 3) check
select label, display_phone, phone_number_id, waba_id, product, active
  from public.wa_numbers
 order by created_at;

-- The system prompt for this number goes in wa_number_prompts (not readable from the browser):
--   insert into public.wa_number_prompts (wa_number_id, business_id, prompt_text)
--   select id, business_id, $prompt$ ...prompt... $prompt$
--     from public.wa_numbers where phone_number_id = '1464154476788690'
--   on conflict (wa_number_id) do update set prompt_text = excluded.prompt_text, updated_at = now();
