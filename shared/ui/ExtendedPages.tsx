import Link from "next/link";
import type { ReactNode } from "react";
import { LOCALES, OWNER, formatLocaleDate } from "#shared/core";
import {
  BlogPostingJsonLd,
  BreadcrumbJsonLd,
  ProfilePageJsonLd,
  liveTools,
  type BlogPostMeta,
  type SiteConfig,
} from "#shared/seo";
import { BlogReadTracker } from "./BlogReadTracker.tsx";
import { CookieSettingsButton } from "./ConsentBanner.tsx";
import { OwnerEmail } from "./OwnerEmail.tsx";
import { SponsorList } from "./SponsorList.tsx";

export type ExtendedPost = BlogPostMeta & {
  excerpt?: string;
};

const p = (path: string, locale?: string) => (locale && locale !== "en" ? `/${locale}${path}` : path);

function PageShell({
  site,
  eyebrow,
  title,
  intro,
  trail,
  locale,
  children,
}: {
  site: SiteConfig;
  eyebrow: string;
  title: string;
  intro: string;
  trail: { name: string; path: string }[];
  locale?: string;
  children: ReactNode;
}) {
  return (
    <article>
      <BreadcrumbJsonLd site={site} locale={locale} customTrail={trail} />
      <section className="tk-hero">
        <div className="tk-wrap tk-hero-inner">
          <nav aria-label="Breadcrumb" className="tk-crumbs">
            <ol>
              <li>
                <Link href={p("/", locale)}>{site.name}</Link>
              </li>
              {trail.map((item, idx) => (
                <li key={item.path} aria-current={idx === trail.length - 1 ? "page" : undefined}>
                  {idx === trail.length - 1 ? item.name : <Link href={p(`/${item.path}/`, locale)}>{item.name}</Link>}
                </li>
              ))}
            </ol>
          </nav>
          <p className="tk-eyebrow">{eyebrow}</p>
          <h1 className="tk-hero-title">{title}</h1>
          <p className="tk-hero-intro">{intro}</p>
        </div>
      </section>
      <div className="tk-section tk-wrap tk-prose">{children}</div>
    </article>
  );
}

export function OwnerLinksList() {
  return (
    <ul className="tk-owner-links">
      <li>
        Email: <OwnerEmail />
      </li>
      <li>
        GitHub:{" "}
        <a href={OWNER.links.github} target="_blank" rel="me noopener">
          {OWNER.links.github}
        </a>
      </li>
      <li>
        LinkedIn:{" "}
        <a href={OWNER.links.linkedin} target="_blank" rel="me noopener">
          {OWNER.links.linkedin}
        </a>
      </li>
      <li>
        Portfolio:{" "}
        <a href={OWNER.links.portfolio} target="_blank" rel="me noopener">
          {OWNER.links.portfolio}
        </a>
      </li>
    </ul>
  );
}

export function AuthorBox({ locale = "en" }: { locale?: string }) {
  return (
    <aside className="tk-author-box" aria-label="Author details">
      <p className="tk-eyebrow">Written by</p>
      <h3>{OWNER.name}</h3>
      <p>{OWNER.bio}</p>
      <p className="tk-author-links">
        <OwnerEmail />
        {" - "}
        <a href={OWNER.links.github} target="_blank" rel="me noopener">
          GitHub
        </a>
        {" - "}
        <a href={OWNER.links.linkedin} target="_blank" rel="me noopener">
          LinkedIn
        </a>
        {" - "}
        <a href={OWNER.links.portfolio} target="_blank" rel="me noopener">
          Portfolio
        </a>
        {" - "}
        <Link href={p("/about/", locale)}>About the maker</Link>
      </p>
    </aside>
  );
}

