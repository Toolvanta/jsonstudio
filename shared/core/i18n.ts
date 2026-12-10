/** Lightweight multilingual dictionary + Intl formatting helpers (Part A12). */

export type LocaleCode = "en" | "es" | "pt" | "fr" | "de" | "ru" | "ar" | "ur" | "hi" | "id" | "zh";

export type LocaleMeta = {
  code: LocaleCode;
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
  ogLocale: string;
  bcp47: string;
};

export const LOCALES: readonly LocaleMeta[] = [
  { code: "en", nativeName: "English", englishName: "English", dir: "ltr", ogLocale: "en_US", bcp47: "en-US" },
  { code: "es", nativeName: "Español", englishName: "Spanish", dir: "ltr", ogLocale: "es_ES", bcp47: "es" },
  { code: "pt", nativeName: "Português", englishName: "Portuguese", dir: "ltr", ogLocale: "pt_BR", bcp47: "pt-BR" },
  { code: "fr", nativeName: "Français", englishName: "French", dir: "ltr", ogLocale: "fr_FR", bcp47: "fr" },
  { code: "de", nativeName: "Deutsch", englishName: "German", dir: "ltr", ogLocale: "de_DE", bcp47: "de" },
  { code: "ru", nativeName: "Русский", englishName: "Russian", dir: "ltr", ogLocale: "ru_RU", bcp47: "ru" },
  { code: "ar", nativeName: "العربية", englishName: "Arabic", dir: "rtl", ogLocale: "ar_AE", bcp47: "ar" },
  { code: "ur", nativeName: "اردو", englishName: "Urdu", dir: "rtl", ogLocale: "ur_PK", bcp47: "ur-PK" },
  { code: "hi", nativeName: "हिन्दी", englishName: "Hindi", dir: "ltr", ogLocale: "hi_IN", bcp47: "hi-IN" },
  { code: "id", nativeName: "Bahasa Indonesia", englishName: "Indonesian", dir: "ltr", ogLocale: "id_ID", bcp47: "id-ID" },
  { code: "zh", nativeName: "简体中文", englishName: "Chinese (Simplified)", dir: "ltr", ogLocale: "zh_CN", bcp47: "zh-CN" },
] as const;

export const NON_EN_LOCALES: readonly LocaleCode[] = LOCALES.filter((l) => l.code !== "en").map((l) => l.code);

export function getLocaleMeta(code?: string): LocaleMeta {
  return LOCALES.find((l) => l.code === code) ?? LOCALES[0];
}

export function isRtlLocale(code?: string): boolean {
  return getLocaleMeta(code).dir === "rtl";
}

export type MessageValue = string | { one?: string; few?: string; many?: string; other: string };
export type MessageDict = Record<string, MessageValue>;

/** Resolves a message key with `{placeholder}` substitution and `Intl.PluralRules`. */
export function translate(
  dict: MessageDict,
  fallback: MessageDict | undefined,
  locale: string,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const entry = dict[key] ?? fallback?.[key];
  if (!entry) return key;
  let template: string;
  if (typeof entry === "string") {
    template = entry;
  } else {
    const count = typeof vars?.count === "number" ? vars.count : Number(vars?.count ?? 0);
    const rule = Number.isFinite(count) ? new Intl.PluralRules(locale).select(count) : "other";
    template = entry[rule as keyof typeof entry] ?? entry.other;
  }
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`));
}

export function createTranslator(dict: MessageDict, fallback?: MessageDict, locale = "en") {
  return (key: string, vars?: Record<string, string | number>) => translate(dict, fallback, locale, key, vars);
}

export function formatLocaleNumber(n: number, locale = "en", digits = 2): string {
  if (!Number.isFinite(n)) return "-";
  return new Intl.NumberFormat(getLocaleMeta(locale).bcp47, { maximumFractionDigits: digits }).format(n);
}

export function formatLocaleBytes(bytes: number, locale = "en"): string {
  if (!Number.isFinite(bytes) || bytes < 0) return `0 B`;
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  const num = i === 0 ? Math.round(n) : Number(n.toFixed(n < 10 ? 2 : 1));
  return `${formatLocaleNumber(num, locale, i === 0 ? 0 : 2)} ${units[i]}`;
}

export function formatLocaleDate(isoDate: string, locale = "en"): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat(getLocaleMeta(locale).bcp47, { year: "numeric", month: "long", day: "numeric" }).format(d);
}
