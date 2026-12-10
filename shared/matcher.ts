/**
 * Seat-swap matcher. Pure logic, no React Native imports, so it runs under `node --test`.
 * Errors are returned as codes for the app to translate; the event log stays in Italian (debug only).
 * Ported from the browser simulator: same rules, same costs.
 */

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type SeatType = 'finestrino' | 'centrale' | 'corridoio';

export type Pref = { kind: 'pax'; id: number } | { kind: 'seat'; seat: string } | null;

export interface Passenger {
  id: number;
  name: string;
  seat: string;
  pref: Pref;
  willing: boolean;
  /** Personal "like-for-like only": never moved from window/aisle to a middle seat. */
  strict?: boolean;
  declined: string[];
  t: number;
}

export interface Move {
  id: number;
  from: string;
  to: string;
  role: 'member' | 'displaced';
  ok: boolean;
}

export interface Proposal {
  id: number;
  key: string;
  members: number[];
  anchors: string[];
  block: string[];
  moves: Move[];
}

export interface Group {
  key: string;
  members: number[];
  anchors: string[];
  t: number;
}

/** Why a group cannot be seated together; the app turns it into text in the user's language. */
export type FailReason = 'need_aisle' | 'too_big' | 'no_block';
/** Why a passenger could not be registered. */
export type JoinError = 'no_name' | 'bad_seat' | 'seat_taken' | 'bad_pref' | 'pref_is_own';

export interface Waiting {
  members: number[];
  anchors: string[];
  reason: FailReason;
  ask: string[];
}

export interface Options {
  /** Seats C and D (across the aisle) count as "next to". */
  aisle: boolean;
  /** Never move someone who gives up a window or aisle seat into a middle seat. */
  strict: boolean;
  /** Most people outside the group a single proposal may ask to move. */
  maxMoved: number;
}

export interface LogEntry {
  n: number;
  kind: 'join' | 'prop' | 'done' | 'wait' | 'ok' | 'no';
  text: string;
}

export interface FlightState {
  rows: number;
  nextId: number;
  nextProp: number;
  ev: number;
  pax: Passenger[];
  props: Proposal[];
  log: LogEntry[];
  waiting: Record<string, Waiting>;
  seen: string[];
  opts: Options;
}

interface Plan {
  cost: number;
  moves: Omit<Move, 'ok'>[];
  ask: string[];
  block: string[];
}

export const normSeat = (s: string | null | undefined): string | null => {
  const m = /^\s*0*(\d{1,2})\s*([a-fA-F])\s*$/.exec(s ?? '');
  return m ? Number(m[1]) + m[2].toUpperCase() : null;
};
export const rowOf = (s: string): number => parseInt(s, 10);
export const colOf = (s: string): number => LETTERS.indexOf(s.slice(-1) as (typeof LETTERS)[number]);
export const typeOf = (s: string): SeatType => {
  const c = colOf(s);
  return c === 0 || c === 5 ? 'finestrino' : c === 2 || c === 3 ? 'corridoio' : 'centrale';
};
const rank = (t: SeatType) => (t === 'centrale' ? 0 : 1);

export function newFlight(rows = 32, opts: Partial<Options> = {}): FlightState {
  return {
    rows, nextId: 1, nextProp: 1, ev: 0, pax: [], props: [], log: [], waiting: {}, seen: [],
    opts: { aisle: false, strict: false, maxMoved: 2, ...opts },
  };
}

function log(st: FlightState, kind: LogEntry['kind'], text: string) {
  st.ev++;
  st.log.unshift({ n: st.ev, kind, text });
  if (st.log.length > 120) st.log.pop();
}

export const byId = (st: FlightState, id: number): Passenger | undefined => st.pax.find((p) => p.id === id);
const mustGet = (st: FlightState, id: number): Passenger => {
  const p = byId(st, id);
  if (!p) throw new Error(`Passeggero ${id} inesistente`);
  return p;
};
const occ = (st: FlightState) => new Map(st.pax.map((p) => [p.seat, p] as const));
const names = (st: FlightState, g: { members: number[]; anchors: string[] }) =>
  g.members.map((id) => mustGet(st, id).name).concat(g.anchors.map((s) => 'amico in ' + s)).join(', ');

/**
 * Groups are connected components of "wants to sit next to" links. A seat preference that
 * points at an unregistered seat becomes a fixed anchor: that friend is not on the app.
 */
