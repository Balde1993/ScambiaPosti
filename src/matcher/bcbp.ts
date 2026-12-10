/**
 * Reads the mandatory fields of an IATA Bar Coded Boarding Pass (BCBP, Resolution 792),
 * the text inside the PDF417 / Aztec / QR code printed on every boarding pass.
 * Only the first leg is read. Fields are fixed-width:
 *
 *   0     format code, always "M"
 *   1     number of legs
 *   2-21  passenger name, "SURNAME/FIRSTNAME" padded with spaces
 *   22    electronic ticket indicator
 *   23-29 booking reference (PNR)
 *   30-32 from airport, 33-35 to airport, 36-38 carrier
 *   39-43 flight number, 44-46 date as day of the year (Julian)
 *   47    compartment, 48-51 seat (e.g. "014C"), 52-56 check-in sequence, 57 passenger status
 */

export interface BoardingPass {
  surname: string;
  firstName: string;
  /** "Marta R." style name: first name + surname initial, as shown to other passengers. */
  displayName: string;
  pnr: string;
  from: string;
  to: string;
  carrier: string;
  flightNumber: string;
  /** e.g. "XY 2381": carrier + number without leading zeros. */
  flight: string;
  dayOfYear: number;
  /** Local date of the flight, chosen as the nearest occurrence of dayOfYear not more than 30 days in the past. */
  date: Date;
  seat: string;
  sequence: string;
}

export type ParseResult = { ok: true; pass: BoardingPass } | { ok: false; error: string };

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);

export function parseBoardingPass(raw: string, today: Date = new Date()): ParseResult {
  const s = raw.replace(/\r?\n/g, '');
  if (s.length < 58) return { ok: false, error: 'Codice troppo corto: non sembra una carta d’imbarco.' };
  if (s[0] !== 'M') return { ok: false, error: 'Formato non riconosciuto: la carta d’imbarco deve iniziare con "M".' };

  const name = s.slice(2, 22).trim();
  const [surnameRaw, firstRaw = ''] = name.split('/');
  const firstName = firstRaw.split(' ').filter(Boolean).map(cap).join(' ');
  const surname = (surnameRaw ?? '').split(' ').filter(Boolean).map(cap).join(' ');

  const carrier = s.slice(36, 39).trim();
  const flightNumber = s.slice(39, 44).trim();
  const dayOfYear = parseInt(s.slice(44, 47), 10);
  const seatRaw = s.slice(48, 52).trim();
  const seatMatch = /^0*(\d{1,3})([A-Z])$/.exec(seatRaw);

  if (!/^[A-Z]{3}$/.test(s.slice(30, 33)) || !/^[A-Z]{3}$/.test(s.slice(33, 36)))
    return { ok: false, error: 'Aeroporti non leggibili nel codice.' };
  if (!Number.isFinite(dayOfYear) || dayOfYear < 1 || dayOfYear > 366)
    return { ok: false, error: 'Data del volo non leggibile nel codice.' };
  if (!seatMatch)
    return { ok: false, error: 'Nessun posto assegnato: fai il check-in e scansiona la nuova carta.' };

  const year = today.getFullYear();
  const at = (y: number) => new Date(y, 0, dayOfYear);
  const DAY = 86_400_000;
  let date = at(year);
  if (date.getTime() < today.getTime() - 30 * DAY) date = at(year + 1);

  return {
    ok: true,
    pass: {
      surname,
      firstName,
      displayName: firstName ? `${firstName} ${surname ? surname[0] + '.' : ''}`.trim() : surname,
      pnr: s.slice(23, 30).trim(),
      from: s.slice(30, 33),
      to: s.slice(33, 36),
      carrier,
      flightNumber,
      flight: `${carrier} ${flightNumber.replace(/^0+/, '')}`,
      dayOfYear,
      date,
      seat: Number(seatMatch[1]) + seatMatch[2],
      sequence: s.slice(52, 57).trim(),
    },
  };
}

/** A realistic sample pass for the prototype: ROSSI/MARTA, FCO→BCN on XY 2381, 18 December, seat 14C. */
export const SAMPLE_PASS = 'M1ROSSI/MARTA         EXY7K2Q FCOBCNXY 2381 352Y014C0042 100';
