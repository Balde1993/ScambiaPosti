import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_FLIGHTS, demoPass } from '../../shared/demo.ts';

// The app's sample passes, dated 11 December (the test clock is the 10th).
const SAMPLE_PASS = demoPass(DEMO_FLIGHTS[0], 'marta', new Date(2026, 11, 11));
const SAMPLE_PASS_WIDE = demoPass(DEMO_FLIGHTS[1], 'marta', new Date(2026, 11, 11));
import { createApp } from './app.ts';
import { openDb } from './db.ts';
import type { PushMessage } from './push.ts';

/** A boarding pass barcode (IATA BCBP) for tests. */
const pass = (name: string, seat: string, opts: { carrier?: string; flight?: string; day?: string } = {}) =>
  `M1${name.padEnd(20)}E${'ABC123'.padEnd(7)}FCOBCN${(opts.carrier ?? 'ZZ').padEnd(3)}${(opts.flight ?? '0100').padEnd(5)}${opts.day ?? '352'}Y${seat.padStart(4, '0')}0001 100`;

function setup() {
  const db = openDb(':memory:');
  const sent: { to: string; code: string }[] = [];
  // Push notifications "sent": a token containing "gone" is unknown to the push service.
  const pushed: PushMessage[] = [];
  const pusher = async (ms: PushMessage[]) => {
    pushed.push(...ms);
    return ms.map((m) => (m.to.includes('gone') ? { status: 'error' as const, details: { error: 'DeviceNotRegistered' } } : { status: 'ok' as const }));
  };
  // 10 December: the test passes are for 18 December (day 352).
  let t = new Date(2026, 11, 10, 10).getTime();
  const app = createApp({ db, secret: 's', now: () => t, ipOf: () => '10.0.0.1', pusher, mailer: async (to, code) => { sent.push({ to, code }); } });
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
      join: (barcode: string, extra: object = {}) => call('POST', '/flights/join', { barcode, ...extra }, token),
      current: async () => (await call('GET', '/flights/current', undefined, token)).json.flight,
      companion: (id: string, target: object) => call('POST', `/flights/${id}/companion`, target, token),
      respond: (id: string, pid: number, accept: boolean) => call('POST', `/flights/${id}/proposals/${pid}/respond`, { accept }, token),
      simulate: (id: string, pid: number, paxId: number, accept: boolean) => call('POST', `/flights/${id}/proposals/${pid}/simulate`, { paxId, accept }, token),
      patch: (b: object) => call('PATCH', '/me', b, token),
      call: (method: string, path: string, b?: unknown) => call(method, path, b, token),
    };
  };
  return { db, user, call, pushed, setNow: (ms: number) => { t = ms; }, sentTo: (email: string) => sent.filter((x) => x.to === email).at(-1)?.code };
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
  assert.equal(f.flight, 'AZ 2038');
  assert.equal(f.cabin.examples, 'Airbus A320neo');
  assert.equal(f.demo, true);
  assert.equal(f.me.seat, '14C');
  assert.equal(f.me.name, 'Marta R.');
  assert.ok(f.pax.length > 20);
  assert.ok(f.pax.filter((p: any) => !p.bot).length === 1, 'only Marta is a real person');
  assert.equal((await marta.current()).id, f.id);

  assert.ok(f.pax.every((p: any) => p.name === null || p.id === f.me.id), 'strangers have no name');
  const found = (await marta.call('GET', `/flights/${f.id}/search?q=luc`)).json.results;
  const luca = found.find((p: any) => p.name === 'Luca R.');
  assert.equal(luca.seat, '31B');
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
  assert.equal(w.flight, 'AZ 608');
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

