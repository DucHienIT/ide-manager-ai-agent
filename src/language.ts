// The languages of the UI. What the server says itself is sent in all of them, and whoever shows it
// picks one: each open page has its own language, notifications and the console have the machine's.

export const LANGUAGES = ['vi', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export type Localized = Record<Language, string>;

/** Text from an agent or a person, which stays as it is, or our own words in every language. */
export type Wording = string | Localized;

export const isLanguage = (v: unknown): v is Language => (LANGUAGES as readonly unknown[]).includes(v);

export const localized = (vi: string, en: string): Localized => ({ vi, en });

export function inLanguage(wording: Wording, language: Language): string;
export function inLanguage(wording: Wording | null, language: Language): string | null;
export function inLanguage(wording: Wording | null, language: Language): string | null {
  return typeof wording === 'object' && wording !== null ? wording[language] : wording;
}

/** Edits a wording in each of its languages, for instance to shorten it. */
export function mapWording(wording: Wording, edit: (text: string) => string): Wording {
  return typeof wording === 'string' ? edit(wording) : localized(edit(wording.vi), edit(wording.en));
}

/** An error whose message may end up in front of the person. */
export class LocalizedError extends Error {
  readonly wording: Localized;

  constructor(wording: Localized) {
    super(wording.en);
    this.wording = wording;
  }
}

export function errorWording(err: unknown): Wording {
  if (err instanceof LocalizedError) return err.wording;
  return err instanceof Error ? err.message : String(err);
}
