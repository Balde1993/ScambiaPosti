import { addPax, newFlight, type FlightState } from '../../shared/matcher.ts';
import { allSeats, cabinOf } from '../../shared/cabin.ts';
import { DEMO_FLIGHTS, type DemoFlight } from '../../shared/demo.ts';

export { DEMO_FLIGHTS, demoFlightFor, isDemoPass, type DemoFlight } from '../../shared/demo.ts';

/**
 * A demo flight (see shared/demo.ts) already full of passengers with no account ("bots").
 * In every demo: Luca sits in 31B; Paolo in 31C is willing to swap; 31A is not on the app.
 */
export function createDemoFlight(demo: DemoFlight = DEMO_FLIGHTS[0]): FlightState {
  const cabin = cabinOf(demo.cabin);
  cabin.examples = demo.aircraft;
  const st = newFlight(cabin);
  let s = Number(demo.number);
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const first = ['Alessio', 'Beatrice', 'Carlo', 'Daria', 'Emma', 'Fabio', 'Gaia', 'Ivan', 'Lara', 'Matteo', 'Noemi', 'Omar', 'Pietro', 'Rita', 'Simone', 'Teresa', 'Vera', 'Walter', 'Zoe', 'Bruno'];
  // Seats kept free for the scripted passengers below and for the sample passes.
  const reserved = new Set([demo.sampleSeat, demo.companionSeat, '31A', '31B', '31C', '22A', '7F']);
  for (const seat of allSeats(st.cabin)) {
    if (reserved.has(seat) || rnd() > 0.2) continue;
    addPax(st, { name: `${first[Math.floor(rnd() * first.length)]} ${'BCDFGLMNPRST'[Math.floor(rnd() * 12)]}.`, seat, willing: rnd() > 0.25 }, true);
  }
  addPax(st, { name: 'Luca R.', seat: '31B' }, true);
  addPax(st, { name: 'Paolo M.', seat: '31C' }, true);
  addPax(st, { name: 'Lucia M.', seat: '22A' }, true);
  addPax(st, { name: 'Ludovica P.', seat: '7F' }, true);
  return st;
}
