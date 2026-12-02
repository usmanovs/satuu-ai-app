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

## What the bot needs (one change in n8n, not done yet)
The bot reads `prompt_text` only after n8n is told to. In workflow 1 ("Bot: Receive and Reply"):
1. Add a node before "Build Persona" that calls the database function with the service role:
   `POST {SUPABASE_URL}/rest/v1/rpc/get_bot_prompt` with body `{"p_business": "<business id>"}`
   (headers `apikey` and `Authorization: Bearer <service role key>`; use the same Supabase credential as the "Recent Chat" node).
   The function returns plain text, empty when nothing has been saved yet. It is granted to `service_role` only.
2. In "Build Persona", append that text to the end of the persona after the shared rules. The text says that it
   overrides the general rules except honesty about being an AI and the opt-out and privacy rules.
3. Run workflow 7 ("Tests: Bot Regression") after wiring it, as for any prompt change.

The workflow currently serves one business. A separate client business needs its own `business_id` passed in step 1.

## Not included yet
A test chat inside the page. It needs a test entry in the workflow (workflow 7 already has one for scripted chats), so it
can be added once the step above is in place.
