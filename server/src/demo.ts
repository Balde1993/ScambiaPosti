import { addPax, newFlight, type FlightState } from '../../shared/matcher.ts';
import { allSeats, cabinOf, type CabinId } from '../../shared/cabin.ts';

/**
 * Demonstration flights, matching the sample boarding passes in the app. When someone joins one,
 * it is created already full of passengers with no account ("bots"), so the whole swap flow can
 * be tried with a single phone. Bots' answers are given from the app.
 *
 * In both: Luca sits in 31B; Paolo in 31C is willing to swap; 31A is not on the app.
 */
export interface DemoFlight {
  carrier: string;
  number: string;
  cabin: CabinId;
  /** Seat on the app's sample pass for this flight: kept free. */
  sampleSeat: string;
  /** Seat on the sample companion pass (Leo, travelling with Marta): kept free. */
  companionSeat: string;
}

export const DEMO_FLIGHTS: DemoFlight[] = [
  { carrier: 'XY', number: '2381', cabin: 'narrow-33', sampleSeat: '14C', companionSeat: '27E' },
  { carrier: 'XY', number: '1500', cabin: 'wide-333', sampleSeat: '24E', companionSeat: '40H' },
];

export const demoFlightFor = (carrier: string, number: string) =>
  DEMO_FLIGHTS.find((d) => d.carrier === carrier && d.number === number) ?? null;

export function createDemoFlight(demo: DemoFlight = DEMO_FLIGHTS[0]): FlightState {
  const st = newFlight(cabinOf(demo.cabin));
  let s = Number(demo.number);
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const first = ['Alessio', 'Beatrice', 'Carlo', 'Daria', 'Emma', 'Fabio', 'Gaia', 'Ivan', 'Lara', 'Matteo', 'Noemi', 'Omar', 'Pietro', 'Rita', 'Simone', 'Teresa', 'Vera', 'Walter', 'Zoe', 'Bruno'];
  // Seats kept free for the scripted passengers below and for the sample pass.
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
