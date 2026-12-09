// The bot's own settings text for one business, for n8n.
// POST { "business_id": "<uuid>" } with `Authorization: Bearer <integration key>` (the same key the n8n function uses;
// it maps to exactly one business, and business_id must match it). Returns { "prompt": "<text>" }, empty when nothing
// has been saved. Kept separate from the `n8n` function so the live bot integration is not touched.
//
// Optional: add "phone_number_id": "<Cloud API id of the number the customer wrote to>" and the answer also carries
//   number_found   true when that number is registered for the business
//   product        'course' (default) or 'salesbot' (the bot that sells the Satuu AI bot itself)
//   number_prompt  the number's own full system prompt, or null when it has none
//   workspace      'satuu' (default) or 'jannat': which dashboard the number's chats belong to (n8n uses it for the hand-off text)
//   files          (jannat numbers) the active files from the dashboard Sources tab: [{ key, type, url, filename, label }]; the
//                  placeholder [[SOURCES_LIST]] in number_prompt is replaced by the matching list for the model;
//                  [[TODAY]] is replaced by today's date in Bishkek (YYYY-MM-DD)
// A caller that does not send phone_number_id gets exactly the old answer ({ prompt }).
import { createClient } from 'npm:@supabase/supabase-js@2';

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
  if (!m) return reply({ error: 'unauthorized' }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: 'bad_request' }, 400); }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: business, error } = await db.rpc('resolve_integration_key', { p_hash: await sha256Hex(m[1]) });
  if (error || !business) return reply({ error: 'unauthorized' }, 401);
  if (body?.business_id !== business) return reply({ error: 'business_mismatch' }, 403);

  const { data, error: e2 } = await db.rpc('get_bot_prompt', { p_business: business });
  if (e2) { console.error('get_bot_prompt failed:', e2.message); return reply({ error: 'server_error' }, 500); }
  const out: Record<string, unknown> = { prompt: typeof data === 'string' ? data : '' };

  const rawPhone = typeof body?.phone_number_id === 'number' ? String(body.phone_number_id) : typeof body?.phone_number_id === 'string' ? body.phone_number_id.trim() : '';
  if (rawPhone) {
    if (!/^[0-9]{5,25}$/.test(rawPhone)) return reply({ error: 'invalid_phone_number_id' }, 422);
    const { data: profile, error: e3 } = await db.rpc('get_number_profile', { p_business: business, p_phone: rawPhone });
    if (e3) { console.error('get_number_profile failed:', e3.message); return reply({ error: 'server_error' }, 500); }
    const found = profile?.found === true;
    out.number_found = found;
    out.product = found ? (profile.product ?? 'course') : 'course';
    out.number_prompt = found ? (profile.prompt_text ?? null) : null;
    // non-fatal: if this lookup fails the bot behaves exactly as before ('satuu')
    const { data: wn } = found
      ? await db.from('wa_numbers').select('id, workspace').eq('business_id', business).eq('phone_number_id', rawPhone).maybeSingle()
      : { data: null };
    out.workspace = wn?.workspace === 'jannat' ? 'jannat' : 'satuu';
    if (out.workspace === 'jannat' && wn?.id) {
      const { data: srcRows } = await db.from('hotel_sources').select('key, title, when_to_send, kind, file_name, url')
        .eq('wa_number_id', wn.id).eq('active', true).order('created_at', { ascending: true });
      const rows = srcRows ?? [];
      out.files = rows.map((r) => ({ key: r.key, type: r.kind, url: r.url, filename: r.file_name ?? undefined, label: r.title }));
      const list = rows.length
        ? rows.map((r) => `- [[FILE:${r.key}]] ${r.title}. ${r.when_to_send || ''}`.trim()).join('\n')
        : '(no files are uploaded right now: say honestly that you have nothing to send)';
      // today's date in Bishkek (YYYY-MM-DD) so the assistant knows which promotions are still valid
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Bishkek' });
      if (typeof out.number_prompt === 'string') out.number_prompt = out.number_prompt.replace('[[SOURCES_LIST]]', list).split('[[TODAY]]').join(today);
    }
  }
  return reply(out);
});
