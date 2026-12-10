import { OWNER } from "#shared/core";
import { blogOgImageUrl, liveTools, pageUrl, type BlogPostMeta, type SiteConfig } from "./meta.ts";

export type Faq = { q: string; a: string };
export type JsonLdStep = { title: string; text: string };

export function ownerPersonJsonLd() {
  return {
    "@type": "Person",
    name: OWNER.name,
    url: OWNER.links.portfolio,
    sameAs: [OWNER.links.github, OWNER.links.linkedin, OWNER.links.portfolio],
  };
}

export function toolJsonLdData(site: SiteConfig, slug = "", locale?: string) {
  const tool = site.tools.find((t) => t.slug === slug);
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: tool?.name ?? site.name,
    description: tool?.description ?? site.description,
    url: pageUrl(site, slug, locale),
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any",
    ...(locale ? { inLanguage: locale } : {}),
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };
}

export function faqJsonLdData(faqs: Faq[], locale?: string) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    ...(locale ? { inLanguage: locale } : {}),
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

export function breadcrumbJsonLdData(site: SiteConfig, slug = "", locale?: string, customTrail?: { name: string; path: string }[]) {
  const tool = site.tools.find((t) => t.slug === slug);
  const items: { "@type": "ListItem"; position: number; name: string; item: string }[] = [];
  if (site.hubUrl) {
    items.push({ "@type": "ListItem", position: items.length + 1, name: "All tools", item: site.hubUrl });
  }
  items.push({ "@type": "ListItem", position: items.length + 1, name: site.name, item: pageUrl(site, "", locale) });
  if (customTrail?.length) {
    for (const seg of customTrail) {
      items.push({ "@type": "ListItem", position: items.length + 1, name: seg.name, item: pageUrl(site, seg.path, locale) });
    }
  } else if (slug && tool) {
    items.push({ "@type": "ListItem", position: items.length + 1, name: tool.name, item: pageUrl(site, slug, locale) });
  }
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items,
  };
}

export function howToJsonLdData(name: string, description: string, steps: JsonLdStep[], url?: string, locale?: string) {
  return {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: `How to use ${name}`,
    description,
    ...(locale ? { inLanguage: locale } : {}),
    ...(url ? { url } : {}),
    step: steps.map((s, i) => ({
      "@type": "HowToStep",
      position: i + 1,
      name: s.title,
      text: s.text,
    })),
  };
}

export function siteJsonLdData(site: SiteConfig, locale?: string) {
  const rootUrl = pageUrl(site, "", locale);
  const graph: object[] = [
    {
      "@type": "Organization",
      name: site.name,
      url: rootUrl,
      description: site.description,
      ...(site.extendedPages ? { founder: ownerPersonJsonLd() } : {}),
    },
    {
      "@type": "WebSite",
      name: site.name,
      url: rootUrl,
      description: site.tagline,
      ...(locale ? { inLanguage: locale } : {}),
    },
  ];
  if (site.extendedPages) {
    const tools = liveTools(site);
    graph.push({
      "@type": "ItemList",
      name: `${site.name} tools`,
      itemListElement: tools.map((t, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: t.name,
        url: pageUrl(site, t.slug, locale),
      })),
    });
  }
  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

export function blogPostingJsonLdData(site: SiteConfig, post: BlogPostMeta, locale?: string) {
  const url = pageUrl(site, `blog/${post.slug}`, locale);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    datePublished: post.datePublished,
    dateModified: post.dateModified,
    keywords: post.keywords,
    inLanguage: locale ?? "en",
    mainEntityOfPage: url,
    image: post.ogImage ? new URL(post.ogImage, site.url).toString() : blogOgImageUrl(site, post.slug),
    author: ownerPersonJsonLd(),
    publisher: {
      "@type": "Organization",
      name: site.name,
      url: pageUrl(site, "", locale),
    },
  };
}

export function profilePageJsonLdData(site: SiteConfig, pageType: "AboutPage" | "ContactPage", slug: string, title: string, description: string, locale?: string) {
  return {
    "@context": "https://schema.org",
    "@type": pageType,
    name: title,
    description,
    url: pageUrl(site, slug, locale),
    inLanguage: locale ?? "en",
    mainEntity: ownerPersonJsonLd(),
  };
}

