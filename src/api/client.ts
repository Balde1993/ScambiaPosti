import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import type { Move, Pref, Proposal, Waiting } from '@shared/matcher';
import type { Cabin } from '@shared/cabin';

/** Mirrors the server's User (server/src/app.ts). */
export interface User {
  id: string;
  /** Null for a guest. */
  email: string | null;
  /** Account without email ("continue as guest"): signing out deletes it. */
  guest: boolean;
  displayName: string | null;
  /** Language of emails and notifications: kept in step with the app's language. */
  locale: 'it' | 'en';
  createdAt: number;
  settings: {
    seatPref: 'finestrino' | 'corridoio' | 'indifferente';
    willing: boolean;
    sameTypeOnly: boolean;
    showInitialsOnly: boolean;
    notifyProposals: boolean;
    notifyGate: boolean;
    quietNights: boolean;
    wipeAfterFlight: boolean;
  };
}
export type UserSettings = User['settings'];
export type { Move, Pref, Proposal, Waiting };

/** Mirrors the server's FlightView (server/src/flights.ts): the flight as seen by me. */
export interface FlightView {
  id: string;
  flight: string;
  date: string;
  from: string;
  to: string;
  rows: number;
  /** Seats, aisles and zones of the aircraft. `guessed` when deduced from boarding passes. */
  cabin: Cabin;
  /** Demonstration flight: other passengers are bots whose answers I give from the app. */
  demo: boolean;
  /** My first passenger: the account holder's own pass. */
  me: { id: number; name: string; seat: string; pref: Pref; willing: boolean };
  /** Every passenger this account holds on the flight (own pass + companions'), `me` first. */
  mine: { id: number; name: string; seat: string; pref: Pref; willing: boolean }[];
  /** Everyone on the flight. `name` only for people travelling with me; null for strangers (privacy). */
  pax: { id: number; name: string | null; seat: string; bot: boolean }[];
  /** The open proposal that involves me, if any. */
  proposal: Proposal | null;
  group: { members: number[]; anchors: string[]; together: boolean; waiting: Waiting | null } | null;
}
type F = { flight: FlightView };
export type JoinOpts = { add?: boolean; flightId?: string };

export class ApiError extends Error {
  status: number;
  code: string;
  data: Record<string, unknown>;
  constructor(status: number, code: string, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/** True in a store/EAS build, false in development (Expo Go, dev server). */
const isRelease = typeof __DEV__ !== 'undefined' && !__DEV__;

/**
 * EXPO_PUBLIC_API_URL wins if set (e.g. in .env, or as an EAS environment variable for builds).
 * Otherwise, in development, use the PC that serves the app: Expo Go already knows its address
 * (hostUri), and the API runs there on port 3000. A release build must have it.
 */
export function apiUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/+$/, '');
  if (isRelease) throw new ApiError(0, 'network', 'Build senza EXPO_PUBLIC_API_URL: impostalo su EAS per questo ambiente.');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}

const TOKEN_KEY = 'session-token';
export const loadToken = () => SecureStore.getItemAsync(TOKEN_KEY);
export const saveToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t);
export const clearToken = () => SecureStore.deleteItemAsync(TOKEN_KEY);

/** The last boarding pass scanned (barcode text), to show its details after a restart. */
const PASS_KEY = 'boarding-pass';
export const loadPass = () => SecureStore.getItemAsync(PASS_KEY);
export const savePass = (raw: string) => SecureStore.setItemAsync(PASS_KEY, raw);
export const clearPass = () => SecureStore.deleteItemAsync(PASS_KEY);

