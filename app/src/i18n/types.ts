import type { en } from './en';

type Resources = typeof en;
type Flatten<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Flatten<T[K], `${P}${K}.`>;
}[keyof T & string];
type StripPlural<K extends string> = K extends `${infer B}_${'zero' | 'one' | 'two' | 'few' | 'many' | 'other'}` ? B : K;

/** Every valid translation key ("settings.index.title"); plural variants collapse to their base key. */
export type TKey = StripPlural<Flatten<Resources>>;
export type TParams = Record<string, string | number>;
export type TFn = (key: TKey, params?: TParams) => string;
export type Language = 'en';
export type LanguagePref = 'system' | Language;
