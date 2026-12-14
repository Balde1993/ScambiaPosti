import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { ApiError } from '@/api/client';
import { DICTS, isLang, pickSystemLang, translate, type Lang, type LangPref, type MessageKey, type Translate } from './core';

/**
 * Typed translations. To add a language: create xx.ts typed as Messages, then add it to
 * LANGS, DICTS and LANG_NAMES in core.ts. TypeScript checks every key at every t() call.
 */
export { LANG_NAMES, LANGS, type Lang, type LangPref, type MessageKey, type Translate } from './core';

interface I18n {
  lang: Lang;
  pref: LangPref;
  systemLang: Lang;
  /** BCP 47 tag for dates and numbers, e.g. "it-IT" or "en-GB". */
  locale: string;
  setPref: (p: LangPref) => void;
  t: Translate;
}

const Ctx = createContext<I18n | null>(null);
const PREF_KEY = 'language-pref';

export function I18nProvider({ children }: { children: ReactNode }) {
  // Re-renders when the phone's language changes.
  const locales = useLocales();
  const [pref, setPrefState] = useState<LangPref>('system');

  useEffect(() => {
    SecureStore.getItemAsync(PREF_KEY)
      .then((v) => { if (isLang(v)) setPrefState(v); })
      .catch(() => {});
  }, []);

  const setPref = useCallback((p: LangPref) => {
    setPrefState(p);
    (p === 'system' ? SecureStore.deleteItemAsync(PREF_KEY) : SecureStore.setItemAsync(PREF_KEY, p)).catch(() => {});
  }, []);

  const systemLang = pickSystemLang(locales);
  const lang = pref === 'system' ? systemLang : pref;
  // Keep the phone's region (it-CH, en-US…) when it matches the language shown.
  const locale = locales.find((l) => l.languageCode === lang)?.languageTag ?? lang;

  const value = useMemo<I18n>(() => ({
    lang, pref, systemLang, locale, setPref,
    t: (key, params) => translate(DICTS[lang], key, params),
  }), [lang, pref, systemLang, locale, setPref]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n must be used inside I18nProvider');
  return v;
}

const SERVER_ERRORS = new Set(['invalid_email', 'invalid_code', 'code_expired', 'too_many_attempts', 'rate_limited', 'guest_rate_limited', 'social_no_email', 'social_invalid', 'social_failed', 'social_unavailable', 'mail_failed', 'unauthorized', 'server_error',
  'not_on_flight', 'proposal_not_found', 'nothing_to_answer', 'invalid_companion',
  'flight_departed', 'pass_in_use', 'no_barcode', 'bad_image', 'image_too_large', 'different_flight']);

/** Text for an API error in the current language. The server's own message is the last resort. */
export function errorText(t: Translate, e: unknown): string {
  if (!(e instanceof ApiError)) return t('errors.generic');
  if (e.code === 'network') return t('errors.network', { url: String(e.data.url ?? '') });
  if (e.code === 'code_invalid') return t('errors.code_invalid', { count: Number(e.data.attemptsLeft) || 0 });
  if (e.code === 'too_soon') return t('errors.too_soon', { count: Number(e.data.retryAfter) || 30 });
  if (SERVER_ERRORS.has(e.code)) return t(`errors.${e.code}` as MessageKey);
  return e.message || t('errors.generic');
}
