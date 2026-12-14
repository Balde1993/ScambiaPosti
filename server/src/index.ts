import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { logger } from 'hono/logger';
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import { createMailer } from './mailer.ts';
import { createPusher } from './push.ts';
import { audiencesFromEnv, createIdTokenVerifier } from './oidc.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

const dataDir = process.env.DATA_DIR ?? join(root, 'data');
mkdirSync(dataDir, { recursive: true });

/** AUTH_SECRET is required in production; in development one is created once and kept in data/. */
function secret(): string {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (process.env.NODE_ENV === 'production') throw new Error('Imposta AUTH_SECRET in produzione.');
  const f = join(dataDir, 'dev-secret');
  if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'));
  return readFileSync(f, 'utf8').trim();
}

const db = openDb(join(dataDir, 'scambiaposti.db'));
// The logger must be registered before the routes, so it wraps the API app.
const app = new Hono();
app.use('*', logger());
app.route('/', createApp({ db, mailer: createMailer(), secret: secret(), ipOf: clientIp, pusher: createPusher(), verifyIdToken: createIdTokenVerifier({ audiences: audiencesFromEnv() }) }));

/**
 * The client's address, for the limits per network. Behind a reverse proxy (Caddy) every request
 * comes from 127.0.0.1: with TRUST_PROXY=1 the address the proxy added last to X-Forwarded-For is
 * used instead (earlier entries can be forged by the client, the proxy's own cannot).
 */
function clientIp(c: Context): string {
  if (process.env.TRUST_PROXY === '1') {
    const last = c.req.header('X-Forwarded-For')?.split(',').at(-1)?.trim();
    if (last) return last;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

const port = Number(process.env.PORT ?? 3000);
// In production behind a proxy: HOST=127.0.0.1, so the API is reachable only through HTTPS.
const hostname = process.env.HOST ?? '0.0.0.0';
serve({ fetch: app.fetch, port, hostname }, () => {
  const lan = Object.values(networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => `http://${a!.address}:${port}`);
  console.log(`Scambiaposti API in ascolto su http://${hostname === '0.0.0.0' ? 'localhost' : hostname}:${port}`);
  if (lan.length && hostname === '0.0.0.0') console.log(`Dall'iPhone (stessa rete Wi-Fi): ${lan.join(', ')}`);
  console.log(process.env.RESEND_API_KEY
    ? `Email: invio reale con Resend, mittente ${process.env.MAIL_FROM}`
    : 'Email: non inviate, il codice compare qui nel terminale (RESEND_API_KEY vuota in server/.env)');
  // Resend only sends from domains you have verified: a personal mailbox can't be the sender.
  const fromDomain = /@([^>\s]+)/.exec(process.env.MAIL_FROM ?? '')?.[1]?.toLowerCase();
  if (process.env.RESEND_API_KEY && fromDomain && /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|libero|virgilio|tiscali)\./.test(fromDomain))
    console.warn(`ATTENZIONE: MAIL_FROM usa ${fromDomain}, che Resend non può verificare. Senza un dominio tuo usa: MAIL_FROM="Scambiaposti <onboarding@resend.dev>"`);
});
