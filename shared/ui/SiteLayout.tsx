import Link from "next/link";
import type { ReactNode } from "react";
import { OWNER } from "#shared/core";
import { liveTools, localizedPath, relatedProjects, type SiteConfig } from "#shared/seo";
import { ComingSoon } from "./ComingSoon.tsx";
import { ConsentBanner, CookieSettingsButton } from "./ConsentBanner.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { FooterLocaleLinks, HeaderLocaleSwitcher } from "./LocaleSwitcher.tsx";
import { NavToolbar } from "./NavToolbar.tsx";

const TRUST: { icon: IconName; title: string; text: string }[] = [
  { icon: "shield", title: "100% private", text: "Files never leave your device" },
  { icon: "bolt", title: "Instant", text: "No uploads, no waiting" },
  { icon: "user", title: "No sign-up", text: "Open the page and start" },
  { icon: "gift", title: "Free to use", text: "Every tool, no limits" },
];

const href = (slug: string, locale?: string) => localizedPath(slug, locale);

/** Shared header, tool menu and footer for every project. */
export function SiteLayout({
  site,
  children,
  locale = "en",
  currentPath = "",
}: {
  site: SiteConfig;
  children: ReactNode;
  locale?: string;
  currentPath?: string;
}) {
  // Unfinished tools show in the menu while developing, never on the live site.
  const tools = process.env.NODE_ENV === "production" ? liveTools(site) : site.tools;
  // A live site with no finished tool shows only a coming-soon page.
  const comingSoon = process.env.NODE_ENV === "production" && liveTools(site).length === 0;
  const toolBySlug = new Map(tools.map((t) => [t.slug, t]));
  const sisterSites = relatedProjects(site, 4);
  const ext = site.extendedPages;
  const publishedLocales = site.i18n?.locales?.length ? ["en", ...site.i18n.locales.filter((l) => l !== "en")] : [];

  return (
    <>
      <a className="tk-skip" href="#main">
        Skip to content
      </a>

      <div className="tk-topbar">
        <div className="tk-wrap">
          Your files stay on <strong>your device</strong>. Everything runs in your browser.
        </div>
      </div>

      <header className="tk-header">
        <div className="tk-wrap tk-header-row">
          <Link href={href("", locale)} className="tk-brand">
            {ext ? (
              <img src="/brand/logo.svg" alt="" width={34} height={34} className="tk-brand-logo" />
            ) : (
              <span className="tk-brand-mark" aria-hidden="true">
                {site.name.charAt(0)}
              </span>
            )}
            <span>{site.name}</span>
          </Link>

          <div className="tk-header-actions">
            {ext?.blog && (
              <Link href={href("blog", locale)} className="tk-header-link">
                Blog
              </Link>
            )}
            {publishedLocales.length > 1 && (
              <HeaderLocaleSwitcher locales={publishedLocales} fallbackLocale={locale} fallbackPath={currentPath} />
            )}
            {site.hubUrl && (
              <a className="tk-btn tk-btn-sm" href={site.hubUrl}>
                <Icon name="grid" size={16} />
                All tools
              </a>
            )}
          </div>
        </div>
      </header>

      {site.navGroups?.length ? (
        <nav aria-label="Tools" className="tk-toolbar">
          <NavToolbar
            groups={site.navGroups
              .map((group) => ({
                label: group.label,
                items: group.slugs
                  .map((s) => toolBySlug.get(s))
                  .filter((t): t is (typeof tools)[number] => Boolean(t))
                  .map((t) => ({
                    slug: t.slug,
                    name: t.name,
                    description: t.description,
                    href: href(t.slug, locale),
                  })),
              }))
              .filter((g) => g.items.length > 0)}
          />
        </nav>
      ) : (
        tools.length > 1 && (
          <nav aria-label="Tools" className="tk-toolbar">
            <div className="tk-wrap tk-toolbar-row">
              {tools.map((t) => (
                <Link key={t.slug} href={href(t.slug, locale)}>
                  {t.name}
                </Link>
              ))}
            </div>
          </nav>
        )
      )}

      <main id="main">{comingSoon ? <ComingSoon site={site} /> : children}</main>

      <footer className="tk-footer">
        <div className="tk-wrap">
          <ul className="tk-trust">
            {TRUST.map((t) => (
              <li key={t.title}>
                <span className="tk-trust-icon">
                  <Icon name={t.icon} size={22} />
                </span>
                <span>
                  <strong>{t.title}</strong>
                  <small>{t.text}</small>
                </span>
              </li>
            ))}
          </ul>

          <div className="tk-footer-grid">
            <div>
              <Link href={href("", locale)} className="tk-brand">
                {ext ? (
                  <img src="/brand/logo.svg" alt="" width={34} height={34} className="tk-brand-logo" />
                ) : (
                  <span className="tk-brand-mark" aria-hidden="true">
                    {site.name.charAt(0)}
                  </span>
                )}
                <span>{site.name}</span>
              </Link>
              <p>{site.tagline}</p>
            </div>
            <div>
              <p className="tk-footer-title">Tools</p>
              <ul>
                {tools.slice(0, 10).map((t) => (
                  <li key={t.slug}>
                    <Link href={href(t.slug, locale)}>{t.name}</Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="tk-footer-title">More free tools</p>
              <ul>
                {sisterSites.map((s) => (
                  <li key={s.domain}>
                    <a href={s.url}>{s.name}</a>
                  </li>
                ))}
                {site.hubUrl && (
                  <li>
                    <a href={site.hubUrl}>Browse all tool sites</a>
                  </li>
                )}
              </ul>
            </div>
            <div>
              <p className="tk-footer-title">Privacy</p>
              <p>Nothing is uploaded. Your files are processed inside your browser and never reach a server.</p>
              {ext && (
                <ul className="tk-footer-owner">
                  <li>
                    <a href={OWNER.links.github} target="_blank" rel="me noopener">
                      GitHub
                    </a>
                  </li>
                  <li>
                    <a href={OWNER.links.linkedin} target="_blank" rel="me noopener">
                      LinkedIn
                    </a>
                  </li>
                  <li>
                    <a href={OWNER.links.portfolio} target="_blank" rel="me noopener">
                      Portfolio
                    </a>
                  </li>
                </ul>
              )}
            </div>
          </div>

          {ext && (
            <nav aria-label="Site links" className="tk-footer-links">
              {ext.about && <Link href={href("about", locale)}>About</Link>}
              {ext.contact && <Link href={href("contact", locale)}>Contact</Link>}
              {ext.blog && <Link href={href("blog", locale)}>Blog</Link>}
              {ext.sponsors && <Link href={href("sponsors", locale)}>Sponsors</Link>}
              {ext.legal && (
                <>
                  <Link href={href("privacy-policy", locale)}>Privacy Policy</Link>
                  <Link href={href("cookie-policy", locale)}>Cookie Policy</Link>
                  <CookieSettingsButton />
                  <Link href={href("terms", locale)}>Terms</Link>
                  {ext.disclaimer && <Link href={href("disclaimer", locale)}>Disclaimer</Link>}
                </>
              )}
            </nav>
          )}

          {publishedLocales.length > 1 && (
            <FooterLocaleLinks locales={publishedLocales} fallbackLocale={locale} fallbackPath={currentPath} />
          )}

          <p className="tk-footer-bottom">
            © {new Date().getFullYear()} {site.name}
            {ext ? ` - Built by ${OWNER.name}` : ""}
          </p>
        </div>
      </footer>

      {ext && <ConsentBanner gaId={site.analytics?.gaId} cookiePolicyHref={href("cookie-policy", locale)} />}
    </>
  );
}
