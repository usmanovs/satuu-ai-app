# Two WhatsApp numbers: course bot and Satuu AI sales bot

Status as of 2026-12-05. One business, several WhatsApp numbers. Each number has a **product**:

| Number | Phone number ID | WABA | Product | Assistant |
|---|---|---|---|---|
| +996 700 264 555 | 1474878105703295 | 1654892402994229 | `course` | GetForce / Vibe Coding course (prompt in n8n + bot settings) |
| +996 555 493 974 | 1464154476788690 | 1176806458137989 | `salesbot` | Satuu AI sales bot (prompt stored per number, see below) |
| +996 506 808 826 | 1463995843472310 | 1704240497731908 | `salesbot` | Bermet's Satuu AI sales assistant (since 2026-12-15; was `course`). See `supabase/provisioning/satuu_bermet_506_number.sql` |
| +996 778 051 725 | 1247632768429443 | 1176806458137989 | `salesbot` | Yrys Wear (client, men's ethno clothing; since 2026-12-17, silent until the prompt is approved). See `supabase/provisioning/yrys_wear_778_number.sql` |

## How it works

- **Routing.** Every inbound event carries `metadata.phone_number_id`. The n8n "Flatten" node passes it on, and every Supabase call (`ingest`, `ai-permission`, `lead-context`, ...) resolves it with `_resolve_number`. A conversation is unique per (business, contact, number).
- **Unknown numbers.** `businesses.auto_register_numbers = false`. An event for a phone number ID that is not in `wa_numbers` is refused with HTTP 422 `unknown_phone_number` and counted in `unknown_number_events` (see `log_unknown_number`). Nothing is stored and nobody is answered. To add a number, insert it on purpose (see "Adding a number").
- **Right assistant.** n8n "Get Bot Settings" calls the `bot-prompt` Edge Function with `phone_number_id`; it returns `product` and `number_prompt`.
  - `product = salesbot` and a stored prompt: the Sales AI Agent uses that prompt, lead scoring uses the Satuu AI bands, and the course-only extras (payment QR, story videos, ad greeting) are skipped.
  - `product = salesbot` and **no** prompt: the "Number Ready?" gate stops the run. The chat is saved but nobody is answered (fail closed). The watchdog ignores such chats.
  - Anything else: the unchanged course bot.
- **Right sender.** Every outbound path (bot reply, dashboard reply, follow-ups, after-payment templates) sends from the phone number ID of the conversation's own number.
- **Dashboard.** Header switch "Курс / Satuu AI" (Satuu AI by default, then remembered per browser). A ☎ number badge on each chat and a number filter appear for owners and directors when more than one number is visible. Managers only see their own chats and never see numbers.

## Files in this change

- `supabase/migrations/20261203000032_number_products.sql`, `...0033_watchdog_skip_unready_numbers.sql`, `...0034_backfill_conversation_phone_number_id.sql`
- `supabase/functions/bot-prompt` (v2, returns `number_found`, `product`, `number_prompt`), `supabase/functions/n8n` + `_shared/lib.ts`, `_shared/pure.ts` (unknown-number refusal and log)
- `supabase/provisioning/add_satuu_ai_number.sql`
- `scripts/register-whatsapp-number.mjs` (dry run by default; never prints secrets)
- `src/lib/botView.ts`, `src/components/BotViewSwitch.tsx`, `src/components/ConversationList.tsx`, `src/components/Inbox.tsx`
- `n8n/workflows/1-bot-receive-and-reply.json` (this is an export, see the next section)

## n8n workflows: manual update notes

The only workflow that changed is **1. Bot: Receive and Reply** (id `H6gX85QJTBbVTGx0`). The JSON in `n8n/workflows/` is an export of the live version, with the regression-test key replaced by `REDACTED_TEST_KEY`. n8n does not read this repo, so a change has to be applied in n8n by hand (or by importing the JSON, then re-selecting credentials):

1. n8n → Workflows → "1. Bot: Receive and Reply" → ⋯ → Import from file → this JSON (choose "import as new workflow" and compare, do not overwrite the live one blindly).
2. Credentials are referenced by name and ID (`WhatsApp account`, `Satuu Supabase`, `OpenAI account`). Re-select them if the IDs differ.
3. Replace `REDACTED_TEST_KEY` in the "Make Test Payload" node with the real regression-test key (the same value `7. Tests: Bot Regression` sends in `x-test-key`).
4. Changes versus before this work:
   - **Get Bot Settings** sends `phone_number_id`.
   - **Number Ready?** (new IF, between "Trim Persona" and "Ad Greeting?"): stops salesbot numbers that have no prompt.
   - **Sales AI Agent**: system message is `number_prompt` when the number is `salesbot` and has a prompt, otherwise the original course prompt, byte for byte.
   - **Score Lead**: Satuu AI scoring prompt for `salesbot`, the original course prompt otherwise.
   - **Ad Greeting?**, **Wants Payment QR?**, **Wants Story Video?**: also require `product !== "salesbot"`.
   - **Make Test Payload**: optional `phone_number_id`, accepted only if it is a fake test number (`99900...`).
5. Workflows 2, 4, 8, 10 send from the conversation's own number already; no change was needed.
6. After importing, publish, then run the checklist below.

Rollback: n8n → the workflow → Version history → restore `b76ff04b-befb-4573-ad18-7ba5d80245d1` (before the persona switch) or `e8f86b5b...` (before the gate), then publish.

## Adding a number

1. Add the number in WhatsApp Manager and make sure it shows Connected.
2. Insert it on purpose: copy `supabase/provisioning/add_satuu_ai_number.sql` and change the IDs, label and `product`.
3. For a `salesbot` number, store its prompt (table `wa_number_prompts`) only after the owner has approved the text. Until then the number stays silent.
4. Subscribe the app to the number's WABA (`POST /{waba_id}/subscribed_apps`).
5. Run the checklist.

## Meta side, for +996 555 493 974

- Payment method added on the WABA; account `APPROVED`, business verified, no limits.
- Number: `CONNECTED`, `LIVE`, `CLOUD_API`, code `VERIFIED`; display name "Satuu AI" **in review**.
- Open problem on 2026-12-05: inbound messages to the number show a single tick and no webhook arrives, and `POST /{phone_number_id}/register` returns `(#10) Application does not have permission` for every token tried. Escalate to Meta Direct Support with the IDs above.
- A utility test template `connection_test` (en_US) was created on the WABA to test sending once the number works.
- The temporary n8n credential `WhatsApp Satuu TEMP` holds a one-off system-user token: delete it when no longer needed.

## Test checklist

Course number (+996 700 264 555):
- [ ] Send "Привет" from a personal phone: the AI answers in the course style within about a minute.
- [ ] The chat shows in the dashboard under "Курс" with the course number badge.
- [ ] Ask for a price: the answer has course prices; "[[PAY_QR]]"-type replies still send the QR where they did before.
- [ ] Take over the chat in the dashboard, send a reply: it arrives from the 700 number. Press «Вернуть AI»: the AI answers again.
- [ ] Ask for a person: the AI stops and the chat is flagged.

Satuu AI number (+996 555 493 974), once Meta delivers:
- [ ] Send "Привет" from a personal phone. With **no** stored prompt: no reply, chat is saved, no "bot did not answer" alert. With the approved prompt: a Satuu AI answer, never the course.
- [ ] The chat shows under "Satuu AI" with the Satuu AI number badge; it does not appear under "Курс".
- [ ] Take over, reply from the dashboard: it arrives from the 555 number. «Вернуть AI» works.
- [ ] Ask for a person / "I want to start": `[[NEED_MANAGER]]` flags the chat and the AI stops.
- [ ] The lead score (hot/warm/cold) appears and follows the Satuu AI bands.

Both:
- [ ] The "Все номера" filter lists both numbers when both have chats; switching Курс / Satuu AI resets it.
- [ ] A webhook from a made-up phone number ID returns 422, creates no chat and no reply, and increments `unknown_number_events`.
- [ ] Both numbers keep working at the same time; one customer can chat with both numbers as two separate chats.

## Jannat hotel hand-off text

The "Pick Person Notice" step of workflow 1 sends a warm hotel text (no Satuu/Getforce contacts) when the number's `phone_number_id` is in its `HOTEL_NUMBERS` list; every other number keeps the original text. **When the new Jannat number is connected, add its phone_number_id to that list** (the lab id `99900000012346` is only for tests). The `bot-prompt` function also returns `workspace` ('satuu' / 'jannat') for a number, but the notice step cannot read it because "Get Bot Settings" does not run on the hand-off path.

## Hotel follow-up (Jannat)

n8n workflow **11. Follow-up: Hotel Guests (Jannat)** (id `71utam58jelQKo0X`, published (the hotel's own number is live)). Hourly 09-21 Bishkek it asks the `hotel-followup` function for Jannat-workspace chats where the guest asked, did not book and went quiet:
- stage 1: guest's last message 3-20 h old; stage 2: next day (19-23 h), only if stage 1 was sent and the guest did not answer. Never after 23 h (WhatsApp's free window).
- only chats where the AI is in charge (not handed to reception) and with no outcome; one row per stage in `hotel_followups`, so a stage is never sent twice.
- the model writes a short, warm message from the real conversation (real hotel facts only; New Year early-booking tiers only while they are still valid) or answers SKIP when there is nothing sensible to say (just a greeting, declined, under 18, complaint).
- stage 3 (template touch): guest quiet 25-72 h, stage 2 really sent, still with the AI: one approved template `hotel_followup_ru` / `_ky` (language code `ky_KG`) / `_en`, chosen by the language of the guest's last message. The templates live in the Satuu AI WhatsApp account (the hotel number is inside it) and are Marketing. A tap on a quick-reply button reaches the bot as a normal message (workflow 1 reads `button.text`).
- fake `99900...` test chats are never picked in real runs; for a lab run set `test: true` in "Get Hotel Candidates" and revert it.
- Meta's test number cannot message guests outside the allowed list, so this only reaches real guests once the hotel's own number is connected. 

## Sources tab (Jannat dashboard)

`/jannat` → **Источники**: the team uploads JPG/PNG (≤5 MB) or PDF (≤16 MB) files with a title and a "when to send" description (table `hotel_sources`, public storage bucket `hotel-sources`; the first four rows point to `public/jannat-files/`). Needs a link with `can_reply` to add / edit / switch off / delete; other links can only read.
- The `bot-prompt` function (Get Bot Settings) returns `files` for `jannat` numbers and replaces the `[[SOURCES_LIST]]` placeholder in the number's prompt with `- [[FILE:key]] title. when to send` lines, so a new file is known to the assistant on the very next message. A prompt without the placeholder behaves as before.
- Workflow 1's "Pick Hotel Files" step reads that `files` list (fallback: the old built-in four), keeps marker keys `[a-z0-9_]+`, and sends `filename` only for documents.
- The bot can only send what is in the list; for a topic without a file (for example room photos) it says so honestly.

### Update (9 Dec): one follow-up, paused

After the hotel's feedback the follow-up is a **single touch** 30 min to 20 h after the guest's last message (`hotel_followup_candidates` returns stage 1 only; stage 2 and the template stage are no longer selected). The workflow runs every 15 minutes 09-21 Bishkek and its writer prompt now carries the real prices, the New Year package and discount tiers (with today's date) and skips groups/events. **The workflow is unpublished on purpose until the hotel approves the wording.** Before it was paused it ran hourly and sent 13 messages to existing chats (3 of them second touches).

Assistant prompt changes the same day (live on both Jannat numbers): ages only for children, one upsell per price answer, objection handling, step-by-step lead to a booking, "reception confirms availability" wording, promotions with deadlines using `[[TODAY]]` (filled by `bot-prompt`), groups/events collected for the hotel sales team instead of the restaurant number. The hand-off text for complaints now starts with an apology.

### Update (9 Dec, later): sales fixes verified on fake guests

Prompt (both Jannat numbers): the upsell now always carries its price; "pass to reception" only after dates, adults/children, room type and name are collected, and every such message must end with `[[NEED_MANAGER]]` so the chat is flagged; "дорого" always gets one concrete alternative with its price. Dashboard: chats about conferences, banquets, weddings, corporate events, groups or "N people" (N >= 10) get the tag "Мероприятие / группа" (keyword hint in `hotel_conversations.topic`) and a filter chip. Follow-up writer: one language only, New Year discount only for New Year questions, 2027 prices may change; chats flagged waiting for reception are never nudged. The follow-up workflow is still unpublished.

### Update (10 Dec): closing move

The Jannat prompt (both numbers) has a CLOSING MOVE rule: after quoting the price for what the guest asked about and knowing the (approximate) dates, the assistant makes ONE clear proposal to book («Хотите, оформлю заявку на эти даты?»). It replaces the generic question of that message; with no dates yet it asks for the dates first; if the guest says yes it collects adults/children (children's ages), room type and name one question at a time, then hands over; if the guest avoids it, it does not repeat the sentence but asks once what would help them decide. Tested on fake guests: price + upsell + closing question, "Да" -> details, "Подумаю" -> "цена или выбор номера?".

### Update (10 Dec, later): guest count wording and reliable handover flag

Prompt: «на двоих / вдвоём / for two» = 2 adults, no children, so the assistant no longer re-asks the guest count; it asks about children only when the wording is unclear. Workflow 1 "Needs Manager?": for the hotel numbers (`HOTEL_NUMBERS`-style list inside the expression: 1531224206734002, 1406107709249840 and the lab id) a chat is flagged for reception when the reply has `[[NEED_MANAGER]]` OR clearly says the request is passed to reception / manager / sales, even when the guest's last message is short (a name). The original short-message rule (made for the course bot, it ignores "ok", "спасибо" and messages up to 25 characters) still applies to every other number. Add a new hotel number's phone_number_id to that list when it is connected.

### Update (10 Dec, evening): short, sharper sales replies

Jannat prompt (both numbers): REPLY LENGTH (at most 3 short sentences / about 50 words; answer first, one benefit or ONE better option with its price, one closing question; "2027 prices confirmed by reception" said once per chat and not for 2026 dates), BUYING SIGNALS (assumptive close when the guest says they want to book), PERSONALIZE (family / couple / New Year benefit in one phrase), TRUE URGENCY ONLY (real deadlines only), and the vivid-picture rule shrunk to one phrase. Tested on fake guests: replies 17-57 words (about 35 on average), price + one option + «Хотите оформить заявку на эти даты?», «Хочу забронировать...» -> «Оформим заявку... На какое имя?», anniversary -> «Романтическая ночь».

## Yrys Wear (client, 17 Dec)

+996 778 051 725 (phone_number_id 1247632768429443) sells Yrys Wear men's clothing; prompt in `supabase/provisioning/yrys_wear_778_number.sql`. Workflow 1 "Pick Person Notice" has a `SHOP_NOTICES` map (phone_number_id -> ru/ky/en text) so a customer who asks for a person gets "YRYS WEAR, passing to our consultant" instead of the GetForce contacts. Published as version `d5ffc581-1cb2-4719-bb49-280650418a07` (rollback: `3a66b56f-5080-4f7c-836b-a17de000bd93`). Add every future client shop number to that map.
Yrys Wear is a client number, so it is NOT in the Satuu inbox: `workspace = 'yrys'` (migration 64). The inbox only shows `satuu` numbers; the watchdog skips other workspaces.

## Yrys Wear dashboard and self-tuning (17 Dec)

`/yrys` (public/yrys.html, same private-link API as `/jannat` and `/kupuev`: `hotel-dashboard`) shows the Yrys chats and overview. Link row label "YRYS WEAR" in `hotel_dashboard_links` (can_reply, show_full_phone, can_tune). Access: the password given to the owner or `/yrys#<key>`.

Tab «Бот» (`/yrys/bot`) lets the owner change the bot themselves: they write in plain words what to change, the `client-bot` edge function asks Claude (ANTHROPIC_API_KEY, model CLIENT_BOT_MODEL or BOT_ASSISTANT_MODEL or claude-sonnet-5-5) for exact text edits to the number's prompt, the page shows the diff, the owner accepts and saves. Saving writes `wa_number_prompts.prompt_text` (live on the next message) and a row in `wa_number_prompt_history`; any version can be restored. A prompt without `[[NEED_MANAGER]]`, shorter than 500 or longer than 20,000 characters is refused. «Проверить бота» chats with the draft (Claude imitates the bot; the live bot runs on OpenAI in n8n, so answers are close but not identical). Only links with `can_tune` can use it (migration 20261217000065).
