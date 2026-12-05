#!/usr/bin/env node
// One-time Meta setup for a new WhatsApp Cloud API number:
//   a) POST /{phone_number_id}/register        { messaging_product: "whatsapp", pin }
//   b) POST /{waba_id}/subscribed_apps         (subscribes the Meta app to the WABA's webhooks)
// then two read-only checks (GET subscribed_apps, GET the number's status).
//
// DRY RUN by default: prints what it WOULD call and never contacts Meta. Nothing is sent without --confirm.
//
//   WA_ACCESS_TOKEN=... WA_555_PIN=123456 node scripts/register-whatsapp-number.mjs            # dry run
//   WA_ACCESS_TOKEN=... WA_555_PIN=123456 node scripts/register-whatsapp-number.mjs --confirm  # really call Meta
//
// Environment (names only; values are never printed):
//   WA_ACCESS_TOKEN   system-user access token (the same one n8n uses). Override the variable name with
//                     --token-env NAME if yours is called something else.
//   WA_555_PIN        the 6-digit two-step-verification PIN you choose for the number (override with --pin-env).
// Optional (defaults are the Satuu AI number):
//   PHONE_NUMBER_ID=1464154476788690   WABA_ID=1176806458137989   GRAPH_VERSION=v23.0
// (v23.0 is the version the live n8n workflows call; override with GRAPH_VERSION if Meta asks for a newer one.)
//
// Expected: both POSTs answer {"success": true}. The number can only be registered once its display name
// is approved and it is verified in WhatsApp Manager; Meta's error text is printed as-is if not.

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const confirm = flag('--confirm');
const tokenEnv = opt('--token-env', 'WA_ACCESS_TOKEN');
const pinEnv = opt('--pin-env', 'WA_555_PIN');
const version = process.env.GRAPH_VERSION || 'v23.0';
const phoneNumberId = process.env.PHONE_NUMBER_ID || '1464154476788690';
const wabaId = process.env.WABA_ID || '1176806458137989';
const base = `https://graph.facebook.com/${version}`;

const token = process.env[tokenEnv];
const pin = process.env[pinEnv];

const problems = [];
if (!token) problems.push(`environment variable ${tokenEnv} is not set (system-user access token)`);
if (!pin) problems.push(`environment variable ${pinEnv} is not set (6-digit PIN)`);
else if (!/^\d{6}$/.test(pin)) problems.push(`${pinEnv} must be exactly 6 digits`);
if (!/^\d{5,25}$/.test(phoneNumberId)) problems.push('PHONE_NUMBER_ID must be digits');
if (!/^\d{5,25}$/.test(wabaId)) problems.push('WABA_ID must be digits');
if (problems.length) {
  console.error('Cannot continue:\n - ' + problems.join('\n - '));
  process.exit(2);
}

const redact = (text) => (token ? String(text).split(token).join('***') : String(text));

async function call(method, path, body) {
  const url = `${base}/${path}`;
  const shownBody = body ? JSON.stringify({ ...body, ...(body.pin ? { pin: '******' } : {}) }) : '';
  console.log(`\n${method} ${url} ${shownBody}`);
  if (!confirm) {
    console.log('  (dry run: not sent)');
    return null;
  }
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  console.log(`  -> HTTP ${res.status} ${redact(text)}`);
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}

const ok = (r) => r && r.status === 200 && r.json && r.json.success === true;

console.log(`Graph API ${version} | number ${phoneNumberId} | WABA ${wabaId} | ${confirm ? 'LIVE (--confirm)' : 'DRY RUN'}`);

const reg = await call('POST', `${phoneNumberId}/register`, { messaging_product: 'whatsapp', pin });
const sub = await call('POST', `${wabaId}/subscribed_apps`);

// read-only checks after the two POSTs (skipped in a dry run, which never contacts Meta)
await call('GET', `${wabaId}/subscribed_apps`);
await call('GET', `${phoneNumberId}?fields=display_phone_number,verified_name,code_verification_status,quality_rating,platform_type,status`);

if (!confirm) {
  console.log('\nDry run finished. Re-run with --confirm to register and subscribe.');
} else if (ok(reg) && ok(sub)) {
  console.log('\nOK: number registered and WABA subscribed.');
} else {
  console.log('\nNot fully successful: read the Meta errors above. Nothing is retried automatically.');
  process.exitCode = 1;
}
