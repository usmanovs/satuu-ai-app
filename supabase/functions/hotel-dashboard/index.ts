// Hotel dashboard data + (for private links only) replying. Access = a private link; the secret is hashed and checked in the database.
// Returns data for ONE WhatsApp number only: overview aggregates, the conversation list, a transcript, and (can_reply links)
// take over / hand back to the AI / send a reply. Sending goes through the same n8n workflow and checks as the main inbox:
// one send per idempotency key, a 24-hour window, nothing is sent unless n8n accepts it.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEND_TIMEOUT_MS = 10_000;
const SOURCE_BUCKET = 'hotel-sources';
const SOURCE_EXT = new Set(['jpg', 'jpeg', 'png', 'pdf']);

const ERRORS: Record<string, [number, string]> = {
  invalid_link: [401, 'invalid_link'],
  forbidden: [403, 'read_only'],
  not_found: [404, 'not_found'],
  not_human_handling: [409, 'not_human_handling'],
  window_closed: [422, 'window_closed'],
  invalid_text: [422, 'invalid_text'],
  invalid_idempotency_key: [422, 'invalid_request'],
  invalid_action: [422, 'invalid_request'],
  invalid_source: [422, 'invalid_source'],
};
function mapError(message: string): Response | null {
  const code = (message ?? '').trim();
  for (const k of Object.keys(ERRORS)) if (code.includes(k)) return reply({ error: ERRORS[k][1] }, ERRORS[k][0]);
  return null;
}

