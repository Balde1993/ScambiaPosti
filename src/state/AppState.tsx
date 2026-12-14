import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState as RNAppState } from 'react-native';
import { parseBoardingPass, type BoardingPass } from '@shared/bcbp';
import {
  api, ApiError, clearPass, clearToken, loadPass, loadToken, savePass, saveToken,
  type FlightView, type Move, type Proposal, type User, type UserSettings,
} from '@/api/client';
import { useI18n } from '@/i18n';
import { getPushToken, notifyNow } from '@/notify';
import { signInWithApple, signInWithGoogle } from '@/auth/social';

export type SeatPref = UserSettings['seatPref'];
type Settings = UserSettings;
type Pax = FlightView['pax'][number];

/** How often the flight is read again from the server while the app is open. */
const POLL_MS = 5000;

const DEFAULT_SETTINGS: Settings = {
  willing: true, sameTypeOnly: true, seatPref: 'indifferente', notifyProposals: true, notifyGate: true,
  quietNights: false, showInitialsOnly: false, wipeAfterFlight: true,
};

interface AppState {
  /** False until the saved session has been checked with the server at startup. */
  authReady: boolean;
  user: User | null;
  email: string | null;
  /** Signed in as a guest (no email): signing out deletes the account. */
  guest: boolean;
  pass: BoardingPass | null;
  settings: Settings;
  /** My flight as the server sees it, or null before joining one. */
  flight: FlightView | null;
  me: FlightView['me'] | undefined;
  /** Every passenger I hold on the flight: my own pass first, then those I added. */
  mine: FlightView['mine'];
  /** The passenger I asked to sit next to, if any. */
  companion: (Pax & { name: string }) | undefined;
  /** Seat of a companion who is not on the app. */
  companionSeat: string | null;
  myProposal: Proposal | undefined;
  /** The move of one of my passengers in the open proposal, when I still have to answer it. */
  myMove: Move | undefined;
  paxById: (id: number) => Pax | undefined;
  /**
   * How to call a passenger: their name if they travel with me, otherwise "the passenger in 31C"
   * (strangers' names are never sent to the phone).
   */
  paxLabel: (id: number) => string;
  /** Search the person I travel with by name (2+ letters). Throws ApiError. */
  searchPassengers: (q: string) => Promise<{ id: number; name: string; seat: string }[]>;
  /** Emails a 6-digit code. Throws ApiError. */
  startLogin: (email: string) => Promise<{ resendAfter: number }>;
  /** Checks the code; creates the account on first sign-in. Throws ApiError. */
  verifyLogin: (email: string, code: string) => Promise<{ isNew: boolean; merged: boolean }>;
  /** Signs in without email. Throws ApiError. */
  continueAsGuest: () => Promise<void>;
  /** "Continue with Apple / Google". Null if the person cancelled. */
  socialLogin: (provider: 'google' | 'apple') => Promise<{ isNew: boolean; merged: boolean } | null>;
  signOut: () => Promise<void>;
  /** Deletes the account on the server. Throws ApiError. */
  deleteAccount: () => Promise<void>;
  /** Registers me on the flight of this boarding pass (barcode text). Throws ApiError. */
  joinFlight: (barcode: string, opts?: { add?: boolean }) => Promise<void>;
  /** Same, from a picture of the pass (base64 JPEG). Throws ApiError. */
  joinFlightFromImage: (imageBase64: string, opts?: { add?: boolean }) => Promise<void>;
  /** Takes one of my passengers (a companion's pass) off the flight. Throws ApiError. */
  removePassenger: (paxId: number) => Promise<void>;
  /** Throws ApiError. */
  chooseCompanion: (target: { paxId: number } | { seat: string }) => Promise<void>;
  /** My answer to the proposal that asks me to move. Throws ApiError. */
  answer: (accept: boolean) => Promise<void>;
  /** Demo flights: the answer of a simulated passenger. Throws ApiError. */
  answerFor: (paxId: number, accept: boolean) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [pass, setPassState] = useState<BoardingPass | null>(null);
  const [flight, setFlight] = useState<FlightView | null>(null);
  const settings = user?.settings ?? DEFAULT_SETTINGS;
  const { lang, t } = useI18n();

