import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_PASS, SAMPLE_PASS_WIDE } from '../../shared/bcbp.ts';
import { createApp } from './app.ts';
import { openDb } from './db.ts';

/** A boarding pass barcode (IATA BCBP) for tests. */
const pass = (name: string, seat: string, opts: { carrier?: string; flight?: string; day?: string } = {}) =>
  `M1${name.padEnd(20)}E${'ABC123'.padEnd(7)}FCOBCN${(opts.carrier ?? 'ZZ').padEnd(3)}${(opts.flight ?? '0100').padEnd(5)}${opts.day ?? '352'}Y${seat.padStart(4, '0')}0001 100`;

function setup() {
  const db = openDb(':memory:');
  const sent: { to: string; code: string }[] = [];
  const t = 1_800_000_000_000;
  const app = createApp({ db, secret: 's', now: () => t, ipOf: () => '10.0.0.1', mailer: async (to, code) => { sent.push({ to, code }); } });
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: (await res.json()) as Record<string, any> };
  };
  /** Signs up a new account and returns a client bound to its token. */
  const user = async (email: string) => {
    await call('POST', '/auth/start', { email });
    const code = sent.filter((s) => s.to === email).at(-1)!.code;
    const token = (await call('POST', '/auth/verify', { email, code })).json.token as string;
    return {
      token,
      join: (barcode: string) => call('POST', '/flights/join', { barcode }, token),
      current: async () => (await call('GET', '/flights/current', undefined, token)).json.flight,
      companion: (id: string, target: object) => call('POST', `/flights/${id}/companion`, target, token),
      respond: (id: string, pid: number, accept: boolean) => call('POST', `/flights/${id}/proposals/${pid}/respond`, { accept }, token),
      simulate: (id: string, pid: number, paxId: number, accept: boolean) => call('POST', `/flights/${id}/proposals/${pid}/simulate`, { paxId, accept }, token),
      patch: (b: object) => call('PATCH', '/me', b, token),
      call: (method: string, path: string, b?: unknown) => call(method, path, b, token),
    };
  };
  return { db, user, call };
}

test('flights need an account', async () => {
  const s = setup();
  assert.equal((await s.call('GET', '/flights/current')).status, 401);
  assert.equal((await s.call('POST', '/flights/join', { barcode: SAMPLE_PASS })).status, 401);
});

test('demo flight: sample pass joins a flight full of bots, and a bot answer can be simulated', async () => {
  const s = setup();
  const marta = await s.user('marta@b.it');
  const j = await marta.join(SAMPLE_PASS);
  assert.equal(j.status, 200);
  const f = j.json.flight;
  assert.equal(f.flight, 'XY 2381');
  assert.equal(f.demo, true);
  assert.equal(f.me.seat, '14C');
  assert.equal(f.me.name, 'Marta R.');
  assert.ok(f.pax.length > 20);
  assert.ok(f.pax.filter((p: any) => !p.bot).length === 1, 'only Marta is a real person');
  assert.equal((await marta.current()).id, f.id);

  const luca = f.pax.find((p: any) => p.name === 'Luca R.');
  const c = (await marta.companion(f.id, { paxId: luca.id })).json.flight;
  assert.ok(c.proposal, 'a swap is proposed');
  const ask = c.proposal.moves.find((m: any) => !m.ok);
  assert.equal(ask.from, '31C', 'Paolo is asked for 31C');

  const done = (await marta.simulate(f.id, c.proposal.id, ask.id, true)).json.flight;
  assert.equal(done.proposal, null);
  assert.equal(done.me.seat, '31C');
  assert.equal(done.group.together, true);
});

test('two real passengers: the one asked sees the request on their phone and answers it', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const ada = await s.user('ada@b.it');
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  assert.equal(fa.id, fd.id, 'same flight, same date → same flight id');
  assert.equal(fa.demo, false);

  const withAda = (await anna.companion(fa.id, { paxId: fd.me.id })).json.flight;
  const pr = withAda.proposal;
  assert.ok(pr);

  // Bruno's phone, polling, sees that he is asked to move.
  const fb = await bruno.current();
  assert.equal(fb.proposal.id, pr.id);
  const mine = fb.proposal.moves.find((m: any) => m.id === fb.me.id);
  assert.deepEqual([mine.from, mine.to, mine.ok], ['31C', '14C', false]);

  // Nobody can answer for a real person.
  assert.equal((await anna.simulate(fa.id, pr.id, fb.me.id, true)).status, 403);
  assert.equal((await anna.respond(fa.id, pr.id, true)).status, 409, 'Anna has nothing to answer');

  assert.equal((await bruno.respond(fb.id, pr.id, true)).status, 200);
  const after = await anna.current();
  assert.equal(after.me.seat, '31C');
  assert.equal(after.group.together, true);
  assert.equal((await bruno.current()).me.seat, '14C');
});

