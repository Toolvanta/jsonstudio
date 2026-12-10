import "#shared/ui/styles.css";
import "./jsonstudio.css";
import "./data-convert.css";
import type { CSSProperties, ReactNode } from "react";
import { Inter, Poppins } from "next/font/google";
import { SiteLayout } from "#shared/ui";
import { site } from "../site.config";

// Downloaded at build time and served from this site (no request to Google at runtime).
const body = Inter({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const display = Poppins({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-display", display: "swap" });

// Set on <html> so the derived hover/soft colours in styles.css follow this project's colour.
const theme = site.theme ? ({ "--tk-brand": site.theme.accent } as CSSProperties) : undefined;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`} style={theme}>
      <body>
        <SiteLayout site={site}>{children}</SiteLayout>
      </body>
    </html>
  );
}
