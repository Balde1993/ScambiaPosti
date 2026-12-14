import { createHmac } from 'node:crypto';
import type { Context, Hono } from 'hono';
import {
  addPax, byId, changeSeat, groups, newFlight, normSeat, proposalFor, removePax, respond, runMatcher, satisfied, setCabin, setWilling, upgradeState,
  type FlightState, type Pref, type Proposal, type Waiting,
} from '../../shared/matcher.ts';
import { parseBoardingPass } from '../../shared/bcbp.ts';
import { cabinRows, guessCabin, seatExists, type Cabin } from '../../shared/cabin.ts';
import type { AppEnv } from './app.ts';
import type { DB } from './db.ts';
import { createDemoFlight, demoFlightFor, isDemoPass } from './demo.ts';
import { MAX_IMAGE_BYTES, readBarcodesInImage } from './barcode.ts';
import { flightEvents, queue } from './push.ts';

/**
 * Flights live on the server: every passenger of a flight sees the same state, and the matcher
 * runs here whenever someone joins, picks a companion, answers or leaves.
 * node:sqlite is synchronous and each change runs in one transaction with no await inside,
 * so two requests can never interleave on the same flight.
 *
 * One account can hold several passengers of the same flight: its own boarding pass plus those
 * of people travelling with it (a child, someone without the app). They are linked to each other,
 * so the matcher treats them as a group to seat together, and the account answers for all of them.
 */

/** Most boarding passes one account can hold on a flight. */
export const MAX_PASSES = 4;
/** Most results of a search by name. */
export const SEARCH_LIMIT = 5;

type PaxView = { id: number; name: string; seat: string; pref: Pref; willing: boolean };

/** What the app receives: the flight as seen by one account. */
export interface FlightView {
  id: string;
  /** e.g. "XY 2381" */
  flight: string;
  /** Local date, YYYY-MM-DD */
  date: string;
  from: string;
  to: string;
  /** Highest row number of the cabin. */
  rows: number;
  /** Cabin layout: seats, aisles, zones. `guessed` when deduced from boarding passes. */
  cabin: Cabin;
  /** Demonstration flight: other passengers are bots whose answers the app may simulate. */
  demo: boolean;
  /** My first passenger: the account holder's own pass. */
  me: PaxView;
  /** Every passenger this account holds on the flight, `me` first. */
  mine: PaxView[];
  /**
   * Everyone on the flight, for the seat map. Privacy: `name` only for people travelling with me
   * (my passengers and my group, linked by "who I want to sit next to"), null for everyone else.
   * Strangers in a swap are described by their seat. Search by name: GET /flights/:id/search.
   */
  pax: { id: number; name: string | null; seat: string; bot: boolean }[];
  /** The open proposal that involves one of my passengers, if any. */
  proposal: Proposal | null;
  /** The group of my first passenger (with my other passengers and who I want to sit with). */
  group: { members: number[]; anchors: string[]; together: boolean; waiting: Waiting | null } | null;
}

interface FlightRow {
  id: string;
  carrier: string;
  number: string;
  date: string;
  origin: string;
  destination: string;
  demo: number;
  state: string;
}

const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function tx<T>(db: DB, fn: () => T): T {
  const q = queue(db);
  const queued = q.length;
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    q.length = queued; // nothing happened: no notifications either
    throw e;
  }
}

/** Flight state as saved, upgraded if it was saved by an older version. */
const loadState = (row: FlightRow) => upgradeState(JSON.parse(row.state) as FlightState);

