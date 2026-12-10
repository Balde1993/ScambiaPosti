import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { addPax, byId, proposalFor, respond, runMatcher, setOpt, type FlightState, type JoinError, type Passenger, type Proposal } from '@/matcher/matcher';
import type { BoardingPass } from '@/matcher/bcbp';
import { api, ApiError, clearToken, loadToken, saveToken, type User, type UserSettings } from '@/api/client';
import { useI18n } from '@/i18n';
import { createDemoFlight } from './demoFlight';

export type SeatPref = UserSettings['seatPref'];
export type JoinFlightError = JoinError | 'no_pass';
type Settings = UserSettings;

const DEFAULT_SETTINGS: Settings = {
  willing: true, sameTypeOnly: true, seatPref: 'indifferente', notifyProposals: true, notifyGate: true,
  quietNights: false, showInitialsOnly: false, wipeAfterFlight: true,
};

interface AppState {
  /** False until the saved session has been checked with the server at startup. */
  authReady: boolean;
  user: User | null;
  email: string | null;
  pass: BoardingPass | null;
  settings: Settings;
  flight: FlightState;
  me: Passenger | undefined;
  /** The passenger I asked to sit next to, if any. */
  companion: Passenger | undefined;
  /** Seat of a companion who is not on the app. */
  companionSeat: string | null;
  myProposal: Proposal | undefined;
  /** Emails a 6-digit code. Throws ApiError. */
  startLogin: (email: string) => Promise<{ resendAfter: number }>;
  /** Checks the code; creates the account on first sign-in. Throws ApiError. */
  verifyLogin: (email: string, code: string) => Promise<{ isNew: boolean }>;
  signOut: () => Promise<void>;
  /** Deletes the account on the server. Throws ApiError. */
  deleteAccount: () => Promise<void>;
  setPass: (p: BoardingPass) => void;
  /** Register me on the flight with the seat from my boarding pass. Returns an error code or null. */
  joinFlight: () => JoinFlightError | null;
  chooseCompanion: (target: { paxId: number } | { seat: string }) => void;
  /** Simulates the other passenger answering a proposal. */
  answerFor: (proposalId: number, paxId: number, yes: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  // The matcher mutates the flight object in place; `version` is bumped to re-render after each change.
  const [flight, setFlight] = useState<FlightState>(createDemoFlight);
  const [meId, setMeId] = useState<number | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [pass, setPassState] = useState<BoardingPass | null>(null);
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const settings = user?.settings ?? DEFAULT_SETTINGS;
  const { lang } = useI18n();

  // The server writes emails (and later notifications) in the user's language: keep it in step with the app.
  useEffect(() => {
    if (!token || !user || user.locale === lang) return;
    api.updateMe(token, { locale: lang }).then(({ user: u }) => setUser(u)).catch(() => {});
  }, [token, user, lang]);

  // Restore the saved session. A 401 means it expired or the account is gone; a network error
  // keeps the token so the user stays signed in when the server is briefly down.
  useEffect(() => {
    let alive = true;
    (async () => {
      const t = await loadToken().catch(() => null);
      if (t) {
        try {
          const { user: u } = await api.me(t);
          if (alive) { setToken(t); setUser(u); }
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) await clearToken();
          else console.warn('Sessione non verificata:', e instanceof Error ? e.message : e);
        }
      }
      if (alive) setAuthReady(true);
    })();
    return () => { alive = false; };
  }, []);

  const resetLocal = useCallback(async () => {
    await clearToken().catch(() => {});
    setToken(null);
    setUser(null);
    setPassState(null);
    setMeId(null);
    setFlight(createDemoFlight());
    bump();
  }, [bump]);

  const startLogin = useCallback(async (email: string) => {
    const r = await api.startLogin(email, lang);
    return { resendAfter: r.resendAfter };
  }, [lang]);

  const verifyLogin = useCallback(async (email: string, code: string) => {
    const r = await api.verifyLogin(email, code);
    await saveToken(r.token);
    setToken(r.token);
    setUser(r.user);
    return { isNew: r.isNew };
  }, []);