test('scanning a new pass with another seat moves me, and cancels my proposals', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const ada = await s.user('ada@b.it');
  await bruno.patch({ sameTypeOnly: false });
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14B'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  assert.ok((await anna.companion(fa.id, { paxId: fd.me.id })).json.flight.proposal);

  // Ada gets moved to 31A at the airport: she is already next to... nobody; Anna's swap is recomputed.
  const moved = await ada.join(pass('VERDI/ADA', '31A'));
  assert.equal(moved.status, 200);
  assert.equal(moved.json.flight.me.seat, '31A');
  assert.equal(moved.json.flight.me.id, fd.me.id, 'same passenger, new seat');
  const a = await anna.current();
  assert.ok(a.pax.some((p: any) => p.seat === '31A') && !a.pax.some((p: any) => p.seat === '31B'));
  assert.ok(a.proposal, 'a new proposal around 31A');
  assert.ok(a.proposal.moves.every((m: any) => m.to !== '31B' || m.id !== fd.me.id));

  // A seat already held by someone else is refused.
  const clash = await ada.join(pass('VERDI/ADA', '31C'));
  assert.equal(clash.json.reason, 'seat_taken');
  assert.equal((await ada.current()).me.seat, '31A');
});

test('flights that have already left are refused, demo flights never', async () => {
  const s = setup();
  s.setNow(new Date(2026, 11, 20, 10).getTime()); // 20 December, the test passes are for the 18th
  const u = await s.user('u@b.it');
  const r = await u.join(pass('ROSSI/UGO', '10A'));
  assert.equal(r.status, 409);
  assert.equal(r.json.error, 'flight_departed');
  assert.equal((await u.join(SAMPLE_PASS)).status, 200, 'the sample pass works all year');
});

test('the same boarding pass cannot be used by a second account', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const other = await s.user('other@b.it');
  assert.equal((await anna.join(pass('BIANCHI/ANNA', '14B'))).status, 200);
  const r = await other.join(pass('BIANCHI/ANNA', '14B'));
  assert.equal(r.status, 409);
  assert.equal(r.json.error, 'pass_in_use');
  // Even with a new seat on the same booking (e.g. a reprint), it is still Anna's pass.
  assert.equal((await other.join(pass('BIANCHI/ANNA', '20F'))).json.error, 'pass_in_use');
  // A different passenger on the same seat is the usual "seat taken".
  assert.equal((await other.join(pass('ROSSI/EVA', '14B'))).json.reason, 'seat_taken');
});

test('joining from a picture of the pass (PDF417, Aztec, QR); unreadable pictures are refused', async () => {
  const full = await import('zxing-wasm/full');
  const { readFileSync } = await import('node:fs');
  const { createRequire } = await import('node:module');
  // Local .wasm, so the test never downloads the decoder from a CDN.
  const buf = readFileSync(createRequire(import.meta.url).resolve('zxing-wasm/full/zxing_full.wasm'));
  full.prepareZXingModule({ overrides: { wasmBinary: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer } });
  const picture = async (text: string, format: 'PDF417' | 'Aztec' | 'QRCode') => {
    const w = await full.writeBarcode(text, { format, scale: 3 });
    return Buffer.from(await w.image!.arrayBuffer()).toString('base64');
  };

  const s = setup();
  const seats = { PDF417: '10A', Aztec: '11B', QRCode: '12C' } as const;
  for (const [format, seat] of Object.entries(seats) as [keyof typeof seats, string][]) {
    const u = await s.user(`${format.toLowerCase()}@b.it`);
    const r = await u.call('POST', '/flights/join-image', { image: await picture(pass(`USER/${format}`, seat), format) });
    assert.equal(r.status, 200, format);
    assert.equal(r.json.flight.me.seat, seat);
    assert.equal(r.json.barcode, pass(`USER/${format}`, seat), 'the app gets the barcode text back to keep the pass');
  }
  const u = await s.user('x@b.it');
  assert.equal((await u.call('POST', '/flights/join-image', { image: Buffer.from('not an image').toString('base64') })).json.error, 'no_barcode');
  assert.equal((await u.call('POST', '/flights/join-image', { image: await picture('hello world', 'QRCode') })).json.error, 'bad_pass');
  assert.equal((await u.call('POST', '/flights/join-image', {})).json.error, 'bad_image');
  assert.equal((await u.call('POST', '/flights/join-image', { image: 'A'.repeat(12 * 1024 * 1024) })).json.error, 'image_too_large');
});

