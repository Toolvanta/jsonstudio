import { robotsFor } from "#shared/seo";
import { site } from "../site.config";

export const dynamic = "force-static";

export default function robots() {
  return robotsFor(site);
}
