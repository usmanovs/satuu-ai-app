// Read-only hotel dashboard data. Access = a private link (the secret is hashed and checked in the database).
// Returns aggregates for ONE WhatsApp number; nothing else is reachable through it.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const key = typeof body.key === 'string' ? body.key.trim() : '';
    if (!/^[0-9a-f]{32,64}$/.test(key)) return reply({ error: 'invalid_link' }, 401);
    const days = Number.isInteger(body.days) ? body.days : 30;
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.rpc('hotel_dashboard', { p_token_hash: await sha256Hex(key), p_days: days });
    if (error) {
      if ((error.message ?? '').includes('invalid_link')) return reply({ error: 'invalid_link' }, 401);
      console.error('hotel_dashboard failed:', error.message);
      return reply({ error: 'internal_error' }, 500);
    }
    return reply(data);
  } catch (e) {
    console.error('hotel-dashboard error:', e);
    return reply({ error: 'internal_error' }, 500);
  }
});
