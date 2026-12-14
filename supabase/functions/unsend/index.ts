// The customer unsent a message (Instagram): remove its text and file from the inbox.
// Auth: the same `Authorization: Bearer <integration key>` as the n8n function.
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return json({ error: 'unauthorized' }, 401);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const { data: businessId } = await db.rpc('resolve_integration_key', { p_hash: hash });
  if (!businessId) return json({ error: 'unauthorized' }, 401);

  const body = await req.json().catch(() => null);
  const id = body?.provider_message_id;
  if (body?.business_id !== businessId) return json({ error: 'business_mismatch' }, 403);
  if (typeof id !== 'string' || !id || id.length > 256) return json({ error: 'invalid_field' }, 422);

  const { data, error } = await db.rpc('unsend_message', { p_business: businessId, p_provider_message_id: id });
  if (error) {
    console.error('unsend_message failed:', error.message);
    return json({ error: 'internal_error' }, 500);
  }
  if (data.media_path) {
    const removed = await db.storage.from('chat-media').remove([data.media_path]);
    if (removed.error) console.error('media removal failed:', removed.error.message);
  }
  return json({ matched: data.matched });
});