test('a refusal cancels the proposal and the group waits', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  const fb = (await bruno.join(pass('NERI/BRUNO', '31C'))).json.flight;
  const ada = await s.user('ada@b.it');
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  const pr = (await anna.companion(fa.id, { paxId: fd.me.id })).json.flight.proposal;
  await bruno.respond(fb.id, pr.id, false);
  const a = await anna.current();
  assert.equal(a.proposal, null);
  assert.equal(a.group.together, false);
  assert.ok(a.group.waiting, 'Anna waits for the next registration');
});

test('joining: same pass twice is the same passenger; a seat claimed by someone else is refused', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const a1 = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  const a2 = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  assert.equal(a2.me.id, a1.me.id);
  assert.equal(a2.pax.length, 1);
  const eve = await s.user('eve@b.it');
  const r = await eve.join(pass('ROSSI/EVA', '14C'));
  assert.equal(r.status, 409);
  assert.equal(r.json.reason, 'seat_taken');
});

test('joining: unreadable passes are refused with the reason', async () => {
  const s = setup();
  const u = await s.user('u@b.it');
  assert.deepEqual((await u.join('ciao')).json, { error: 'bad_pass', reason: 'too_short' });
  assert.equal((await u.join(pass('X/Y', '    '))).json.reason, 'no_seat');
  assert.equal((await u.call('POST', '/flights/join', {})).status, 400);
});

test('companion: validation, and only passengers of the flight can act on it', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const f = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  assert.equal((await anna.companion(f.id, { seat: '14C' })).json.reason, 'own_seat');
  assert.equal((await anna.companion(f.id, { seat: '99Z' })).json.reason, 'bad_seat');
  assert.equal((await anna.companion(f.id, { paxId: 999 })).json.reason, 'unknown_pax');
  const ok = (await anna.companion(f.id, { seat: '20C' })).json.flight;
  assert.deepEqual(ok.me.pref, { kind: 'seat', seat: '20C' });
  const outsider = await s.user('out@b.it');
  assert.equal((await outsider.companion(f.id, { seat: '20C' })).status, 404);
});

test('turning off "willing" cancels a proposal that asked me to move', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const ada = await s.user('ada@b.it');
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  assert.ok((await anna.companion(fa.id, { paxId: fd.me.id })).json.flight.proposal);
  await bruno.patch({ willing: false });
  assert.equal((await anna.current()).proposal, null);
  assert.equal((await bruno.current()).me.willing, false);
});

test('leaving the flight or deleting the account removes me and cancels my proposals', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const ada = await s.user('ada@b.it');
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  await anna.companion(fa.id, { paxId: fd.me.id });

  assert.equal((await bruno.call('DELETE', '/me')).status, 200);
  const a = await anna.current();
  assert.equal(a.proposal, null);
  assert.ok(!a.pax.some((p: any) => p.seat === '31C'), 'Bruno is no longer on the flight');

  assert.equal((await ada.call('DELETE', `/flights/${fd.id}/membership`)).status, 200);
  assert.equal(await ada.current(), null);
  assert.equal((await anna.current()).pax.length, 1);
});

test('"like-for-like only" (on by default) keeps an aisle passenger out of a middle seat', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const ada = await s.user('ada@b.it');
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14B'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  assert.equal((await anna.companion(fa.id, { paxId: fd.me.id })).json.flight.proposal, null, 'Bruno would go from aisle to middle');
  await bruno.patch({ sameTypeOnly: false });
  assert.ok((await anna.current()).proposal, 'once Bruno accepts any seat, the swap is proposed');
});

test('cabin layouts: the demo wide-body, and a real flight whose layout grows from the passes', async () => {
  const s = setup();
  const marta = await s.user('marta@b.it');
  const w = (await marta.join(SAMPLE_PASS_WIDE)).json.flight;
  assert.equal(w.flight, 'XY 1500');
  assert.equal(w.cabin.config, '3-3-3');
  assert.equal(w.me.seat, '24E');
  assert.ok(w.pax.some((p: any) => /[HJK]$/.test(p.seat)), 'bots fill all three blocks');

  const anna = await s.user('anna@b.it');
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  assert.equal(fa.cabin.config, '3-3');
  assert.equal(fa.cabin.guessed, true);
  const bruno = await s.user('bruno@b.it');
  const fb = (await bruno.join(pass('NERI/BRUNO', '41J'))).json.flight;
  assert.equal(fb.cabin.config, '3-3-3', 'a J seat means two aisles');
  assert.equal(fb.rows, 50);
  assert.equal((await anna.current()).cabin.config, '3-3-3', 'everyone on the flight sees the new layout');
  assert.equal((await anna.companion(fa.id, { seat: '41H' })).status, 200);
  assert.equal((await anna.companion(fa.id, { seat: '41G' })).json.reason, 'bad_seat', 'no G on a 3-3-3');
});

test('flights saved before cabin layouts still load', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const f = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  const row = s.db.prepare('SELECT state FROM flights WHERE id = ?').get(f.id) as { state: string };
  const old = JSON.parse(row.state);
  delete old.cabin;
  old.rows = 60;
  s.db.prepare('UPDATE flights SET state = ? WHERE id = ?').run(JSON.stringify(old), f.id);
  const again = await anna.current();
  assert.equal(again.cabin.config, '3-3');
  assert.equal(again.rows, 60);
});