test('two passes on one account: they become a group and their own moves need no confirmation', async () => {
  const s = setup();
  const marta = await s.user('marta@b.it');
  const bruno = await s.user('bruno@b.it');
  await bruno.patch({ sameTypeOnly: false });
  const f = (await marta.join(pass('ROSSI/MARTA', '14B'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  // Marta adds the pass of her son, who has no phone.
  const r = await marta.join(pass('ROSSI/LEO', '31B'), { add: true, flightId: f.id });
  assert.equal(r.status, 200);
  const v = r.json.flight;
  assert.deepEqual(v.mine.map((p: any) => [p.name, p.seat]), [['Marta R.', '14B'], ['Leo R.', '31B']]);
  assert.equal(v.me.name, 'Marta R.');
  assert.ok(v.group.members.includes(v.mine[1].id), 'Marta and Leo are one group');
  assert.ok(v.proposal, 'a swap is proposed right away');
  const own = v.proposal.moves.filter((m: any) => v.mine.some((p: any) => p.id === m.id));
  assert.ok(own.every((m: any) => m.ok), 'Marta does not have to confirm her own moves');
  const fb = await bruno.current();
  assert.equal(fb.pax.filter((p: any) => !p.bot).length, 3);

  await bruno.respond(fb.id, v.proposal.id, true);
  const done = await marta.current();
  assert.equal(done.group.together, true);
  assert.deepEqual(done.mine.map((p: any) => p.seat).sort(), ['31B', '31C']);
});

test('adding a pass: guards against mistakes', async () => {
  const s = setup();
  const marta = await s.user('marta@b.it');
  const f = (await marta.join(pass('ROSSI/MARTA', '14B'))).json.flight;
  // Someone else's pass without saying "add": refused, the app offers to add it.
  const r = await marta.join(pass('ROSSI/LEO', '31B'));
  assert.equal(r.json.error, 'other_passenger');
  assert.equal(r.json.name, 'Leo R.');
  // A pass for another flight cannot be added to this one.
  assert.equal((await marta.join(pass('ROSSI/LEO', '31B', { flight: '0200' }), { add: true, flightId: f.id })).json.error, 'different_flight');
  // At most 4 passes per account.
  for (const [n, seat] of [['A', '20A'], ['B', '20B'], ['C', '20C']]) assert.equal((await marta.join(pass(`ROSSI/${n}`, seat), { add: true, flightId: f.id })).status, 200);
  assert.equal((await marta.join(pass('ROSSI/D', '20D'), { add: true, flightId: f.id })).json.error, 'too_many_passes');
  // Scanning one of my passes again with a new seat moves that passenger only.
  const moved = (await marta.join(pass('ROSSI/B', '22E'), { add: true, flightId: f.id })).json.flight;
  assert.equal(moved.mine.find((p: any) => p.name === 'B R.').seat, '22E');
  assert.equal(moved.mine.length, 4);
});

test('answers only for my own passengers; removing a pass and leaving the flight', async () => {
  const s = setup();
  const marta = await s.user('marta@b.it');
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  await bruno.patch({ sameTypeOnly: false });
  const f = (await marta.join(pass('ROSSI/MARTA', '5A'))).json.flight;
  const leo = (await marta.join(pass('ROSSI/LEO', '31C'), { add: true, flightId: f.id })).json.flight.mine[1];
  // Anna wants to sit with Bruno; Marta cannot answer for Bruno.
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14B'))).json.flight;
  const fb = (await bruno.join(pass('NERI/BRUNO', '20B'))).json.flight;
  const pr = (await anna.companion(fa.id, { paxId: fb.me.id })).json.flight.proposal;
  if (pr) assert.equal((await marta.call('POST', `/flights/${f.id}/proposals/${pr.id}/respond`, { accept: true, paxId: fb.me.id })).status, 409);

  // Remove Leo: Marta stays, no longer linked to him.
  const after = (await marta.call('DELETE', `/flights/${f.id}/passengers/${leo.id}`)).json.flight;
  assert.deepEqual(after.mine.map((p: any) => p.name), ['Marta R.']);
  assert.equal(after.me.pref, null);
  assert.equal(after.group, null);
  assert.equal((await marta.call('DELETE', `/flights/${f.id}/passengers/${fb.me.id}`)).status, 404, 'not my passenger');
  // Leaving the flight takes all my passengers off.
  await marta.join(pass('ROSSI/LEO', '31C'), { add: true, flightId: f.id });
  assert.equal((await marta.call('DELETE', `/flights/${f.id}/membership`)).status, 200);
  assert.equal(await marta.current(), null);
  assert.ok(!(await anna.current()).pax.some((p: any) => p.name === 'Leo R.' || p.name === 'Marta R.'));
});

test('databases from before: one passenger per account is migrated', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(':memory:');
  raw.exec(`CREATE TABLE users (id TEXT PRIMARY KEY); CREATE TABLE flights (id TEXT PRIMARY KEY);
            INSERT INTO users VALUES ('u1'); INSERT INTO flights VALUES ('F1');
            CREATE TABLE flight_members (flight_id TEXT NOT NULL, user_id TEXT NOT NULL, pax_id INTEGER NOT NULL,
            joined_at INTEGER NOT NULL, pass_hash TEXT, PRIMARY KEY (flight_id, user_id));
            INSERT INTO flight_members VALUES ('F1', 'u1', 7, 1, 'h');`);
  const { migrateForTest } = await import('./db.ts');
  migrateForTest(raw);
  const pk = (raw.prepare('PRAGMA table_info(flight_members)').all() as { name: string; pk: number }[]).filter((c) => c.pk > 0).map((c) => c.name);
  assert.deepEqual(pk, ['flight_id', 'pax_id']);
  assert.deepEqual({ ...(raw.prepare('SELECT * FROM flight_members').get() as object) }, { flight_id: 'F1', user_id: 'u1', pax_id: 7, joined_at: 1, pass_hash: 'h' });
});

/** A guest account ("continue as guest") with a client bound to its token. */
async function guest(s: ReturnType<typeof setup>) {
  const r = await s.call('POST', '/auth/guest', { locale: 'en' });
  assert.equal(r.status, 200);
  const token = r.json.token as string;
  return {
    token, user: r.json.user,
    join: (barcode: string) => s.call('POST', '/flights/join', { barcode }, token),
    current: async () => (await s.call('GET', '/flights/current', undefined, token)).json.flight,
  };
}

test('guest: no email, can join a flight, signing out deletes the account and leaves the flight', async () => {
  const s = setup();
  const g = await guest(s);
  assert.equal(g.user.guest, true);
  assert.equal(g.user.email, null);
  assert.equal(g.user.locale, 'en');
  assert.equal((await g.join(pass('BIANCHI/ADA', '12A'))).status, 200);

  const other = await s.user('ugo@b.it');
  assert.equal((await other.join(pass('NERI/UGO', '20C'))).json.flight.pax.length, 2);

  assert.equal((await s.call('POST', '/auth/logout', undefined, g.token)).status, 200);
  assert.equal((await s.call('GET', '/me', undefined, g.token)).status, 401);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM users WHERE guest = 1').get()!.n, 0);
  assert.equal((await other.current()).pax.length, 1, 'the guest left the flight');
});

test('guest: confirming a new email keeps the same account and its flight', async () => {
  const s = setup();
  const g = await guest(s);
  await g.join(pass('BIANCHI/ADA', '12A'));
  const v = await verifyAs(s, 'ada@b.it', g.token);
  assert.equal(v.status, 200);
  assert.equal(v.json.upgraded, true);
  assert.equal(v.json.user.id, g.user.id);
  assert.equal(v.json.user.guest, false);
  assert.equal(v.json.user.email, 'ada@b.it');
  // Signing out no longer deletes it, and the flight is still there.
  await s.call('POST', '/auth/logout', undefined, v.json.token);
  assert.equal((await s.call('GET', '/flights/current', undefined, g.token)).json.flight.me.seat, '12A');
});

test('guest: an email that already has an account takes over the guest\'s flights', async () => {
  const s = setup();
  const ada = await s.user('ada@b.it');
  await ada.join(pass('BIANCHI/ADA', '12A'));
  const g = await guest(s);
  await g.join(pass('BIANCHI/ADA', '7C', { flight: '0200' }));
  const v = await verifyAs(s, 'ada@b.it', g.token);
  assert.equal(v.json.merged, true);
  assert.notEqual(v.json.user.id, g.user.id);
  assert.equal((await s.call('GET', '/me', undefined, g.token)).status, 401, 'the guest is gone');
  const flights = s.db.prepare('SELECT COUNT(DISTINCT flight_id) AS n FROM flight_members WHERE user_id = ?').get(v.json.user.id)!.n;
  assert.equal(flights, 2, 'the guest\'s flight moved to the account');
});

test('guest: creation is limited per network, and abandoned guests are cleaned up', async () => {
  const s = setup();
  for (let i = 0; i < 10; i++) assert.equal((await s.call('POST', '/auth/guest', {})).status, 200);
  assert.equal((await s.call('POST', '/auth/guest', {})).status, 429);
  // 61 days later every session has expired: the next guest sign-in removes them.
  s.setNow(new Date(2026, 11, 10, 10).getTime() + 61 * 24 * 3600_000);
  assert.equal((await s.call('POST', '/auth/guest', {})).status, 200);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM users WHERE guest = 1').get()!.n, 1);
});

/** Confirms the latest code sent to `email`, as the holder of `token`. */
async function verifyAs(s: ReturnType<typeof setup>, email: string, token: string) {
  assert.equal((await s.call('POST', '/auth/start', { email })).status, 200);
  return s.call('POST', '/auth/verify', { email, code: s.sentTo(email)! }, token);
}

test('demo: every account gets its own copy, and a real pass for the same flight number is not a demo', async () => {
  const s = setup();
  const a = await s.user('a@b.it');
  const b = await s.user('b@b.it');
  const fa = (await a.join(SAMPLE_PASS)).json.flight;
  const jb = await b.join(SAMPLE_PASS);
  assert.equal(jb.status, 200, 'the same sample pass works on a second account');
  assert.notEqual(jb.json.flight.id, fa.id, 'each account has its own demo flight');
  assert.equal(jb.json.flight.pax.filter((p: any) => !p.bot).length, 1);

  // A real passenger of AZ 2038 on the same day: the real flight, empty of bots.
  const real = await s.user('real@b.it');
  const fr = (await real.join(pass('VERDI/ADA', '10A', { carrier: 'AZ', flight: '2038', day: '345' }))).json.flight;
  assert.equal(fr.flight, 'AZ 2038');
  assert.equal(fr.demo, false);
  assert.equal(fr.pax.length, 1);
  assert.equal(fr.cabin.guessed, true);
});

test('demo: Leo\'s sample pass is added to Marta\'s demo flight', async () => {
  const s = setup();
  const m = await s.user('m@b.it');
  const f = (await m.join(SAMPLE_PASS)).json.flight;
  const leo = demoPass(DEMO_FLIGHTS[0], 'leo', new Date(2026, 11, 11));
  const r = await m.join(leo, { add: true, flightId: f.id });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.flight.mine.map((p: any) => p.seat).sort(), ['14C', '27E']);
});

test('privacy: strangers in a swap have no name; my group does; search needs 2 letters and returns few', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const carla = await s.user('carla@b.it');
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fc = (await carla.join(pass('VERDI/CARLA', '31B'))).json.flight;
  // Carla wants to sit with Anna: Bruno (31C) is asked to move to 14C... or Anna to move; either way:
  await carla.companion(fc.id, { paxId: fa.me.id });
  const seen = (who: any) => who.current().then((f: any) => Object.fromEntries(f.pax.map((p: any) => [p.seat, p.name])));
  assert.deepEqual(await seen(anna), { '14C': 'Anna B.', '31B': 'Carla V.', '31C': null }, 'Anna knows Carla, not Bruno');
  assert.deepEqual(await seen(bruno), { '14C': null, '31B': null, '31C': 'Bruno N.' }, 'Bruno sees no names');
  const fb = await bruno.current();
  assert.ok(fb.proposal, 'Bruno is part of the proposal...');
  assert.ok(fb.pax.filter((p: any) => fb.proposal.members.includes(p.id)).every((p: any) => p.name === null), '...without the names of who asked');

  const search = (q: string) => bruno.call('GET', `/flights/${fb.id}/search?q=${q}`).then((r) => r.json.results);
  assert.deepEqual(await search('a'), [], 'one letter: nothing');
  assert.deepEqual((await search('car')).map((p: any) => p.name), ['Carla V.']);
  assert.deepEqual(await search('arla'), [], 'only the start of a name or surname');
  assert.deepEqual(await search('bru'), [], 'not myself');
});

