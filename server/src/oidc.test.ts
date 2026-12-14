import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { createIdTokenVerifier, IdTokenError, type Provider } from './oidc.ts';

const GOOGLE_WEB = 'web-123.apps.googleusercontent.com';
const BUNDLE = 'it.scambiaposti.app';
const NOW = new Date(2026, 11, 10, 10).getTime();

/** A provider's signing key, as the JWKS endpoint would publish it. */
function keyPair(kid: string) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } };
}

const keys = { google: keyPair('g1'), apple: keyPair('a1'), stranger: keyPair('x1') };

/** A signed ID token, valid unless `claims` say otherwise. */
function idToken(provider: Provider, claims: Record<string, unknown>, key = keys[provider]) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const t = Math.floor(NOW / 1000);
  const body = {
    iss: provider === 'google' ? 'https://accounts.google.com' : 'https://appleid.apple.com',
    aud: provider === 'google' ? GOOGLE_WEB : BUNDLE,
    iat: t, exp: t + 3600,
    ...claims,
  };
  const head = enc({ alg: 'RS256', kid: key.kid, typ: 'JWT' });
  const payload = enc(body);
  return `${head}.${payload}.${sign('RSA-SHA256', Buffer.from(`${head}.${payload}`), key.privateKey).toString('base64url')}`;
}

function verifier() {
  const downloads: string[] = [];
  const verify = createIdTokenVerifier({
    audiences: { google: [GOOGLE_WEB], apple: [BUNDLE] },
    now: () => NOW,
    fetchKeys: async (url) => {
      downloads.push(url);
      return { keys: [url.includes('google') ? keys.google.jwk : keys.apple.jwk] };
    },
  });
  return { verify, downloads };
}

test('ID tokens: valid ones give the identity; forged, expired or foreign ones are refused', async () => {
  const { verify, downloads } = verifier();
  const g = await verify('google', idToken('google', { sub: 'g-1', email: 'Anna@Gmail.com', email_verified: true, name: 'Anna Bianchi' }));
  assert.deepEqual(g, { provider: 'google', sub: 'g-1', email: 'Anna@Gmail.com', emailVerified: true, name: 'Anna Bianchi' });
  const a = await verify('apple', idToken('apple', { sub: 'a-1', email: 'x@privaterelay.appleid.com', email_verified: 'true' }));
  assert.equal(a.emailVerified, true);
  assert.equal(a.name, null);
  await verify('google', idToken('google', { sub: 'g-2' }));
  assert.equal(downloads.length, 2, 'keys are downloaded once per provider');

  const refused = async (p: Provider, tok: string, why: RegExp) =>
    assert.rejects(verify(p, tok), (e: unknown) => e instanceof IdTokenError && why.test(e.message));
  await refused('google', idToken('google', { sub: 'g', aud: 'other-app' }), /altra app/);
  await refused('google', idToken('google', { sub: 'g', iss: 'https://evil.example' }), /emittente/);
  await refused('google', idToken('google', { sub: 'g', exp: Math.floor(NOW / 1000) - 3600 }), /scaduto/);
  await refused('apple', idToken('google', { sub: 'g' }), /sconosciuta/);
  await refused('google', idToken('google', { sub: 'g' }, { ...keys.stranger, kid: 'g1' }), /Firma/);
  await refused('google', 'not-a-jwt', /non valido/);
});

function setup() {
  const db = openDb(':memory:');
  const sent: { to: string; code: string }[] = [];
  const app = createApp({
    db, secret: 's', now: () => NOW, ipOf: () => '10.0.0.1', verifyIdToken: verifier().verify,
    mailer: async (to, code) => { sent.push({ to, code }); },
  });
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  };
  const social = (provider: Provider, claims: Record<string, unknown>, extra: object = {}, token?: string) =>
    call('POST', '/auth/social', { provider, idToken: idToken(provider, claims), locale: 'en', ...extra }, token);
  const byEmail = async (email: string) => {
    await call('POST', '/auth/start', { email });
    const code = sent.filter((s) => s.to === email).at(-1)!.code;
    return (await call('POST', '/auth/verify', { email, code })).json;
  };
  return { db, call, social, byEmail };
}

test('Google / Apple sign-in: new account, same account next time, joins an email account', async () => {
  const s = setup();
  const first = await s.social('google', { sub: 'g-1', email: 'Anna@Gmail.com', email_verified: true, name: 'Anna Bianchi' });
  assert.equal(first.status, 200);
  assert.equal(first.json.isNew, true);
  assert.equal(first.json.user.email, 'anna@gmail.com');
  assert.equal(first.json.user.displayName, 'Anna Bianchi');
  assert.equal(first.json.user.locale, 'en');

  // Next time the Google id is enough, even if the email on the Google account changed.
  const again = await s.social('google', { sub: 'g-1', email: 'new@gmail.com', email_verified: true });
  assert.equal(again.json.isNew, false);
  assert.equal(again.json.user.id, first.json.user.id);

  // An email account is the same person: Apple with that email reaches it, and then the Apple id does.
  const bruno = await s.byEmail('bruno@b.it');
  const apple = await s.social('apple', { sub: 'a-9', email: 'bruno@b.it', email_verified: 'true' }, { name: 'Bruno' });
  assert.equal(apple.json.user.id, bruno.user.id);
  assert.equal(apple.json.user.displayName, 'Bruno', 'the name Apple gave the app');
  const noEmail = await s.social('apple', { sub: 'a-9' });
  assert.equal(noEmail.json.user.id, bruno.user.id, 'Apple sends the email only the first time');

  // Unknown Apple id without email, or an email Google has not verified: no account.
  assert.equal((await s.social('apple', { sub: 'a-new' })).json.error, 'social_no_email');
  assert.equal((await s.social('google', { sub: 'g-x', email: 'x@y.it', email_verified: false })).json.error, 'social_no_email');
  assert.equal((await s.social('google', { sub: 'g-1', aud: 'other' })).status, 401);
  assert.equal((await s.call('POST', '/auth/social', { provider: 'facebook', idToken: 'x' })).status, 400);
});

test('Google / Apple sign-in from a guest: upgrades it, or merges it into the existing account', async () => {
  const s = setup();
  const g1 = (await s.call('POST', '/auth/guest', { locale: 'it' })).json;
  const up = await s.social('google', { sub: 'g-5', email: 'carla@gmail.com', email_verified: true }, {}, g1.token);
  assert.equal(up.json.upgraded, true);
  assert.equal(up.json.user.id, g1.user.id);
  assert.equal(up.json.user.guest, false);

  const g2 = (await s.call('POST', '/auth/guest', { locale: 'it' })).json;
  const merged = await s.social('google', { sub: 'g-5' }, {}, g2.token);
  assert.equal(merged.json.merged, true);
  assert.equal(merged.json.user.id, g1.user.id);
  assert.equal((await s.call('GET', '/me', undefined, g2.token)).status, 401, 'the second guest is gone');
});