export function AboutPageView({ site, locale = "en" }: { site: SiteConfig; locale?: string }) {
  return (
    <>
      <ProfilePageJsonLd
        site={site}
        pageType="AboutPage"
        slug="about"
        title={`About ${site.name}`}
        description={`Who builds ${site.name} and why every tool runs locally in your browser.`}
        locale={locale}
      />
      <PageShell
        site={site}
        eyebrow="About"
        title={`About ${site.name}`}
        intro={`${site.name} gives people fast, free, privacy-first browser tools where the numbers and files they enter stay on their own device.`}
        trail={[{ name: "About", path: "about" }]}
        locale={locale}
      >
        <h2>How the browser-only promise works</h2>
        <p>
          Every tool on {site.name} runs directly inside your browser using built-in Web APIs such as Canvas,
          OffscreenCanvas, Web Workers and plain JavaScript. The files, figures and settings you enter are never uploaded
          to a processing server, never queued on someone else&apos;s machine, and never stored on remote disks.
        </p>
        <p>
          Because there is no upload step or server queue, even batch operations remain fast and free without sign-ups,
          watermarks, or artificial daily file limits.
        </p>
        <h2>Who builds this site</h2>
        <p>
          <strong>{OWNER.name}</strong> ({OWNER.role}) maintains {site.name}. {OWNER.bio}
        </p>
        <OwnerLinksList />
        <h2>Languages and accessibility</h2>
        <p>
          {site.i18n?.locales && site.i18n.locales.length > 1
            ? `Tools are built around readable controls, high-contrast light and dark themes, keyboard navigation, and translations for ${site.i18n.locales
                .map((code) => LOCALES.find((l) => l.code === code)?.nativeName ?? code)
                .join(", ")}.`
            : "Tools are built around readable controls, high-contrast light and dark themes, keyboard navigation and screen-reader labels. The site is published in English first, and a language is added only after every page has been translated and reviewed."}
        </p>
      </PageShell>
    </>
  );
}

export function ContactPageView({ site, locale = "en" }: { site: SiteConfig; locale?: string }) {
  return (
    <>
      <ProfilePageJsonLd
        site={site}
        pageType="ContactPage"
        slug="contact"
        title={`Contact - ${site.name}`}
        description={`Reach ${OWNER.name} directly by email or social profile regarding ${site.name}.`}
        locale={locale}
      />
      <PageShell
        site={site}
        eyebrow="Contact"
        title={`Contact ${site.name}`}
        intro="No web forms or third-party ticketing trackers. Reach the maker directly by email or public developer profiles."
        trail={[{ name: "Contact", path: "contact" }]}
        locale={locale}
      >
        <h2>Direct contact details</h2>
        <p>
          Write to {OWNER.name} with bug reports, broken portal size presets, tool ideas, privacy inquiries, or
          sponsorship questions:
        </p>
        <OwnerLinksList />
        <h2>Before sending a bug report</h2>
        <ul>
          <li>Include your browser name and device type (for example Chrome on Android or Safari on iPhone).</li>
          <li>Mention which tool page you were using and what you expected to see.</li>
          <li>Never send private identity documents, account numbers or personal photos by email; describe the inputs and the result instead.</li>
        </ul>
      </PageShell>
    </>
  );
}

export function PrivacyPolicyView({
  site,
  lastUpdated = "2026-12-05",
  locale = "en",
}: {
  site: SiteConfig;
  lastUpdated?: string;
  locale?: string;
}) {
  return (
    <PageShell
      site={site}
      eyebrow="Legal"
      title={`Privacy Policy - ${site.name}`}
      intro="Your files never leave your browser. Here is a plain-language summary of what stays on your device and what optional analytics collect."
      trail={[{ name: "Privacy Policy", path: "privacy-policy" }]}
      locale={locale}
    >
      <p>
        <strong>Last updated:</strong> {formatLocaleDate(lastUpdated, locale)}
      </p>
      <h2>1. Your files stay on your device</h2>
      <p>
        All tools on {site.name} process data locally in your web browser. Inputs are never uploaded to our
        servers, and Google Analytics never receives file names, the figures you type, or the contents of anything you open.
      </p>
      <h2>2. Browser localStorage</h2>
      <p>
        Tool settings, recent presets, and locale preferences are saved in your browser&apos;s <code>localStorage</code>{" "}
        so you do not have to re-enter them every visit. You can clear stored settings using the &ldquo;Reset to
        defaults&rdquo; / &ldquo;Clear saved data&rdquo; control inside each tool or through your browser&apos;s site data
        settings.
      </p>
      <h2>3. Cookies and Google Analytics 4</h2>
      <p>
        By default, analytics storage stays denied until you click &ldquo;Accept analytics&rdquo; in the consent banner.
        One first-party cookie (<code>tk_consent</code>) remembers your consent decision. See the{" "}
        <Link href={p("/cookie-policy/", locale)}>Cookie Policy</Link> for the full table of cookies and storage keys.
      </p>
      <p>
        When consented and enabled, Google Analytics 4 collects anonymous, aggregated usage telemetry such as pages
        viewed, approximate country, device and browser type, and which tool categories are used. Google processes this
        data under{" "}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">
          Google&apos;s Privacy Policy
        </a>
        . You can decline in the consent banner, change your choice at any time via the{" "}
        <CookieSettingsButton label="Cookie settings" /> control in the footer, or use the{" "}
        <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener noreferrer">
          Google Analytics Opt-out Browser Add-on
        </a>
        .
      </p>
      <h2>4. No accounts, no data sales, no ad profiles</h2>
      <p>
        {site.name} has no user accounts, sells no personal information, and disables Google Signals and ad
        personalisation signals.
      </p>
      <h2>5. Hosting, fonts, and external links</h2>
      <p>
        Static files are hosted on Netlify, which keeps standard infrastructure access logs (IP address, user agent,
        timestamp) for security and reliability. Fonts are self-hosted with the site at build time, so your browser makes
        no third-party font requests to Google Fonts when loading a page. Sponsor links lead to external sites governed by
        their own privacy policies.
      </p>
      <h2>6. Your rights and contact</h2>
      <p>
        Under applicable data protection laws (including GDPR in the EU/UK and data protection laws in Pakistan), you may
        request confirmation of any data held or ask for deletion by emailing <OwnerEmail />.
      </p>
    </PageShell>
  );
}