test('push: the one asked and the group are notified on their devices, in their language', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const ada = await s.user('ada@b.it');
  const tok = (n: string) => `ExponentPushToken[${n}]`;
  assert.equal((await bruno.call('POST', '/push/token', { token: 'nope' })).status, 400);
  assert.equal((await s.call('POST', '/push/token', { token: tok('x') })).status, 401);
  for (const [u, n] of [[anna, 'anna'], [bruno, 'bruno'], [ada, 'ada']] as const) {
    assert.equal((await u.call('POST', '/push/token', { token: tok(n) })).status, 200);
  }
  await bruno.patch({ locale: 'en' });

  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  assert.equal(s.pushed.length, 0, 'joining alone notifies nobody');

  const pr = (await anna.companion(fa.id, { paxId: fd.me.id })).json.flight.proposal;
  assert.deepEqual(s.pushed.map((m) => m.to), [tok('bruno')], 'only Bruno, who is asked to move');
  const ask = s.pushed[0];
  assert.equal(ask.title, 'Would you swap seats?');
  assert.match(ask.body, /31C.*14C/);
  assert.ok(!/Anna|Ada/.test(ask.body), 'a stranger\'s group: no names');
  assert.equal(ask.data.url, '/request');

  s.pushed.length = 0;
  await bruno.respond(fa.id, pr.id, true);
  const done = s.pushed.filter((m) => m.data.url === '/confirmed');
  assert.deepEqual(done.map((m) => m.to).sort(), [tok('ada'), tok('anna')]);
  assert.equal(done.find((m) => m.to === tok('anna'))!.title, 'Fatto: sei accanto a Ada');
});

