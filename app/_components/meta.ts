import type { Metadata } from "next";
import { pageMetadata } from "#shared/seo";
import { site } from "../../site.config";

/** Page metadata with the exact SEO title from the spec (the shared helper builds "Tool – Site"). */
export function toolMetadata(slug: string, title: string): Metadata {
  const base = pageMetadata(site, slug);
  return { ...base, title, openGraph: { ...base.openGraph, title }, twitter: { ...base.twitter, title } };
}
