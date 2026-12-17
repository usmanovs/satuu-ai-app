// A client tunes its own WhatsApp bot from its private dashboard link (first client: YRYS WEAR, /yrys -> tab «Бот»).
// Access = the same private link as the dashboard (hotel_dashboard_links, only the SHA-256 of the secret is stored), and the
// link must have can_tune. The bot's instructions are the number's prompt (wa_number_prompts.prompt_text), which n8n reads
// on every reply, so a saved change is live on the next customer message.
//   get      -> { prompt, history: [{ id, summary, author, source, created_at }] }
//   tune     { messages, prompt }  the owner says in plain words what to change; the model returns exact text edits,
//            which are applied here to the draft. Nothing is saved. -> { reply, summary, prompt | null }
//   test     { messages, prompt }  the model plays the bot with the draft, so the owner can chat with it as a customer.
//   save     { prompt, summary, author }  saves the draft and records it in wa_number_prompt_history.
//   restore  { id, author }  makes an earlier version live again (recorded as a new history entry).
//   media    { message_id }  a 10-minute signed link to a customer's photo in this number's chats (any valid link, no can_tune).
// AI: OpenAI through n8n workflow 12 "Client Bot AI (OpenAI proxy)" (the n8n OpenAI credential; the Anthropic account had no
// credit on 2026-12-17). The shared header secret is app_secrets.client_bot_proxy_secret. Optional: CLIENT_BOT_MODEL.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL = Deno.env.get('CLIENT_BOT_MODEL') ?? 'gpt-5.4-mini';
const PROXY_URL = 'https://getforce.app.n8n.cloud/webhook/client-bot-ai';
const MAX_PROMPT = 20_000;
const MIN_PROMPT = 500;
const MARKER = '[[NEED_MANAGER]]';

type Msg = { role: 'user' | 'assistant'; content: string };
function cleanMessages(v: unknown): Msg[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 30) return null;
  const out: Msg[] = [];
  for (const m of v) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null;
    const content = m.content.trim().slice(0, 4000);
    if (!content) return null;
    out.push({ role: m.role, content });
  }
  if (out[0].role !== 'user' || out[out.length - 1].role !== 'user') return null;
  return out;
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Why a prompt may not be saved, or null when it is fine. */
function promptProblem(p: string): string | null {
  if (p.length < MIN_PROMPT) return 'too_short';
  if (p.length > MAX_PROMPT) return 'too_long';
  if (!p.includes(MARKER)) return 'marker_missing';
  return null;
}

const TUNE_SYSTEM = `You help a shop owner adjust the instructions of their WhatsApp sales bot. The owner writes to you in plain words (usually Russian or Kyrgyz) what the bot should know or do differently. You change the instructions by returning exact text edits.

How to work:
- Always answer by calling the respond function.
- Make only the change the owner asked for. Keep everything else exactly as it is.
- Each edit replaces one piece of the current instructions: "find" must be copied character for character from the current instructions and must occur there exactly once (include a few surrounding words if needed); "replace" is the new text. To add something, find the line it belongs after and replace it with that line plus the new text. To delete, replace with an empty string.
- Write new text in the same language and style as the surrounding instructions, in the right section (prices in the price list, facts in WHAT YOU KNOW, and so on). Quote prices, addresses and phone numbers exactly as the owner gave them.
- Never invent facts, prices, discounts, hours, addresses or phone numbers. If something needed is missing or the request is unclear, ask one short question and return edits as null.
- If the owner only asks a question (for example what the bot says about delivery), answer from the instructions and return edits as null.
- Never remove or weaken: the ${MARKER} marker and the hand-over rules, the rule that the bot is honest that it is an automatic assistant, the rules against inventing prices or stock, against pressure and against asking for card numbers or passwords. If asked to, explain briefly why not and offer an alternative.
- reply: one to three short sentences to the owner, in the language the owner wrote in, saying what you changed or what you need to know.
- summary: one short line (up to 100 characters, in Russian) naming the change for the change history; an empty string when edits is null.`;

const TEST_SYSTEM_PREFIX = `This is a test chat: the shop owner writes to you as a customer to check how you answer. Answer exactly as you would answer a real customer on WhatsApp, following the instructions below. Never mention this test. If your answer would carry the hand-over marker, write it at the end as usual.\n\n`;