test('push: off in settings, after signing out, and devices the service no longer knows', async () => {
  const s = setup();
  const anna = await s.user('anna@b.it');
  const bruno = await s.user('bruno@b.it');
  const ada = await s.user('ada@b.it');
  await bruno.call('POST', '/push/token', { token: 'ExponentPushToken[gone]' });
  const fa = (await anna.join(pass('BIANCHI/ANNA', '14C'))).json.flight;
  await bruno.join(pass('NERI/BRUNO', '31C'));
  const fd = (await ada.join(pass('VERDI/ADA', '31B'))).json.flight;
  await anna.companion(fa.id, { paxId: fd.me.id });
  assert.equal(s.pushed.length, 1);
  await new Promise((r) => setImmediate(r));
  const count = () => (s.db.prepare('SELECT COUNT(*) AS n FROM push_tokens').get() as { n: number }).n;
  assert.equal(count(), 0, 'the unknown device is forgotten');

  // Notifications of proposals turned off: nothing is sent.
  await bruno.call('POST', '/push/token', { token: 'ExponentPushToken[b2]' });
  await bruno.patch({ notifyProposals: false });
  await anna.call('DELETE', `/flights/${fa.id}/membership`);
  s.pushed.length = 0;
  await anna.join(pass('BIANCHI/ANNA', '14C'));
  await anna.companion(fa.id, { paxId: fd.me.id });
  assert.ok((await bruno.current()).proposal, 'Bruno is asked again');
  assert.equal(s.pushed.length, 0);

  // Signing out ends the session and its device.
  assert.equal(count(), 1);
  await bruno.call('POST', '/auth/logout');
  assert.equal(count(), 0);
});
