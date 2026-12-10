import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, CODE_TTL_MS, MAX_ATTEMPTS, RESEND_AFTER_MS } from './app.ts';
import { openDb } from './db.ts';

function setup() {
  const db = openDb(':memory:');
  const sent: { to: string; code: string; locale: string }[] = [];
  let t = 1_800_000_000_000;
  let mailFails = false;
  const app = createApp({
    db, secret: 'test-secret', now: () => t, ipOf: () => '10.0.0.1',
    mailer: async (to, code, locale) => {
      if (mailFails) throw new Error('smtp down');
      sent.push({ to, code, locale });
    },
  });
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  };
  const signIn = async (email: string) => {
    await call('POST', '/auth/start', { email });
    const code = sent[sent.length - 1].code;
    return call('POST', '/auth/verify', { email, code });
  };
  return {
    db, sent, call, signIn,
    advance: (ms: number) => { t += ms; },
    breakMail: () => { mailFails = true; },
  };
}

test('sign-up: code is emailed, verifying creates the account and a session', async () => {
  const s = setup();
  const start = await s.call('POST', '/auth/start', { email: '  Marta@Example.IT ' });
  assert.equal(start.status, 200);
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].to, 'marta@example.it');
  assert.match(s.sent[0].code, /^\d{6}$/);

  const v = await s.call('POST', '/auth/verify', { email: 'marta@example.it', code: s.sent[0].code });
  assert.equal(v.status, 200);
  assert.equal(v.json.isNew, true);
  assert.equal(v.json.user.email, 'marta@example.it');
  assert.equal(v.json.user.settings.willing, true);
  assert.equal(typeof v.json.token, 'string');

  const me = await s.call('GET', '/me', undefined, v.json.token);
  assert.equal(me.status, 200);
  assert.equal(me.json.user.id, v.json.user.id);
});

test('sign-in of an existing account returns the same user, isNew false', async () => {
  const s = setup();
  const first = await s.signIn('luca@example.it');
  s.advance(RESEND_AFTER_MS);
  const second = await s.signIn('luca@example.it');
  assert.equal(second.json.isNew, false);
  assert.equal(second.json.user.id, first.json.user.id);
});

test('codes and tokens are never stored in clear', async () => {
  const s = setup();
  await s.call('POST', '/auth/start', { email: 'a@b.it' });
  const code = s.sent[0].code;
  const row = s.db.prepare('SELECT code_hash FROM login_codes').get() as { code_hash: string };
  assert.notEqual(row.code_hash, code);
  const v = await s.call('POST', '/auth/verify', { email: 'a@b.it', code });
  const sess = s.db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
  assert.notEqual(sess.token_hash, v.json.token);
});

test('a code works only once', async () => {
  const s = setup();
  await s.call('POST', '/auth/start', { email: 'a@b.it' });
  const code = s.sent[0].code;
  assert.equal((await s.call('POST', '/auth/verify', { email: 'a@b.it', code })).status, 200);
  const again = await s.call('POST', '/auth/verify', { email: 'a@b.it', code });
  assert.equal(again.status, 400);
  assert.equal(again.json.error, 'code_expired');
});

test('wrong codes count down, then the code is burnt', async () => {
  const s = setup();
  await s.call('POST', '/auth/start', { email: 'a@b.it' });
  const good = s.sent[0].code;
  const bad = good === '000000' ? '111111' : '000000';
  for (let i = 1; i < MAX_ATTEMPTS; i++) {
    const r = await s.call('POST', '/auth/verify', { email: 'a@b.it', code: bad });
    assert.equal(r.status, 400);
    assert.equal(r.json.attemptsLeft, MAX_ATTEMPTS - i);
  }
  const last = await s.call('POST', '/auth/verify', { email: 'a@b.it', code: bad });
  assert.equal(last.status, 429);
  const late = await s.call('POST', '/auth/verify', { email: 'a@b.it', code: good });
  assert.equal(late.status, 400, 'even the right code no longer works');
});

test('codes expire after 10 minutes', async () => {
  const s = setup();
  await s.call('POST', '/auth/start', { email: 'a@b.it' });
  s.advance(CODE_TTL_MS + 1);
  const r = await s.call('POST', '/auth/verify', { email: 'a@b.it', code: s.sent[0].code });
  assert.equal(r.json.error, 'code_expired');
});

test('resend is throttled, and a new code replaces the old one', async () => {
  const s = setup();
  await s.call('POST', '/auth/start', { email: 'a@b.it' });
  const soon = await s.call('POST', '/auth/start', { email: 'a@b.it' });
  assert.equal(soon.status, 429);
  assert.equal(soon.json.error, 'too_soon');
  assert.ok(soon.json.retryAfter > 0);
  s.advance(RESEND_AFTER_MS);
  assert.equal((await s.call('POST', '/auth/start', { email: 'a@b.it' })).status, 200);
  const old = await s.call('POST', '/auth/verify', { email: 'a@b.it', code: s.sent[0].code });
  if (s.sent[0].code !== s.sent[1].code) assert.equal(old.status, 400);
  assert.equal((await s.call('POST', '/auth/verify', { email: 'a@b.it', code: s.sent[1].code })).status, 200);
});

test('at most 5 codes per email per hour', async () => {
  const s = setup();
  for (let i = 0; i < 5; i++) {
    assert.equal((await s.call('POST', '/auth/start', { email: 'a@b.it' })).status, 200);
    s.advance(RESEND_AFTER_MS);
  }
  assert.equal((await s.call('POST', '/auth/start', { email: 'a@b.it' })).json.error, 'rate_limited');
  s.advance(3600_000);
  assert.equal((await s.call('POST', '/auth/start', { email: 'a@b.it' })).status, 200);
});