type Db = ReturnType<typeof createClient>;
/** One OpenAI chat-completions call through the n8n proxy. Returns the first choice's message. */
async function callOpenAI(db: Db, request: Record<string, unknown>): Promise<any> {
  const { data: sec } = await db.from('app_secrets').select('value').eq('name', 'client_bot_proxy_secret').maybeSingle();
  if (!sec?.value) throw { status: 503, code: 'not_configured' };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 58_000);
  try {
    const r = await fetch(PROXY_URL, {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-proxy-secret': sec.value },
      body: JSON.stringify({ request: { model: MODEL, ...request } }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.status !== 200) { console.error('openai proxy', r.status, JSON.stringify(j).slice(0, 300)); throw { status: 502, code: 'ai_failed' }; }
    const msg = j.body?.choices?.[0]?.message;
    if (!msg) throw { status: 502, code: 'ai_failed' };
    return msg;
  } catch (e) {
    if ((e as { code?: string })?.code) throw e;
    throw { status: 504, code: 'ai_timeout' };
  } finally { clearTimeout(t); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const key = typeof body.key === 'string' ? body.key.trim().toLowerCase() : '';
    if (!/^[0-9a-f]{8,64}$/.test(key)) return reply({ error: 'invalid_link' }, 401);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: link } = await db.from('hotel_dashboard_links').select('id, wa_number_id, can_tune, shows_from')
      .eq('token_hash', await sha256Hex(key)).is('revoked_at', null).maybeSingle();
    if (!link) return reply({ error: 'invalid_link' }, 401);
    const num = link.wa_number_id as string;
    const action = typeof body.action === 'string' ? body.action : 'get';

    if (action === 'media') {
      const mid = typeof body.message_id === 'string' ? body.message_id : '';
      if (!UUID.test(mid)) return reply({ error: 'invalid_request' }, 422);
      const { data: m } = await db.from('messages').select('media_path, media_mime, created_at, conversations!inner(wa_number_id)')
        .eq('id', mid).eq('conversations.wa_number_id', num).maybeSingle();
      if (!m?.media_path || (link.shows_from && new Date(m.created_at) < new Date(link.shows_from))) return reply({ error: 'not_found' }, 404);
      const signed = await db.storage.from('chat-media').createSignedUrl(m.media_path, 600);
      if (signed.error || !signed.data) return reply({ error: 'not_found' }, 404);
      return reply({ url: signed.data.signedUrl, mime: m.media_mime });
    }

    if (!link.can_tune) return reply({ error: 'read_only' }, 403);
    const author = typeof body.author === 'string' ? body.author.replace(/[\r\n]/g, ' ').trim().slice(0, 60) : '';

    async function current(): Promise<{ prompt: string; business_id: string } | null> {
      const { data } = await db.from('wa_number_prompts').select('prompt_text, business_id').eq('wa_number_id', num).maybeSingle();
      return data ? { prompt: data.prompt_text ?? '', business_id: data.business_id } : null;
    }
    async function store(prompt: string, summary: string, source: 'dashboard' | 'restore') {
      const cur = await current();
      if (!cur) throw { status: 404, code: 'not_found' };
      const up = await db.from('wa_number_prompts').update({ prompt_text: prompt, updated_at: new Date().toISOString() }).eq('wa_number_id', num);
      if (up.error) throw { status: 500, code: 'save_failed' };
      await db.from('wa_number_prompt_history').insert({ wa_number_id: num, prompt_text: prompt, summary: summary.slice(0, 300), author, source });
    }
    async function history() {
      const { data } = await db.from('wa_number_prompt_history').select('id, summary, author, source, created_at')
        .eq('wa_number_id', num).order('created_at', { ascending: false }).limit(30);
      return data ?? [];
    }

    if (action === 'get') {
      const cur = await current();
      if (!cur) return reply({ error: 'not_found' }, 404);
      return reply({ prompt: cur.prompt, history: await history() });
    }

    if (action === 'save') {
      const prompt = typeof body.prompt === 'string' ? body.prompt.replace(/\r\n/g, '\n').trim() : '';
      const problem = promptProblem(prompt);
      if (problem) return reply({ error: problem }, 422);
      const summary = typeof body.summary === 'string' && body.summary.trim() ? body.summary.trim() : 'Изменения из панели';
      await store(prompt, summary, 'dashboard');
      return reply({ ok: true, history: await history() });
    }

    if (action === 'restore') {
      const id = typeof body.id === 'string' ? body.id : '';
      if (!UUID.test(id)) return reply({ error: 'invalid_request' }, 422);
      const { data: h } = await db.from('wa_number_prompt_history').select('prompt_text, created_at').eq('id', id).eq('wa_number_id', num).maybeSingle();
      if (!h) return reply({ error: 'not_found' }, 404);
      const when = new Date(h.created_at).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      await store(h.prompt_text, `Возвращена версия от ${when}`, 'restore');
      return reply({ ok: true, prompt: h.prompt_text, history: await history() });
    }

    if (action === 'tune' || action === 'test') {
      const messages = cleanMessages(body.messages);
      const draft = typeof body.prompt === 'string' ? body.prompt.replace(/\r\n/g, '\n') : '';
      if (!messages || !draft || draft.length > MAX_PROMPT) return reply({ error: 'invalid_request' }, 422);

      if (action === 'test') {
        const msg = await callOpenAI(db, { max_completion_tokens: 2000, messages: [{ role: 'system', content: TEST_SYSTEM_PREFIX + draft }, ...messages] });
        const text = String(msg.content ?? '').trim();
        if (!text) return reply({ error: 'ai_failed' }, 502);
        const handover = text.includes(MARKER);
        return reply({ reply: text.split(MARKER).join('').trim(), handover });
      }

      const msg = await callOpenAI(db, {
        max_completion_tokens: 6000,
        messages: [{ role: 'system', content: `${TUNE_SYSTEM}\n\nCurrent instructions of the bot (between the lines):\n-----\n${draft}\n-----` }, ...messages],
        tools: [{
          type: 'function',
          function: {
            name: 'respond',
            description: 'Reply to the owner and, when they asked for a change, return the exact text edits (edits = null when nothing changes).',
            parameters: {
              type: 'object', additionalProperties: false, required: ['reply', 'summary', 'edits'],
              properties: {
                reply: { type: 'string' },
                summary: { type: 'string' },
                edits: { anyOf: [{ type: 'null' }, { type: 'array', items: { type: 'object', additionalProperties: false, required: ['find', 'replace'], properties: { find: { type: 'string' }, replace: { type: 'string' } } } }] },
              },
            },
          },
        }],
        tool_choice: { type: 'function', function: { name: 'respond' } },
      });
      let input: any = null;
      try { input = JSON.parse(msg.tool_calls?.[0]?.function?.arguments ?? 'null'); } catch { input = null; }
      if (!input || typeof input.reply !== 'string') {
        const text = String(msg.content ?? '').trim();
        if (!text) return reply({ error: 'ai_failed' }, 502);
        return reply({ reply: text, summary: '', prompt: null });
      }
      const edits = Array.isArray(input.edits) ? input.edits : null;
      if (!edits || edits.length === 0) return reply({ reply: input.reply, summary: '', prompt: null });
      let next = draft;
      for (const e of edits) {
        const find = typeof e?.find === 'string' ? e.find : '';
        const rep = typeof e?.replace === 'string' ? e.replace : '';
        if (!find || next.split(find).length !== 2) {
          return reply({ reply: 'Не получилось точно применить изменение. Попробуйте сформулировать иначе или короче.', summary: '', prompt: null });
        }
        next = next.replace(find, () => rep);
      }
      const problem = promptProblem(next.trim());
      if (problem) return reply({ reply: 'Это изменение убрало бы важную часть инструкций, поэтому я его не применил. Сформулируйте, пожалуйста, иначе.', summary: '', prompt: null });
      return reply({ reply: input.reply, summary: typeof input.summary === 'string' ? input.summary.slice(0, 300) : '', prompt: next.trim() });
    }

    return reply({ error: 'invalid_request' }, 422);
  } catch (e) {
    const x = e as { status?: number; code?: string };
    if (x?.code) return reply({ error: x.code }, x.status ?? 500);
    console.error('client-bot failed', e);
    return reply({ error: 'server_error' }, 500);
  }
});