async function request<T>(method: string, path: string, opts: { body?: unknown; token?: string | null; timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 10_000);
  let res: Response;
  try {
    res = await fetch(apiUrl() + path, {
      method,
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'network', isRelease
      ? 'Server non raggiungibile. Controlla la connessione e riprova.'
      : `Server non raggiungibile (${apiUrl()}). Avvia il backend con «npm run server» e controlla che PC e iPhone siano sulla stessa rete.`);
  } finally {
    clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, String(data.error ?? 'http_' + res.status), String(data.message ?? 'Errore del server.'), data);
  return data as T;
}

export const api = {
  startLogin: (email: string, locale: User['locale']) => request<{ ok: true; expiresIn: number; resendAfter: number }>('POST', '/auth/start', { body: { email, locale } }),
  /**
   * With a guest's token, the email is added to that guest (`upgraded`), or the guest's flights move
   * into the account the email already has (`merged`).
   */
  verifyLogin: (email: string, code: string, guestToken?: string) =>
    request<{ token: string; user: User; isNew: boolean; upgraded?: boolean; merged?: boolean }>('POST', '/auth/verify', { token: guestToken, body: { email, code } }),
  /** "Continue with Google / Apple": the provider's ID token, checked by the server. With a guest's token, like verifyLogin. */
  socialLogin: (provider: 'google' | 'apple', idToken: string, locale: User['locale'], name: string | null, guestToken?: string) =>
    request<{ token: string; user: User; isNew: boolean; upgraded?: boolean; merged?: boolean }>('POST', '/auth/social', { token: guestToken, body: { provider, idToken, locale, name } }),
  /** "Continue as guest": an account without email, kept only on this phone. */
  continueAsGuest: (locale: User['locale']) => request<{ token: string; user: User; isNew: boolean }>('POST', '/auth/guest', { body: { locale } }),
  me: (token: string) => request<{ user: User }>('GET', '/me', { token }),
  updateMe: (token: string, patch: Partial<UserSettings> & { displayName?: string | null; locale?: User['locale'] }) => request<{ user: User }>('PATCH', '/me', { token, body: patch }),
  logout: (token: string) => request<{ ok: true }>('POST', '/auth/logout', { token }),
  deleteAccount: (token: string) => request<{ ok: true }>('DELETE', '/me', { token }),
  /** This phone receives push notifications for the account (until sign-out). */
  registerPush: (token: string, pushToken: string) => request<{ ok: true }>('POST', '/push/token', { token, body: { token: pushToken } }),

  currentFlight: (token: string) => request<{ flight: FlightView | null }>('GET', '/flights/current', { token }),
  /** The server reads the barcode itself: the seat is the one printed on the pass. */
  /** `add`: the pass of someone travelling with me, on my current flight `flightId`. */
  joinFlight: (token: string, barcode: string, opts: JoinOpts = {}) =>
    request<F & { barcode: string }>('POST', '/flights/join', { token, body: { barcode, ...opts } }),
  /** A picture of the pass (base64 JPEG): the server finds and reads the barcode, then discards the picture. */
  joinFlightFromImage: (token: string, imageBase64: string, opts: JoinOpts = {}) =>
    request<F & { barcode: string }>('POST', '/flights/join-image', { token, body: { image: imageBase64, ...opts }, timeoutMs: 45_000 }),
  /** Search the person I travel with by name: a few matches for 2+ letters. */
  searchPassengers: (token: string, flightId: string, q: string) =>
    request<{ results: { id: number; name: string; seat: string }[] }>('GET', `/flights/${encodeURIComponent(flightId)}/search?q=${encodeURIComponent(q)}`, { token }),
  /** Takes one of my passengers off the flight. */
  removePassenger: (token: string, flightId: string, paxId: number) =>
    request<{ flight: FlightView | null }>('DELETE', `/flights/${encodeURIComponent(flightId)}/passengers/${paxId}`, { token }),
  chooseCompanion: (token: string, flightId: string, target: { paxId: number } | { seat: string }) =>
    request<F>('POST', `/flights/${encodeURIComponent(flightId)}/companion`, { token, body: target }),
  /** The answer for one of my passengers (`paxId`). */
  respond: (token: string, flightId: string, proposalId: number, accept: boolean, paxId?: number) =>
    request<F>('POST', `/flights/${encodeURIComponent(flightId)}/proposals/${proposalId}/respond`, { token, body: { accept, paxId } }),
  /** Demo flights only: answer for a simulated passenger. */
  simulate: (token: string, flightId: string, proposalId: number, paxId: number, accept: boolean) =>
    request<F>('POST', `/flights/${encodeURIComponent(flightId)}/proposals/${proposalId}/simulate`, { token, body: { paxId, accept } }),
};
