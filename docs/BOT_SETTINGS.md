# Bot settings page (account manager)

Dashboard page **Настройка бота** (`/bot`, button in the header). Visible to owners and directors of a business; managers
(salespeople) do not see it. An account manager is a **director** of each client business they look after (invite them on
the Команда page of that business). A person who looks after several clients sees a client selector at the top.

## What is stored
Migration `20261202000031_bot_settings.sql` (already applied to the live project):
- `bot_settings`: one row per business: `settings` (structured JSON the page edits), `prompt_text` (the text the bot reads),
  `version`, `monthly_change_limit` (Standard 2, Premium 4; only the owner can change it).
- `bot_settings_log`: every saved change with who, when, a short summary and a full snapshot (the page can load any
  earlier version back into the form).
- Browsers cannot read or write the tables directly. They call `get_bot_settings`, `save_bot_settings`,
  `list_bot_settings_log` and `set_bot_change_limit`, which check that the caller is an owner or director of that business.
  Saving with a stale version fails with `conflict`, so two people cannot overwrite each other.
- The monthly counter is a soft limit: it is shown, and a warning appears when it is reached, but saving is not blocked.

## What the bot needs (one change in n8n)
Edge Function `bot-prompt` (separate from the `n8n` function, so the live bot integration is untouched):
`POST https://mejaptdkcwxwcetxfdtr.supabase.co/functions/v1/bot-prompt` with body `{"business_id": "<id>"}` and the same
`Authorization` header as the other n8n nodes (credential "Satuu Supabase"). It returns `{"prompt": "<text>"}`, empty when
nothing is saved. The key maps to one business and business_id must match it.

In workflow 1 ("Bot: Receive and Reply"):
1. Add an HTTP Request node "Get Bot Settings" between "Build Persona Raw" and "Build Persona", with On Error = continue
   and Always Output Data on, so the bot still answers if the call fails.
2. In "Build Persona", append `prompt` (when it is a non-empty string) to the end of the persona.
3. Check that "Trim Persona", which runs next, does not cut off the appended text.
4. Run workflow 7 ("Tests: Bot Regression") once after wiring it, as for any prompt change.

The workflow currently serves one business. A separate client business needs its own `business_id` and integration key.

## Setup assistant and test chat
The page has a chat helper: the account manager or the client writes what to change in plain words, the helper proposes
the edit, the person applies it, tests it and saves it (one save = one change on the monthly counter). The "Тест бота" tab
lets them write to the bot as a customer, using the unsaved draft.
- Both run through the Edge Function `supabase/functions/bot-assistant` (JWT required; the caller must be an owner or
  director of the business, checked by `get_bot_settings`). It calls the Anthropic API and needs the secret
  **`ANTHROPIC_API_KEY`** (Supabase -> Edge Functions -> Secrets). Optional secret `BOT_ASSISTANT_MODEL` (default `claude-sonnet-5-5`).
  Without the key the page shows a message saying the helper is not connected.
- The test chat is a preview played by the model from the saved-or-draft settings plus a few general rules. It is not the real
  n8n bot, so answers can differ until n8n reads the settings (section above).
- Each call costs API tokens. Limits: at most 20 messages and 4,000 characters per message, 60,000 characters of settings.
