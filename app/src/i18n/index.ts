// i18n setup: i18next with the English bundle only. Initialised on import (synchronously), so t() works anywhere.
import i18next from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { getLocales } from 'expo-localization';
import { en } from './en';
import { getLanguagePref, onLanguagePrefChange } from '../theme/appearanceStore';
import type { Language, LanguagePref, TFn } from './types';

export type { TKey, TFn, Language, LanguagePref } from './types';

/** Languages that ship in this build. Add a code here and a resource below to add a language. */
export const SUPPORTED: readonly Language[] = ['en'];
const FALLBACK: Language = 'en';

export const isLanguage = (v: unknown): v is Language => typeof v === 'string' && (SUPPORTED as readonly string[]).includes(v);

/** The phone's language code ("en", "de"), or null if unknown. */
export function deviceLanguageCode(): string | null {
  try { return getLocales()[0]?.languageCode?.toLowerCase() ?? null; } catch { return null; }
}

/** Which language the app shows: the user's pick, else the phone's language, else English. */
export function resolveLanguage(pref: LanguagePref, deviceCode: string | null): Language {
  if (pref !== 'system') return isLanguage(pref) ? pref : FALLBACK;
  return isLanguage(deviceCode) ? deviceCode : FALLBACK;
}

/** The language "Match my phone" would pick right now. */
export const detectedLanguage = (): Language => resolveLanguage('system', deviceLanguageCode());

void i18next.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: resolveLanguage(getLanguagePref(), deviceLanguageCode()),
  fallbackLng: FALLBACK,
  supportedLngs: [...SUPPORTED],
  interpolation: { escapeValue: false }, // React Native does not render HTML
  initAsync: false,
});

onLanguagePrefChange(() => { void i18next.changeLanguage(resolveLanguage(getLanguagePref(), deviceLanguageCode())); });

/** Plain translate function for non-React code. */
export const t: TFn = (key, params) => String(i18next.t(key as never, params as never));

/** Hook for components: re-renders when the language changes. */
export function useT(): TFn {
  const { t: tr } = useTranslation();
  return tr as unknown as TFn;
}

/** Display name of a shipped language, in that language's own bundle. */
export const languageName = (lang: Language): string => i18next.t('settings.language.names.' + lang, { lng: lang }) as string;
export default i18next;
