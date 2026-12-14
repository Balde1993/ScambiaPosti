/**
 * Demonstration flights, shared by app and server: real airline, route and aircraft type, with
 * sample boarding passes dated tomorrow. Joining with a sample pass creates a private copy of the
 * flight for that account, already full of simulated passengers ("bots") whose answers are given
 * from the app, so the whole swap flow can be tried with a single phone.
 *
 * A sample pass is recognised by its booking code (DEMO_PNR) together with a demo flight number:
 * a real boarding pass for the same flight always goes to the real flight, never to a demo.
 * Flight numbers and aircraft are realistic but not taken from a live timetable.
 */
import type { CabinId } from './cabin.ts';

export interface DemoFlight {
  key: 'narrow' | 'wide';
  airline: string;
  carrier: string;
  number: string;
  from: string;
  to: string;
  cabin: CabinId;
  /** Aircraft type, shown instead of the generic examples of the layout. */
  aircraft: string;
  /** Marta's seat on the sample pass. */
  sampleSeat: string;
  /** Leo's seat on the sample companion pass (Marta's son, sitting far from her). */
  companionSeat: string;
}

/** Booking code printed on every sample pass. Real booking codes are 6 characters. */
export const DEMO_PNR = 'DEMO7K2';

export const DEMO_FLIGHTS: DemoFlight[] = [
  {
    key: 'narrow', airline: 'ITA Airways', carrier: 'AZ', number: '2038', from: 'FCO', to: 'LIN',
    cabin: 'narrow-33', aircraft: 'Airbus A320neo', sampleSeat: '14C', companionSeat: '27E',
  },
  {
    key: 'wide', airline: 'ITA Airways', carrier: 'AZ', number: '608', from: 'FCO', to: 'JFK',
    cabin: 'wide-333', aircraft: 'Airbus A350-900', sampleSeat: '24E', companionSeat: '40H',
  },
];

/** The demo flight with this carrier and number (leading zeros ignored), if any. */
export const demoFlightFor = (carrier: string, number: string) =>
  DEMO_FLIGHTS.find((d) => d.carrier === carrier && d.number === (number.replace(/^0+/, '') || '0')) ?? null;

/** True for a sample pass: demo booking code on a demo flight. */
export const isDemoPass = (p: { pnr: string; carrier: string; flightNumber: string }) =>
  p.pnr === DEMO_PNR && demoFlightFor(p.carrier, p.flightNumber) !== null;

const PEOPLE = {
  marta: { name: 'ROSSI/MARTA', seat: (d: DemoFlight) => d.sampleSeat, seq: '0042' },
  leo: { name: 'ROSSI/LEO', seat: (d: DemoFlight) => d.companionSeat, seq: '0043' },
};

const dayOfYear = (d: Date) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86_400_000);

/** Tomorrow, from `today`. */
export const tomorrow = (today: Date = new Date()) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);

/** Sample boarding pass (IATA BCBP text) for Marta or Leo on a demo flight, dated `date` (default: tomorrow). */
export function demoPass(d: DemoFlight, who: keyof typeof PEOPLE, date: Date = tomorrow()): string {
  const p = PEOPLE[who];
  const seat = p.seat(d);
  const day = String(dayOfYear(date)).padStart(3, '0');
  return `M1${p.name.padEnd(20)}E${DEMO_PNR.padEnd(7)}${d.from}${d.to}${d.carrier.padEnd(3)}${d.number.padStart(4, '0').padEnd(5)}${day}Y${seat.padStart(4, '0')}${p.seq} 100`;
}
