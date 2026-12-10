/** Pure translation logic, no React Native imports, so it runs under `node --test`. */
import { en } from './en.ts';
import { it, type Messages } from './it.ts';

export const LANGS = ['it', 'en'] as const;
export type Lang = (typeof LANGS)[number];
/** 'system' follows the phone's language. */
export type LangPref = Lang | 'system';

export const DICTS: Record<Lang, Messages> = { it, en };
/** Each language written in itself, so it is recognizable whatever the current language. */
export const LANG_NAMES: Record<Lang, string> = { it: 'Italiano', en: 'English' };
/** Used when none of the phone's languages is supported. */
export const FALLBACK: Lang = 'en';

type Plural = { one: string; other: string };
type Paths<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string | Plural ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];
export type MessageKey = Paths<Messages>;
export type Params = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: Params) => string;

export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANGS as readonly string[]).includes(v);

export function translate(dict: Messages, key: MessageKey, params: Params = {}): string {
  let v: unknown = dict;
  for (const part of key.split('.')) v = (v as Record<string, unknown> | undefined)?.[part];
  if (v && typeof v === 'object') v = Number(params.count) === 1 ? (v as Plural).one : (v as Plural).other;
  if (typeof v !== 'string') return key;
  return v.replace(/\{(\w+)\}/g, (m, name: string) => (name in params ? String(params[name]) : m));
}

/** First supported language in the phone's preference order (e.g. German, then Italian → Italian). */
export function pickSystemLang(locales: readonly { languageCode: string | null }[]): Lang {
  for (const l of locales) if (isLang(l.languageCode)) return l.languageCode;
  return FALLBACK;
}