export function CookiePolicyView({
  site,
  lastUpdated = "2026-12-05",
  locale = "en",
}: {
  site: SiteConfig;
  lastUpdated?: string;
  locale?: string;
}) {
  const keys = site.extendedPages?.localStorageKeys ?? [];
  return (
    <PageShell
      site={site}
      eyebrow="Legal"
      title={`Cookie Policy - ${site.name}`}
      intro="Every cookie and browser localStorage key used on this site, its purpose, provider, and retention period."
      trail={[{ name: "Cookie Policy", path: "cookie-policy" }]}
      locale={locale}
    >
      <p>
        <strong>Last updated:</strong> {formatLocaleDate(lastUpdated, locale)} -{" "}
        <CookieSettingsButton label="Change your cookie choice" />
      </p>
      <h2>Cookies</h2>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Provider</th>
            <th>Purpose</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>tk_consent</code>
            </td>
            <td>First party ({site.name})</td>
            <td>Remembers whether you accepted or declined optional analytics cookies.</td>
            <td>12 months</td>
          </tr>
          <tr>
            <td>
              <code>_ga</code>, <code>_ga_&lt;ID&gt;</code>
            </td>
            <td>Google Analytics 4</td>
            <td>Measures aggregate page views and tool completion counts only when analytics consent is granted.</td>
            <td>Up to 2 years</td>
          </tr>
        </tbody>
      </table>
      <h2>Browser localStorage keys</h2>
      <p>
        Settings stored in <code>localStorage</code> never leave your device and stay until you reset the tool or clear
        browser site data.
      </p>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Provider</th>
            <th>Purpose</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          {keys.length > 0 ? (
            keys.map((item) => (
              <tr key={item.key}>
                <td>
                  <code>{item.key}</code>
                </td>
                <td>First party (on-device)</td>
                <td>{item.purpose}</td>
                <td>Until cleared</td>
              </tr>
            ))
          ) : (
            <tr>
              <td>
                <code>&lt;tool&gt; settings</code>
              </td>
              <td>First party (on-device)</td>
              <td>Saves your most recent slider, format, and option selections locally.</td>
              <td>Until cleared</td>
            </tr>
          )}
        </tbody>
      </table>
    </PageShell>
  );
}

