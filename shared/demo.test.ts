import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBoardingPass } from './bcbp.ts';
import { DEMO_FLIGHTS, demoPass, isDemoPass, tomorrow } from './demo.ts';

test('demo passes: dated tomorrow, readable, recognised as samples', () => {
  const today = new Date(2026, 11, 31);
  for (const d of DEMO_FLIGHTS) {
    for (const who of ['marta', 'leo'] as const) {
      const r = parseBoardingPass(demoPass(d, who, tomorrow(today)), today);
      assert.ok(r.ok);
      if (!r.ok) continue;
      assert.equal(r.pass.flight, `${d.carrier} ${d.number}`);
      assert.equal(r.pass.seat, who === 'marta' ? d.sampleSeat : d.companionSeat);
      assert.equal(r.pass.date.getTime(), new Date(2027, 0, 1).getTime(), 'tomorrow, across the new year');
      assert.ok(isDemoPass(r.pass));
    }
  }
});

test('demo passes: a real booking code on a demo flight number is not a sample', () => {
  const d = DEMO_FLIGHTS[0];
  const real = demoPass(d, 'marta').replace('DEMO7K2', 'K7QX2A ');
  const r = parseBoardingPass(real);
  assert.ok(r.ok && !isDemoPass(r.pass));
});
