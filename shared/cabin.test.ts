import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allSeats, cabinForAircraft, cabinOf, cabinRows, contiguous, guessCabin, largestBlock, seatBlocks, seatExists, seatType,
  type Cabin,
} from './cabin.ts';
import { addPax, newFlight, respond, satisfied, groups, setCabin, upgradeState, type FlightState } from './matcher.ts';

const idOf = (st: FlightState, name: string) => st.pax.find((p) => p.name === name)!.id;

test('generic layouts: seat types follow windows and aisles', () => {
  const n = cabinOf('narrow-33');
  assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F'].map((l) => seatType(n, '10' + l)),
    ['finestrino', 'centrale', 'corridoio', 'corridoio', 'centrale', 'finestrino']);
  const w = cabinOf('wide-343');
  assert.deepEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K'].map((l) => seatType(w, '30' + l)),
    ['finestrino', 'centrale', 'corridoio', 'corridoio', 'centrale', 'centrale', 'corridoio', 'corridoio', 'centrale', 'finestrino']);
  const r = cabinOf('regional-22');
  assert.deepEqual(['A', 'C', 'D', 'F'].map((l) => seatType(r, '5' + l)), ['finestrino', 'corridoio', 'corridoio', 'finestrino']);
  assert.equal(seatExists(r, '5B'), false, 'regional 2-2 has no B');
});

test('wide-body: blocks stay between aisles unless crossing is allowed', () => {
  const w = cabinOf('wide-333');
  assert.equal(contiguous(w, ['20D', '20E', '20F'], false), true);
  assert.equal(contiguous(w, ['20C', '20D'], false), false);
  assert.equal(contiguous(w, ['20F', '20H'], true), true, 'H follows F across the aisle (no G on 3-3-3)');
  assert.equal(largestBlock(w, false), 3);
  assert.equal(largestBlock(w, true), 9);
  assert.equal(largestBlock(cabinOf('wide-343'), false), 4, 'a family of 4 fits the middle block');
  assert.equal(seatBlocks(w, 3, false).length, cabinRows(w) * 3);
});

test('zones and missing rows', () => {
  const c: Cabin = {
    id: 'custom', config: '2-2 / 3-3', examples: '', skipRows: [13],
    zones: [{ from: 1, to: 4, sections: [['A', 'C'], ['D', 'F']] }, { from: 5, to: 30, sections: [['A', 'B', 'C'], ['D', 'E', 'F']] }],
  };
  assert.equal(seatExists(c, '2B'), false);
  assert.equal(seatExists(c, '6B'), true);
  assert.equal(seatExists(c, '13A'), false);
  assert.equal(seatType(c, '2C'), 'corridoio');
  assert.equal(allSeats(c).length, 4 * 4 + 25 * 6);
});

test('aircraft codes map to layouts', () => {
  assert.equal(cabinForAircraft('a20n')?.config, '3-3');
  assert.equal(cabinForAircraft('B789')?.config, '3-3-3');
  assert.equal(cabinForAircraft('B77W')?.config, '3-4-3');
  assert.equal(cabinForAircraft('ZZZZ'), null);
});

test('guessing the layout from boarding-pass seats', () => {
  assert.equal(guessCabin(['14C', '31B'])?.id, 'narrow-33');
  assert.equal(guessCabin(['14C', '40J'])?.id, 'wide-333');
  assert.equal(guessCabin(['14C', '40G'])?.id, 'wide-343');
  const big = guessCabin(['70A'])!;
  assert.equal(cabinRows(big), 70, 'rows grow to the highest row seen');
  assert.equal(big.guessed, true);
  assert.equal(guessCabin(['120A']), null);
});

test('matcher on a 3-3-3 cabin: a family of three in the middle block', () => {
  const st = newFlight(cabinOf('wide-333'));
  addPax(st, { name: 'Mamma', seat: '20E' });
  addPax(st, { name: 'Papà', seat: '20D' });
  addPax(st, { name: 'Vicina', seat: '20F' });
  addPax(st, { name: 'Bimbo', seat: '35B', pref: { kind: 'pax', id: idOf(st, 'Mamma') } });
  const papa = st.pax.find((p) => p.name === 'Papà')!;
  papa.pref = { kind: 'pax', id: idOf(st, 'Mamma') };
  addPax(st, { name: 'Altro', seat: '40A' });
  assert.equal(st.props.length, 1);
  const pr = st.props[0];
  assert.deepEqual(pr.moves.map((m) => [m.from, m.to]), [['35B', '20F'], ['20F', '35B']]);
  respond(st, pr.id, idOf(st, 'Vicina'), true);
  assert.ok(satisfied(st, groups(st)[0]));
});

test('a family of four needs the 4-seat middle block of a 3-4-3', () => {
  const st = newFlight(cabinOf('narrow-33'));
  for (const [n, s] of [['A', '5A'], ['B', '9B'], ['C', '12C'], ['D', '20D']] as const) addPax(st, { name: n, seat: s });
  st.pax.forEach((p, i) => { if (i) p.pref = { kind: 'pax', id: st.pax[0].id }; });
  addPax(st, { name: 'trigger', seat: '30F' });
  assert.equal(Object.values(st.waiting)[0]?.reason, 'need_aisle', 'on a 3-3 four people never fit between aisles');
  assert.equal(setCabin(st, cabinOf('wide-343')), true);
  assert.notEqual(Object.values(st.waiting)[0]?.reason, 'need_aisle');
});

test('setCabin refuses a layout without the registered seats; old saved flights are upgraded', () => {
  const st = newFlight(32);
  addPax(st, { name: 'X', seat: '10B' });
  assert.equal(setCabin(st, cabinOf('regional-22')), false);
  assert.equal(st.cabin.id, 'narrow-33');
  const old = { ...newFlight(28), rows: 28 } as FlightState & { rows?: number };
  delete (old as Partial<FlightState>).cabin;
  const up = upgradeState(old);
  assert.equal(up.cabin.id, 'narrow-33');
  assert.equal(cabinRows(up.cabin), 28);
  assert.equal('rows' in up, false);
});