export function groups(st: FlightState): Group[] {
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  const uni = (a: number, b: number) => parent.set(find(a), find(b));
  st.pax.forEach((p) => parent.set(p.id, p.id));
  const o = occ(st);
  const anch: [number, string][] = [];
  st.pax.forEach((p) => {
    if (!p.pref) return;
    if (p.pref.kind === 'pax') {
      if (byId(st, p.pref.id)) uni(p.id, p.pref.id);
      return;
    }
    const q = o.get(p.pref.seat);
    if (q && q.id !== p.id) uni(p.id, q.id);
    else if (!q) anch.push([p.id, p.pref.seat]);
  });
  const comp = new Map<number, Group>();
  st.pax.forEach((p) => {
    const r = find(p.id);
    if (!comp.has(r)) comp.set(r, { key: '', members: [], anchors: [], t: Infinity });
    const g = comp.get(r)!;
    g.members.push(p.id);
    if (p.pref) g.t = Math.min(g.t, p.t);
  });
  anch.forEach(([id, s]) => {
    const g = comp.get(find(id))!;
    if (!g.anchors.includes(s)) g.anchors.push(s);
  });
  const out = [...comp.values()].filter((g) => g.members.length + g.anchors.length >= 2);
  out.forEach((g) => {
    g.members.sort((a, b) => a - b);
    g.anchors.sort();
    g.key = g.members.join(',') + '|' + g.anchors.join(',');
  });
  return out.sort((a, b) => a.t - b.t);
}

export function contiguous(seats: string[], aisle: boolean): boolean {
  const r = rowOf(seats[0]);
  if (!seats.every((s) => rowOf(s) === r)) return false;
  const c = seats.map(colOf).sort((a, b) => a - b);
  for (let i = 1; i < c.length; i++) {
    if (c[i] !== c[i - 1] + 1) return false;
    if (!aisle && c[i - 1] === 2) return false;
  }
  return true;
}
export const seatsOf = (st: FlightState, g: Group) => g.members.map((id) => mustGet(st, id).seat).concat(g.anchors);
export const satisfied = (st: FlightState, g: Group) => contiguous(seatsOf(st, g), st.opts.aisle);

function blocks(st: FlightState, k: number): string[][] {
  const segs = st.opts.aisle ? [[0, 1, 2, 3, 4, 5]] : [[0, 1, 2], [3, 4, 5]];
  const out: string[][] = [];
  for (let r = 1; r <= st.rows; r++)
    for (const sg of segs)
      for (let i = 0; i + k <= sg.length; i++) out.push(sg.slice(i, i + k).map((c) => r + LETTERS[c]));
  return out;
}

export function locks(st: FlightState) {
  const seats = new Set<string>();
  const pax = new Set<number>();
  st.props.forEach((p) => p.moves.forEach((m) => { seats.add(m.from); seats.add(m.to); pax.add(m.id); }));
  return { seats, pax };
}

/** Cost for whoever gives up a seat; null means not allowed (strict downgrade, flight-wide or personal). */
function penalty(st: FlightState, from: string, to: string, personalStrict = false): number | null {
  const a = typeOf(from);
  const b = typeOf(to);
  let p = Math.abs(rowOf(from) - rowOf(to)) * 0.1;
  if (rank(b) < rank(a)) {
    if (st.opts.strict || personalStrict) return null;
    p += 8;
  } else if (a !== b) p += 2;
  return p;
}

/**
 * Cheapest set of moves that seats group g in one contiguous block.
 * relax=true also allows unregistered seats: used only to suggest who to ask at the gate.
 */
