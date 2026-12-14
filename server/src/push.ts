import { groups, proposalFor, satisfied, type FlightState } from '../../shared/matcher.ts';
import type { DB } from './db.ts';
import { isLocale, type Locale } from './mailer.ts';

/**
 * Push notifications through the Expo Push Service, so people learn about a swap with the app
 * closed. The flight code queues events while it saves a flight (inside its transaction); the app
 * sends them once the request is done, to the devices of the accounts concerned.
 */

/** One message for the Expo Push Service (https://exp.host/--/api/v2/push/send). */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** `url`: screen the app opens when the notification is tapped. */
  data: { url: string };
  sound: 'default';
  /** The Android channel the app creates when it asks for permission. */
  channelId: 'default';
  priority: 'high';
}

/** The service's answer for one message, in the same order as the messages. */
export type PushTicket =
  | { status: 'ok'; id?: string }
  | { status: 'error'; message?: string; details?: { error?: string } };

/** Sends messages; resolves with one ticket per message. */
export type Pusher = (messages: PushMessage[]) => Promise<PushTicket[]>;

/** What happened on a flight that one account should hear about. */
export type PushEvent =
  | { userId: string; kind: 'ask'; from: string; to: string; asker: string | null }
  | { userId: string; kind: 'done'; name: string | null };

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Most messages the service accepts in one request. */
const BATCH = 100;
/** Most devices kept per account: old ones are dropped. */
export const MAX_DEVICES = 10;

/** Expo push token as returned by getExpoPushTokenAsync. */
export const isPushToken = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 200 && /^Expo(nent)?PushToken\[[^\]]+\]$/.test(v);

/**
 * Real sender. EXPO_ACCESS_TOKEN is needed only if "enhanced push security" is on in the Expo
 * dashboard. Without push credentials (development) the service answers with errors: harmless.
 */
export function createPusher(env: NodeJS.ProcessEnv = process.env): Pusher {
  const auth: Record<string, string> = env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {};
  return async (messages) => {
    const tickets: PushTicket[] = [];
    for (let i = 0; i < messages.length; i += BATCH) {
      const chunk = messages.slice(i, i + BATCH);
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...auth },
        body: JSON.stringify(chunk),
      });
      const json = (await res.json().catch(() => null)) as { data?: PushTicket[] } | null;
      if (!res.ok || !Array.isArray(json?.data)) throw new Error(`Expo push: HTTP ${res.status}`);
      tickets.push(...json.data);
    }
    return tickets;
  };
}

const pending = new WeakMap<DB, PushEvent[]>();

/** Events waiting to be sent for this database. */
export function queue(db: DB): PushEvent[] {
  let q = pending.get(db);
  if (!q) pending.set(db, (q = []));
  return q;
}

const firstName = (name: string | undefined) => name?.split(' ')[0] || null;

/**
 * Compares a flight before and after a change and returns, per account on it:
 * - `ask`: a new proposal asks one of its passengers to move;
 * - `done`: the group of its first passenger has just been seated together.
 * The same rules the app uses for its local notifications.
 */
export function flightEvents(before: FlightState | null, after: FlightState, members: Map<number, string>): PushEvent[] {
  const byUser = new Map<string, number[]>();
  for (const [pax, user] of [...members].sort((a, b) => a[0] - b[0])) {
    if (!byUser.has(user)) byUser.set(user, []);
    byUser.get(user)!.push(pax);
  }
  const name = (st: FlightState, id: number | undefined) => firstName(st.pax.find((p) => p.id === id)?.name);
  const asking = (st: FlightState, mine: number[]) => {
    const own = new Set(mine);
    for (const id of mine) {
      const pr = proposalFor(st, id);
      const move = pr?.moves.find((m) => own.has(m.id) && !m.ok);
      if (pr && move) return { pr, move, own };
    }
    return null;
  };
  const together = (st: FlightState, first: number) => {
    const g = groups(st).find((x) => x.members.includes(first));
    return g ? { together: satisfied(st, g), members: g.members } : null;
  };

  const out: PushEvent[] = [];
  for (const [userId, mine] of byUser) {
    const now = asking(after, mine);
    const was = before ? asking(before, mine) : null;
    if (now && now.pr.id !== was?.pr.id) {
      // Someone travelling with me asks me to move: their name. A stranger's group: no name.
      const asker = now.pr.moves.find((m) => m.role === 'member' && m.ok)?.id ?? now.pr.members.find((id) => !now.own.has(id));
      out.push({
        userId, kind: 'ask', from: now.move.from, to: now.move.to,
        asker: now.move.role === 'member' ? name(after, asker) : null,
      });
    }
    const g = together(after, mine[0]);
    const gb = before ? together(before, mine[0]) : null;
    if (g?.together && gb && !gb.together) {
      out.push({ userId, kind: 'done', name: name(after, g.members.find((id) => id !== mine[0])) });
    }
  }
  return out;
}