  // The server writes emails (and later notifications) in the user's language: keep it in step with the app.
  useEffect(() => {
    if (!token || !user || user.locale === lang) return;
    api.updateMe(token, { locale: lang }).then(({ user: u }) => setUser(u)).catch(() => {});
  }, [token, user, lang]);

  // Restore the saved session and flight. A 401 means it expired or the account is gone; a network
  // error keeps the token so the user stays signed in when the server is briefly down.
  useEffect(() => {
    let alive = true;
    (async () => {
      const tk = await loadToken().catch(() => null);
      if (tk) {
        try {
          const { user: u } = await api.me(tk);
          if (!alive) return;
          setToken(tk);
          setUser(u);
          const { flight: f } = await api.currentFlight(tk);
          const raw = await loadPass().catch(() => null);
          const parsed = raw ? parseBoardingPass(raw) : null;
          if (alive && f) {
            setFlight(f);
            if (parsed?.ok) setPassState(parsed.pass);
          }
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) await clearToken();
          else console.warn('Sessione non verificata:', e instanceof Error ? e.message : e);
        }
      }
      if (alive) setAuthReady(true);
    })();
    return () => { alive = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const { flight: f } = await api.currentFlight(token);
      setFlight(f);
    } catch (e) {
      // Offline for a moment: keep showing the last known state.
      if (e instanceof ApiError && e.status !== 0) console.warn('Volo non aggiornato:', e.message);
    }
  }, [token]);

  // Other passengers act on their phones: read the flight again every few seconds while the app is
  // in the foreground. With the app closed, the server sends push notifications instead.
  const hasFlight = flight !== null;
  useEffect(() => {
    if (!token || !hasFlight) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => { if (!timer) timer = setInterval(refresh, POLL_MS); };
    const stop = () => { if (timer) clearInterval(timer); timer = null; };
    if (RNAppState.currentState === 'active') start();
    const sub = RNAppState.addEventListener('change', (s) => {
      if (s === 'active') { refresh(); start(); } else stop();
    });
    return () => { stop(); sub.remove(); };
  }, [token, hasFlight, refresh]);

  // Push notifications from the server, with the app closed. Registered for each session (signing out
  // ends it on the server) and again whenever the app comes back, in case permission was just given.
  const pushFor = useRef<string | null>(null);
  useEffect(() => {
    if (!token) { pushFor.current = null; return; }
    const register = async () => {
      if (pushFor.current === token) return;
      const pt = await getPushToken(t('permission.channel'));
      if (!pt) return;
      try {
        await api.registerPush(token, pt);
        pushFor.current = token;
      } catch {
        // Offline: try again next time the app comes back.
      }
    };
    register();
    const sub = RNAppState.addEventListener('change', (s) => { if (s === 'active') register(); });
    return () => sub.remove();
  }, [token, t]);

  // Without push (Expo Go, permission refused, offline), local notifications for what other people
  // did while the app is open: someone asks for my seat, or my swap is done. With push, the server
  // sends those, and local ones would be duplicates.
  const notified = useRef(new Set<string>());
  const wasTogether = useRef<boolean | null>(null);
  useEffect(() => {
    if (!flight) { wasTogether.current = null; return; }
    const pr = flight.proposal;
    const own = new Set(flight.mine.map((p) => p.id));
    const mine = pr?.moves.find((m) => own.has(m.id) && !m.ok);
    const name = (id: number) => flight.pax.find((p) => p.id === id)?.name?.split(' ')[0] ?? t('common.friend');
    const key = pr ? `ask-${flight.id}-${pr.id}` : '';
    const local = settings.notifyProposals && pushFor.current !== token;
    if (pr && mine && local && !notified.current.has(key)) {
      notified.current.add(key);
      // Someone I travel with asks me to move next to them: their name. A stranger's group: no names.
      const asker = pr.moves.find((m) => m.role === 'member' && m.ok)?.id ?? pr.members.find((id) => !own.has(id));
      const body = mine.role === 'member' && asker !== undefined
        ? t('waiting.notifyBodyMember', { me: name(asker), from: mine.from, to: mine.to })
        : t('waiting.notifyBody', { from: mine.from, to: mine.to });
      notifyNow(t('waiting.notifyTitle'), body, '/request').catch(() => {});
    }
    const together = !!flight.group?.together;
    if (wasTogether.current === false && together && local) {
      const other = flight.group?.members.find((id) => id !== flight.me.id);
      const who = other !== undefined ? name(other) : t('common.friend');
      notifyNow(t('request.doneTitle', { name: who }), t('confirmed.chip'), '/confirmed').catch(() => {});
    }
    wasTogether.current = together;
  }, [flight, settings.notifyProposals, t, token]);

  const resetLocal = useCallback(async () => {
    await clearToken().catch(() => {});
    await clearPass().catch(() => {});
    setToken(null);
    setUser(null);
    setPassState(null);
    setFlight(null);
  }, []);

  const startLogin = useCallback(async (email: string) => {
    const r = await api.startLogin(email, lang);
    return { resendAfter: r.resendAfter };
  }, [lang]);

  /** As a guest, confirming an email keeps (or moves) what the guest did. */
  const verifyLogin = useCallback(async (email: string, code: string) => {
    const r = await api.verifyLogin(email, code, user?.guest && token ? token : undefined);
    await saveToken(r.token);
    setToken(r.token);
    setUser(r.user);
    const { flight: f } = await api.currentFlight(r.token).catch(() => ({ flight: null }));
    setFlight(f);
    return { isNew: r.isNew, merged: !!r.merged };
  }, [user, token]);

  const socialLogin = useCallback(async (provider: 'google' | 'apple') => {
    const got = provider === 'apple' ? await signInWithApple() : await signInWithGoogle();
    if (!got) return null;
    const r = await api.socialLogin(provider, got.idToken, lang, got.name, user?.guest && token ? token : undefined);
    await saveToken(r.token);
    setToken(r.token);
    setUser(r.user);
    const { flight: f } = await api.currentFlight(r.token).catch(() => ({ flight: null }));
    setFlight(f);
    return { isNew: r.isNew, merged: !!r.merged };
  }, [user, token, lang]);

  const continueAsGuest = useCallback(async () => {
    const r = await api.continueAsGuest(lang);
    await saveToken(r.token);
    setToken(r.token);
    setUser(r.user);
    setFlight(null);
  }, [lang]);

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
      .then(({ user: u }) => { setUser(u); return refresh(); })
      .catch((e) => {
        console.warn('Impostazioni non salvate:', e instanceof Error ? e.message : e);
        api.me(token).then(({ user: u }) => setUser(u)).catch(() => {});
      });
  }, [token, refresh]);

  /**
   * After joining: keep my own pass (barcode text) on the phone to show its details.
   * A companion's pass (`add`) only updates the flight.
   */
  const joined = useCallback(async (f: FlightView, barcode: string, add: boolean) => {
    setFlight(f);
    if (add) return;
    const parsed = parseBoardingPass(barcode);
    if (parsed.ok) setPassState(parsed.pass);
    await savePass(barcode).catch(() => {});
    // First boarding pass: the name printed on it becomes the profile name.
    if (user && !user.displayName) saveProfile({ displayName: f.me.name });
  }, [user, saveProfile]);

  const joinOpts = useCallback((add?: boolean) => (add && flight ? { add: true, flightId: flight.id } : {}), [flight]);

  const joinFlight = useCallback(async (barcode: string, opts: { add?: boolean } = {}) => {
    const r = await api.joinFlight(needToken(token), barcode, joinOpts(opts.add));
    await joined(r.flight, r.barcode ?? barcode, !!opts.add);
  }, [token, joined, joinOpts]);

  const joinFlightFromImage = useCallback(async (imageBase64: string, opts: { add?: boolean } = {}) => {
    const r = await api.joinFlightFromImage(needToken(token), imageBase64, joinOpts(opts.add));
    await joined(r.flight, r.barcode, !!opts.add);
  }, [token, joined, joinOpts]);

  const searchPassengers = useCallback(async (q: string) => {
    if (!flight || q.trim().length < 2) return [];
    return (await api.searchPassengers(needToken(token), flight.id, q.trim())).results;
  }, [token, flight]);

  const removePassenger = useCallback(async (paxId: number) => {
    const tk = needToken(token);
    if (!flight) throw new ApiError(404, 'not_on_flight', '');
    setFlight((await api.removePassenger(tk, flight.id, paxId)).flight);
  }, [token, flight]);

  const chooseCompanion = useCallback(async (target: { paxId: number } | { seat: string }) => {
    const tk = needToken(token);
    if (!flight) throw new ApiError(404, 'not_on_flight', '');
    setFlight((await api.chooseCompanion(tk, flight.id, target)).flight);
  }, [token, flight]);

  const answer = useCallback(async (accept: boolean) => {
    const tk = needToken(token);
    if (!flight?.proposal) throw new ApiError(404, 'proposal_not_found', '');
    try {
      const own = new Set(flight.mine.map((p) => p.id));
      const asked = flight.proposal.moves.find((m) => own.has(m.id) && !m.ok);
      setFlight((await api.respond(tk, flight.id, flight.proposal.id, accept, asked?.id)).flight);
    } catch (e) {
      refresh();
      throw e;
    }
  }, [token, flight, refresh]);

  const answerFor = useCallback(async (paxId: number, accept: boolean) => {
    const tk = needToken(token);
    if (!flight?.proposal) throw new ApiError(404, 'proposal_not_found', '');
    try {
      setFlight((await api.simulate(tk, flight.id, flight.proposal.id, paxId, accept)).flight);
    } catch (e) {
      refresh();
      throw e;
    }
  }, [token, flight, refresh]);

  // The server applies "willing" and "like-for-like" to my flights; saveProfile then reloads the flight.
  const updateSettings = useCallback((patch: Partial<Settings>) => saveProfile(patch), [saveProfile]);

  const value = useMemo<AppState>(() => {
    const me = flight?.me;
    const paxById = (id: number) => flight?.pax.find((p) => p.id === id);
    const paxLabel = (id: number) => {
      const p = paxById(id);
      return p?.name ?? (p ? t('common.paxInSeat', { seat: p.seat }) : '…');
    };
    const c = me?.pref?.kind === 'pax' ? paxById(me.pref.id) : undefined;
    // Whoever I chose to sit with is in my group, so the server sends their name.
    const companion = c ? { ...c, name: c.name ?? paxLabel(c.id) } : undefined;
    const myProposal = flight?.proposal ?? undefined;
    const mine = flight?.mine ?? [];
    return {
      authReady, user, email: user?.email ?? null, guest: !!user?.guest, pass, settings, flight, me, mine, companion,
      companionSeat: me?.pref?.kind === 'seat' ? me.pref.seat : null,
      myProposal,
      myMove: myProposal?.moves.find((m) => mine.some((p) => p.id === m.id) && !m.ok),
      paxById, paxLabel, searchPassengers,
      startLogin, verifyLogin, continueAsGuest, socialLogin, signOut, deleteAccount, joinFlight, joinFlightFromImage, removePassenger, chooseCompanion, answer, answerFor, updateSettings,
    };
  }, [authReady, user, pass, settings, flight, startLogin, verifyLogin, continueAsGuest, socialLogin, signOut, deleteAccount, joinFlight, joinFlightFromImage, removePassenger, chooseCompanion, answer, answerFor, updateSettings, searchPassengers, t]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function needToken(token: string | null): string {
  if (!token) throw new ApiError(401, 'unauthorized', 'Accedi di nuovo.');
  return token;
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