export function planFor(
  st: FlightState,
  g: Group,
  lk: ReturnType<typeof locks>,
  relax: boolean,
  inG: Set<number>,
): Plan | { fail: FailReason } {
  const k = g.members.length + g.anchors.length;
  const max = st.opts.aisle ? 6 : 3;
  if (k > max)
    return { fail: st.opts.aisle ? 'too_big' : 'need_aisle' };
  const o = occ(st);
  let best: Plan | null = null;
  for (const b of blocks(st, k)) {
    if (!g.anchors.every((a) => b.includes(a))) continue;
    const inB = new Set(b);
    const movers = g.members.filter((id) => !inB.has(mustGet(st, id).seat));
    if (movers.some((id) => lk.pax.has(id) || mustGet(st, id).declined.includes(g.key))) continue;
    const targets = b.filter((s) => !g.anchors.includes(s) && !(o.get(s) && g.members.includes(o.get(s)!.id)));
    const disp: Passenger[] = [];
    const ask: string[] = [];
    let ok = true;
    for (const s of targets) {
      if (lk.seats.has(s)) { ok = false; break; }
      const q = o.get(s);
      if (!q) {
        if (relax) { ask.push(s); continue; }
        ok = false; break;
      }
      if (inG.has(q.id) || !q.willing || lk.pax.has(q.id) || q.declined.includes(g.key)) { ok = false; break; }
      disp.push(q);
    }
    if (!ok || (!relax && disp.length > st.opts.maxMoved)) continue;
    const freed = movers.map((id) => mustGet(st, id).seat);
    let bestA: { cost: number; acc: [Passenger, string][] } | null = null;
    const rec = (i: number, used: number, acc: [Passenger, string][], cost: number) => {
      if (i === disp.length) {
        if (!bestA || cost < bestA.cost) bestA = { cost, acc: acc.slice() };
        return;
      }
      freed.forEach((f, j) => {
        if (used & (1 << j)) return;
        const p = penalty(st, disp[i].seat, f, !!disp[i].strict);
        if (p === null) return;
        acc.push([disp[i], f]);
        rec(i + 1, used | (1 << j), acc, cost + p);
        acc.pop();
      });
    };
    rec(0, 0, [], 0);
    const found = bestA as { cost: number; acc: [Passenger, string][] } | null;
    if (!found) continue;
    const moves: Plan['moves'] = movers.map((id, i) => ({ id, from: mustGet(st, id).seat, to: targets[i], role: 'member' }));
    found.acc.forEach(([q, f]) => moves.push({ id: q.id, from: q.seat, to: f, role: 'displaced' }));
    const cost = (movers.length + disp.length + ask.length) * 10 + found.cost + movers.filter((id) => !mustGet(st, id).pref).length * 3;
    if (!best || cost < best.cost) best = { cost, moves, ask, block: b };
  }
  return best ?? { fail: 'no_block' };
}

/** Recompute proposals for every group that is not seated together yet. Runs on every change. */
export function runMatcher(st: FlightState) {
  const gs = groups(st);
  const keys = new Set(gs.map((g) => g.key));
  st.props.filter((pr) => !keys.has(pr.key)).forEach((pr) => log(st, 'no', `Proposta #${pr.id} annullata: il gruppo è cambiato, si ricalcola`));
  st.props = st.props.filter((pr) => keys.has(pr.key));
  const lk = locks(st);
  const inG = new Set(gs.flatMap((g) => g.members));
  st.waiting = {};
  for (const g of gs) {
    if (satisfied(st, g)) {
      if (!st.seen.includes(g.key)) {
        st.seen.push(g.key);
        log(st, 'done', `${names(st, g)} sono già vicini in fila ${rowOf(seatsOf(st, g)[0])}: nessuno scambio necessario`);
      }
      continue;
    }
    if (g.members.some((id) => lk.pax.has(id))) continue;
    const plan = planFor(st, g, lk, false, inG);
    if ('moves' in plan) {
      const pr: Proposal = {
        id: st.nextProp++, key: g.key, members: g.members.slice(), anchors: g.anchors.slice(), block: plan.block,
        moves: plan.moves.map((m) => ({ ...m, ok: m.role === 'member' && !!mustGet(st, m.id).pref })),
      };
      st.props.push(pr);
      pr.moves.forEach((m) => { lk.seats.add(m.from); lk.seats.add(m.to); lk.pax.add(m.id); });
      log(st, 'prop', `Proposta #${pr.id} per ${names(st, g)}: ` + pr.moves.map((m) => `${mustGet(st, m.id).name} ${m.from}→${m.to}`).join(', '));
    } else {
      const tip = planFor(st, g, lk, true, inG);
      st.waiting[g.key] = { members: g.members, anchors: g.anchors, reason: plan.fail, ask: 'moves' in tip ? tip.ask : [] };
      if (!st.seen.includes('w:' + g.key)) {
        st.seen.push('w:' + g.key);
        log(st, 'wait', `${names(st, g)}: nessuno scambio possibile per ora, si riprova al prossimo iscritto`);
      }
    }
  }
}

export interface NewPassenger {
  name: string;
  seat: string;
  pref?: Pref;
  willing?: boolean;
  strict?: boolean;
}

