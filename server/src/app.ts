import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { DB } from './db.ts';
import { isLocale, type Locale, type Mailer } from './mailer.ts';
import { leaveAllFlights, registerFlightRoutes, syncUserSettings } from './flights.ts';

/**
 * Sign-up and sign-in are one flow: the user types an email, receives a 6-digit code,
 * and confirming it creates the account if it does not exist yet. No passwords.
 */

export const CODE_TTL_MS = 10 * 60_000;
export const RESEND_AFTER_MS = 30_000;
export const MAX_ATTEMPTS = 5;
export const MAX_SENDS_PER_EMAIL_HOUR = 5;
export const MAX_SENDS_PER_IP_HOUR = 20;
export const SESSION_TTL_MS = 60 * 24 * 3600_000;
const HOUR = 3600_000;

export interface Deps {
  db: DB;
  mailer: Mailer;
  /** Key for hashing login codes. */
  secret: string;
  now?: () => number;
  /** Client address for rate limiting. */
  ipOf?: (c: Context) => string;
}

export type AppEnv = { Variables: { user: User; tokenHash: string } };

type SeatPref = 'finestrino' | 'corridoio' | 'indifferente';
const SEAT_PREFS: SeatPref[] = ['finestrino', 'corridoio', 'indifferente'];

export interface User {
  id: string;
  email: string;
  displayName: string | null;
  /** Language for emails and notifications. */
  locale: Locale;
  createdAt: number;
  settings: {
    seatPref: SeatPref;
    willing: boolean;
    sameTypeOnly: boolean;
    showInitialsOnly: boolean;
    notifyProposals: boolean;
    notifyGate: boolean;
    quietNights: boolean;
    wipeAfterFlight: boolean;
  };
}

/** Boolean settings: API name → column. */
const FLAGS = {
  willing: 'willing',
  sameTypeOnly: 'same_type_only',
  showInitialsOnly: 'show_initials_only',
  notifyProposals: 'notify_proposals',
  notifyGate: 'notify_gate',
  quietNights: 'quiet_nights',
  wipeAfterFlight: 'wipe_after_flight',
} as const;

type Row = Record<string, string | number | null>;

function toUser(r: Row): User {
  return {
    id: String(r.id),
    email: String(r.email),
    displayName: r.display_name === null ? null : String(r.display_name),
    locale: isLocale(r.locale) ? r.locale : 'it',
    createdAt: Number(r.created_at),
    settings: {
      seatPref: String(r.seat_pref) as SeatPref,
      willing: r.willing === 1,
      sameTypeOnly: r.same_type_only === 1,
      showInitialsOnly: r.show_initials_only === 1,
      notifyProposals: r.notify_proposals === 1,
      notifyGate: r.notify_gate === 1,
      quietNights: r.quiet_nights === 1,
      wipeAfterFlight: r.wipe_after_flight === 1,
    },
  };
}

export function normEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return null;
  return e;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const defaultIp = (c: Context) => {
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
};