test('a failed email is reported and leaves no usable code', async () => {
  const s = setup();
  s.breakMail();
  const r = await s.call('POST', '/auth/start', { email: 'a@b.it' });
  assert.equal(r.status, 502);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM login_codes').get()!.n, 0);
});

test('input validation', async () => {
  const s = setup();
  assert.equal((await s.call('POST', '/auth/start', { email: 'non-una-email' })).json.error, 'invalid_email');
  assert.equal((await s.call('POST', '/auth/start', {})).json.error, 'invalid_email');
  assert.equal((await s.call('POST', '/auth/verify', { email: 'a@b.it', code: '12a456' })).json.error, 'invalid_code');
  assert.equal(s.sent.length, 0);
});

test('protected routes need a valid, unexpired token', async () => {
  const s = setup();
  assert.equal((await s.call('GET', '/me')).status, 401);
  assert.equal((await s.call('GET', '/me', undefined, 'inventato')).status, 401);
  const v = await s.signIn('a@b.it');
  s.advance(61 * 24 * 3600_000);
  assert.equal((await s.call('GET', '/me', undefined, v.json.token)).status, 401);
});

test('profile and settings are saved and validated', async () => {
  const s = setup();
  const { json } = await s.signIn('a@b.it');
  const ok = await s.call('PATCH', '/me', { displayName: ' Marta R. ', seatPref: 'finestrino', willing: false }, json.token);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.displayName, 'Marta R.');
  assert.equal(ok.json.user.settings.seatPref, 'finestrino');
  assert.equal(ok.json.user.settings.willing, false);
  assert.equal((await s.call('PATCH', '/me', { seatPref: 'ala' }, json.token)).status, 400);
  assert.equal((await s.call('PATCH', '/me', { willing: 'si' }, json.token)).status, 400);
  assert.equal((await s.call('PATCH', '/me', { isAdmin: true }, json.token)).json.error, 'unknown_field');
  assert.equal((await s.call('GET', '/me', undefined, json.token)).json.user.settings.willing, false);
});

test('logout ends only this session', async () => {
  const s = setup();
  const a = await s.signIn('a@b.it');
  s.advance(RESEND_AFTER_MS);
  const b = await s.signIn('a@b.it');
  assert.equal((await s.call('POST', '/auth/logout', undefined, a.json.token)).status, 200);
  assert.equal((await s.call('GET', '/me', undefined, a.json.token)).status, 401);
  assert.equal((await s.call('GET', '/me', undefined, b.json.token)).status, 200);
});

test('deleting the account removes user and sessions; the email can sign up again', async () => {
  const s = setup();
  const v = await s.signIn('a@b.it');
  assert.equal((await s.call('DELETE', '/me', undefined, v.json.token)).status, 200);
  assert.equal((await s.call('GET', '/me', undefined, v.json.token)).status, 401);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM sessions').get()!.n, 0);
  s.advance(RESEND_AFTER_MS);
  const again = await s.signIn('a@b.it');
  assert.equal(again.json.isNew, true);
  assert.notEqual(again.json.user.id, v.json.user.id);
});

test('language: the email follows the app, the new account keeps it, and it can be changed', async () => {
  const s = setup();
  await s.call('POST', '/auth/start', { email: 'a@b.it', locale: 'en' });
  assert.equal(s.sent[0].locale, 'en');
  const v = await s.call('POST', '/auth/verify', { email: 'a@b.it', code: s.sent[0].code });
  assert.equal(v.json.user.locale, 'en');
  const it = await s.call('PATCH', '/me', { locale: 'it' }, v.json.token);
  assert.equal(it.json.user.locale, 'it');
  assert.equal((await s.call('PATCH', '/me', { locale: 'de' }, v.json.token)).status, 400);
  s.advance(RESEND_AFTER_MS);
  await s.call('POST', '/auth/start', { email: 'x@b.it', locale: 'klingon' });
  assert.equal(s.sent[1].locale, 'it', 'unknown languages fall back to Italian');
});

test('email texts exist in every language', async () => {
  const { emailFor, LOCALES } = await import('./mailer.ts');
  for (const l of LOCALES) {
    const m = emailFor('123456', l);
    assert.match(m.subject, /123456/);
    assert.match(m.text, /123456/);
  }
  assert.match(emailFor('1', 'en').text, /expires in 10 minutes/);
});

test('an old database without the locale column is upgraded on open', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { openDb } = await import('./db.ts');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'sp-'));
  const file = join(dir, 'old.db');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT, seat_pref TEXT NOT NULL DEFAULT 'indifferente',
    willing INTEGER NOT NULL DEFAULT 1, same_type_only INTEGER NOT NULL DEFAULT 1, show_initials_only INTEGER NOT NULL DEFAULT 0,
    notify_proposals INTEGER NOT NULL DEFAULT 1, notify_gate INTEGER NOT NULL DEFAULT 1, quiet_nights INTEGER NOT NULL DEFAULT 0,
    wipe_after_flight INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE login_codes (email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER NOT NULL);
    INSERT INTO users (id, email, created_at) VALUES ('u1', 'old@b.it', 1);`);
  old.close();
  const db = openDb(file);
  assert.equal((db.prepare('SELECT locale FROM users').get() as { locale: string }).locale, 'it');
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