export function TermsPageView({
  site,
  lastUpdated = "2026-12-05",
  locale = "en",
}: {
  site: SiteConfig;
  lastUpdated?: string;
  locale?: string;
}) {
  return (
    <PageShell
      site={site}
      eyebrow="Legal"
      title={`Terms of Use - ${site.name}`}
      intro="Clear, straightforward terms for using free browser-based tools on this site."
      trail={[{ name: "Terms of Use", path: "terms" }]}
      locale={locale}
    >
      <p>
        <strong>Last updated:</strong> {formatLocaleDate(lastUpdated, locale)}
      </p>
      <h2>1. Free service provided &ldquo;as is&rdquo;</h2>
      <p>
        {site.name} is provided free of charge on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without
        warranties of any kind, whether express or implied, including fitness for a particular purpose.
      </p>
      <h2>2. Acceptable use</h2>
      <p>
        You may use the tools on your own files, figures or text, or on material you have the right to use. You must not
        use automated scraping or abusive traffic against site hosting, or attempt to interfere with service availability.
      </p>
      <h2>3. Limitation of liability</h2>
      <p>
        Always check important outputs (especially money figures, official documents, medical or legal information, and
        print-ready files) before relying on them. To the maximum extent permitted by law, {OWNER.name} and {site.name} are
        not liable for indirect or consequential loss arising from use of client-side outputs.
      </p>
      <h2>4. Third-party sponsor links</h2>
      <p>
        Outbound sponsor links lead to independent websites. We are not responsible for third-party content, pricing, or
        policies on linked domains.
      </p>
      <h2>5. Governing law</h2>
      <p>
        These terms are governed by the laws of the Islamic Republic of Pakistan, and any disputes shall be subject to the
        jurisdiction of the courts of Pakistan. This clause does not remove any mandatory consumer protection rights you
        have under the laws of your own country.
      </p>
      <h2>6. Updates</h2>
      <p>
        Material updates to these terms are noted by updating the date at the top of this page. Questions can be sent to{" "}
        <OwnerEmail />.
      </p>
    </PageShell>
  );
}

export function DisclaimerPageView({
  site,
  lastUpdated = "2026-12-05",
  locale = "en",
}: {
  site: SiteConfig;
  lastUpdated?: string;
  locale?: string;
}) {
  return (
    <PageShell
      site={site}
      eyebrow="Legal"
      title={`Accuracy Disclaimer - ${site.name}`}
      intro="Important notes when using automated browser calculations, estimates or official portal presets."
      trail={[{ name: "Disclaimer", path: "disclaimer" }]}
      locale={locale}
    >
      <p>
        <strong>Last updated:</strong> {formatLocaleDate(lastUpdated, locale)}
      </p>
      <p>
        {site.name} provides calculators, converters and reference helpers as convenience tools. Results are estimates
        based on the inputs and assumptions you supply. They are not investment, tax, legal, medical or engineering advice,
        and they do not replace a qualified professional or the official rules of a bank, broker, regulator or public body.
      </p>
      <p>
        Rates, limits, fees and specifications change. Where a tool shows a tax rate, a levy or an official limit, check the
        date shown and confirm the current figure with the source before you act on it. A projection is not a promise, and a
        past return is not a guide to a future one.
      </p>
      <p>
        Always check important outputs before submitting an application, filing a return, placing a trade or printing a
        document. Use of a preset does not guarantee that a bank, broker, portal or authority will accept the result.
      </p>
      <p>
        If you spot an outdated rule, rate or specification, please let {OWNER.name} know via <OwnerEmail />.
      </p>
    </PageShell>
  );
}

export function SponsorsPageView({ site, locale = "en" }: { site: SiteConfig; locale?: string }) {
  return (
    <PageShell
      site={site}
      eyebrow="Sponsors"
      title={`Sponsor ${site.name}`}
      intro={`Support free, privacy-first tools built by ${OWNER.name} and reach visitors actively using practical browser tools.`}
      trail={[{ name: "Sponsors", path: "sponsors" }]}
      locale={locale}
    >
      <h2>Why sponsor {site.name}</h2>
      <p>
        Every tool page displays a clean, non-intrusive 5-slot sponsor list beside the workspace on desktop and directly
        below it on mobile. There are no popups, programmatic ad scripts, or third-party tracking pixels inside the
        sponsor cards.
      </p>
      <SponsorList sponsorsHref={p("/sponsors/", locale)} />
      <h2>How to reserve a slot</h2>
      <p>
        Sponsor slots are billed directly with no ad network middleman. Email <OwnerEmail /> with your brand name, target
        URL, and short tagline (up to 60 characters).
      </p>
    </PageShell>
  );
}

