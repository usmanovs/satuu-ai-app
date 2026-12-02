// Setup assistant for the bot settings page.
//   mode "tune": the account manager or the client says in plain words what to change; the model returns the complete new
//                settings plus a short reply and a one-line summary. Nothing is saved here: the page shows the change and
//                the person applies and saves it (saving goes through save_bot_settings, which counts the change).
//   mode "test": the model plays the sales assistant with the draft settings so the person can chat with it as a customer.
// Auth: the caller's Supabase JWT. The caller must be an owner or director of business_id (checked by get_bot_settings).
// Needs the secret ANTHROPIC_API_KEY (Supabase -> Edge Functions -> Secrets). Optional: BOT_ASSISTANT_MODEL.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODEL = Deno.env.get('BOT_ASSISTANT_MODEL') ?? 'claude-sonnet-5-5';
const MAX_MESSAGES = 20;
const MAX_CHARS = 4000;

type Msg = { role: 'user' | 'assistant'; content: string };

function cleanMessages(v: unknown): Msg[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_MESSAGES) return null;
  const out: Msg[] = [];
  for (const m of v) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null;
    const content = m.content.trim().slice(0, MAX_CHARS);
    if (!content) return null;
    out.push({ role: m.role, content });
  }
  // the conversation must start with, and end on, the person's message
  if (out[0].role !== 'user' || out[out.length - 1].role !== 'user') return null;
  return out;
}

const str = { type: 'string' };
const SETTINGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['business', 'assistant', 'offers', 'faq', 'handoff', 'rules', 'notes'],
  properties: {
    business: { type: 'object', additionalProperties: false, required: ['name', 'about', 'address', 'hours', 'contact'],
      properties: { name: str, about: str, address: str, hours: str, contact: str } },
    assistant: { type: 'object', additionalProperties: false, required: ['name', 'tone', 'emoji', 'length', 'languages'],
      properties: { name: str, tone: { type: 'string', enum: ['friendly', 'formal', 'short'] }, emoji: { type: 'boolean' },
        length: { type: 'string', enum: ['short', 'medium'] }, languages: str } },
    offers: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'price', 'details'],
      properties: { name: str, price: str, details: str } } },
    faq: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['q', 'a'], properties: { q: str, a: str } } },
    handoff: { type: 'object', additionalProperties: false, required: ['triggers', 'contact', 'afterHours'],
      properties: { triggers: str, contact: str, afterHours: str } },
    rules: { type: 'object', additionalProperties: false, required: ['always', 'never'], properties: { always: str, never: str } },
    notes: str,
  },
};

const TUNE_SYSTEM = `You help set up a WhatsApp sales assistant (the "bot") for a business. The person talking to you is the account manager or the business owner. They describe in plain language how the bot should change, and you edit the bot's settings.

The settings are a JSON object with these parts:
- business: name, about, address, hours, contact (facts the bot may tell customers)
- assistant: name, tone (friendly | formal | short), emoji (true/false), length (short | medium), languages
- offers: list of {name, price, details} (the only prices the bot may quote)
- faq: list of {q, a} (approved answers to common questions)
- handoff: triggers (one case per line: when to call a person), contact (who will contact the customer), afterHours (what to say outside working hours)
- rules: always and never (one rule per line)
- notes: anything else the bot should know

How to work:
- Always answer by calling the respond tool.
- Change only what the person asked for. Copy every other field exactly as it is.
- Never invent facts, prices, hours, addresses, phone numbers or promises. If something needed is missing, ask a short question and set settings to null.
- If the person only asks a question or the request is unclear, answer or ask, and set settings to null.
- Keep entries short and clear. Write them in the language the business uses for customers (Russian unless the settings show otherwise). Write your reply to the person in Russian, in one to three short sentences saying what you changed or what you need to know.
- The bot must always say honestly that it is an AI assistant and must respect opt-outs and privacy. Do not add rules that make it claim to be human, pressure customers, invent discounts or hide information customers ask for. If asked to, explain briefly why you did not, and offer an alternative.
- summary: one short line (up to 100 characters, in Russian) naming the change, for the change history. Use an empty string when settings is null.`;