const TEXTS: Record<Locale, {
  friend: string;
  askTitle: string;
  ask: (from: string, to: string) => string;
  askMember: (who: string, from: string, to: string) => string;
  doneTitle: (who: string) => string;
  done: string;
}> = {
  it: {
    friend: 'il tuo amico',
    askTitle: 'Ti va di cambiare posto?',
    ask: (from, to) => `Due o più passeggeri che viaggiano insieme vorrebbero il tuo ${from} per sedersi vicini. In cambio: ${to}.`,
    askMember: (who, from, to) => `${who} vuole sedersi accanto a te: ti chiede di passare dal ${from} al ${to}.`,
    doneTitle: (who) => `Fatto: sei accanto a ${who}`,
    done: '✓ Scambio confermato',
  },
  en: {
    friend: 'your friend',
    askTitle: 'Would you swap seats?',
    ask: (from, to) => `Two or more passengers travelling together would like your ${from} to sit together. In exchange: ${to}.`,
    askMember: (who, from, to) => `${who} wants to sit next to you: they ask you to move from ${from} to ${to}.`,
    doneTitle: (who) => `Done: you’re next to ${who}`,
    done: '✓ Swap confirmed',
  },
};

/** Title, text and screen of an event, in the account's language. */
export function pushText(e: PushEvent, locale: Locale): { title: string; body: string; url: string } {
  const tx = TEXTS[locale];
  if (e.kind === 'ask') {
    return {
      title: tx.askTitle,
      body: e.asker ? tx.askMember(e.asker, e.from, e.to) : tx.ask(e.from, e.to),
      url: '/request',
    };
  }
  return { title: tx.doneTitle(e.name ?? tx.friend), body: tx.done, url: '/confirmed' };
}

/**
 * Sends the queued events to the devices of their accounts, respecting "notify me of proposals".
 * Doesn't wait for the service: errors are logged, devices the service no longer knows are removed.
 */
export function flush(db: DB, pusher: Pusher | undefined) {
  const events = queue(db).splice(0);
  if (!pusher || !events.length) return;
  const messages: PushMessage[] = [];
  for (const e of events) {
    const u = db.prepare('SELECT locale, notify_proposals FROM users WHERE id = ?').get(e.userId) as { locale: string; notify_proposals: number } | undefined;
    if (!u || !u.notify_proposals) continue;
    const { title, body, url } = pushText(e, isLocale(u.locale) ? u.locale : 'it');
    const tokens = db.prepare('SELECT token FROM push_tokens WHERE user_id = ?').all(e.userId) as { token: string }[];
    for (const t of tokens) messages.push({ to: t.token, title, body, data: { url }, sound: 'default', channelId: 'default', priority: 'high' });
  }
  if (!messages.length) return;
  pusher(messages)
    .then((tickets) => {
      tickets.forEach((t, i) => {
        if (t.status === 'error' && t.details?.error === 'DeviceNotRegistered' && messages[i]) {
          db.prepare('DELETE FROM push_tokens WHERE token = ?').run(messages[i].to);
        }
      });
    })
    .catch((err: unknown) => console.error('Notifiche push non inviate:', err instanceof Error ? err.message : err));
}
