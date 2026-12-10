import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addPax, contiguous, groups, newFlight, normSeat, respond, satisfied, setOpt, typeOf, type FlightState,
} from './matcher.ts';
import { parseBoardingPass, SAMPLE_PASS } from './bcbp.ts';

const seatOf = (st: FlightState, name: string) => st.pax.find((p) => p.name === name)!.seat;
const idOf = (st: FlightState, name: string) => st.pax.find((p) => p.name === name)!.id;

/** The example from the original brief: A in 14B wants to sit with A2 in 31B; B sits in 31C. */
function brief() {
  const st = newFlight(32);
  addPax(st, { name: 'A2', seat: '31B' });
  addPax(st, { name: 'B', seat: '31C' });
  addPax(st, { name: 'A', seat: '14B', pref: { kind: 'pax', id: idOf(st, 'A2') } });
  return st;
}

test('seat helpers', () => {
  const st = newFlight(32);
  assert.equal(normSeat(' 014c '), '14C');
  assert.equal(normSeat('14I'), null, 'no aircraft uses the letter I');
  assert.equal(typeOf(st, '3A'), 'finestrino');
  assert.equal(typeOf(st, '3C'), 'corridoio');
  assert.equal(typeOf(st, '3E'), 'centrale');
  assert.equal(contiguous(st, ['5B', '5C']), true);
  assert.equal(contiguous(st, ['5C', '5D']), false, 'aisle splits C and D');
  assert.equal(contiguous({ ...st, opts: { ...st.opts, aisle: true } }, ['5C', '5D']), true);
  assert.equal(contiguous(st, ['5B', '6B']), false);
  assert.equal(addPax(st, { name: 'X', seat: '14G' }), 'bad_seat', 'no G on a 3-3 cabin');
});

test('brief example: B is asked to move to 14B, A moves next to A2', () => {
  const st = brief();
  assert.equal(st.props.length, 1);
  const [pr] = st.props;
  assert.deepEqual(
    pr.moves.map((m) => [m.from, m.to, m.role, m.ok]),
    [['14B', '31C', 'member', true], ['31C', '14B', 'displaced', false]],
  );
  respond(st, pr.id, idOf(st, 'B'), true);
  assert.equal(seatOf(st, 'A'), '31C');
  assert.equal(seatOf(st, 'B'), '14B');
  assert.equal(st.props.length, 0);
  assert.ok(groups(st).every((g) => satisfied(st, g)));
});

test('refusal is remembered and the group waits, with a gate suggestion', () => {
  const st = brief();
  respond(st, st.props[0].id, idOf(st, 'B'), false);
  assert.equal(st.props.length, 0);
  const w = Object.values(st.waiting);
  assert.equal(w.length, 1);
  assert.deepEqual(w[0].ask, ['31A']);
});

test('friend not on the app is a fixed anchor seat', () => {
  const st = newFlight(32);
  addPax(st, { name: 'Sara', seat: '22D', willing: false });
  addPax(st, { name: 'Paolo', seat: '22F' });
  addPax(st, { name: 'Giulia', seat: '8A', pref: { kind: 'seat', seat: '22E' } });
  assert.deepEqual(st.props[0].moves.map((m) => `${m.from}->${m.to}`), ['8A->22F', '22F->8A']);
});

test('strict mode never sends an aisle passenger to a middle seat', () => {
  const st = newFlight(32, { strict: true });
  addPax(st, { name: 'A2', seat: '31B' });
  addPax(st, { name: 'B', seat: '31C' });
  addPax(st, { name: 'A', seat: '14B', pref: { kind: 'pax', id: idOf(st, 'A2') } });
  assert.equal(st.props.length, 0, '31C corridoio → 14B centrale is a downgrade');
});

test('a third member joining cancels the pair proposal and replans for three', () => {
  const st = newFlight(32);
  addPax(st, { name: 'S', seat: '11F' });
  addPax(st, { name: 'X', seat: '11E' });
  addPax(st, { name: 'L', seat: '3A', pref: { kind: 'pax', id: idOf(st, 'S') } });
  assert.equal(st.props.length, 1);
  const first = st.props[0].id;
  addPax(st, { name: 'D', seat: '27B', pref: { kind: 'pax', id: idOf(st, 'S') } });
  assert.ok(!st.props.some((p) => p.id === first), 'old proposal for two is gone');
  assert.ok(st.log.some((l) => l.text.includes(`Proposta #${first} annullata`)));
});

