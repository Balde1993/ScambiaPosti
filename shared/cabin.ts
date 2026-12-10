/**
 * Cabin layouts ("seat maps") the matcher reasons on: which seats exist, where the aisles are,
 * who sits next to whom, and whether a seat is window, middle or aisle.
 *
 * Real seat maps differ by airline even for the same aircraft, so these are generic layouts per
 * aircraft family. A layout is a list of zones (row ranges) because the front of the cabin can
 * be laid out differently (e.g. business 2-2 ahead of economy 3-3).
 */

export type SeatType = 'finestrino' | 'centrale' | 'corridoio';

export interface CabinZone {
  /** First and last row of the zone, inclusive. */
  from: number;
  to: number;
  /** Seat letters of each block, left to right. There is an aisle between consecutive blocks. */
  sections: string[][];
}

export interface Cabin {
  /** Layout id, e.g. 'narrow-33'. */
  id: string;
  /** Configuration as people say it, e.g. "3-3" or "3-3-3". */
  config: string;
  /** Typical aircraft with this layout, shown to the user. */
  examples: string;
  zones: CabinZone[];
  /** Row numbers some airlines leave out (e.g. 13). Seats in them do not exist. */
  skipRows: number[];
  /** True when the layout was guessed from the seats on boarding passes, not known for this flight. */
  guessed?: boolean;
}

/** Highest row number of the cabin. */
export const cabinRows = (c: Cabin) => Math.max(...c.zones.map((z) => z.to));

const uniform = (id: string, config: string, examples: string, rows: number, sections: string[][]): Cabin => ({
  id, config, examples, zones: [{ from: 1, to: rows, sections }], skipRows: [],
});
const split = (s: string) => s.split('|').map((b) => b.split(''));

/** Generic layouts, from the smallest. Row counts are typical economy cabins. */
export const CABINS = {
  'regional-22': uniform('regional-22', '2-2', 'ATR 72, Embraer E190', 20, split('AC|DF')),
  'narrow-33': uniform('narrow-33', '3-3', 'Airbus A320, Boeing 737', 32, split('ABC|DEF')),
  'wide-242': uniform('wide-242', '2-4-2', 'Airbus A330, Boeing 767', 45, split('AC|DEFG|HK')),
  'wide-333': uniform('wide-333', '3-3-3', 'Boeing 787, Airbus A350', 50, split('ABC|DEF|HJK')),
  'wide-343': uniform('wide-343', '3-4-3', 'Boeing 777', 55, split('ABC|DEFG|HJK')),
} satisfies Record<string, Cabin>;
export type CabinId = keyof typeof CABINS;

/** A copy of a generic layout, optionally with a different number of rows. */
export function cabinOf(id: CabinId, rows?: number): Cabin {
  const c = JSON.parse(JSON.stringify(CABINS[id])) as Cabin;
  if (rows !== undefined) c.zones[c.zones.length - 1].to = rows;
  return c;
}

/**
 * ICAO aircraft type codes (as flight-data services return them) → generic layout.
 * Used once the flight's aircraft is known; unknown codes fall back to guessing from seats.
 */
const AIRCRAFT: Record<string, CabinId> = {
  AT72: 'regional-22', AT76: 'regional-22', E170: 'regional-22', E175: 'regional-22', E190: 'regional-22', E195: 'regional-22', E290: 'regional-22', E295: 'regional-22', DH8D: 'regional-22', CRJ9: 'regional-22',
  A319: 'narrow-33', A320: 'narrow-33', A321: 'narrow-33', A19N: 'narrow-33', A20N: 'narrow-33', A21N: 'narrow-33',
  B737: 'narrow-33', B738: 'narrow-33', B739: 'narrow-33', B37M: 'narrow-33', B38M: 'narrow-33', B39M: 'narrow-33', BCS1: 'narrow-33', BCS3: 'narrow-33',
  A332: 'wide-242', A333: 'wide-242', A338: 'wide-242', A339: 'wide-242', B762: 'wide-242', B763: 'wide-242', B764: 'wide-242',
  B788: 'wide-333', B789: 'wide-333', B78X: 'wide-333', A359: 'wide-333', A35K: 'wide-333',
  B772: 'wide-343', B773: 'wide-343', B77W: 'wide-343', B77L: 'wide-343', B779: 'wide-343',
};
export function cabinForAircraft(icaoType: string): Cabin | null {
  const id = AIRCRAFT[icaoType.trim().toUpperCase()];
  return id ? cabinOf(id) : null;
}

