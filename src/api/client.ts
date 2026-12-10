import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/** Mirrors the server's User (server/src/app.ts). */
export interface User {
  id: string;
  email: string;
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

/**
 * EXPO_PUBLIC_API_URL wins if set (e.g. in .env). Otherwise, in development, use the PC that
 * serves the app: Expo Go already knows its address (hostUri), and the API runs there on port 3000.
 */
export function apiUrl(): string {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/+$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}

const TOKEN_KEY = 'session-token';
export const loadToken = () => SecureStore.getItemAsync(TOKEN_KEY);
export const saveToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t);
export const clearToken = () => SecureStore.deleteItemAsync(TOKEN_KEY);

async function request<T>(method: string, path: string, opts: { body?: unknown; token?: string | null } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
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
    throw new ApiError(0, 'network', `Server non raggiungibile (${apiUrl()}). Avvia il backend con «npm run server» e controlla che PC e iPhone siano sulla stessa rete.`);
  } finally {
    clearTimeout(timer);
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new ApiError(res.status, String(data.error ?? 'http_' + res.status), String(data.message ?? 'Errore del server.'), data);
  return data as T;
}

export const api = {
  startLogin: (email: string, locale: User['locale']) => request<{ ok: true; expiresIn: number; resendAfter: number }>('POST', '/auth/start', { body: { email, locale } }),
  verifyLogin: (email: string, code: string) => request<{ token: string; user: User; isNew: boolean }>('POST', '/auth/verify', { body: { email, code } }),
  me: (token: string) => request<{ user: User }>('GET', '/me', { token }),
  updateMe: (token: string, patch: Partial<UserSettings> & { displayName?: string | null; locale?: User['locale'] }) => request<{ user: User }>('PATCH', '/me', { token, body: patch }),
  logout: (token: string) => request<{ ok: true }>('POST', '/auth/logout', { token }),
  deleteAccount: (token: string) => request<{ ok: true }>('DELETE', '/me', { token }),
};
