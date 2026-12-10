import Link from "next/link";
import type { ReactNode } from "react";
import {
  BreadcrumbJsonLd,
  FaqJsonLd,
  HowToJsonLd,
  localizedPath,
  pageUrl,
  relatedProjects,
  relatedToolsFor,
  SiteJsonLd,
  ToolJsonLd,
  type BlogPostMeta,
  type Faq,
  type SiteConfig,
} from "#shared/seo";
import { SponsorList } from "./SponsorList.tsx";

export type Step = { title: string; text: string };

const href = (slug: string, locale?: string) => localizedPath(slug, locale);

/**
 * Page for one tool: hero, the tool card (+ sticky SponsorList when extendedPages/studio enabled),
 * "how it works" steps, guide, related blog posts, FAQ, related tools.
 */
export function ToolPage({
  site,
  slug = "",
  steps,
  faqs,
  about,
  belowTool,
  relatedPosts,
  locale = "en",
  titleOverride,
  introOverride,
  children,
}: {
  site: SiteConfig;
  slug?: string;
  steps?: Step[];
  faqs?: Faq[];
  about?: ReactNode;
  belowTool?: ReactNode;
  relatedPosts?: BlogPostMeta[];
  locale?: string;
  titleOverride?: string;
  introOverride?: string;
  children: ReactNode;
}) {
  const tool = site.tools.find((t) => t.slug === slug) ?? site.tools[0];
  const heading = titleOverride ?? tool.h1 ?? tool.name;
  const intro = introOverride ?? tool.intro ?? tool.description;
  const onlyReady = process.env.NODE_ENV === "production";
  const sameSiteRelated = relatedToolsFor(site, slug, 6, onlyReady);
  const sisterSites = relatedProjects(site, 3);
  const showSponsors = Boolean(site.extendedPages?.sponsors || site.layout === "studio");

  if (process.env.NODE_ENV !== "production" && tool.ready) {
    const missing: string[] = [];
    if (!steps?.length) missing.push("steps");
    if (!faqs?.length) missing.push("faqs");
    if (!about) missing.push("about");
    if (missing.length) {
      console.warn(
        `[ToolPage] "${site.name}" (${slug || "/"}) is marked ready: true but is missing: ${missing.join(", ")}`,
      );
    }
  }

  return (
    <article>
      <ToolJsonLd site={site} slug={slug} locale={locale} />
      <BreadcrumbJsonLd site={site} slug={slug} locale={locale} />
      {slug === "" && <SiteJsonLd site={site} locale={locale} />}
      {steps && steps.length > 0 && (
        <HowToJsonLd name={tool.name} description={tool.description} steps={steps} url={pageUrl(site, slug, locale)} locale={locale} />
      )}
      {faqs && faqs.length > 0 && <FaqJsonLd faqs={faqs} locale={locale} />}

      <section className="tk-hero">
        <div className="tk-wrap tk-hero-inner">
          <nav aria-label="Breadcrumb" className="tk-crumbs">
            <ol>
              {site.hubUrl && (
                <li>
                  <a href={site.hubUrl}>All tools</a>
                </li>
              )}
              <li>
                <Link href={href("", locale)}>{site.name}</Link>
              </li>
              {slug && <li aria-current="page">{tool.name}</li>}
            </ol>
          </nav>
          <p className="tk-eyebrow">Free online tool</p>
          <h1 className="tk-hero-title">{heading}</h1>
          <p className="tk-hero-intro">{intro}</p>
          <ul className="tk-chips" aria-label="Highlights">
            <li>Privacy: runs in your browser</li>
            <li>No uploads</li>
            <li>No sign-up</li>
            <li>Works on any device</li>
          </ul>
        </div>
      </section>

      <div className="tk-wrap">
        {showSponsors ? (
          <div className="tk-studio-grid">
            <section className="tk-tool" aria-label={tool.name}>
              {children}
            </section>
            <div className="tk-sponsor-rail">
              <SponsorList sponsorsHref={href("sponsors", locale)} />
            </div>
          </div>
        ) : (
          <section className="tk-tool" aria-label={tool.name}>
            {children}
          </section>
        )}
      </div>

      {belowTool}

      {steps && steps.length > 0 && (
        <section className="tk-section tk-wrap" aria-labelledby="tk-steps">
          <header className="tk-section-head">
            <p className="tk-eyebrow">How it works</p>
            <h2 id="tk-steps">{steps.length} simple steps</h2>
          </header>
          <ol className="tk-steps">
            {steps.map((s, i) => (
              <li key={s.title}>
                <span className="tk-step-num">{String(i + 1).padStart(2, "0")}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {about && <section className="tk-section tk-wrap tk-prose">{about}</section>}

      {relatedPosts && relatedPosts.length > 0 && (
        <section className="tk-section tk-wrap" aria-labelledby="tk-guides">
          <header className="tk-section-head">
            <p className="tk-eyebrow">Guides</p>
            <h2 id="tk-guides">Step-by-step walkthroughs</h2>
          </header>
          <div className="tk-related-grid">
            {relatedPosts.map((post) => (
              <Link key={post.slug} href={href(`blog/${post.slug}`, locale)} className="tk-related-card">
                <small>Guide</small>
                <strong>{post.title}</strong>
                <span>{post.description}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {faqs && faqs.length > 0 && (
        <section className="tk-section tk-wrap" aria-labelledby="tk-faq">
          <header className="tk-section-head">
            <p className="tk-eyebrow">FAQ</p>
            <h2 id="tk-faq">Questions people ask</h2>
          </header>
          <div className="tk-faq">
            {faqs.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      {(sameSiteRelated.length > 0 || sisterSites.length > 0) && (
        <section className="tk-section tk-wrap" aria-labelledby="tk-related">
          <header className="tk-section-head">
            <p className="tk-eyebrow">Keep going</p>
            <h2 id="tk-related">Related tools</h2>
          </header>
          <div className="tk-related-grid">
            {sameSiteRelated.map((t) => (
              <Link key={t.slug} href={href(t.slug, locale)} className="tk-related-card">
                <strong>{t.name}</strong>
                <span>{t.description}</span>
              </Link>
            ))}
            {sisterSites.map((s) => (
              <a key={s.domain} href={s.url} className="tk-related-card is-sister">
                <small>{s.categoryName}</small>
                <strong>{s.name}</strong>
                <span>{s.domain}</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