const loadRow = (db: DB, id: string) => db.prepare('SELECT * FROM flights WHERE id = ?').get(id) as FlightRow | undefined;
/** Saves a flight and queues push notifications for what changed for the accounts on it. */
function save(db: DB, id: string, st: FlightState, t: number) {
  const old = loadRow(db, id);
  db.prepare('UPDATE flights SET state = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(st), t, id);
  queue(db).push(...flightEvents(old ? loadState(old) : null, st, members(db, id)));
}

/** Passenger id → account id, for the real people on a flight. */
function members(db: DB, flightId: string): Map<number, string> {
  const rows = db.prepare('SELECT pax_id, user_id FROM flight_members WHERE flight_id = ?').all(flightId) as { pax_id: number; user_id: string }[];
  return new Map(rows.map((r) => [Number(r.pax_id), String(r.user_id)]));
}

/** The account's passengers on a flight, still on board, in the order they were added. */
function myPax(db: DB, st: FlightState, flightId: string, userId: string): { id: number; passHash: string | null }[] {
  const rows = db.prepare('SELECT pax_id, pass_hash FROM flight_members WHERE flight_id = ? AND user_id = ? ORDER BY pax_id')
    .all(flightId, userId) as { pax_id: number; pass_hash: string | null }[];
  return rows.map((r) => ({ id: Number(r.pax_id), passHash: r.pass_hash })).filter((r) => byId(st, r.id));
}

function view(db: DB, row: FlightRow, st: FlightState, mine: number[]): FlightView {
  const pv = (id: number): PaxView => {
    const p = byId(st, id)!;
    return { id: p.id, name: p.name, seat: p.seat, pref: p.pref, willing: p.willing };
  };
  const mem = members(db, row.id);
  const all = groups(st);
  const g = all.find((x) => x.members.includes(mine[0]));
  // Names I may see: my passengers and the groups they are in.
  const known = new Set(mine.concat(all.filter((x) => x.members.some((id) => mine.includes(id))).flatMap((x) => x.members)));
  return {
    id: row.id,
    flight: `${row.carrier} ${row.number}`,
    date: row.date,
    from: row.origin,
    to: row.destination,
    rows: cabinRows(st.cabin),
    cabin: st.cabin,
    demo: row.demo === 1,
    me: pv(mine[0]),
    mine: mine.map(pv),
    pax: st.pax.map((p) => ({ id: p.id, name: known.has(p.id) ? p.name : null, seat: p.seat, bot: !mem.has(p.id) })),
    proposal: mine.map((id) => proposalFor(st, id)).find(Boolean) ?? null,
    group: g ? { members: g.members, anchors: g.anchors, together: satisfied(st, g), waiting: st.waiting[g.key] ?? null } : null,
  };
}

/** Applies changed "willing" / "like-for-like" settings to every passenger the user holds. */
export function syncUserSettings(db: DB, userId: string, s: { willing?: boolean; sameTypeOnly?: boolean }, t: number) {
  if (s.willing === undefined && s.sameTypeOnly === undefined) return;
  const rows = db.prepare('SELECT flight_id, pax_id FROM flight_members WHERE user_id = ?').all(userId) as { flight_id: string; pax_id: number }[];
  for (const r of rows) {
    tx(db, () => {
      const row = loadRow(db, r.flight_id);
      if (!row) return;
      const st = loadState(row);
      const p = byId(st, Number(r.pax_id));
      if (!p) return;
      if (s.sameTypeOnly !== undefined) p.strict = s.sameTypeOnly;
      if (s.willing !== undefined && s.willing !== p.willing) setWilling(st, p.id, s.willing);
      else runMatcher(st);
      save(db, row.id, st, t);
    });
  }
}

/**
 * Takes passengers off a flight. My other passengers stop pointing at them (otherwise the matcher
 * would keep their old seat as a fixed friend); everyone else's proposals are recomputed.
 */
function removeMine(db: DB, st: FlightState, flightId: string, userId: string, ids: number[]) {
  const gone = new Set(ids);
  for (const r of myPax(db, st, flightId, userId)) {
    const p = byId(st, r.id)!;
    if (!gone.has(p.id) && p.pref?.kind === 'pax' && gone.has(p.pref.id)) p.pref = null;
  }
  for (const id of ids) {
    removePax(st, id);
    db.prepare('DELETE FROM flight_members WHERE flight_id = ? AND pax_id = ?').run(flightId, id);
  }
}

const flightsOf = (db: DB, userId: string) =>
  (db.prepare('SELECT DISTINCT flight_id FROM flight_members WHERE user_id = ?').all(userId) as { flight_id: string }[]).map((r) => r.flight_id);

/** Takes all of the user's passengers off one flight: their proposals are cancelled and recomputed. */
function leaveFlight(db: DB, flightId: string, userId: string, t: number) {
  tx(db, () => {
    const row = loadRow(db, flightId);
    if (row) {
      const st = loadState(row);
      removeMine(db, st, row.id, userId, myPax(db, st, row.id, userId).map((r) => r.id));
      save(db, row.id, st, t);
    }
    db.prepare('DELETE FROM flight_members WHERE flight_id = ? AND user_id = ?').run(flightId, userId);
  });
}

/** Removes the user from every flight (account deletion). */
export function leaveAllFlights(db: DB, userId: string, t: number) {
  for (const f of flightsOf(db, userId)) leaveFlight(db, f, userId, t);
}

/**
 * A guest signs in with an email that already has an account: the guest's passengers move to that
 * account, except on flights where the account already has passengers of its own (those stay).
 */
export function moveGuestFlights(db: DB, guestId: string, userId: string, t: number) {
  const owned = new Set(flightsOf(db, userId));
  for (const f of flightsOf(db, guestId)) {
    if (owned.has(f)) leaveFlight(db, f, guestId, t);
    else db.prepare('UPDATE flight_members SET user_id = ? WHERE flight_id = ? AND user_id = ?').run(userId, f, guestId);
  }
}

export function registerFlightRoutes(app: Hono<AppEnv>, db: DB, now: () => number, secret: string) {
  const err = (c: Context, status: 400 | 403 | 404 | 409, error: string, extra: object = {}) => c.json({ error, ...extra }, status);
  const body = async (c: Context): Promise<Record<string, unknown>> => {
    try {
      const b: unknown = await c.req.json();
      return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  /**
   * Loads the flight and my passengers, runs `fn` (which may change the state) and saves,
   * all in one transaction. `fn` returns a Response to stop with an error, or nothing.
   */
  const withMyFlight = (c: Context<AppEnv>, fn: (st: FlightState, mine: number[], row: FlightRow) => Response | void) => {
    const userId = c.get('user').id;
    const flightId = c.req.param('id') ?? '';
    return tx(db, () => {
      const row = loadRow(db, flightId);
      if (!row) return err(c, 404, 'not_on_flight');
      const st = loadState(row);
      const mine = myPax(db, st, flightId, userId).map((r) => r.id);
      if (mine.length === 0) return err(c, 404, 'not_on_flight');
      const stop = fn(st, mine, row);
      if (stop) return stop;
      save(db, row.id, st, now());
      const after = myPax(db, st, flightId, userId).map((r) => r.id);
      return after.length ? c.json({ flight: view(db, row, st, after) }) : c.json({ flight: null });
    });
  };

  /** The flight the user joined most recently, or null. */
  app.get('/flights/current', (c) => {
    const userId = c.get('user').id;
    const m = db.prepare('SELECT flight_id FROM flight_members WHERE user_id = ? ORDER BY joined_at DESC LIMIT 1')
      .get(userId) as { flight_id: string } | undefined;
    const row = m ? loadRow(db, m.flight_id) : undefined;
    if (!m || !row) return c.json({ flight: null });
    const st = loadState(row);
    const mine = myPax(db, st, row.id, userId).map((r) => r.id);
    return c.json({ flight: mine.length ? view(db, row, st, mine) : null });
  });

  /** Options shared by both ways of joining. `add`: this pass belongs to someone travelling with me. */
  const joinOptions = (b: Record<string, unknown>) => ({
    add: b.add === true,
    flightId: typeof b.flightId === 'string' ? b.flightId : undefined,
  });

  /**
   * Join a flight with the text read from the boarding pass barcode. The server reads it itself,
   * so the seat is the one printed on the pass, not one typed by the user.
   * Scanning my own pass again is how a seat change is registered.
   */
  app.post('/flights/join', async (c) => {
    const b = await body(c);
    if (typeof b.barcode !== 'string' || b.barcode.length > 2000) return err(c, 400, 'bad_pass', { reason: 'too_short' });
    return joinWithBarcode(c, b.barcode, joinOptions(b));
  });

  /**
   * Join with a picture of the boarding pass (screenshot of a wallet pass, photo): base64 PNG or
   * JPEG. The image is only decoded in memory, never stored or logged.
   */
  app.post('/flights/join-image', async (c) => {
    const b = await body(c);
    if (typeof b.image !== 'string' || b.image.length === 0) return err(c, 400, 'bad_image');
    // base64 is 4/3 of the bytes: refuse oversized uploads before decoding them.
    if (b.image.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4) return err(c, 400, 'image_too_large');
    const texts = await readBarcodesInImage(Buffer.from(b.image, 'base64'));
    if (texts.length === 0) return err(c, 400, 'no_barcode');
    const barcode = texts.find((x) => parseBoardingPass(x, new Date(now())).ok) ?? texts[0];
    return joinWithBarcode(c, barcode, joinOptions(b));
  });

  const joinWithBarcode = (c: Context<AppEnv>, barcode: string, opts: { add: boolean; flightId?: string }) => {
    const t = now();
    const parsed = parseBoardingPass(barcode, new Date(t));
    if (!parsed.ok) return err(c, 400, 'bad_pass', { reason: parsed.error });
    const pass = parsed.pass;
    const user = c.get('user');
    const number = pass.flightNumber.replace(/^0+/, '') || '0';
    const date = isoDate(pass.date);
    // A sample pass opens this account's private copy of the demo flight; a real pass for the
    // same flight number always goes to the real flight.
    const demo = isDemoPass(pass) ? demoFlightFor(pass.carrier, number) : null;
    const flightId = demo ? `demo-${user.id}-${pass.carrier}${number}-${date}` : `${pass.carrier}${number}-${date}`;
    // The pass has the day but not the year: a day already gone means a flight that has left.
    // Demo flights are exempt, so the sample passes keep working all year.
    if (!demo && date < isoDate(new Date(t))) return err(c, 409, 'flight_departed', { date });
    // A companion's pass must be for the flight I am adding them to.
    if (opts.add && opts.flightId && opts.flightId !== flightId) return err(c, 409, 'different_flight');
    const passHash = createHmac('sha256', secret)
      .update(['pass', flightId, pass.surname.toUpperCase(), pass.firstName.toUpperCase(), pass.pnr.toUpperCase()].join('|'))
      .digest('hex');

    return tx(db, () => {
      let row = loadRow(db, flightId);
      if (!row) {
        // The aircraft is not on the boarding pass: start from the layout that fits this seat.
        const guessed = guessCabin([pass.seat]);
        if (!demo && !guessed) return err(c, 409, 'join_failed', { reason: 'bad_seat' });
        const st = demo ? createDemoFlight(demo) : newFlight(guessed!);
        db.prepare(`INSERT INTO flights (id, carrier, number, date, origin, destination, demo, state, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(flightId, pass.carrier, number, date, pass.from, pass.to, demo ? 1 : 0, JSON.stringify(st), t, t);
        row = loadRow(db, flightId)!;
      }
      const st = loadState(row);

      // The same pass already belongs to another account on this flight.
      const owner = db.prepare('SELECT user_id FROM flight_members WHERE flight_id = ? AND pass_hash = ? AND user_id != ?')
        .get(flightId, passHash, user.id) as { user_id: string } | undefined;
      if (owner) return err(c, 409, 'pass_in_use');

      // A seat the guessed layout doesn't have (e.g. 40J on a "3-3"): the aircraft is bigger than guessed.
      if (st.cabin.guessed && !seatExists(st.cabin, pass.seat)) {
        const seen = st.pax.flatMap((p) => (p.pref?.kind === 'seat' ? [p.seat, p.pref.seat] : [p.seat]));
        const bigger = guessCabin([...seen, pass.seat]);
        if (bigger) setCabin(st, bigger);
      }

      const mine = myPax(db, st, flightId, user.id);
      const touch = () => db.prepare('UPDATE flight_members SET joined_at = ? WHERE flight_id = ? AND user_id = ?').run(t, flightId, user.id);
      const reply = () => c.json({ flight: view(db, row!, st, myPax(db, st, flightId, user.id).map((r) => r.id)), barcode });

      // One of my passengers scanned again: a different seat means the seat was changed.
      // (Rows saved before pass hashes existed are matched by name.)
      const same = mine.find((r) => r.passHash === passHash || (!r.passHash && byId(st, r.id)!.name === pass.displayName));
      if (same) {
        const reason = changeSeat(st, same.id, pass.seat);
        if (reason) return err(c, 409, 'join_failed', { reason });
        db.prepare('UPDATE flight_members SET pass_hash = ? WHERE flight_id = ? AND pax_id = ?').run(passHash, flightId, same.id);
        touch();
        save(db, flightId, st, t);
        return reply();
      }
      // Someone else's pass: only when explicitly adding a travel companion, never by mistake.
      if (mine.length > 0 && !opts.add) return err(c, 409, 'other_passenger', { name: pass.displayName });
      if (mine.length >= MAX_PASSES) return err(c, 409, 'too_many_passes', { max: MAX_PASSES });

      // My passengers are linked to my first one, so the matcher seats them together. Added
      // quietly and linked both ways before the matcher runs: a passenger who wants the link
      // needs no confirmation for their own moves.
      const first = mine.length ? byId(st, mine[0].id)! : undefined;
      const reason = addPax(st, {
        name: pass.displayName, seat: pass.seat, willing: user.settings.willing, strict: user.settings.sameTypeOnly,
        pref: first ? { kind: 'pax', id: first.id } : null,
      }, true);
      if (reason) return err(c, 409, 'join_failed', { reason });
      const paxId = st.pax[st.pax.length - 1].id;
      if (first && !first.pref) {
        first.pref = { kind: 'pax', id: paxId };
        first.t = st.ev + st.nextId;
      }
      runMatcher(st);
      db.prepare('INSERT INTO flight_members (flight_id, user_id, pax_id, joined_at, pass_hash) VALUES (?, ?, ?, ?, ?)')
        .run(flightId, user.id, paxId, t, passHash);
      touch();
      save(db, flightId, st, t);
      return reply();
    });
  };

  /**
   * Find the person I travel with by name. Only the best few matches are returned, for a query of
   * at least 2 letters matching the start of a name or surname, so the list of names can't be read.
   */
  app.get('/flights/:id/search', (c) => {
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    return withMyFlight(c, (st, mine) => {
      if (q.length < 2) return c.json({ results: [] });
      const results = st.pax
        .filter((p) => !mine.includes(p.id) && p.name.toLowerCase().split(/[\s.]+/).some((w) => w.startsWith(q)))
        .slice(0, SEARCH_LIMIT)
        .map((p) => ({ id: p.id, name: p.name, seat: p.seat }));
      return c.json({ results });
    });
  });

  /** Who I want to sit next to: a passenger on the app ({ paxId }) or a seat ({ seat }). */
  app.post('/flights/:id/companion', async (c) => {
    const b = await body(c);
    return withMyFlight(c, (st, mine) => {
      const me = byId(st, mine[0])!;
      let pref: Pref;
      if (typeof b.paxId === 'number') {
        if (b.paxId === me.id || !byId(st, b.paxId)) return err(c, 400, 'invalid_companion', { reason: 'unknown_pax' });
        pref = { kind: 'pax', id: b.paxId };
      } else if (typeof b.seat === 'string') {
        const seat = normSeat(b.seat);
        if (!seat || !seatExists(st.cabin, seat)) return err(c, 400, 'invalid_companion', { reason: 'bad_seat' });
        if (seat === me.seat) return err(c, 400, 'invalid_companion', { reason: 'own_seat' });
        const there = st.pax.find((p) => p.seat === seat);
        pref = there ? { kind: 'pax', id: there.id } : { kind: 'seat', seat };
      } else {
        return err(c, 400, 'invalid_companion', { reason: 'missing' });
      }
      me.pref = pref;
      me.t = st.ev + st.nextId;
      runMatcher(st);
    });
  });

  /** The answer for one of my passengers asked to move (`paxId`, default: the first one asked). */
  app.post('/flights/:id/proposals/:pid/respond', async (c) => {
    const b = await body(c);
    if (typeof b.accept !== 'boolean') return err(c, 400, 'invalid_answer');
    const pid = Number(c.req.param('pid'));
    return withMyFlight(c, (st, mine) => {
      const pr = st.props.find((p) => p.id === pid);
      if (!pr) return err(c, 404, 'proposal_not_found');
      const asked = pr.moves.filter((x) => mine.includes(x.id) && !x.ok);
      const m = typeof b.paxId === 'number' ? asked.find((x) => x.id === b.paxId) : asked[0];
      if (!m) return err(c, 409, 'nothing_to_answer');
      respond(st, pid, m.id, b.accept as boolean);
    });
  });

  /** Demo flights only: answer on behalf of a passenger with no account. */
  app.post('/flights/:id/proposals/:pid/simulate', async (c) => {
    const b = await body(c);
    if (typeof b.accept !== 'boolean' || typeof b.paxId !== 'number') return err(c, 400, 'invalid_answer');
    const pid = Number(c.req.param('pid'));
    const paxId = b.paxId;
    return withMyFlight(c, (st, _mine, row) => {
      if (row.demo !== 1) return err(c, 403, 'not_demo');
      if (members(db, row.id).has(paxId)) return err(c, 403, 'real_passenger');
      const pr = st.props.find((p) => p.id === pid);
      const m = pr?.moves.find((x) => x.id === paxId);
      if (!pr || !m || m.ok) return err(c, 409, 'nothing_to_answer');
      respond(st, pid, paxId, b.accept as boolean);
    });
  });

  /** Remove one of my passengers (e.g. a companion's pass added by mistake). */
  app.delete('/flights/:id/passengers/:paxId', (c) => {
    const paxId = Number(c.req.param('paxId'));
    const userId = c.get('user').id;
    return withMyFlight(c, (st, mine, row) => {
      if (!mine.includes(paxId)) return err(c, 404, 'not_your_passenger');
      removeMine(db, st, row.id, userId, [paxId]);
    });
  });

  /** Leave the flight with all my passengers: my proposals are cancelled and the others recomputed. */
  app.delete('/flights/:id/membership', (c) => {
    const userId = c.get('user').id;
    const flightId = c.req.param('id');
    return tx(db, () => {
      const row = loadRow(db, flightId);
      if (!row) return err(c, 404, 'not_on_flight');
      const st = loadState(row);
      const mine = myPax(db, st, flightId, userId).map((r) => r.id);
      if (mine.length === 0) return err(c, 404, 'not_on_flight');
      removeMine(db, st, flightId, userId, mine);
      db.prepare('DELETE FROM flight_members WHERE flight_id = ? AND user_id = ?').run(flightId, userId);
      save(db, row.id, st, now());
      return c.json({ ok: true });
    });
  });
}
