"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

export type NavGroupTool = {
  slug: string;
  name: string;
  description: string;
  href: string;
};

export type RenderedNavGroup = {
  label: string;
  items: NavGroupTool[];
};

const MENU_EVENT = "tk:menu-open";

export function NavToolbar({ groups }: { groups: RenderedNavGroup[] }) {
  const pathname = usePathname();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    queueMicrotask(() => setOpenIndex(null));
  }, [pathname]);

  useEffect(() => {
    const onDocDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenIndex(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenIndex(null);
    };
    const onOtherMenu = (e: Event) => {
      const sender = (e as CustomEvent<string>).detail;
      if (sender !== id) setOpenIndex(null);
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

  const toggleGroup = (idx: number) => {
    const next = openIndex === idx ? null : idx;
    if (next !== null) {
      window.dispatchEvent(new CustomEvent(MENU_EVENT, { detail: id }));
    }
    setOpenIndex(next);
  };

  return (
    <div ref={rootRef} className="tk-wrap tk-toolbar-row tk-toolbar-grouped">
      {groups.map((group, idx) => {
        const isOpen = openIndex === idx;
        const isWide = group.items.length >= 6;
        return (
          <div key={group.label} className="tk-nav-group">
            <button
              type="button"
              className={isOpen ? "tk-nav-trigger is-open" : "tk-nav-trigger"}
              aria-expanded={isOpen}
              aria-controls={`${id}-panel-${idx}`}
              onClick={() => toggleGroup(idx)}
            >
              <span>{group.label}</span>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="tk-nav-caret">
                <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            {isOpen && (
              <div id={`${id}-panel-${idx}`} className={isWide ? "tk-nav-panel is-wide" : "tk-nav-panel"}>
                <ul>
                  {group.items.map((t) => (
                    <li key={t.slug}>
                      <Link href={t.href} onClick={() => setOpenIndex(null)}>
                        <strong>{t.name}</strong>
                        <span>{t.description}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