export function BlogIndexView({
  site,
  posts,
  locale = "en",
}: {
  site: SiteConfig;
  posts: ExtendedPost[];
  locale?: string;
}) {
  const sorted = [...posts].sort((a, b) => (a.datePublished < b.datePublished ? 1 : -1));
  return (
    <PageShell
      site={site}
      eyebrow="Blog"
      title={`${site.name} Guides & Notes`}
      intro="Practical walkthroughs, measured examples and real troubleshooting steps for everyday browser tools."
      trail={[{ name: "Blog", path: "blog" }]}
      locale={locale}
    >
      <div className="tk-blog-list">
        {sorted.map((post) => (
          <article key={post.slug} className="tk-blog-card">
            <p className="tk-blog-meta">
              <time dateTime={post.datePublished}>{formatLocaleDate(post.datePublished, locale)}</time>
              {post.readingMinutes ? ` - ${post.readingMinutes} min read` : ""}
            </p>
            <h2>
              <Link href={p(`/blog/${post.slug}/`, locale)}>{post.title}</Link>
            </h2>
            <p>{post.description}</p>
            <p>
              <Link href={p(`/blog/${post.slug}/`, locale)} className="tk-btn tk-btn-ghost tk-btn-sm">
                Read guide: {post.title}
              </Link>
            </p>
          </article>
        ))}
      </div>
    </PageShell>
  );
}

export function BlogPostView({
  site,
  post,
  allPosts,
  children,
  locale = "en",
}: {
  site: SiteConfig;
  post: BlogPostMeta;
  allPosts: BlogPostMeta[];
  children: ReactNode;
  locale?: string;
}) {
  const tools = liveTools(site).filter((t) => post.relatedTools.includes(t.slug));
  const otherPosts = allPosts.filter((x) => x.slug !== post.slug);

  return (
    <article>
      <BlogPostingJsonLd site={site} post={post} locale={locale} />
      <BreadcrumbJsonLd
        site={site}
        locale={locale}
        customTrail={[
          { name: "Blog", path: "blog" },
          { name: post.title, path: `blog/${post.slug}` },
        ]}
      />
      <BlogReadTracker slug={post.slug} />

      <section className="tk-hero">
        <div className="tk-wrap tk-hero-inner">
          <nav aria-label="Breadcrumb" className="tk-crumbs">
            <ol>
              <li>
                <Link href={p("/", locale)}>{site.name}</Link>
              </li>
              <li>
                <Link href={p("/blog/", locale)}>Blog</Link>
              </li>
              <li aria-current="page">{post.title}</li>
            </ol>
          </nav>
          <p className="tk-eyebrow">
            Published <time dateTime={post.datePublished}>{formatLocaleDate(post.datePublished, locale)}</time> - Updated{" "}
            <time dateTime={post.dateModified}>{formatLocaleDate(post.dateModified, locale)}</time>
          </p>
          <h1 className="tk-hero-title">{post.title}</h1>
          <p className="tk-hero-intro">{post.description}</p>
        </div>
      </section>

      <div className="tk-section tk-wrap tk-prose">
        {children}

        {tools.length > 0 && (
          <section className="tk-related-inline" aria-label="Tools used in this guide">
            <h2>Tools covered in this guide</h2>
            <div className="tk-related-grid">
              {tools.map((t) => (
                <Link key={t.slug} href={p(t.slug ? `/${t.slug}/` : "/", locale)} className="tk-related-card">
                  <strong>{t.name}</strong>
                  <span>{t.description}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {otherPosts.length > 0 && (
          <section className="tk-related-inline" aria-label="More articles">
            <h2>Read next</h2>
            <ul>
              {otherPosts.map((other) => (
                <li key={other.slug}>
                  <Link href={p(`/blog/${other.slug}/`, locale)}>{other.title}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <AuthorBox locale={locale} />
      </div>
    </article>
  );
}

export function NotFoundView({ site, locale = "en" }: { site: SiteConfig; locale?: string }) {
  const topTools = liveTools(site).slice(0, 6);
  return (
    <div className="tk-section tk-wrap tk-prose">
      <p className="tk-eyebrow">404</p>
      <h1>Page not found</h1>
      <p>
        That URL does not exist on {site.name}. Return to the <Link href={p("/", locale)}>home page</Link> or jump
        straight to one of the popular tools below:
      </p>
      <div className="tk-related-grid">
        {topTools.map((t) => (
          <Link key={t.slug} href={p(t.slug ? `/${t.slug}/` : "/", locale)} className="tk-related-card">
            <strong>{t.name}</strong>
            <span>{t.description}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
