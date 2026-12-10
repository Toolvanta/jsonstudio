"use client";

import { useSyncExternalStore } from "react";
import { OWNER } from "#shared/core";

const emptySubscribe = () => () => {};

/** Renders the owner's email client-side to deter basic scraping, with a readable `<noscript>` fallback (Part A3). */
export function OwnerEmail({ className }: { className?: string }) {
  const ready = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const [user, domain] = OWNER.email.split("@");

  return (
    <span className={className}>
      {ready ? (
        <a href={`mailto:${OWNER.email}`}>{OWNER.email}</a>
      ) : (
        <span>
          {user} [at] {domain}
        </span>
      )}
      <noscript> ({OWNER.email})</noscript>
    </span>
  );
}
