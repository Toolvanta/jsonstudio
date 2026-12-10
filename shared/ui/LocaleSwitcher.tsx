"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

const MENU_EVENT = "tk:menu-open";

const META: Record<string, { label: string; bcp47: string; dir: "ltr" | "rtl" }> = {
  en: { label: "English", bcp47: "en-US", dir: "ltr" },
  hi: { label: "हिन्दी", bcp47: "hi-IN", dir: "ltr" },
  ur: { label: "اردو", bcp47: "ur-PK", dir: "rtl" },
  es: { label: "Español", bcp47: "es", dir: "ltr" },
  pt: { label: "Português", bcp47: "pt-BR", dir: "ltr" },
  id: { label: "Bahasa Indonesia", bcp47: "id-ID", dir: "ltr" },
  ar: { label: "العربية", bcp47: "ar", dir: "rtl" },
  fr: { label: "Français", bcp47: "fr", dir: "ltr" },
  de: { label: "Deutsch", bcp47: "de", dir: "ltr" },
  ru: { label: "Русский", bcp47: "ru", dir: "ltr" },
  zh: { label: "简体中文", bcp47: "zh-CN", dir: "ltr" },
};

function hrefFor(subPath: string, code: string): string {
  const clean = subPath.replace(/^\/+|\/+$/g, "");
  const base = clean ? `/${clean}/` : "/";
  return code === "en" ? base : `/${code}${base}`;
}

function splitPath(pathname: string | null, locales: string[], fallbackLocale: string, fallbackPath: string) {
  if (!pathname) return { activeLocale: fallbackLocale, subPath: fallbackPath };
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length > 0 && parts[0] !== "en" && locales.includes(parts[0])) {
    return { activeLocale: parts[0], subPath: parts.slice(1).join("/") };
  }
  return { activeLocale: "en", subPath: parts.join("/") };
}

export function HeaderLocaleSwitcher({
  locales,
  fallbackLocale = "en",
  fallbackPath = "",
}: {
  locales: string[];
  fallbackLocale?: string;
  fallbackPath?: string;
}) {
  const pathname = usePathname();
  const { activeLocale, subPath } = splitPath(pathname, locales, fallbackLocale, fallbackPath);
  const currentMeta = META[activeLocale] ?? META.en;
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLElement>(null);
  const id = useId();

  useEffect(() => {
    const m = META[activeLocale] ?? META.en;
    const root = document.documentElement;
    root.setAttribute("lang", m.bcp47);
    root.setAttribute("dir", m.dir);
    queueMicrotask(() => setOpen(false));
  }, [activeLocale, pathname]);

  useEffect(() => {
    const onDocDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onOtherMenu = (e: Event) => {
      const sender = (e as CustomEvent<string>).detail;
      if (sender !== id) setOpen(false);
    };
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener(MENU_EVENT, onOtherMenu);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener(MENU_EVENT, onOtherMenu);
    };
  }, [id]);

  return (
    <nav ref={wrapRef} aria-label="Language" className="tk-lang-nav">
      <div className="tk-nav-group is-compact">
        <button
          type="button"
          className={open ? "tk-nav-trigger is-open" : "tk-nav-trigger"}
          aria-expanded={open}
          onClick={() => {
            const next = !open;
            if (next) window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: id }));
            setOpen(next);
          }}
        >
          <span>{currentMeta.label}</span>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="tk-nav-caret">
            <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {open && (
          <div className="tk-nav-panel">
            <ul>
              {locales.map((code) => {
                const m = META[code] ?? { label: code, bcp47: code, dir: "ltr" };
                const active = code === activeLocale;
                return (
                  <li key={code}>
                    <Link
                      href={hrefFor(subPath, code)}
                      hrefLang={m.bcp47}
                      className={active ? "is-current-locale" : undefined}
                      onClick={() => setOpen(false)}
                    >
                      <strong>{m.label}</strong>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </nav>
  );
}

export function FooterLocaleLinks({
  locales,
  fallbackLocale = "en",
  fallbackPath = "",
}: {
  locales: string[];
  fallbackLocale?: string;
  fallbackPath?: string;
}) {
  const pathname = usePathname();
  const { subPath } = splitPath(pathname, locales, fallbackLocale, fallbackPath);

  return (
    <div className="tk-footer-langs" aria-label="Languages">
      {locales.map((code) => {
        const m = META[code] ?? { label: code, bcp47: code, dir: "ltr" };
        return (
          <Link key={code} href={hrefFor(subPath, code)} hrefLang={m.bcp47}>
            {m.label}
          </Link>
        );
      })}
    </div>
  );
}
