export { zipBlobs } from "./zip.ts";
export { OWNER } from "./owner.ts";
export { SPONSORS, SPONSOR_SLOTS, type Sponsor } from "./sponsors.ts";
export {
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_SECONDS,
  OPEN_CONSENT_EVENT,
  applyConsentMode,
  isActiveGaId,
  openConsentSettings,
  readConsentCookie,
  trackEvent,
  writeConsentCookie,
  type AnalyticsEvent,
  type ConsentChoice,
} from "./analytics.ts";
export {
  LOCALES,
  NON_EN_LOCALES,
  createTranslator,
  formatLocaleBytes,
  formatLocaleDate,
  formatLocaleNumber,
  getLocaleMeta,
  isRtlLocale,
  translate,
  type LocaleCode,
  type LocaleMeta,
  type MessageDict,
  type MessageValue,
} from "./i18n.ts";

/** 1234567.891 -> "1,234,567.89". Non-finite numbers show as "—". */
export function formatNumber(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

/** True when every value is a finite number (empty inputs are NaN). */
export function valid(...values: number[]): boolean {
  return values.every(Number.isFinite);
}

/** Rows to CSV text (quotes values that contain commas, quotes or line breaks). */
export function toCsv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/** "1.5 MB" style size label. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${i === 0 ? n : n.toFixed(n < 10 ? 2 : 1)} ${units[i]}`;
}

/** photo.heic + "jpg" -> photo.jpg (adds the extension when there is none). */
export function replaceExtension(fileName: string, ext: string): string {
  const dot = fileName.lastIndexOf(".");
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  return `${base}.${ext}`;
}

/** Makes names unique for a ZIP: a.jpg, a.jpg -> a.jpg, a (2).jpg (case-insensitive). */
export function uniqueNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let i = 2; seen.has(candidate.toLowerCase()); i++) candidate = `${base} (${i})${ext}`;
    seen.add(candidate.toLowerCase());
    return candidate;
  });
}

/** Saves a Blob as a file. Browser only. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // Let the click start the download before freeing the URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves text as a file. Browser only. */
export function downloadText(text: string, fileName: string, type = "text/plain"): void {
  downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), fileName);
}

/** localStorage that never throws (private mode, blocked storage). */
export const safeStorage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* storage unavailable: setting is just not remembered */
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage unavailable: nothing was stored */
    }
  },
  /** Removes every key that starts with the given prefix (used by "Clear saved data"). */
  clearPrefix(prefix: string): void {
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(prefix)) keys.push(key);
      }
      for (const key of keys) localStorage.removeItem(key);
    } catch {
      /* storage unavailable: nothing was stored */
    }
  },
};

/** Lazily loads a heavy module/WASM engine once and caches the promise; retries on failure. */
export function loadOnce<T>(loader: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      pending = loader().catch((err) => {
        pending = null;
        throw err;
      });
    }
    return pending;
  };
}

/** Checks whether a File matches an HTML `accept` string (e.g. "image/*,.pdf"). */
export function acceptMatches(file: { name: string; type: string }, accept?: string): boolean {
  if (!accept || !accept.trim()) return true;
  const tokens = accept
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (!tokens.length) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return tokens.some((tok) => {
    if (tok.startsWith(".")) return name.endsWith(tok);
    if (tok.endsWith("/*")) return type.startsWith(tok.slice(0, -1));
    return type === tok;
  });
}