test('seat already taken and invalid seats are rejected', () => {
  const st = newFlight(32);
  assert.equal(addPax(st, { name: 'A', seat: '3A' }), null);
  assert.equal(addPax(st, { name: 'B', seat: '3a' }), 'seat_taken');
  assert.equal(addPax(st, { name: 'C', seat: '40A' }), 'bad_seat');
  assert.equal(addPax(st, { name: ' ', seat: '4A' }), 'no_name');
  assert.equal(addPax(st, { name: 'D', seat: '5A', pref: { kind: 'seat', seat: '5A' } }), 'pref_is_own');
});

test('aisle option makes C and D count as next to each other', () => {
  const st = newFlight(32);
  addPax(st, { name: 'P1', seat: '10C' });
  addPax(st, { name: 'P2', seat: '10D', pref: { kind: 'pax', id: idOf(st, 'P1') } });
  assert.equal(Object.keys(st.waiting).length + st.props.length, 1, 'C–D not adjacent by default');
  setOpt(st, 'aisle', true);
  assert.ok(groups(st).every((g) => satisfied(st, g)));
});

test('accepting every proposal never seats two people in the same seat', () => {
  const st = newFlight(32);
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let r = 1; r <= 32; r++)
    for (const c of 'ABCDEF')
      if (rnd() < 0.4) addPax(st, { name: `P${r}${c}`, seat: r + c, willing: rnd() > 0.2 }, true);
  const solo = st.pax.filter((p) => !p.pref);
  for (let i = 0; i < 12; i++) {
    const a = solo[Math.floor(rnd() * solo.length)];
    const b = solo[Math.floor(rnd() * solo.length)];
    if (a !== b && !a.pref) a.pref = { kind: 'pax', id: b.id };
  }
  addPax(st, { name: 'Trigger', seat: '32F' });
  for (let i = 0; i < 40 && st.props.length; i++) {
    const p = st.props[0];
    p.moves.filter((m) => !m.ok).forEach((m) => respond(st, p.id, m.id, true));
  }
  const seats = st.pax.map((p) => p.seat);
  assert.equal(new Set(seats).size, seats.length);
});

test('boarding pass: sample BCBP string is read field by field', () => {
  const r = parseBoardingPass(SAMPLE_PASS, new Date(2026, 11, 10));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.pass.displayName, 'Marta R.');
  assert.equal(r.pass.pnr, 'XY7K2Q');
  assert.equal(r.pass.from, 'FCO');
  assert.equal(r.pass.to, 'BCN');
  assert.equal(r.pass.flight, 'XY 2381');
  assert.equal(r.pass.seat, '14C');
  assert.equal(r.pass.date.getMonth(), 11);
  assert.equal(r.pass.date.getDate(), 18);
});

test('boarding pass: rejects junk and passes without a seat', () => {
  const junk = parseBoardingPass('hello');
  assert.ok(!junk.ok && junk.error === 'too_short');
  const noSeat = SAMPLE_PASS.slice(0, 48) + '    ' + SAMPLE_PASS.slice(52);
  const r = parseBoardingPass(noSeat);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.error, 'no_seat');
});

test('personal like-for-like: only that passenger is protected from a middle seat', () => {
  const st = newFlight(32);
  addPax(st, { name: 'A2', seat: '31B' });
  addPax(st, { name: 'B', seat: '31C', strict: true });
  addPax(st, { name: 'A', seat: '14B', pref: { kind: 'pax', id: idOf(st, 'A2') } });
  assert.equal(st.props.length, 0, 'B (aisle) refuses a middle seat');

  const st2 = newFlight(32);
  addPax(st2, { name: 'A2', seat: '31B' });
  addPax(st2, { name: 'B', seat: '31C' });
  addPax(st2, { name: 'A', seat: '14B', strict: true, pref: { kind: 'pax', id: idOf(st2, 'A2') } });
  assert.equal(st2.props.length, 1, 'the strict flag of the mover does not block the displaced passenger');
});
