import { addPax, newFlight, type FlightState } from '@/matcher/matcher';

/**
 * Simulated flight used until there is a backend: other passengers already registered on
 * XY 2381. Luca sits in 31B; Paolo in 31C is willing to swap; 31A is not on the app.
 */
export function createDemoFlight(): FlightState {
  const st = newFlight(32);
  let s = 2381;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const first = ['Alessio', 'Beatrice', 'Carlo', 'Daria', 'Emma', 'Fabio', 'Gaia', 'Ivan', 'Lara', 'Matteo', 'Noemi', 'Omar', 'Pietro', 'Rita', 'Simone', 'Teresa', 'Vera', 'Walter', 'Zoe', 'Bruno'];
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
