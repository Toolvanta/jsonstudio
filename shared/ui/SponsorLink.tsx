"use client";

import type { ReactNode } from "react";
import { trackEvent } from "#shared/core";

export function SponsorOutboundLink({
  href,
  sponsorName,
  children,
}: {
  href: string;
  sponsorName: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="sponsored noopener"
      onClick={() => trackEvent("sponsor_click", { sponsor: sponsorName })}
    >
      {children}
    </a>
  );
}