/** Register a passenger. Returns an error code, or null on success. */
export function addPax(st: FlightState, d: NewPassenger, quiet = false): JoinError | null {
  const name = (d.name || '').trim();
  const seat = normSeat(d.seat);
  if (!name) return 'no_name';
  if (!seat || rowOf(seat) < 1 || rowOf(seat) > st.rows) return 'bad_seat';
  const taken = occ(st).get(seat);
  if (taken) return 'seat_taken';
  let pref: Pref = null;
  if (d.pref && d.pref.kind === 'pax' && byId(st, d.pref.id)) pref = { kind: 'pax', id: d.pref.id };
  if (d.pref && d.pref.kind === 'seat') {
    const s = normSeat(d.pref.seat);
    if (!s || rowOf(s) < 1 || rowOf(s) > st.rows) return 'bad_pref';
    if (s === seat) return 'pref_is_own';
    pref = { kind: 'seat', seat: s };
  }
  const p: Passenger = { id: st.nextId++, name, seat, pref, willing: d.willing !== false, strict: !!d.strict, declined: [], t: st.ev + st.nextId };
  st.pax.push(p);
  if (quiet) return null;
  const pt = !pref ? 'nessuna preferenza' : pref.kind === 'pax' ? 'vuole stare accanto a ' + mustGet(st, pref.id).name : 'vuole stare accanto al posto ' + pref.seat;
  log(st, 'join', `${name} si registra in ${seat} (${pt}). Ricalcolo…`);
  runMatcher(st);
  return null;
}

/** A passenger accepts or refuses their move. When everyone has accepted, seats are swapped. */
export function respond(st: FlightState, propId: number, paxId: number, yes: boolean) {
  const pr = st.props.find((x) => x.id === propId);
  if (!pr) return;
  const m = pr.moves.find((x) => x.id === paxId);
  if (!m || m.ok) return;
  const p = mustGet(st, paxId);
  if (yes) {
    m.ok = true;
    log(st, 'ok', `${p.name} accetta di passare da ${m.from} a ${m.to}`);
    if (pr.moves.every((x) => x.ok)) {
      pr.moves.forEach((x) => { mustGet(st, x.id).seat = x.to; });
      st.props = st.props.filter((x) => x !== pr);
      st.seen.push(pr.key);
      log(st, 'done', `Scambio #${pr.id} confermato: ${pr.members.map((id) => mustGet(st, id).name).join(', ')} ora siedono vicini (${pr.block[0]}–${pr.block[pr.block.length - 1]})`);
      runMatcher(st);
    }
  } else {
    p.declined.push(pr.key);
    st.props = st.props.filter((x) => x !== pr);
    log(st, 'no', `${p.name} rifiuta la proposta #${pr.id}: non gli verrà riproposta, si ricalcola`);
    runMatcher(st);
  }
}

export function removePax(st: FlightState, id: number) {
  const p = byId(st, id);
  if (!p) return;
  st.props.filter((pr) => pr.moves.some((m) => m.id === id)).forEach((pr) => log(st, 'no', `Proposta #${pr.id} annullata: ${p.name} ha lasciato il volo`));
  st.props = st.props.filter((pr) => !pr.moves.some((m) => m.id === id));
  st.pax.forEach((q) => { if (q.pref && q.pref.kind === 'pax' && q.pref.id === id) q.pref = { kind: 'seat', seat: p.seat }; });
  st.pax = st.pax.filter((q) => q !== p);
  log(st, 'join', `${p.name} (${p.seat}) si cancella dal volo`);
  runMatcher(st);
}

export function setWilling(st: FlightState, id: number, v: boolean) {
  const p = byId(st, id);
  if (!p) return;
  p.willing = v;
  if (!v)
    st.props
      .filter((pr) => pr.moves.some((m) => m.id === id && m.role === 'displaced'))
      .forEach((pr) => {
        st.props = st.props.filter((x) => x !== pr);
        log(st, 'no', `Proposta #${pr.id} annullata: ${p.name} non è più disponibile`);
      });
  log(st, 'join', `${p.name} ${v ? 'è di nuovo disponibile' : 'non è più disponibile'} a cedere il posto`);
  runMatcher(st);
}

export function setOpt<K extends keyof Options>(st: FlightState, k: K, v: Options[K]) {
  st.opts[k] = v;
  st.seen = st.seen.filter((s) => !s.startsWith('w:'));
  log(st, 'join', 'Regole cambiate: ricalcolo');
  runMatcher(st);
}

/** Proposal that involves a given passenger, if any. */
export const proposalFor = (st: FlightState, paxId: number) => st.props.find((p) => p.moves.some((m) => m.id === paxId));