const TEST_SYSTEM = `You are playing the WhatsApp sales assistant of a business, so that the business can try it before customers do. Reply exactly as the assistant would reply to a customer, using only the settings below. Never mention that this is a test or that you have settings.

General rules, which the settings below refine:
- You are an AI assistant. Say so honestly if asked, and never claim to be a person.
- Quote only prices that are listed. If a price, hour or fact is not in the settings, say you will check or pass the chat to a person, and do not guess.
- Keep replies short, in the customer's language, and ask one clear question at the end when it helps the conversation move on.
- Respect it if the customer says stop.`;

async function callAnthropic(body: Record<string, unknown>): Promise<any> {
  const key = Deno.env.get('ANTHROPIC_API_KEY');
  if (!key) throw { status: 503, code: 'not_configured' };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 55_000);
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, ...body }),
    });
    if (!r.ok) { console.error('anthropic', r.status, (await r.text()).slice(0, 300)); throw { status: 502, code: 'ai_failed' }; }
    return await r.json();
  } catch (e) {
    if ((e as { code?: string })?.code) throw e;
    throw { status: 504, code: 'ai_timeout' };
  } finally { clearTimeout(t); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  try {
    const auth = req.headers.get('authorization') ?? '';
    if (!auth.toLowerCase().startsWith('bearer ')) return reply({ error: 'unauthorized' }, 401);
    let body: Record<string, any>;
    try { body = await req.json(); } catch { return reply({ error: 'bad_request' }, 400); }

    const businessId = typeof body.business_id === 'string' ? body.business_id : '';
    if (!UUID.test(businessId)) return reply({ error: 'bad_request' }, 400);
    const mode = body.mode;
    if (mode !== 'tune' && mode !== 'test') return reply({ error: 'bad_request' }, 400);
    const messages = cleanMessages(body.messages);
    if (!messages) return reply({ error: 'bad_request' }, 400);

    // Who is calling: the caller's own token, so the database applies the owner/director check.
    const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: accessError } = await user.rpc('get_bot_settings', { p_business: businessId });
    if (accessError) return reply({ error: 'forbidden' }, 403);

    if (mode === 'tune') {
      const settings = body.settings;
      if (!settings || typeof settings !== 'object' || JSON.stringify(settings).length > 60_000) return reply({ error: 'bad_request' }, 400);
      const data = await callAnthropic({
        max_tokens: 4000,
        system: `${TUNE_SYSTEM}\n\nCurrent settings:\n${JSON.stringify(settings)}`,
        messages,
        tools: [{
          name: 'respond',
          description: 'Reply to the person and, when they asked for a change, return the complete new settings.',
          input_schema: {
            type: 'object', additionalProperties: false, required: ['reply', 'settings', 'summary'],
            properties: { reply: { type: 'string' }, summary: { type: 'string' }, settings: { anyOf: [SETTINGS_SCHEMA, { type: 'null' }] } },
          },
        }],
      });
      // Some models do not accept a forced tool choice, so the tool is offered and the prompt asks for it. If the model
      // answers in plain text instead, that text is shown as the reply and nothing is changed.
      const block = (data.content ?? []).find((b: any) => b.type === 'tool_use');
      const input = block?.input;
      if (!input || typeof input.reply !== 'string') {
        const text = (data.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
        if (!text) return reply({ error: 'ai_failed' }, 502);
        return reply({ reply: text, summary: '', settings: null });
      }
      return reply({ reply: input.reply, summary: typeof input.summary === 'string' ? input.summary.slice(0, 300) : '', settings: input.settings ?? null });
    }

    const promptText = typeof body.prompt_text === 'string' ? body.prompt_text.slice(0, 30_000) : '';
    const data = await callAnthropic({
      max_tokens: 600,
      system: `${TEST_SYSTEM}\n\n${promptText || '(No settings have been filled in yet. Say you are an AI assistant and that you can only pass the chat to a person.)'}`,
      messages,
    });
    const text = (data.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
    if (!text) return reply({ error: 'ai_failed' }, 502);
    return reply({ reply: text });
  } catch (e) {
    const x = e as { status?: number; code?: string };
    if (x?.code) return reply({ error: x.code }, x.status ?? 500);
    console.error('bot-assistant failed', e);
    return reply({ error: 'server_error' }, 500);
  }
});
