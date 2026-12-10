import { addPax, newFlight, type FlightState } from '../../shared/matcher.ts';

/**
 * Demonstration flight: XY 2381, the flight on the sample boarding pass in the app.
 * When someone joins it, it is created already full of passengers with no account ("bots"),
 * so the whole swap flow can be tried with a single phone. Luca sits in 31B; Paolo in 31C is
 * willing to swap; 31A is not on the app. Bots' answers are simulated from the app.
 */
export const DEMO_FLIGHT = { carrier: 'XY', number: '2381' };

export const isDemoFlight = (carrier: string, number: string) =>
  carrier === DEMO_FLIGHT.carrier && number === DEMO_FLIGHT.number;

export function createDemoFlight(): FlightState {
  const st = newFlight(32);
  let s = 2381;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const first = ['Alessio', 'Beatrice', 'Carlo', 'Daria', 'Emma', 'Fabio', 'Gaia', 'Ivan', 'Lara', 'Matteo', 'Noemi', 'Omar', 'Pietro', 'Rita', 'Simone', 'Teresa', 'Vera', 'Walter', 'Zoe', 'Bruno'];
  // Seats kept free for the scripted passengers below and for the sample pass (14C).
  const reserved = new Set(['14C', '31A', '31B', '31C', '22A', '7F']);
  for (let r = 1; r <= st.rows; r++)
    for (const c of 'ABCDEF') {
      const seat = r + c;
      if (reserved.has(seat) || rnd() > 0.2) continue;
      addPax(st, { name: `${first[Math.floor(rnd() * first.length)]} ${'BCDFGLMNPRST'[Math.floor(rnd() * 12)]}.`, seat, willing: rnd() > 0.25 }, true);
    }
  addPax(st, { name: 'Luca R.', seat: '31B' }, true);
  addPax(st, { name: 'Paolo M.', seat: '31C' }, true);
  addPax(st, { name: 'Lucia M.', seat: '22A' }, true);
  addPax(st, { name: 'Ludovica P.', seat: '7F' }, true);
  return st;
}
