// Sends the daily streak reminder as a web push. Run by .github/workflows/reminder.yml.
//   node tools/send-reminder.mjs check   -> tells the workflow whether it is time (GITHUB_OUTPUT)
//   node tools/send-reminder.mjs send    -> sends the push
// Secrets: REMINDER_CODE (copied from the app: where, when, time zone) and VAPID_PRIVATE_KEY.
// The push only wakes the app: whether you practised today is known, and decided, on the phone.
// Logs of a public repository are public: never print the code, the endpoint or a server reply.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const un64 = (s) => Buffer.from(String(s), 'base64url');
const WINDOW = 180; // minutes after the chosen time in which a late job still sends

/** 'shqipe1.<base64url JSON>' -> { hour, tz, sub:{ endpoint, p256dh, auth } } */
export function parseCode(code) {
  const m = /^shqipe1\.([\w-]+)$/.exec(String(code || '').trim());
  if (!m) throw new Error('REMINDER_CODE is not a code copied from the app');
  const d = JSON.parse(un64(m[1]).toString('utf8'));
  if (!Number.isInteger(d.h) || d.h < 0 || d.h > 23 || !/^https:\/\//.test(d.e) || un64(d.k).length !== 65 || un64(d.a).length !== 16) throw new Error('REMINDER_CODE is incomplete');
  new Intl.DateTimeFormat('en', { timeZone: d.z }); // throws on an unknown zone
  return { hour: d.h, tz: d.z, sub: { endpoint: d.e, p256dh: d.k, auth: d.a } };
}

/** -> { due, day } in the learner's own time zone */
export function schedule({ hour, tz }, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  const late = Number(p.hour) * 60 + Number(p.minute) - hour * 60;
  return { due: late >= 0 && late < WINDOW, day: `${p.year}-${p.month}-${p.day}` };
}

/** RFC 8291 (aes128gcm). keys/salt can be fixed by the test. */
export function encrypt(text, sub, { priv = null, salt = randomBytes(16) } = {}) {
  const ecdh = createECDH('prime256v1');
  if (priv) ecdh.setPrivateKey(priv); else ecdh.generateKeys();
  const mine = ecdh.getPublicKey();
  const theirs = un64(sub.p256dh);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), theirs, mine]);
  const ikm = Buffer.from(hkdfSync('sha256', ecdh.computeSecret(theirs), un64(sub.auth), info, 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const c = createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([mine.length]), mine, body]);
}

/** VAPID header (RFC 8292). secret = private key as base64url of its 32 bytes. */
export function vapid(endpoint, secret, now = Date.now()) {
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(un64(secret));
  const pub = ecdh.getPublicKey();
  const jwk = { kty: 'EC', crv: 'P-256', d: secret, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) };
  const head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://github.com/Shuji1310/shqipe' }));
  const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${claims}.${b64(sig)}, k=${b64(pub)}`;
}

async function main(mode) {
  const out = (k, v) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };
  if (!process.env.REMINDER_CODE) { console.log('No reminder code yet: nothing to send.'); out('due', 'false'); return; }
  const code = parseCode(process.env.REMINDER_CODE);
  if (mode === 'check') {
    const s = schedule(code);
    out('due', String(s.due)); out('day', s.day);
    console.log(s.due ? 'It is time.' : 'Not the time yet, or already past it.');
    return;
  }
  const res = await fetch(code.sub.endpoint, {
    method: 'POST',
    headers: { Authorization: vapid(code.sub.endpoint, process.env.VAPID_PRIVATE_KEY), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(3 * 3600), Urgency: 'high' },
    body: encrypt('reminder', code.sub),
  });
  if (res.ok) { console.log(`Sent (${res.status}).`); return; }
  if (res.status === 404 || res.status === 410) { console.log('::warning::The phone no longer accepts this code. Copy a new one from the app.'); return; }
  throw new Error(`The push service answered ${res.status}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]).catch((e) => { console.log(`::error::${e.message}`); process.exitCode = 1; });
}