  const signOut = useCallback(async () => {
    if (token) await api.logout(token).catch(() => {});
    await resetLocal();
  }, [token, resetLocal]);

  const deleteAccount = useCallback(async () => {
    if (token) await api.deleteAccount(token);
    await resetLocal();
  }, [token, resetLocal]);

  /** Optimistic: update the screen now, then save; on failure, go back to what the server has. */
  const saveProfile = useCallback((patch: Partial<Settings> & { displayName?: string | null }) => {
    if (!token) return;
    setUser((u) => (u ? { ...u, displayName: patch.displayName !== undefined ? patch.displayName : u.displayName, settings: { ...u.settings, ...stripName(patch) } } : u));
    api.updateMe(token, patch)
      .then(({ user: u }) => setUser(u))
      .catch((e) => {
        console.warn('Impostazioni non salvate:', e instanceof Error ? e.message : e);
        api.me(token).then(({ user: u }) => setUser(u)).catch(() => {});
      });
  }, [token]);

  const setPass = useCallback((p: BoardingPass) => setPassState(p), []);

  const joinFlight = useCallback((): JoinFlightError | null => {
    const st = flight;
    if (!pass) return 'no_pass';
    const existing = meId !== null ? byId(st, meId) : undefined;
    if (existing) return null;
    if (st.opts.strict !== settings.sameTypeOnly) setOpt(st, 'strict', settings.sameTypeOnly);
    const err = addPax(st, { name: pass.displayName, seat: pass.seat, willing: settings.willing });
    if (err) return err;
    setMeId(st.pax[st.pax.length - 1].id);
    // First boarding pass: the name printed on it becomes the profile name.
    if (user && !user.displayName) saveProfile({ displayName: pass.displayName });
    bump();
    return null;
  }, [flight, pass, meId, settings.sameTypeOnly, settings.willing, user, saveProfile, bump]);

  const chooseCompanion = useCallback((target: { paxId: number } | { seat: string }) => {
    const st = flight;
    const me = meId !== null ? byId(st, meId) : undefined;
    if (!me) return;
    me.pref = 'paxId' in target ? { kind: 'pax', id: target.paxId } : { kind: 'seat', seat: target.seat };
    me.t = st.ev + st.nextId;
    runMatcher(st);
    bump();
  }, [flight, meId, bump]);

  const answerFor = useCallback((proposalId: number, paxId: number, yes: boolean) => {
    respond(flight, proposalId, paxId, yes);
    bump();
  }, [flight, bump]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    saveProfile(patch);
    const st = flight;
    if (patch.sameTypeOnly !== undefined) { setOpt(st, 'strict', patch.sameTypeOnly); bump(); }
    if (patch.willing !== undefined && meId !== null) {
      const me = byId(st, meId);
      if (me) { me.willing = patch.willing; runMatcher(st); bump(); }
    }
  }, [flight, meId, saveProfile, bump]);

  const value = useMemo<AppState>(() => {
    const st = flight;
    const me = meId !== null ? byId(st, meId) : undefined;
    const companion = me?.pref?.kind === 'pax' ? byId(st, me.pref.id) : undefined;
    return {
      authReady, user, email: user?.email ?? null, pass, settings, flight: st, me, companion,
      companionSeat: me?.pref?.kind === 'seat' ? me.pref.seat : null,
      myProposal: me ? proposalFor(st, me.id) : undefined,
      startLogin, verifyLogin, signOut, deleteAccount, setPass, joinFlight, chooseCompanion, answerFor, updateSettings,
    };
    // version is the signal that the mutable flight changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, flight, meId, authReady, user, pass, settings, startLogin, verifyLogin, signOut, deleteAccount, setPass, joinFlight, chooseCompanion, answerFor, updateSettings]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function stripName<T extends { displayName?: unknown }>(p: T): Omit<T, 'displayName'> {
  const { displayName: _ignored, ...rest } = p;
  return rest;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppStateProvider');
  return v;
}
