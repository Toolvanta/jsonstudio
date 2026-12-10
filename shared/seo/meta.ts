import type { Metadata, MetadataRoute } from "next";
import { getLocaleMeta } from "#shared/core";
import { CATALOG_SITES } from "./catalog-index.ts";

export type ToolLink = {
  /** URL path segment; "" is the home page. */
  slug: string;
  name: string;
  description: string;
  /** SEO keywords for metadata. */
  keywords?: string[];
  /** Optional custom H1 heading (defaults to `name`). */
  h1?: string;
  /** Optional custom intro paragraph (defaults to `description`). */
  intro?: string;
  /** Related tool slugs on the same site. */
  related?: string[];
  /** Optional ISO date string (YYYY-MM-DD or ISO-8601) for sitemap lastModified. */
  lastModified?: string;
  /** false until the tool is built: hidden from menus and sitemap, and noindex. */
  ready?: boolean;
};

export type BlogPostMeta = {
  slug: string;
  title: string;
  description: string;
  datePublished: string;
  dateModified: string;
  keywords: string[];
  relatedTools: string[];
  ogImage?: string;
  readingMinutes?: number;
};

export type SiteNavGroup = {
  label: string;
  slugs: string[];
};

export type LocalStorageDoc = {
  key: string;
  purpose: string;
};

export type SiteConfig = {
  name: string;
  tagline: string;
  description: string;
  /** Live URL with no trailing slash, e.g. https://image.example.com */
  url: string;
  tools: ToolLink[];
  /** Optional link back to the main site that lists every project. */
  hubUrl?: string;
  /** OpenGraph locale (defaults to "en_US"). */
  locale?: string;
  /** Brand colour for this project (buttons, accents). Must be light enough for black text. */
  theme?: { accent: string; accent2?: string; ink?: string };
  /** GA4 config (measurement ID stays inert if omitted or placeholder). */
  analytics?: { gaId?: string };
  /** Layout archetype from docs/BRAND_REGISTRY.md. */
  layout?: "studio" | "split" | "stacked" | "dashboard" | "wizard" | "canvas" | "reference" | "sidebar" | "magazine" | "console";
  /** Optional grouped tool menu for sites with many tools. */
  navGroups?: SiteNavGroup[];
  /** Published non-English locales once translated pages are complete. */
  i18n?: { defaultLocale?: string; locales?: readonly string[] };
  /** Shared extended pages & cookie policy storage documentation (Part A2/A10). */
  extendedPages?: {
    blog?: boolean;
    about?: boolean;
    contact?: boolean;
    legal?: boolean;
    sponsors?: boolean;
    disclaimer?: boolean;
    localStorageKeys?: LocalStorageDoc[];
    lastUpdated?: string;
  };
};

export type RelatedProject = {
  name: string;
  url: string;
  domain: string;
  categoryName: string;
};

export function localizedPath(slug: string, locale?: string): string {
  const cleanSlug = slug.replace(/^\/+|\/+$/g, "");
  const base = cleanSlug ? `/${cleanSlug}/` : "/";
  if (!locale || locale === "en") return base;
  return `/${locale}${base}`;
}

export function pageUrl(site: SiteConfig, slug: string, locale?: string): string {
  return new URL(localizedPath(slug, locale), site.url).toString();
}

export function ogImageUrl(site: SiteConfig, slug = ""): string {
  const file = slug ? slug.replace(/[^a-z0-9_-]/gi, "-") : "home";
  return new URL(`/og/${file}.png`, site.url).toString();
}

export function blogOgImageUrl(site: SiteConfig, postSlug: string): string {
  return new URL(`/og/blog-${postSlug.replace(/[^a-z0-9_-]/gi, "-")}.png`, site.url).toString();
}

function buildLanguageAlternates(site: SiteConfig, slug: string): Record<string, string> | undefined {
  const locales = site.i18n?.locales;
  if (!locales?.length) return undefined;
  const languages: Record<string, string> = {
    en: pageUrl(site, slug),
    "x-default": pageUrl(site, slug),
  };
  for (const loc of locales) {
    if (loc === "en") continue;
    languages[loc] = pageUrl(site, slug, loc);
  }
  return languages;
}

/** Tools that are built and may be shown to visitors and search engines. */
export function liveTools(site: SiteConfig): ToolLink[] {
  return site.tools.filter((t) => t.ready);
}

/** Related tools on the same site (explicit `related` first, then other tools). */
export function relatedToolsFor(site: SiteConfig, slug = "", limit = 6, onlyReady = true): ToolLink[] {
  const pool = (onlyReady ? liveTools(site) : site.tools).filter((t) => t.slug !== slug);
  const current = site.tools.find((t) => t.slug === slug);
  const preferred = (current?.related ?? [])
    .map((relSlug) => pool.find((t) => t.slug === relSlug))
    .filter((t): t is ToolLink => !!t);
  const seen = new Set(preferred.map((t) => t.slug));
  const rest = pool.filter((t) => !seen.has(t.slug));
  return [...preferred, ...rest].slice(0, limit);
}