export function createApp({ db, mailer, secret, now = Date.now, ipOf = defaultIp }: Deps) {
  const app = new Hono<AppEnv>();
  const codeHash = (email: string, code: string) => createHmac('sha256', secret).update(`${email}:${code}`).digest('hex');

  const fail = (c: Context, status: 400 | 401 | 404 | 429 | 502, error: string, message: string, extra: object = {}) =>
    c.json({ error, message, ...extra }, status);

  const body = async (c: Context): Promise<Record<string, unknown>> => {
    try {
      const b: unknown = await c.req.json();
      return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  app.get('/health', (c) => c.json({ ok: true }));

  /** Step 1: send a code. Same answer whether or not the account exists, so emails can't be probed. */
  app.post('/auth/start', async (c) => {
    const b = await body(c);
    const email = normEmail(b.email);
    // The app sends its current language; the email is written in it.
    const locale: Locale = isLocale(b.locale) ? b.locale : 'it';
    if (!email) return fail(c, 400, 'invalid_email', 'Scrivi un indirizzo email valido.');
    const t = now();
    const ip = ipOf(c);
    db.prepare('DELETE FROM send_log WHERE at < ?').run(t - HOUR);
    db.prepare('DELETE FROM login_codes WHERE expires_at < ?').run(t);

    const prev = db.prepare('SELECT sent_at FROM login_codes WHERE email = ?').get(email) as Row | undefined;
    if (prev && t - Number(prev.sent_at) < RESEND_AFTER_MS) {
      const retryAfter = Math.ceil((RESEND_AFTER_MS - (t - Number(prev.sent_at))) / 1000);
      return fail(c, 429, 'too_soon', `Aspetta ${retryAfter} secondi prima di chiedere un nuovo codice.`, { retryAfter });
    }
    const count = (key: string) => Number((db.prepare('SELECT COUNT(*) AS n FROM send_log WHERE key = ?').get(key) as Row).n);
    if (count(`e:${email}`) >= MAX_SENDS_PER_EMAIL_HOUR || count(`i:${ip}`) >= MAX_SENDS_PER_IP_HOUR)
      return fail(c, 429, 'rate_limited', 'Troppe richieste di codice. Riprova tra un’ora.');

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    try {
      await mailer(email, code, locale);
    } catch (err) {
      console.error(`Invio del codice a ${email} fallito:`, err instanceof Error ? err.message : err);
      return fail(c, 502, 'mail_failed', 'Non riusciamo a inviare l’email in questo momento. Riprova tra poco.');
    }
    db.prepare(`INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at, locale) VALUES (?, ?, ?, 0, ?, ?)
                ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at, locale = excluded.locale`)
      .run(email, codeHash(email, code), t + CODE_TTL_MS, t, locale);
    db.prepare('INSERT INTO send_log (key, at) VALUES (?, ?), (?, ?)').run(`e:${email}`, t, `i:${ip}`, t);
    return c.json({ ok: true, expiresIn: CODE_TTL_MS / 1000, resendAfter: RESEND_AFTER_MS / 1000 });
  });

  /** Step 2: check the code. Creates the account on first sign-in and returns a session token. */
  app.post('/auth/verify', async (c) => {
    const b = await body(c);
    const email = normEmail(b.email);
    const code = typeof b.code === 'string' ? b.code.trim() : '';
    if (!email) return fail(c, 400, 'invalid_email', 'Scrivi un indirizzo email valido.');
    if (!/^\d{6}$/.test(code)) return fail(c, 400, 'invalid_code', 'Il codice ha 6 cifre.');
    const t = now();

    const row = db.prepare('SELECT code_hash, expires_at, attempts, locale FROM login_codes WHERE email = ?').get(email) as Row | undefined;
    if (!row || Number(row.expires_at) < t) return fail(c, 400, 'code_expired', 'Il codice è scaduto o non è mai stato richiesto. Chiedine uno nuovo.');
    if (Number(row.attempts) >= MAX_ATTEMPTS) {
      db.prepare('DELETE FROM login_codes WHERE email = ?').run(email);
      return fail(c, 429, 'too_many_attempts', 'Troppi tentativi sbagliati. Chiedi un nuovo codice.');
    }
    const ok = timingSafeEqual(Buffer.from(codeHash(email, code), 'hex'), Buffer.from(String(row.code_hash), 'hex'));
    if (!ok) {
      db.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE email = ?').run(email);
      const left = MAX_ATTEMPTS - Number(row.attempts) - 1;
      if (left <= 0) {
        db.prepare('DELETE FROM login_codes WHERE email = ?').run(email);
        return fail(c, 429, 'too_many_attempts', 'Troppi tentativi sbagliati. Chiedi un nuovo codice.');
      }
      return fail(c, 400, 'code_invalid', `Codice sbagliato. Ti restano ${left} tentativi.`, { attemptsLeft: left });
    }
    db.prepare('DELETE FROM login_codes WHERE email = ?').run(email);

    let userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Row | undefined;
    const isNew = !userRow;
    if (!userRow) {
      // A new account starts in the language the app was using when it signed up.
      db.prepare('INSERT INTO users (id, email, locale, created_at) VALUES (?, ?, ?, ?)').run(randomUUID(), email, isLocale(row.locale) ? row.locale : 'it', t);
      userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Row;
    }
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(token), String(userRow.id), t, t + SESSION_TTL_MS, t);
    return c.json({ token, user: toUser(userRow), isNew });
  });

  // Everything below needs "Authorization: Bearer <token>".
  const requireUser = async (c: Context<AppEnv>, next: () => Promise<void>) => {
    const m = /^Bearer (\S+)$/.exec(c.req.header('Authorization') ?? '');
    if (!m) return fail(c, 401, 'unauthorized', 'Accedi di nuovo.');
    const th = sha256(m[1]);
    const t = now();
    const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`).get(th, t) as Row | undefined;
    if (!row) return fail(c, 401, 'unauthorized', 'Sessione scaduta: accedi di nuovo.');
    db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(t, th);
    c.set('user', toUser(row));
    c.set('tokenHash', th);
    await next();
  };
  app.use('/me', requireUser);
  app.use('/flights/*', requireUser);
  app.use('/auth/logout', async (c, next) => {
    const m = /^Bearer (\S+)$/.exec(c.req.header('Authorization') ?? '');
    if (m) c.set('tokenHash', sha256(m[1]));
    await next();
  });

  app.get('/me', (c) => c.json({ user: c.get('user') }));

  /** Update name and settings. Unknown fields are rejected so typos don't fail silently. */
  app.patch('/me', async (c) => {
    const b = await body(c);
    const sets: string[] = [];
    const vals: (string | number | null)[] = [];
    for (const [k, v] of Object.entries(b)) {
      if (k === 'displayName') {
        if (v !== null && (typeof v !== 'string' || v.trim().length === 0 || v.trim().length > 40))
          return fail(c, 400, 'invalid_field', 'Il nome deve avere da 1 a 40 caratteri.', { field: k });
        sets.push('display_name = ?');
        vals.push(v === null ? null : v.trim());
      } else if (k === 'locale') {
        if (!isLocale(v)) return fail(c, 400, 'invalid_field', 'Lingua non supportata.', { field: k });
        sets.push('locale = ?');
        vals.push(v);
      } else if (k === 'seatPref') {
        if (!SEAT_PREFS.includes(v as SeatPref)) return fail(c, 400, 'invalid_field', 'Preferenza di posto non valida.', { field: k });
        sets.push('seat_pref = ?');
        vals.push(v as string);
      } else if (k in FLAGS) {
        if (typeof v !== 'boolean') return fail(c, 400, 'invalid_field', `${k} deve essere true o false.`, { field: k });
        sets.push(`${FLAGS[k as keyof typeof FLAGS]} = ?`);
        vals.push(v ? 1 : 0);
      } else {
        return fail(c, 400, 'unknown_field', `Campo sconosciuto: ${k}.`, { field: k });
      }
    }
    const id = c.get('user').id;
    if (sets.length) db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
    // Swap-related settings also apply to the flights the user is already on.
    syncUserSettings(db, id, { willing: b.willing as boolean | undefined, sameTypeOnly: b.sameTypeOnly as boolean | undefined }, now());
    return c.json({ user: toUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Row) });
  });

  /** Delete the account and everything linked to it (sessions cascade). */
  app.delete('/me', (c) => {
    const u = c.get('user');
    // First leave every flight, so proposals involving this person are cancelled for the others.
    leaveAllFlights(db, u.id, now());
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
    db.prepare('DELETE FROM login_codes WHERE email = ?').run(u.email);
    return c.json({ ok: true });
  });

  /** Ends only this device's session. Always succeeds, even with an unknown token. */
  app.post('/auth/logout', (c) => {
    const th = c.get('tokenHash');
    if (th) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(th);
    return c.json({ ok: true });
  });

  registerFlightRoutes(app, db, now, secret);

  app.notFound((c) => fail(c, 404, 'not_found', 'Indirizzo API inesistente.'));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: 'server_error', message: 'Errore del server. Riprova.' }, 500);
  });

  return app;
}