/** Syntax only: "14c" → "14C". Letters A–K without I (never used on aircraft). */
export const normSeat = (s: string | null | undefined): string | null => {
  const m = /^\s*0*(\d{1,2})\s*([a-hj-kA-HJ-K])\s*$/.exec(s ?? '');
  return m && Number(m[1]) > 0 ? Number(m[1]) + m[2].toUpperCase() : null;
};
export const rowOf = (s: string): number => parseInt(s, 10);
export const letterOf = (s: string): string => s.slice(-1);

/** Seat blocks of a row, or null if the row does not exist. */
export function rowSections(c: Cabin, row: number): string[][] | null {
  if (c.skipRows.includes(row)) return null;
  return c.zones.find((z) => row >= z.from && row <= z.to)?.sections ?? null;
}

/** Where a seat is in its row: block index and position, or null if it does not exist. */
function place(c: Cabin, seat: string): { sections: string[][]; block: number; pos: number; index: number } | null {
  const sections = rowSections(c, rowOf(seat));
  if (!sections) return null;
  const l = letterOf(seat);
  let index = 0;
  for (let block = 0; block < sections.length; block++) {
    const pos = sections[block].indexOf(l);
    if (pos >= 0) return { sections, block, pos, index: index + pos };
    index += sections[block].length;
  }
  return null;
}

export const seatExists = (c: Cabin, seat: string) => place(c, seat) !== null;

/** Window at the two ends of the row, aisle at the edge of a block, middle otherwise. */
export function seatType(c: Cabin, seat: string): SeatType {
  const p = place(c, seat);
  if (!p) return 'centrale';
  const last = p.sections.length - 1;
  const size = p.sections[p.block].length;
  if ((p.block === 0 && p.pos === 0) || (p.block === last && p.pos === size - 1)) return 'finestrino';
  if (p.pos === 0 || p.pos === size - 1) return 'corridoio';
  return 'centrale';
}

/**
 * True if the seats are side by side in one row. Seats across an aisle count only when
 * `acrossAisle` is on.
 */
export function contiguous(c: Cabin, seats: string[], acrossAisle: boolean): boolean {
  const ps = seats.map((s) => place(c, s));
  if (ps.some((p) => !p)) return false;
  const r = rowOf(seats[0]);
  if (!seats.every((s) => rowOf(s) === r)) return false;
  const sorted = (ps as NonNullable<(typeof ps)[number]>[]).sort((a, b) => a.index - b.index);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].index !== sorted[i - 1].index + 1) return false;
    if (!acrossAisle && sorted[i].block !== sorted[i - 1].block) return false;
  }
  return true;
}

/** Every group of k seats side by side, row by row (the candidate places for a group). */
export function seatBlocks(c: Cabin, k: number, acrossAisle: boolean): string[][] {
  const out: string[][] = [];
  for (let r = 1; r <= cabinRows(c); r++) {
    const sections = rowSections(c, r);
    if (!sections) continue;
    const runs = acrossAisle ? [sections.flat()] : sections;
    for (const run of runs)
      for (let i = 0; i + k <= run.length; i++) out.push(run.slice(i, i + k).map((l) => r + l));
  }
  return out;
}

/** Largest group that fits side by side: within one block, or a whole row across aisles. */
export function largestBlock(c: Cabin, acrossAisle: boolean): number {
  let best = 0;
  for (const z of c.zones)
    best = Math.max(best, acrossAisle ? z.sections.flat().length : Math.max(...z.sections.map((s) => s.length)));
  return best;
}

/** Every seat of the cabin, front to back, left to right. */
export function allSeats(c: Cabin): string[] {
  const out: string[] = [];
  for (let r = 1; r <= cabinRows(c); r++) rowSections(c, r)?.flat().forEach((l) => out.push(r + l));
  return out;
}

/** Order in which a guessed layout grows when a boarding pass shows a seat it does not have. */
const GUESS_ORDER: CabinId[] = ['narrow-33', 'wide-333', 'wide-343'];
/** Rows are capped here when a guessed cabin grows to fit a pass. */
export const MAX_ROWS = 99;

/**
 * For a flight whose aircraft is unknown: the smallest generic layout that has every seat seen
 * so far on boarding passes, with enough rows. Returns null if no layout fits (e.g. seat 120A).
 */
export function guessCabin(seats: string[]): Cabin | null {
  const rows = Math.max(0, ...seats.map(rowOf));
  if (rows > MAX_ROWS) return null;
  for (const id of GUESS_ORDER) {
    const c = cabinOf(id);
    const letters = new Set(c.zones[0].sections.flat());
    if (!seats.every((s) => letters.has(letterOf(s)))) continue;
    if (rows > cabinRows(c)) c.zones[c.zones.length - 1].to = rows;
    c.guessed = true;
    return c;
  }
  return null;
}
