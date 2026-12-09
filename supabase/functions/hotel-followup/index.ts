// Follow-ups for hotel (Jannat) guests, for n8n workflow "11. Follow-up: Hotel Guests".
// POST with `Authorization: Bearer <integration key>` (the same key the bot-prompt function uses).
//   { business_id, action: 'candidates', limit?, test? }          -> { candidates: [...] }
//   { business_id, action: 'claim', conversation_id, stage }       -> { claimed: boolean }   (stage 1, 2 or 3 = template touch)
// A separate function on purpose: the live `n8n` integration function is not touched.
import { createClient } from 'npm:@supabase/supabase-js@2';

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  if (body.action === 'candidates') {
    const limit = typeof body.limit === 'number' ? Math.max(1, Math.min(30, Math.floor(body.limit))) : 10;
    const { data, error: e } = await db.rpc('hotel_followup_candidates', { p_business: business, p_limit: limit, p_test: body.test === true });
    if (e) { console.error('hotel_followup_candidates failed:', e.message); return reply({ error: 'server_error' }, 500); }
    return reply({ candidates: data ?? [] });
  }
  if (body.action === 'claim') {
    const conv = typeof body.conversation_id === 'string' ? body.conversation_id : '';
    const stage = body.stage === 1 || body.stage === 2 || body.stage === 3 ? body.stage : 0;
    if (!UUID.test(conv) || !stage) return reply({ error: 'invalid_request' }, 422);
    const { data, error: e } = await db.rpc('hotel_followup_claim', { p_business: business, p_conversation: conv, p_stage: stage });
    if (e) { console.error('hotel_followup_claim failed:', e.message); return reply({ error: 'server_error' }, 500); }
    return reply({ claimed: data === true });
  }
  return reply({ error: 'invalid_action' }, 422);
});
