import { sitemapFor } from "#shared/seo";
import { site } from "../site.config";

export const dynamic = "force-static";

export default function sitemap() {
  return sitemapFor(site);
}
