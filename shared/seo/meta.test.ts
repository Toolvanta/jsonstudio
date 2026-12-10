import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ogImageUrl,
  pageMetadata,
  pageUrl,
  relatedProjects,
  relatedToolsFor,
  robotsFor,
  sitemapFor,
  type SiteConfig,
} from "./meta.ts";

const site: SiteConfig = {
  name: "Image Tools",
  tagline: "Convert images in your browser",
  description: "Home description",
  url: "https://imgshrink.netlify.app",
  hubUrl: "https://alltools.example.com",
  tools: [
    {
      slug: "",
      name: "Image Converter",
      description: "Convert images",
      keywords: ["image converter", "png to jpg"],
      lastModified: "2026-12-01",
      ready: true,
    },
    {
      slug: "compress",
      name: "Image Compressor",
      description: "Make images smaller",
      related: [""],
      ready: true,
    },
    { slug: "rename", name: "Bulk Renamer", description: "Rename files" },
  ],
};

test("home page uses site title, canonical root, keywords, and OG image", () => {
  const m = pageMetadata(site);
  assert.equal(m.title, "Image Tools – Convert images in your browser");
  assert.equal(m.alternates?.canonical, "https://imgshrink.netlify.app/");
  assert.deepEqual(m.keywords, ["image converter", "png to jpg"]);
  assert.equal(m.openGraph?.locale, "en_US");
  assert.deepEqual(m.openGraph?.images, [
    {
      url: "https://imgshrink.netlify.app/og/home.png",
      width: 1200,
      height: 630,
      alt: "Image Tools – Convert images in your browser",
    },
  ]);
  assert.equal((m.twitter as { card?: string })?.card, "summary_large_image");
  assert.equal(m.robots, undefined);
});

test("tool page uses tool title, trailing-slash canonical, and tool OG image", () => {
  const m = pageMetadata(site, "compress");
  assert.equal(m.title, "Image Compressor – Image Tools");
  assert.equal(m.description, "Make images smaller");
  assert.equal(m.alternates?.canonical, "https://imgshrink.netlify.app/compress/");
  assert.equal(ogImageUrl(site, "compress"), "https://imgshrink.netlify.app/og/compress.png");
  assert.equal(pageUrl(site, "compress"), "https://imgshrink.netlify.app/compress/");
});

test("unfinished tool is noindex and left out of the sitemap with lastModified", () => {
  assert.deepEqual(pageMetadata(site, "rename").robots, { index: false, follow: true });
  const sm = sitemapFor(site);
  assert.deepEqual(
    sm.map((e) => e.url),
    ["https://imgshrink.netlify.app/", "https://imgshrink.netlify.app/compress/"],
  );
  assert.equal(sm[0].lastModified?.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.ok(sm[1].lastModified instanceof Date);
});

test("robotsFor returns sitemap URL", () => {
  assert.deepEqual(robotsFor(site), {
    rules: { userAgent: "*", allow: "/" },
    sitemap: "https://imgshrink.netlify.app/sitemap.xml",
  });
});

test("relatedToolsFor prioritizes explicit related slugs and excludes current slug", () => {
  const rel = relatedToolsFor(site, "compress");
  assert.deepEqual(
    rel.map((t) => t.slug),
    [""],
  );
});

test("relatedProjects returns sister projects from same category excluding self", () => {
  const sisters = relatedProjects(site, 2);
  assert.equal(sisters.length, 2);
  assert.ok(sisters.every((s) => s.domain !== "imgshrink.netlify.app"));
  assert.ok(sisters.every((s) => s.categoryName === "Image"));
});

import { blogOgImageUrl, localizedPath, staticPageMetadata } from "./meta.ts";

test("extendedPages uses hyphen separator, hreflang alternates, and blog OG url", () => {
  const extSite: SiteConfig = {
    ...site,
    extendedPages: { about: true, blog: true, contact: true, legal: true, sponsors: true },
    i18n: { defaultLocale: "en", locales: ["en", "ur", "hi"] },
  };
  const m = pageMetadata(extSite, "compress");
  assert.equal(m.title, "Image Compressor - Image Tools");
  assert.equal(m.alternates?.languages?.ur, "https://imgshrink.netlify.app/ur/compress/");
  assert.equal(localizedPath("", "ur"), "/ur/");
  assert.equal(localizedPath("compress", "en"), "/compress/");
  assert.equal(blogOgImageUrl(extSite, "test-post"), "https://imgshrink.netlify.app/og/blog-test-post.png");
  const aboutMeta = staticPageMetadata(extSite, "about", { title: "About - Image Tools", description: "About page" });
  assert.equal(aboutMeta.alternates?.canonical, "https://imgshrink.netlify.app/about/");
});
