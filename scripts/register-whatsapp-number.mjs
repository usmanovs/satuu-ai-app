#!/usr/bin/env node
// Register a WhatsApp Cloud API number and subscribe the app to its WABA. Reusable for any customer number.
//
//   node scripts/register-whatsapp-number.mjs <phone_number_id> <waba_id> [--pin-env NAME] [--token-env NAME] [--confirm]
//
// Steps (the first two change things; the last two only read):
//   1) POST /{phone_number_id}/register      { messaging_product: "whatsapp", pin }
//   2) POST /{waba_id}/subscribed_apps       (subscribes the Meta app to the WABA's webhooks)
//   3) GET  /{phone_number_id}?fields=display_phone_number,verified_name,code_verification_status,name_status,status,quality_rating
//   4) GET  /{waba_id}/subscribed_apps
//
// DRY RUN by default: prints what it WOULD call and never contacts Meta. Nothing is sent without --confirm.
// A failed call is printed as Meta sent it (code, subcode, message) and NOTHING is retried automatically.
//
// Secrets are read from the environment, or from a local .env file in the current folder (gitignored). They are
// never printed or logged:
//   WA_ACCESS_TOKEN   system-user access token (override the variable name with --token-env)
//   WA_PIN            the 6-digit two-step-verification PIN you choose for THIS number
//                     (override with --pin-env, e.g. --pin-env WA_555_PIN)
// Optional: GRAPH_VERSION (default v23.0, the version the live n8n workflows call).
//
// Examples:
//   node scripts/register-whatsapp-number.mjs 1464154476788690 1176806458137989 --pin-env WA_555_PIN            # dry run
//   node scripts/register-whatsapp-number.mjs 1464154476788690 1176806458137989 --pin-env WA_555_PIN --confirm  # real

import { existsSync, readFileSync } from 'node:fs';

// ---- tiny .env loader: sets only variables that are not already set; never prints values
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--pin-env', '--token-env'].includes(args[i - 1])));
const [phoneNumberId, wabaId] = positional;

const confirm = flag('--confirm');
const tokenEnv = opt('--token-env', 'WA_ACCESS_TOKEN');
const pinEnv = opt('--pin-env', 'WA_PIN');
const version = process.env.GRAPH_VERSION || 'v23.0';
const base = `https://graph.facebook.com/${version}`;
const token = process.env[tokenEnv];
const pin = process.env[pinEnv];

const problems = [];
if (!phoneNumberId || !wabaId) problems.push('usage: register-whatsapp-number.mjs <phone_number_id> <waba_id> [--pin-env NAME] [--confirm]');
if (phoneNumberId && !/^\d{5,25}$/.test(phoneNumberId)) problems.push('phone_number_id must be digits only');
if (wabaId && !/^\d{5,25}$/.test(wabaId)) problems.push('waba_id must be digits only');
if (!token) problems.push(`environment variable ${tokenEnv} is not set (system-user access token)`);
if (!pin) problems.push(`environment variable ${pinEnv} is not set (6-digit PIN)`);
else if (!/^\d{6}$/.test(pin)) problems.push(`${pinEnv} must be exactly 6 digits`);
if (problems.length) {
  console.error('Cannot continue:\n - ' + problems.join('\n - '));
  process.exit(2);
}

const redact = (text) => {
  let out = String(text);
  for (const secret of [token, pin]) if (secret) out = out.split(secret).join('***');
  return out;
};

async function call(method, path, body) {
  const url = `${base}/${path}`;
  const shown = body ? JSON.stringify({ ...body, ...(body.pin ? { pin: '******' } : {}) }) : '';
  console.log(`\n${method} ${url} ${shown}`);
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
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (json && json.error) {
    const e = json.error;
    console.log(`  -> HTTP ${res.status} ERROR code=${e.code} subcode=${e.error_subcode ?? '-'} type=${e.type ?? '-'} fbtrace_id=${e.fbtrace_id ?? '-'}`);
    console.log(`     message: ${redact(e.message)}`);
    if (e.error_user_msg) console.log(`     user message: ${redact(e.error_user_msg)}`);
  } else {
    console.log(`  -> HTTP ${res.status} ${redact(text)}`);
  }
  return { status: res.status, json };
}

const ok = (r) => r && r.status === 200 && r.json && r.json.success === true;

console.log(`Graph API ${version} | number ${phoneNumberId} | WABA ${wabaId} | ${confirm ? 'LIVE (--confirm)' : 'DRY RUN'}`);

const reg = await call('POST', `${phoneNumberId}/register`, { messaging_product: 'whatsapp', pin });
if (confirm && !ok(reg)) {
  console.log('\nRegistration did not succeed: stopping here. Nothing is retried automatically; read the Meta error above.');
  process.exit(1);
}
const sub = await call('POST', `${wabaId}/subscribed_apps`);

// read-only checks (skipped in a dry run, which never contacts Meta)
await call('GET', `${phoneNumberId}?fields=display_phone_number,verified_name,code_verification_status,name_status,status,quality_rating`);
await call('GET', `${wabaId}/subscribed_apps`);

if (!confirm) {
  console.log('\nDry run finished. Re-run with --confirm to register and subscribe.');
} else if (ok(reg) && ok(sub)) {
  console.log('\nOK: number registered and the app subscribed to the WABA.');
} else {
  console.log('\nNot fully successful: read the Meta errors above. Nothing is retried automatically.');
  process.exitCode = 1;
}
