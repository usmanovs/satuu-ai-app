# Handoff: connect Instagram (Seyitbek, Creator account) to the Satuu bot

Goal: the same bot that runs on WhatsApp should answer Instagram DMs and do
comment-to-DM for Seyitbek's Instagram Creator account. One combined prompt
(course + Satuu AI sales). Everything below is what is already known; no secrets are in this file.

## Setup that already exists
- Supabase project `mejaptdkcwxwcetxfdtr` ("Satuu AI"). Tables: `wa_numbers` (product, workspace, phone_number_id), `wa_number_prompts`, conversations/messages, `bot_alerts`. Edge functions: `n8n`, `bot-prompt`, `hotel-dashboard`, `hotel-followup`.
- n8n Cloud `getforce.app.n8n.cloud`: workflow "Bot: Receive and Reply" (`H6gX85QJTBbVTGx0`) is live for WhatsApp. Do not break it (it serves the live course number +996 700 264 555).
- Meta app is the one used for the WhatsApp Cloud API (Satuu AI WABA 1176806458137989).
- Docs: `docs/MULTI_NUMBER.md`, `docs/BOT_OPERATIONS.md`.

## Step 1 (needs a signed-in browser, i.e. a local session with Chrome)
1. https://developers.facebook.com/apps -> our app -> add product **Instagram** -> "API setup with Instagram login".
2. Add Seyitbek's Instagram Creator account (he is an admin of the app, so development mode works without app review). In Instagram settings allow access to messages.
3. Permissions: `instagram_business_basic`, `instagram_business_manage_messages`, `instagram_business_manage_comments`.
4. Configure the webhook for `messages` and `comments` (callback URL = an n8n webhook, to be created).
5. Report the Instagram account ID. Never print the access token; put it in an n8n credential.

## Step 2 (build, can be done from any session with Supabase + n8n)
- Add a `channel` ('whatsapp' | 'instagram') and the Instagram sender id to conversations; show the channel in the Satuu inbox. Keep Jannat and Satuu separate.
- n8n: Instagram webhook -> same AI reply logic -> send via Instagram Messaging API. Replies only within 24h of the user's last message; comment private replies within 7 days. No templates exist on Instagram.
- Comment-to-DM: keyword (to be chosen, e.g. "курс") on a comment -> DM with text to be agreed.
- Combined prompt for the Instagram account (course + sales), stored per channel/number.
- Test with fake senders only (see the test webhook rules in docs/BOT_OPERATIONS.md); never message real people while testing.

## Rules
Never print/commit the Meta token or n8n test key. Ask before risky live edits. Do not break the live +996 700 264 555 number. Commit and push to the remote branch when done; no PR unless asked.
