import type { BlogPostMeta, SiteConfig } from "./meta.ts";
import {
  blogPostingJsonLdData,
  breadcrumbJsonLdData,
  faqJsonLdData,
  howToJsonLdData,
  profilePageJsonLdData,
  siteJsonLdData,
  toolJsonLdData,
  type Faq,
  type JsonLdStep,
} from "./jsonld-data.ts";

export type { Faq, JsonLdStep };

function JsonLd({ data }: { data: object }) {
  // Escape "<" so text inside the JSON can never close the script tag.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

/** schema.org WebApplication data so search engines know the page is a free browser tool. */
export function ToolJsonLd({ site, slug = "", locale }: { site: SiteConfig; slug?: string; locale?: string }) {
  return <JsonLd data={toolJsonLdData(site, slug, locale)} />;
}

/** FAQPage data: lets Google show the questions under the search result. */
export function FaqJsonLd({ faqs, locale }: { faqs: Faq[]; locale?: string }) {
  return <JsonLd data={faqJsonLdData(faqs, locale)} />;
}

/** BreadcrumbList JSON-LD for site -> tool hierarchy. */
export function BreadcrumbJsonLd({
  site,
  slug = "",
  locale,
  customTrail,
}: {
  site: SiteConfig;
  slug?: string;
  locale?: string;
  customTrail?: { name: string; path: string }[];
}) {
  return <JsonLd data={breadcrumbJsonLdData(site, slug, locale, customTrail)} />;
}

/** HowTo JSON-LD generated from a tool's steps. */
export function HowToJsonLd({
  name,
  description,
  steps,
  url,
  locale,
}: {
  name: string;
  description: string;
  steps: JsonLdStep[];
  url?: string;
  locale?: string;
}) {
  return <JsonLd data={howToJsonLdData(name, description, steps, url, locale)} />;
}

/** Organization + WebSite (+ ItemList when extendedPages enabled) JSON-LD for the home page. */
export function SiteJsonLd({ site, locale }: { site: SiteConfig; locale?: string }) {
  return <JsonLd data={siteJsonLdData(site, locale)} />;
}

export function BlogPostingJsonLd({ site, post, locale }: { site: SiteConfig; post: BlogPostMeta; locale?: string }) {
  return <JsonLd data={blogPostingJsonLdData(site, post, locale)} />;
}

export function ProfilePageJsonLd({
  site,
  pageType,
  slug,
  title,
  description,
  locale,
}: {
  site: SiteConfig;
  pageType: "AboutPage" | "ContactPage";
  slug: string;
  title: string;
  description: string;
  locale?: string;
}) {
  return <JsonLd data={profilePageJsonLdData(site, pageType, slug, title, description, locale)} />;
}
