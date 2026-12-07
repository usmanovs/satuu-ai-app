// Read-only hotel dashboard data. Access = a private link (the secret is hashed and checked in the database).
// Returns data for ONE WhatsApp number only: overview aggregates, the conversation list and a single transcript.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const key = typeof body.key === 'string' ? body.key.trim().toLowerCase() : '';
    if (!/^[0-9a-f]{8,64}$/.test(key)) return reply({ error: 'invalid_link' }, 401);
    const hash = await sha256Hex(key);
    const action = typeof body.action === 'string' ? body.action : 'overview';
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    let result;
    if (action === 'overview') {
      result = await db.rpc('hotel_dashboard', { p_token_hash: hash, p_days: Number.isInteger(body.days) ? body.days : 30 });
    } else if (action === 'conversations') {
      result = await db.rpc('hotel_conversations', { p_token_hash: hash, p_limit: 100 });
    } else if (action === 'conversation') {
      const id = typeof body.conversation_id === 'string' ? body.conversation_id : '';
      if (!UUID.test(id)) return reply({ error: 'invalid_request' }, 422);
      result = await db.rpc('hotel_conversation_messages', { p_token_hash: hash, p_conv: id });
    } else {
      return reply({ error: 'invalid_request' }, 422);
    }

    const { data, error } = result;
    if (error) {
      const m = error.message ?? '';
      if (m.includes('invalid_link')) return reply({ error: 'invalid_link' }, 401);
      if (m.includes('not_found')) return reply({ error: 'not_found' }, 404);
      console.error('hotel-dashboard rpc failed:', m);
      return reply({ error: 'internal_error' }, 500);
    }
    return reply(data);
  } catch (e) {
    console.error('hotel-dashboard error:', e);
    return reply({ error: 'internal_error' }, 500);
  }
});