type Outcome = { status: 'accepted' } | { status: 'failed'; code: string; message: string } | { status: 'pending'; reason: string };
function classify(r: { httpStatus: number } | { networkError: string }): Outcome {
  if ('networkError' in r) return { status: 'pending', reason: `network:${r.networkError}` };
  const s = r.httpStatus;
  if (s >= 200 && s < 300) return { status: 'accepted' };
  if (s === 408 || s >= 500) return { status: 'pending', reason: `http_${s}` };
  return { status: 'failed', code: `n8n_http_${s}`, message: `n8n отклонил запрос (HTTP ${s})` };
}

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
    const convId = typeof body.conversation_id === 'string' ? body.conversation_id : '';

    // A page of one client (e.g. /kupuev) must never show another client's chats, even when it is given that client's
    // password or link: the page names its dashboard and the link's number must belong to that workspace.
    if (typeof body.dashboard === 'string' && body.dashboard !== '') {
      if (!/^[a-z]{2,30}$/.test(body.dashboard)) return reply({ error: 'invalid_link' }, 401);
      const { data: ln } = await db.from('hotel_dashboard_links').select('wa_numbers!inner(workspace)')
        .eq('token_hash', hash).is('revoked_at', null).maybeSingle();
      const ws = (ln as { wa_numbers?: { workspace?: string } } | null)?.wa_numbers?.workspace;
      if (ws !== body.dashboard) return reply({ error: 'invalid_link' }, 401);
    }

    // ---- Sources tab: files the team uploads for the bot to send ----
    if (action === 'sources') {
      const r = await db.rpc('hotel_sources_list', { p_token_hash: hash });
      if (r.error) return mapError(r.error.message) ?? reply({ error: 'internal_error' }, 500);
      return reply(r.data);
    }
    if (action === 'source_upload_url') {
      const chk = await db.rpc('hotel_sources_list', { p_token_hash: hash });
      if (chk.error) return mapError(chk.error.message) ?? reply({ error: 'internal_error' }, 500);
      if (!(chk.data as { can_manage: boolean }).can_manage) return reply({ error: 'read_only' }, 403);
      const ext = typeof body.ext === 'string' ? body.ext.toLowerCase() : '';
      if (!SOURCE_EXT.has(ext)) return reply({ error: 'invalid_source' }, 422);
      const path = `u/${crypto.randomUUID()}/file.${ext}`;
      const up = await db.storage.from(SOURCE_BUCKET).createSignedUploadUrl(path);
      if (up.error || !up.data) { console.error('createSignedUploadUrl failed:', up.error?.message); return reply({ error: 'internal_error' }, 500); }
      return reply({ path, signed_url: up.data.signedUrl });
    }
    if (action === 'source_add') {
      const path = typeof body.path === 'string' ? body.path : '';
      const m = /^u\/[0-9a-f-]{36}\/file\.(jpg|jpeg|png|pdf)$/.exec(path);
      if (!m) return reply({ error: 'invalid_source' }, 422);
      const kind = m[1] === 'pdf' ? 'document' : 'image';
      const fileUrl = `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/${SOURCE_BUCKET}/${path}`;
      const head = await fetch(fileUrl, { method: 'HEAD' });
      if (!head.ok) return reply({ error: 'invalid_source' }, 422);
      const size = Number(head.headers.get('content-length') ?? 0);
      const maxBytes = kind === 'image' ? 5 * 1024 * 1024 : 16 * 1024 * 1024;
      if (size > maxBytes) {
        await db.storage.from(SOURCE_BUCKET).remove([path]);
        return reply({ error: 'file_too_large' }, 422);
      }
      const rawName = typeof body.file_name === 'string' ? body.file_name.replace(/[\r\n]/g, ' ').slice(0, 120) : '';
      const sourceKey = 'f' + Array.from(crypto.getRandomValues(new Uint8Array(4))).map((b) => b.toString(16).padStart(2, '0')).join('');
      const r = await db.rpc('hotel_source_add', {
        p_token_hash: hash, p_key: sourceKey, p_title: typeof body.title === 'string' ? body.title : '',
        p_when: typeof body.when_to_send === 'string' ? body.when_to_send : '', p_kind: kind, p_file_name: rawName || null, p_url: fileUrl, p_size: size || null,
        p_added_by: typeof body.added_by === 'string' ? body.added_by.replace(/[\r\n]/g, ' ').trim().slice(0, 60) : '',
      });
      if (r.error) { await db.storage.from(SOURCE_BUCKET).remove([path]); return mapError(r.error.message) ?? reply({ error: 'internal_error' }, 500); }
      return reply(r.data);
    }
    if (action === 'source_update') {
      const id = typeof body.id === 'string' ? body.id : '';
      if (!UUID.test(id)) return reply({ error: 'invalid_request' }, 422);
      const r = await db.rpc('hotel_source_update', {
        p_token_hash: hash, p_id: id, p_title: typeof body.title === 'string' ? body.title : null,
        p_when: typeof body.when_to_send === 'string' ? body.when_to_send : null, p_active: typeof body.active === 'boolean' ? body.active : null,
      });
      if (r.error) return mapError(r.error.message) ?? reply({ error: 'internal_error' }, 500);
      return reply(r.data);
    }
    if (action === 'source_delete') {
      const id = typeof body.id === 'string' ? body.id : '';
      if (!UUID.test(id)) return reply({ error: 'invalid_request' }, 422);
      const r = await db.rpc('hotel_source_delete', { p_token_hash: hash, p_id: id });
      if (r.error) return mapError(r.error.message) ?? reply({ error: 'internal_error' }, 500);
      const url = (r.data as { url?: string }).url ?? '';
      const marker = `/storage/v1/object/public/${SOURCE_BUCKET}/`;
      const at = url.indexOf(marker);
      if (at >= 0) await db.storage.from(SOURCE_BUCKET).remove([decodeURIComponent(url.slice(at + marker.length))]);
      return reply({ ok: true });
    }

    let result;
    if (action === 'overview') {
      result = await db.rpc('hotel_dashboard', { p_token_hash: hash, p_days: Number.isInteger(body.days) ? body.days : 30 });
    } else if (action === 'conversations') {
      result = await db.rpc('hotel_conversations', { p_token_hash: hash, p_limit: 100 });
    } else if (action === 'enrollees') {
      // school links only (an empty list for others): children whose waiting-list form the bot collected in the chat
      result = await db.rpc('hotel_enrollees', { p_token_hash: hash });
    } else if (action === 'conversation') {
      if (!UUID.test(convId)) return reply({ error: 'invalid_request' }, 422);
      result = await db.rpc('hotel_conversation_messages', { p_token_hash: hash, p_conv: convId });
    } else if (action === 'takeover' || action === 'resume') {
      if (!UUID.test(convId)) return reply({ error: 'invalid_request' }, 422);
      result = await db.rpc('hotel_set_state', { p_token_hash: hash, p_conv: convId, p_action: action });
    } else if (action === 'send') {
      const text = typeof body.text === 'string' ? body.text : '';
      const idem = typeof body.idempotency_key === 'string' ? body.idempotency_key : '';
      if (!UUID.test(convId) || !UUID.test(idem)) return reply({ error: 'invalid_request' }, 422);
      if (!text.trim() || text.length > 4096) return reply({ error: 'invalid_text' }, 422);

      const url = Deno.env.get('N8N_SEND_WEBHOOK_URL') ?? '';
      const secret = Deno.env.get('N8N_SEND_WEBHOOK_SECRET') ?? '';
      if (!url.startsWith('https://') || !secret) return reply({ error: 'not_connected' }, 503);

      const made = await db.rpc('hotel_create_reply', { p_token_hash: hash, p_conv: convId, p_key: idem, p_text: text });
      if (made.error) {
        const mapped = mapError(made.error.message);
        if (mapped) return mapped;
        console.error('hotel_create_reply failed:', made.error.message);
        return reply({ error: 'internal_error' }, 500);
      }
      const c = made.data as { created: boolean; message: Record<string, unknown>; wa_id: string; business_id: string };
      // Same key => what we already have. NEVER send twice.
      if (!c.created) return reply({ ok: c.message.status !== 'failed', created: false, status: c.message.status });

      let outcome: Outcome = classify({ networkError: 'not_attempted' });
      try {
        const res = await fetch(url, {
          method: 'POST',
          redirect: 'manual', // a redirect could replay the POST elsewhere
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}`, 'Idempotency-Key': idem },
          body: JSON.stringify({
            event: 'human_reply', business_id: c.business_id, message_id: c.message.id, idempotency_key: idem,
            to: c.wa_id, type: 'text', text: c.message.body, template: null, requested_by: null, requested_at: new Date().toISOString(),
          }),
        });
        await res.body?.cancel();
        outcome = classify({ httpStatus: res.status });
      } catch (e) {
        outcome = classify({ networkError: e instanceof Error ? e.name : 'unknown' });
      }

      if (outcome.status === 'accepted' || outcome.status === 'failed') {
        const rec = await db.rpc('record_manager_outcome', {
          p_business: c.business_id, p_idempotency_key: idem, p_status: outcome.status,
          p_error_code: outcome.status === 'failed' ? outcome.code : null,
          p_error_message: outcome.status === 'failed' ? outcome.message : null,
        });
        if (rec.error) console.error('record_manager_outcome failed:', rec.error.message);
        return reply({ ok: outcome.status === 'accepted', created: true, status: outcome.status }, outcome.status === 'accepted' ? 200 : 502);
      }
      // Unknown result: left pending on purpose, no automatic retry.
      console.error('hotel send unconfirmed:', outcome.reason);
      return reply({ ok: false, created: true, status: 'pending', unconfirmed: true }, 202);
    } else {
      return reply({ error: 'invalid_request' }, 422);
    }

    const { data, error } = result;
    if (error) {
      const mapped = mapError(error.message ?? '');
      if (mapped) return mapped;
      console.error('hotel-dashboard rpc failed:', error.message);
      return reply({ error: 'internal_error' }, 500);
    }
    return reply(data);
  } catch (e) {
    console.error('hotel-dashboard error:', e);
    return reply({ error: 'internal_error' }, 500);
  }
});