/** Related sister projects from catalog/projects.json in the same category (for cross-site link equity). */
export function relatedProjects(site: SiteConfig, limit = 4): RelatedProject[] {
  let host = "";
  try {
    host = new URL(site.url).hostname.toLowerCase();
  } catch {
    host = "";
  }
  const current = CATALOG_SITES.find((s) => s.domain.toLowerCase() === host);
  const others = CATALOG_SITES.filter((s) => s.domain.toLowerCase() !== host);
  const sameCategory = current ? others.filter((s) => s.categoryKey === current.categoryKey) : [];
  const otherCategories = current ? others.filter((s) => s.categoryKey !== current.categoryKey) : others;
  // Deterministic rotation based on current project index so sister sites distribute links evenly.
  const idx = current ? CATALOG_SITES.indexOf(current) : 0;
  const rotate = <T>(arr: T[]) =>
    arr.length ? [...arr.slice(idx % arr.length), ...arr.slice(0, idx % arr.length)] : [];
  const picked = [...rotate(sameCategory), ...rotate(otherCategories)].slice(0, limit);
  return picked.map((p) => ({
    name: p.name,
    url: `https://${p.domain}`,
    domain: p.domain,
    categoryName: p.categoryName,
  }));
}

/** Title, description, canonical, keywords and OpenGraph/Twitter tags for one tool or home page. */
export function pageMetadata(
  site: SiteConfig,
  slug = "",
  opts?: {
    locale?: string;
    title?: string;
    description?: string;
    keywords?: string[];
  },
): Metadata {
  const tool = site.tools.find((t) => t.slug === slug);
  const sep = site.extendedPages ? " - " : " – ";
  const defaultTitle = tool && slug ? `${tool.name}${sep}${site.name}` : `${site.name}${sep}${site.tagline}`;
  const title = opts?.title ?? defaultTitle;
  const description = opts?.description ?? tool?.description ?? site.description;
  const locale = opts?.locale;
  const url = pageUrl(site, slug, locale);
  const ogImage = ogImageUrl(site, slug);
  const ogLocale = locale ? getLocaleMeta(locale).ogLocale : (site.locale ?? "en_US");
  const languages = buildLanguageAlternates(site, slug);
  const keywords = opts?.keywords ?? tool?.keywords;
  return {
    title,
    description,
    ...(keywords?.length ? { keywords } : {}),
    alternates: { canonical: url, ...(languages ? { languages } : {}) },
    openGraph: {
      title,
      description,
      url,
      siteName: site.name,
      type: "website",
      locale: ogLocale,
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
    // Placeholder pages must not get into Google before the tool exists.
    ...(tool?.ready ? {} : { robots: { index: false, follow: true } }),
  };
}

/** Metadata for non-tool pages (blog index, blog posts, about, contact, legal, sponsors, 404). */
export function staticPageMetadata(
  site: SiteConfig,
  path: string,
  opts: {
    title: string;
    description: string;
    locale?: string;
    ogImage?: string;
    noindex?: boolean;
    keywords?: string[];
    type?: "website" | "article";
    publishedTime?: string;
    modifiedTime?: string;
  },
): Metadata {
  const cleanPath = path.replace(/^\/+|\/+$/g, "");
  const url = pageUrl(site, cleanPath, opts.locale);
  const ogImage = opts.ogImage ?? ogImageUrl(site, "");
  const ogLocale = opts.locale ? getLocaleMeta(opts.locale).ogLocale : (site.locale ?? "en_US");
  const languages = cleanPath ? buildLanguageAlternates(site, cleanPath) : undefined;
  return {
    title: opts.title,
    description: opts.description,
    ...(opts.keywords?.length ? { keywords: opts.keywords } : {}),
    alternates: { canonical: url, ...(languages ? { languages } : {}) },
    openGraph: {
      title: opts.title,
      description: opts.description,
      url,
      siteName: site.name,
      type: opts.type ?? "website",
      locale: ogLocale,
      ...(opts.publishedTime ? { publishedTime: opts.publishedTime } : {}),
      ...(opts.modifiedTime ? { modifiedTime: opts.modifiedTime } : {}),
      images: [{ url: ogImage, width: 1200, height: 630, alt: opts.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: opts.title,
      description: opts.description,
      images: [ogImage],
    },
    ...(opts.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

export function sitemapFor(
  site: SiteConfig,
  opts?: {
    posts?: BlogPostMeta[];
  },
): MetadataRoute.Sitemap {
  const entries: MetadataRoute.Sitemap = [];
  const locales = site.i18n?.locales ?? [];
  const allLocales = ["en", ...locales.filter((l) => l !== "en")];

  const pushPath = (slug: string, lastModified: Date, changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] = "monthly") => {
    const languages = locales.length ? buildLanguageAlternates(site, slug) : undefined;
    for (const loc of allLocales) {
      entries.push({
        url: pageUrl(site, slug, loc === "en" ? undefined : loc),
        lastModified,
        changeFrequency,
        ...(languages ? { alternates: { languages } } : {}),
      });
    }
  };

  for (const t of liveTools(site)) {
    pushPath(t.slug, t.lastModified ? new Date(t.lastModified) : new Date(), "monthly");
  }

  const ext = site.extendedPages;
  if (ext) {
    const updated = ext.lastUpdated ? new Date(ext.lastUpdated) : new Date();
    if (ext.about) pushPath("about", updated);
    if (ext.contact) pushPath("contact", updated);
    if (ext.sponsors) pushPath("sponsors", updated);
    if (ext.legal) {
      pushPath("privacy-policy", updated);
      pushPath("cookie-policy", updated);
      pushPath("terms", updated);
      if (ext.disclaimer) pushPath("disclaimer", updated);
    }
    if (ext.blog) {
      pushPath("blog", updated, "weekly");
    }
  }

  for (const post of opts?.posts ?? []) {
    const mod = new Date(post.dateModified || post.datePublished);
    entries.push({
      url: pageUrl(site, `blog/${post.slug}`),
      lastModified: mod,
      changeFrequency: "monthly",
    });
  }

  return entries;
}

export function robotsFor(site: SiteConfig): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${site.url}/sitemap.xml` };
}
