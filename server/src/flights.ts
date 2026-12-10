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
import { createDemoFlight, demoFlightFor } from './demo.ts';
import { MAX_IMAGE_BYTES, readBarcodesInImage } from './barcode.ts';

/**
 * Flights live on the server: every passenger of a flight sees the same state, and the matcher
 * runs here whenever someone joins, picks a companion, answers or leaves.
 * node:sqlite is synchronous and each change runs in one transaction with no await inside,
 * so two requests can never interleave on the same flight.
 */


/** What the app receives: the flight as seen by one passenger. */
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
  me: { id: number; name: string; seat: string; pref: Pref; willing: boolean };
  /** Everyone on the flight (name and seat), for the seat map and the companion search. */
  pax: { id: number; name: string; seat: string; bot: boolean }[];
  /** The open proposal that involves me, if any (as the one moving, or the one asked to give up a seat). */
  proposal: Proposal | null;
  /** My group (me + who I want to sit with), if I asked for someone. */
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
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Flight state as saved, upgraded if it was saved by an older version. */
const loadState = (row: FlightRow) => upgradeState(JSON.parse(row.state) as FlightState);

const loadRow = (db: DB, id: string) => db.prepare('SELECT * FROM flights WHERE id = ?').get(id) as FlightRow | undefined;
const save = (db: DB, id: string, st: FlightState, t: number) =>
  db.prepare('UPDATE flights SET state = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(st), t, id);

/** Passenger id → account id, for the real people on a flight. */
function members(db: DB, flightId: string): Map<number, string> {
  const rows = db.prepare('SELECT pax_id, user_id FROM flight_members WHERE flight_id = ?').all(flightId) as { pax_id: number; user_id: string }[];
  return new Map(rows.map((r) => [Number(r.pax_id), String(r.user_id)]));
}

const myPaxId = (db: DB, flightId: string, userId: string) =>
  (db.prepare('SELECT pax_id FROM flight_members WHERE flight_id = ? AND user_id = ?').get(flightId, userId) as { pax_id: number } | undefined)?.pax_id;

function view(db: DB, row: FlightRow, st: FlightState, paxId: number): FlightView {
  const me = byId(st, paxId)!;
  const mem = members(db, row.id);
  const g = groups(st).find((x) => x.members.includes(paxId));
  return {
    id: row.id,
    flight: `${row.carrier} ${row.number}`,
    date: row.date,
    from: row.origin,
    to: row.destination,
    rows: cabinRows(st.cabin),
    cabin: st.cabin,
    demo: row.demo === 1,
    me: { id: me.id, name: me.name, seat: me.seat, pref: me.pref, willing: me.willing },
    pax: st.pax.map((p) => ({ id: p.id, name: p.name, seat: p.seat, bot: !mem.has(p.id) })),
    proposal: proposalFor(st, paxId) ?? null,
    group: g ? { members: g.members, anchors: g.anchors, together: satisfied(st, g), waiting: st.waiting[g.key] ?? null } : null,
  };
}

/** Applies changed "willing" / "like-for-like" settings to every flight the user is on. */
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

/** Removes the user from every flight (account deletion): their proposals are cancelled and recomputed. */
export function leaveAllFlights(db: DB, userId: string, t: number) {
  const rows = db.prepare('SELECT flight_id, pax_id FROM flight_members WHERE user_id = ?').all(userId) as { flight_id: string; pax_id: number }[];
  for (const r of rows) {
    tx(db, () => {
      const row = loadRow(db, r.flight_id);
      if (row) {
        const st = loadState(row);
        removePax(st, Number(r.pax_id));
        save(db, row.id, st, t);
      }
      db.prepare('DELETE FROM flight_members WHERE flight_id = ? AND user_id = ?').run(r.flight_id, userId);
    });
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
   * Loads the flight and my passenger, runs `fn` (which may change the state) and saves,
   * all in one transaction. `fn` returns a Response to stop with an error, or nothing.
   */
  const withMyFlight = (c: Context<AppEnv>, fn: (st: FlightState, meId: number, row: FlightRow) => Response | void) => {
    const userId = c.get('user').id;
    const flightId = c.req.param('id') ?? '';
    return tx(db, () => {
      const row = loadRow(db, flightId);
      const paxId = row ? myPaxId(db, flightId, userId) : undefined;
      if (!row || paxId === undefined) return err(c, 404, 'not_on_flight');
      const st = loadState(row);
      const stop = fn(st, Number(paxId), row);
      if (stop) return stop;
      save(db, row.id, st, now());
      return c.json({ flight: view(db, row, st, Number(paxId)) });
    });
  };

  /** The flight the user joined most recently, or null. */
  app.get('/flights/current', (c) => {
    const m = db.prepare('SELECT flight_id, pax_id FROM flight_members WHERE user_id = ? ORDER BY joined_at DESC LIMIT 1')
      .get(c.get('user').id) as { flight_id: string; pax_id: number } | undefined;
    const row = m ? loadRow(db, m.flight_id) : undefined;
    if (!m || !row) return c.json({ flight: null });
    const st = loadState(row);
    if (!byId(st, Number(m.pax_id))) return c.json({ flight: null });
    return c.json({ flight: view(db, row, st, Number(m.pax_id)) });
  });

  /**
   * Join a flight with the text read from the boarding pass barcode. The server reads it itself,
   * so the seat is the one printed on the pass, not one typed by the user.
   * Scanning again is how a seat change is registered.
   */
  app.post('/flights/join', async (c) => {
    const b = await body(c);
    if (typeof b.barcode !== 'string' || b.barcode.length > 2000) return err(c, 400, 'bad_pass', { reason: 'too_short' });
    return joinWithBarcode(c, b.barcode);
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
    return joinWithBarcode(c, barcode);
  });

  const joinWithBarcode = (c: Context<AppEnv>, barcode: string) => {
    const t = now();
    const parsed = parseBoardingPass(barcode, new Date(t));
    if (!parsed.ok) return err(c, 400, 'bad_pass', { reason: parsed.error });
    const pass = parsed.pass;
    const user = c.get('user');
    const number = pass.flightNumber.replace(/^0+/, '') || '0';
    const date = isoDate(pass.date);
    const flightId = `${pass.carrier}${number}-${date}`;
    const demo = demoFlightFor(pass.carrier, number);
    // The pass has the day but not the year: a day already gone means a flight that has left.
    // Demo flights are exempt, so the sample passes keep working all year.
    if (!demo && date < isoDate(new Date(t))) return err(c, 409, 'flight_departed', { date });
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

      // Already on this flight: a new pass with a different seat means the seat was changed.
      const existing = myPaxId(db, flightId, user.id);
      if (existing !== undefined && byId(st, Number(existing))) {
        const reason = changeSeat(st, Number(existing), pass.seat);
        if (reason) return err(c, 409, 'join_failed', { reason });
        db.prepare('UPDATE flight_members SET joined_at = ?, pass_hash = ? WHERE flight_id = ? AND user_id = ?').run(t, passHash, flightId, user.id);
        save(db, flightId, st, t);
        return c.json({ flight: view(db, row, st, Number(existing)), barcode });
      }

      const reason = addPax(st, { name: pass.displayName, seat: pass.seat, willing: user.settings.willing, strict: user.settings.sameTypeOnly });
      if (reason) return err(c, 409, 'join_failed', { reason });
      const paxId = st.pax[st.pax.length - 1].id;
      db.prepare(`INSERT INTO flight_members (flight_id, user_id, pax_id, joined_at, pass_hash) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(flight_id, user_id) DO UPDATE SET pax_id = excluded.pax_id, joined_at = excluded.joined_at, pass_hash = excluded.pass_hash`)
        .run(flightId, user.id, paxId, t, passHash);
      save(db, flightId, st, t);
      return c.json({ flight: view(db, row, st, paxId), barcode });
    });
  };


  /** Who I want to sit next to: a passenger on the app ({ paxId }) or a seat ({ seat }). */
  app.post('/flights/:id/companion', async (c) => {
    const b = await body(c);
    return withMyFlight(c, (st, meId) => {
      const me = byId(st, meId)!;
      let pref: Pref;
      if (typeof b.paxId === 'number') {
        if (b.paxId === meId || !byId(st, b.paxId)) return err(c, 400, 'invalid_companion', { reason: 'unknown_pax' });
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

  /** My answer to a proposal that asks me to move. */
  app.post('/flights/:id/proposals/:pid/respond', async (c) => {
    const b = await body(c);
    if (typeof b.accept !== 'boolean') return err(c, 400, 'invalid_answer');
    const pid = Number(c.req.param('pid'));
    return withMyFlight(c, (st, meId) => {
      const pr = st.props.find((p) => p.id === pid);
      if (!pr) return err(c, 404, 'proposal_not_found');
      const m = pr.moves.find((x) => x.id === meId);
      if (!m || m.ok) return err(c, 409, 'nothing_to_answer');
      respond(st, pid, meId, b.accept as boolean);
    });
  });

  /** Demo flights only: answer on behalf of a passenger with no account. */
  app.post('/flights/:id/proposals/:pid/simulate', async (c) => {
    const b = await body(c);
    if (typeof b.accept !== 'boolean' || typeof b.paxId !== 'number') return err(c, 400, 'invalid_answer');
    const pid = Number(c.req.param('pid'));
    const paxId = b.paxId;
    return withMyFlight(c, (st, _meId, row) => {
      if (row.demo !== 1) return err(c, 403, 'not_demo');
      if (members(db, row.id).has(paxId)) return err(c, 403, 'real_passenger');
      const pr = st.props.find((p) => p.id === pid);
      const m = pr?.moves.find((x) => x.id === paxId);
      if (!pr || !m || m.ok) return err(c, 409, 'nothing_to_answer');
      respond(st, pid, paxId, b.accept as boolean);
    });
  });

  /** Leave the flight: my proposals are cancelled and the others recomputed. */
  app.delete('/flights/:id/membership', (c) => {
    const userId = c.get('user').id;
    const flightId = c.req.param('id');
    return tx(db, () => {
      const row = loadRow(db, flightId);
      const paxId = row ? myPaxId(db, flightId, userId) : undefined;
      if (!row || paxId === undefined) return err(c, 404, 'not_on_flight');
      const st = loadState(row);
      removePax(st, Number(paxId));
      save(db, row.id, st, now());
      db.prepare('DELETE FROM flight_members WHERE flight_id = ? AND user_id = ?').run(flightId, userId);
      return c.json({ ok: true });
    });
  });
}
