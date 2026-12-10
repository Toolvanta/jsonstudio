/** Privacy-first GA4 + Consent Mode v2 helpers (Part A10). */

export const CONSENT_COOKIE = "tk_consent";
export const CONSENT_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
export const OPEN_CONSENT_EVENT = "tk:open-consent";

export type ConsentChoice = "granted" | "denied";

export type AnalyticsEvent =
  | { name: "tool_start"; params: { tool: string } }
  | { name: "tool_complete"; params: { tool: string; file_count: number; duration_ms: number } }
  | { name: "tool_download"; params: { tool: string; type: "single" | "zip" } }
  | { name: "tool_error"; params: { tool: string; error_code: string } }
  | { name: "sponsor_click"; params: { sponsor: string } }
  | { name: "blog_read"; params: { post: string } };

/** True when a real GA4 measurement ID is configured (placeholders stay inert). */
export function isActiveGaId(gaId?: string): gaId is string {
  if (!gaId) return false;
  const trimmed = gaId.trim();
  return /^G-[A-Z0-9]+$/i.test(trimmed) && !/^G-X+$/i.test(trimmed);
}

export function readConsentCookie(cookieHeader?: string): ConsentChoice | null {
  const source = cookieHeader ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return null;
  for (const part of source.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === CONSENT_COOKIE) {
      const val = rest.join("=");
      if (val === "granted" || val === "denied") return val;
    }
  }
  return null;
}

export function writeConsentCookie(choice: ConsentChoice): void {
  if (typeof document === "undefined") return;
  document.cookie = `${CONSENT_COOKIE}=${choice}; Max-Age=${CONSENT_MAX_AGE_SECONDS}; Path=/; SameSite=Lax`;
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export function applyConsentMode(choice: ConsentChoice): void {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("consent", "update", {
    analytics_storage: choice,
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
}

/** Sends a GA4 event only after explicit visitor consent. */
export function trackEvent<E extends AnalyticsEvent>(name: E["name"], params: E["params"]): void {
  if (readConsentCookie() !== "granted") return;
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", name, params);
}

/** Signals `<ConsentBanner />` to reopen when the visitor clicks "Cookie settings". */
export function openConsentSettings(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_CONSENT_EVENT));
}
