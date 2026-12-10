# PART A: Fixed rules for every project

## A1. Architecture: two layers

Every site has two kinds of pages, and they are built differently on purpose.

| Layer | What it is | How it renders | Why |
|---|---|---|---|
| **Tools** | The interactive part: file drop, settings, preview, download | Client side. A `"use client"` component mounted inside a server-rendered page shell | User files never leave the device. No server, no upload, no cost per use |
| **Content** | Home text, tool explanations, FAQs, blog, about, legal pages | Server side at build time (React Server Components plus `output: "export"`), shipped as finished HTML | Search engines and AI crawlers get full HTML on the first request, and visitors see text before any JavaScript loads |

About "server side": the sites are a static export on Netlify, so there is no running server. Content pages are rendered to HTML when `next build` runs, which gives the same SEO benefit as server rendering without paying for a server. Do not add API routes, server actions, middleware, a database or anything that needs a runtime server.

Rules that follow from this:

1. The page file (`app/<slug>/page.tsx`) stays a server component. It renders the H1, intro, steps, FAQ, related links and JSON-LD as HTML, and imports the client tool component.
2. All content a crawler should see sits outside the client component. If JavaScript fails, the page still explains the tool.
3. Heavy work (encoding, decoding, hashing, OCR, video) runs in a Web Worker and loads only when the user starts that tool, never on page load.

## A2. Pages every project must have

Build these once as shared components in `packages/ui` and `packages/seo`. Each app supplies only its own text and data. Do not copy the same page code into 135 apps.

| Route | Purpose | Indexable | Notes |
|---|---|---|---|
| `/` | Home: the main tool plus a grid of all tools | Yes | One H1. Short intro, tool grid, latest blog posts, FAQ |
| `/<tool-slug>/` | One page per tool | Yes, when `ready: true` | Unbuilt tools get `noindex` and stay out of the sitemap and menu |
| `/blog/` | Blog index | Yes | Lists posts, newest first |
| `/blog/<post-slug>/` | Blog post | Yes | At least 2 posts per project (see A5) |
| `/about/` | Who runs the site and why | Yes | Owner bio, the browser-only promise, links to profiles |
| `/contact/` | How to reach the owner | Yes | Email and profile links only. No form (see A3) |
| `/privacy-policy/` | Privacy policy | Yes | Must match how the site really works (see below) |
| `/cookie-policy/` | Cookie and storage policy | Yes | Lists every cookie and localStorage key, what it does and how long it lasts (see A10) |
| `/terms/` | Terms of use | Yes | Free, as-is, no warranty, acceptable use. Governed by the laws of Pakistan (see below) |
| `/disclaimer/` | Accuracy disclaimer | Yes | Required wherever tools give money, health, tax, legal or engineering results |
| `/sponsors/` | Become a sponsor | Yes | What a sponsor slot is, how to ask, current sponsors |
| `404` (`app/not-found.tsx`) | Friendly not-found page | No | Links to the home page and the top tools |
| `/sitemap.xml` | All indexable pages | n/a | Tools, blog index, posts, about, contact, legal, sponsors. Real `lastModified` dates |
| `/robots.txt` | Crawl rules | n/a | Allow all, point to the sitemap |
| `/blog/rss.xml` | RSS feed | n/a | Static route handler with `dynamic = "force-static"` |
| `/manifest.webmanifest` | Install metadata | n/a | Name, short name, icons, theme colour from `site.theme.accent` |
| Icons and OG images | `icon.png`, `apple-icon.png`, one OG image per page | n/a | `scripts/fix-export.mjs` already generates OG images for tools. Extend it to posts |

**Privacy policy content.** Write it for this exact setup, in plain language:

- Files are processed in the browser and never uploaded. Google Analytics never receives file names or file contents.
- Settings, recent choices and saved work are kept in the browser's localStorage. Say how to clear them.
- The site uses cookies for Google Analytics (only after consent) and one first-party cookie that remembers the consent choice. Link to `/cookie-policy/` for the full list.
- Google Analytics 4 collects anonymous usage data: pages viewed, approximate country, device and browser type, and which tools are used. Say that Google processes this data, link to Google's privacy policy, and explain how to opt out (decline in the banner, change the choice at any time from the footer link, or use Google's opt-out add-on).
- No accounts, no sale of personal data, and no advertising profiles.
- Netlify hosts the site and keeps normal server logs (IP address, user agent, time).
- Fonts are self-hosted, so the site makes no Google Fonts request at runtime.
- Sponsor links go to other sites, which have their own policies.
- Visitors' rights: they can ask what is held and ask for deletion by email. This covers GDPR (EU/UK) and Pakistan's data protection rules.
- Give the contact email and a "last updated" date.

Whenever cookies, storage keys or analytics change, update the privacy and cookie policies in the same change.

**Terms of use: governing law.** The terms are governed by the laws of the Islamic Republic of Pakistan, and disputes go to the courts of Pakistan. Also add one sentence saying this does not remove any mandatory consumer rights a visitor has under the law of their own country. That keeps the terms fair and valid for international visitors. Add the standard clauses: free service provided "as is", no warranty of accuracy, limitation of liability, acceptable use (no illegal content and no automated abuse), sponsor links are third-party, and changes to the terms are dated.

**Footer links on every page:** About, Contact, Privacy Policy, Cookie Policy, Cookie settings (reopens the consent banner), Terms, Disclaimer, Sponsors and Blog, plus the owner's GitHub, LinkedIn and portfolio.

## A3. Contact and owner details

There is no contact form anywhere: no form submissions, no third-party form services. The site shows the owner's details instead.

| Item | Value |
|---|---|
| Name | Shoaib Arif |
| Email | shoaibmuhammadarif@gmail.com (shown as a `mailto:` link) |
| LinkedIn | https://www.linkedin.com/in/shoaibmarif/ |
| GitHub | https://github.com/shoaibmarif |
| Portfolio | https://shoaibarif.vercel.app/ |

- Keep these in one shared file, for example `packages/core/src/owner.ts`, and import them everywhere. Never hard-code them per app.
- Show them on `/contact/`, on `/about/`, in the footer and in each blog post's author box.
- Profile links use `rel="me noopener"` and open in a new tab. They are not `nofollow`.
- Add the owner as a `Person` in JSON-LD (`sameAs` lists the three profiles). Use it as the blog `author` and as the `founder` of the `Organization`.
- To make the email harder for spam bots to scrape, write it into the page with a small client-side script, and keep a readable fallback in a `<noscript>` block.

## A4. Sponsor list beside every tool

Every tool page shows a sponsor list. It is a proper, reusable list component, because there is one sponsor today and there will be more later.

**Data.** Use one shared array in `packages/core/src/sponsors.ts`, so adding a sponsor is a one-line change for all 135 sites:

```ts
export type Sponsor = {
  name: string;
  url: string;
  tagline?: string;
  logo?: string; // path under /sponsors/, with known width and height
};

export const SPONSORS: Sponsor[] = [
  { name: "Tool Enhancer", url: "https://toolenhancer.com/", tagline: "Enhance your everyday tools" },
];

export const SPONSOR_SLOTS = 5;
```

Use the `https://` address. `http://toolenhancer.com/` redirects there.

**Component.** Build `<SponsorList />` in `packages/ui`:

- Always render exactly `SPONSOR_SLOTS` (5) items. Real sponsors come first. Fill the remaining slots with "Your brand here" placeholders that link to `/sponsors/`.
- Use semantic markup: `<aside aria-labelledby>` with a heading "Sponsors" and a `<ul>` of `<li>` items.
- Outbound sponsor links use `rel="sponsored noopener"` and `target="_blank"`. Placeholders are normal internal links.
- Logos are lazy-loaded with fixed width and height. Reserve the list's height so it causes no layout shift (CLS 0).
- No tracking pixels, no ad network and no third-party scripts inside the list. It is plain HTML rendered at build time. Sponsor clicks may be counted as a Google Analytics event (`sponsor_click`, with the sponsor name) when the visitor has consented (see A10).

**Placement.** On desktop (1024 px and wider), put a sticky right sidebar beside the tool. On mobile, put the list directly below the tool and above the "How to use" steps. It must never sit inside the tool's working area or push the drop zone below the fold.

Show the same list on the home page under the main tool, and a full version on `/sponsors/`.

## A5. Blog: at least 2 posts per project

Posts live in `apps/<project>/content/blog/<slug>.mdx`, or as `.ts` data files if MDX is not set up yet. They are rendered to HTML at build time. Each post needs this front matter: `title`, `description`, `slug`, `datePublished`, `dateModified`, `keywords`, `relatedTools`, and `ogImage`.

**Writing rules (non-negotiable):**

1. **Write like a person who has done the task.** Use concrete situations, real numbers and real file sizes, and describe what went wrong and how it was fixed. For example: "My scanned CNIC was 3.4 MB and the portal limit was 300 KB."
2. **Never use em dashes (U+2014) or en dashes (U+2013).** Use a plain hyphen (-), a comma, or a new sentence.
3. **Banned phrases:** "delve", "in today's digital age", "in today's fast-paced world", "unlock", "unleash", "seamless", "game-changer", "elevate", "navigate the world of", "a testament to", "it's important to note", "in conclusion", "whether you're a ... or a ...", "look no further", "the ultimate guide", "embark".
4. **Vary sentence and paragraph length.** No paragraph should open with the same word as the one before it.
5. **Keep headings plain:** no emojis in headings, and no headings phrased as questions unless they answer a real search question.
6. **Never invent facts:** no made-up statistics, studies, quotes or testimonials. Link to the source for anything factual, such as a government photo specification.
7. **Length and shape:** 900 to 1,600 words, with a short intro that gets to the point in the first two sentences. Use H2 and H3 sections, a numbered walk-through that uses this project's tool (with a link to it), a "common mistakes" section and a short FAQ.
8. **Internal links:** link to at least 2 tools in this project, the other blog post, and one related sister site from the catalog.
9. **Images:** use original screenshots or diagrams with descriptive alt text, sized and lazy-loaded. No stock photos.
10. **Author box** at the end: Shoaib Arif, one line of bio, and the email and profile links from A3.
11. **Before publishing,** read the post aloud. If a sentence sounds like a brochure, rewrite it.

**SEO for posts:** add `BlogPosting` and `BreadcrumbList` JSON-LD, a canonical URL, an OG image, the published and modified dates shown on the page, and entries in the sitemap and RSS feed.

## A6. No AI dashes anywhere

Replace every em dash (U+2014) and en dash (U+2013) in user-visible text with a plain hyphen (-) or rewrite the sentence. This covers:

- page text, metadata, site config descriptions, FAQs, blog posts and alt text;
- OG image text and JSON-LD.

Number ranges become "80-85%". Add a check script (for example `scripts/check-dashes.mjs`) that fails the build if U+2014 or U+2013 appears in `apps/*/site.config.ts`, `apps/*/content/**` or `apps/*/app/**/page.tsx`.

## A7. On-page SEO standards

**Every indexable page:**

- A unique `<title>` of 60 characters or fewer, with the main keyword first and the brand last ("Resize Image to KB Online - Image Studio").
- A unique meta description of 140 to 160 characters that says what the page does and that it is free and private.
- Exactly one H1, then a logical H2 and H3 order with no skipped levels.
- A canonical URL with the trailing slash, which matches `trailingSlash: true`.
- Open Graph and Twitter card tags with a 1200x630 image.
- `lang="en"` on `<html>`, semantic landmarks (`header`, `nav`, `main`, `aside`, `footer`) and a skip link.
- Descriptive link text. Never "click here".

**Structured data (JSON-LD) by page type:**

| Page | Types |
|---|---|
| Home | `WebSite`, `Organization` (with `founder` = Person), `ItemList` of tools |
| Tool | `WebApplication` (`applicationCategory`, `operatingSystem: "Any"`, `offers` price 0), `BreadcrumbList`, `FAQPage` when the page has FAQs |
| Blog post | `BlogPosting` (author Person, dates, image), `BreadcrumbList` |
| About and Contact | `AboutPage` or `ContactPage`, `Person` |

**Content depth.** A tool page needs at least about 600 words of real, helpful text around the tool:

- what it does and when to use it;
- 3 to 5 numbered steps;
- tips and limits, such as maximum file size and browser support;
- 4 to 6 FAQs;
- related tools.

Thin pages hurt the whole domain.

**Internal linking:**

- Each tool links to 3 to 6 related tools.
- Each tool links to the blog post that covers it.
- The footer links to sister sites in the same category, using `relatedProjects`.

**Sitemap and indexing:**

- Only `ready: true` tools are indexed.
- Placeholder ("Coming soon") pages get `robots: { index: false }` and stay out of the sitemap.
- Never ship an indexable empty page.

**Performance (Core Web Vitals):**

- Targets: LCP under 2.5 s, CLS under 0.1, INP under 200 ms on a mid-range phone.
- JavaScript budget: 150 KB gzip per route. Check it with `scripts/check-bundle.mjs`.
- Load heavy libraries and workers only when the user acts.
- CSS for one tool must not be imported globally in `layout.tsx`. Import it in that tool's component.
- Fonts are self-hosted through `next/font` with `display: swap`. Do not preload more than the two families.

## A8. UI and UX rules for tools

These apply to every tool. If a tool breaks one, fix it as part of the work.

1. **Input.** Accept files by drag and drop, click to choose, and paste (Ctrl+V). Show the accepted formats and the size limit in the drop zone. Handle many files when the tool can.
2. **Feedback.** Show progress per file. Long jobs get a Cancel button. The UI never freezes, because heavy work runs in a Web Worker.
3. **Errors.** Write errors in plain words, with the fix: "This file is HEIC. Convert it to JPG first, or try HEIC to JPG." Never show a stack trace or "Error: undefined".
4. **Preview.** Show a before and after preview, with the file size before and after, wherever output is visual.
5. **Output.** Offer per-file download plus "Download all (ZIP)". Use sensible default file names (original name plus a suffix). The settings used are visible next to the result.
6. **Memory.** Remember the last settings with `safeStorage`, and offer a "Reset to defaults" button.
7. **Defaults.** A first-time visitor should get a good result by pressing one button without touching any setting.
8. **Mobile first.** Tap targets are at least 44 px. Nothing scrolls sideways at 360 px wide. The sponsor list never covers the tool.
9. **Accessibility (WCAG 2.2 AA):**
   - full keyboard use with visible focus;
   - labels on every control and `aria-live` status messages;
   - colour contrast of 4.5:1 or better, never colour alone to carry meaning;
   - `prefers-reduced-motion` respected.
10. **Dark mode.** Follow `prefers-color-scheme`, using the theme tokens from `packages/ui/styles.css`. Never hard-code colours.
11. **Empty and limit states.** Say what to do when there is no file yet. Warn before very large jobs that may be slow on a phone.
12. **Privacy cue.** A short, visible line near the drop zone: "Your files stay on this device."

## A9. Code rules and Definition of Done

- Logic lives in `lib/` as pure functions with unit tests (`*.test.ts`, run by `npm test`). Pages stay thin; tool UI lives in `Tool.tsx` or a named component.
- No new npm dependencies without the owner's approval. Prefer browser APIs (Canvas, OffscreenCanvas, Web Workers, WebCrypto, CompressionStream).
- No hard-coded colours, no inline secrets, no `any` unless justified in a comment.
- Agents only edit `apps/<this-project>/**`. Shared changes go through `docs/shared-requests.md` unless the task says otherwise.

A tool is done when all of these are true:

1. It works in current Chrome, Edge, Firefox and Safari, on desktop and on a phone.
2. `npm test`, `npm run typecheck -w @apps/<project>` and `npm run build -w @apps/<project>` all pass.
3. The route is within the 150 KB gzip budget, or the excess is written down with the reason.
4. The page meets A7: title, description, H1, about 600 words, FAQ, JSON-LD and related links.
5. It meets the A8 UI rules, and there are no dashes from A6.
6. `ready: true` is set in `site.config.ts`, with `h1`, `intro`, `keywords`, `related` and `lastModified` filled in.
7. It was checked by hand in a browser at least once.
8. Its GA4 events (A10) fire after consent and never before.

## A10. Analytics, cookies and localStorage

The sites use **Google Analytics 4**, **cookies** and **localStorage**. Visitors come from many countries, including the EU and UK, so analytics must wait for consent.

**Shared setup (build once in the packages):**

- **One GA4 data stream per site** (owner decision). Each site has its own measurement ID in `site.config.ts` as `analytics: { gaId: "G-XXXXXXX" }`. The shared loader in `packages/core/src/analytics.ts` reads it. When `gaId` is missing or still a placeholder, no analytics code loads at all. The owner will supply the IDs later.
- `<ConsentBanner />` in `packages/ui` is a small client component shown on the first visit. It has "Accept analytics", "Decline" and a "Cookie policy" link. Both buttons have equal weight: no pre-ticked boxes and no dark patterns. The choice is saved in a first-party cookie, `tk_consent`, for 12 months. The footer's "Cookie settings" link reopens it.
- Use **Google Consent Mode v2**. Load `gtag.js` with `next/script` and `strategy="afterInteractive"`. Set the defaults to `analytics_storage: "denied"`, `ad_storage: "denied"`, `ad_user_data: "denied"` and `ad_personalization: "denied"`. Switch only `analytics_storage` to `"granted"` when the visitor accepts. Advertising signals stay off.
- Turn off Google Signals and ad personalisation in the GA4 property, and set data retention to 14 months.
- The banner must not cause layout shift. Render it fixed at the bottom of the screen, outside the page flow, and never over the tool's download button on mobile.

**Events to send (only after consent):**

| Event | When | Parameters |
|---|---|---|
| `tool_start` | The user adds the first file or presses the main action | `tool` (slug) |
| `tool_complete` | A result is produced | `tool`, `file_count`, `duration_ms` |
| `tool_download` | A result is downloaded | `tool`, `type` (`single` or `zip`) |
| `tool_error` | A user-facing error is shown | `tool`, `error_code` (a short code, never the message text or file name) |
| `sponsor_click` | A sponsor link is clicked | `sponsor` |
| `blog_read` | 75% of a post is scrolled | `post` (slug) |

Never send file names, file contents, typed text, email addresses or anything a visitor enters into a tool.

**localStorage rules:**

- Always go through the shared `safeStorage` helper, which fails quietly in private mode or when storage is full.
- Prefix every key with the project slug (for example `imgshrink:converter:settings`), so the 135 sites on different domains never clash and the cookie policy can list them.
- Store only settings and the user's own work, never anything sent to a server.
- List every key in `/cookie-policy/`, with its purpose and how to clear it. Each tool with saved data gets a visible "Clear saved data" control.

**Cookie policy page (`/cookie-policy/`).** Use a table with these columns: name, provider (first party or Google), purpose, and duration. It covers `tk_consent`, the GA4 cookies (`_ga` and `_ga_<ID>`, up to 2 years), and the localStorage keys. Give the date it was last updated.

**Performance.** The banner and `gtag.js` together must stay out of the critical path: no render-blocking script, and load them only after the page is interactive. Count them in the 150 KB budget check.

## A11. Every project looks different

The 135 sites share code, but no two should look like the same template with a different colour. Each project defines its own visual identity in Part B (section B11) and records it in `docs/BRAND_REGISTRY.md`, so nothing is reused by accident.

**Fonts:**

- **At most 2 font families per project:** one for headings and one for body text. A single family for both is fine. Never add a third, including for code or numbers. If a project needs monospace digits, use `font-variant-numeric: tabular-nums` on the body font, or make the second family a monospace one.
- The **heading font must be unique** across all projects. A body font may be reused by up to 3 projects, and only when paired with a different heading font. Check `docs/BRAND_REGISTRY.md` before choosing.
- Load fonts only from Google Fonts through `next/font/google`. They are self-hosted at build time, so there is no runtime request to Google. Use `display: "swap"`, the `latin` subset, and no more than 2 weights per family (for example 400 and 600 for body text, and one or two for headings).
- The body font must cover Latin Extended and Cyrillic, so the Latin-script and Russian translations (A12) render without a third font. If the heading font lacks a script, headings in that language use the body font. For Arabic, Urdu, Hindi and Chinese, follow the per-script font rule in A12. Each page still loads no more than 2 families.
- Both fonts must be readable at 16 px body size on a phone. Display fonts are for headings only, never for paragraphs or form labels.

**Colour tone:**

- Each project has its own palette, defined as tokens in `apps/<project>/app/theme.css` and loaded after `@tools/ui/styles.css`:
  - `--tk-brand`, `--tk-brand-ink` (text on the brand colour), `--tk-accent-2`, `--tk-bg`, `--tk-surface`, `--tk-ink`, `--tk-muted` and `--tk-border`;
  - plus a dark-mode set under `@media (prefers-color-scheme: dark)`.
- The palette sets the mood of the site, not just one button colour: the background tint, surface colour, borders and illustrations all follow it. Projects in the same category must still be clearly different from each other.
- Every text and background pair passes WCAG AA contrast (4.5:1 for body text, 3:1 for large text and UI parts), in both light and dark mode.
- `site.theme.accent` in `site.config.ts` stays equal to `--tk-brand`, because OG images and the manifest read it.

**Structure:**

- The shared `SiteLayout` and `ToolPage` take a `layout` setting, so the same components can produce clearly different page structures. Each project picks one archetype from the list below and records it in `docs/BRAND_REGISTRY.md`. Inside a category, spread the archetypes evenly: in a category of up to 10 projects no archetype repeats, and in a larger category no archetype is used more than once per 10 projects (for example at most 3 times in a category of 30). Across all projects no archetype is used more than 15 times. `scripts/check-brand-registry.mjs` checks this.
- Projects may also vary these: the header style (top bar, centred logo, slim left rail), how tools are grouped in the menu, the style of the home page hero, card shape (radius and border or shadow), and the illustration or icon style.

| Archetype | Page structure | Suits |
|---|---|---|
| `studio` | Full-width drop zone, then a workspace: settings on the left, large preview on the right, sponsors in a right rail | Image, video and design editors |
| `split` | Input on the left and live output on the right, side by side, the same height | Converters, formatters, text and code tools |
| `stacked` | Single centred column: input, then options, then result cards | Simple calculators and generators |
| `dashboard` | Summary tiles at the top, a chart, then a detailed table | Money, health and statistics tools |
| `wizard` | Numbered steps across the top, one step per screen, with a summary at the end | Forms, documents, resumes and planners |
| `canvas` | An edge-to-edge drawing or board area with floating toolbars | Drawing, diagrams, whiteboards and games |
| `reference` | A searchable list or table with filter chips and a detail panel | Cheat sheets, lookups and libraries |
| `sidebar` | A slim left rail of tool icons, with the tool filling the rest of the screen | Sites with many small developer tools |
| `magazine` | A content-led home page (featured guide plus tool cards), with tool pages in the `stacked` style | Learning, faith and lifestyle sites |
| `console` | Dark-first, monospace-led and compact, with keyboard shortcuts shown | DevOps, shell, network and security tools |

All archetypes still follow A7 (one H1 and content outside the tool) and A8 (mobile first, the sponsor list never covering the tool).

**Logo:**

- Each project has its own logo made from the prompt in B11. Logos are never shared or recoloured between projects.
- Deliver an SVG mark (icon only), an SVG horizontal lockup (mark plus the site name set in the project's heading font), `icon.png` at 512 px, `apple-icon.png` at 180 px, and a favicon that stays readable at 16 px.
- Files live in `apps/<project>/public/brand/`, and the icons sit in `app/` where Next.js picks them up automatically.

## A12. Multilingual: English plus 10 languages

Every project ships in **11 languages**. English is the default, and these 10 are added:

| Code | Language | Script and direction | Why |
|---|---|---|---|
| `es` | Spanish | Latin, left to right | The second-largest group of web users who search in their own language |
| `pt` | Portuguese (Brazil first) | Latin, left to right | Brazil is a very large audience for free tools |
| `fr` | French | Latin, left to right | France, Canada and West Africa |
| `de` | German | Latin, left to right | High-value traffic, with strong demand for privacy-first tools |
| `ru` | Russian | Cyrillic, left to right | Large web audience across many countries |
| `ar` | Arabic | Arabic, **right to left** | Middle East and North Africa |
| `ur` | Urdu | Arabic (Nastaliq), **right to left** | The home market (Pakistan) |
| `hi` | Hindi | Devanagari, left to right | India, the largest audience for form and photo tools |
| `id` | Indonesian | Latin, left to right | A fast-growing mobile audience |
| `zh` | Chinese (Simplified) | Han, left to right | The largest group of speakers |

The next candidates, if a project's audience calls for them, are Turkish, Japanese and Bengali.

**URLs and routing (static export, no server):**

- English stays at the root (`/`, `/image-resizer/`), so existing URLs and rankings do not change. Other languages get a path prefix: `/es/`, `/es/image-resizer/`, `/ur/blog/<slug>/`.
- Keep slugs in English for every language. That is simpler, and links stay stable.
- Build it with an App Router segment, `app/[locale]/...`, using `generateStaticParams` for the 10 locales. Share the page components between the root and `[locale]`, so a page is written once.
- **Never redirect by IP address or browser language.** Search engines must reach every version. Instead, on a visitor's first visit, compare `navigator.language` with the page language and show a small, dismissible "View this page in Español?" bar. Remember the choice in localStorage (`<project>:locale`).
- The language switcher sits in the header and the footer. It lists each language in its own name (English, Español, Português, Français, Deutsch, Русский, العربية, اردو, हिन्दी, Bahasa Indonesia, 简体中文) and links to the same page in that language.

**Translations:**

- Shared UI strings (header, footer, sponsor list, consent banner, legal page frames) go in `packages/ui/messages/<locale>.json`. Project strings (tool labels, errors, steps, FAQs, page text) go in `apps/<project>/messages/<locale>.json`.
- Use a small typed helper in `packages/core`, written in-house, to look strings up with `{placeholders}` and plural rules (`Intl.PluralRules`). Do not add an i18n library without the owner's approval.
- Missing keys fall back to English at build time, and a check script lists the missing keys. **A language is only published (indexed, in the sitemap and in the switcher) once all of that page's text is translated.** Half-English pages under `/es/` count as duplicate content.
- Translations must read as if a native speaker wrote them, not as word-for-word machine output:
  - use the local terms people search for, such as "comprimir imagen" or "photo ka size kam karein";
  - adapt the examples, for instance using local ID cards, local exam portals and local paper sizes (A4 or Letter);
  - review machine drafts before publishing.
- The no-dash rule (A6) and the banned-phrase list (A5) apply in every language.
- Numbers, dates, file sizes and currencies always go through `Intl.NumberFormat` and `Intl.DateTimeFormat` with the page locale. Never format them by hand.

**What gets translated:**

- **Translated:** all tool UI and error messages, tool page content (H1, intro, steps, FAQs, related text), the home page, about, contact, sponsors, the consent banner, the cookie policy and the privacy policy.
- **Terms and disclaimer:** translated, with a line saying the English version prevails if the two differ.
- **Blog:** the 2 English posts come first. Translate a post only when it can be properly adapted, starting with the languages that fit the topic (for example Urdu and Hindi for a post about exam-form photos). Every translated post is a full, reviewed article, not a partial one.

**SEO for languages:**

- Each language version has its own `<title>`, meta description and OG text, written for that language's searches, not just translated word for word.
- Set `<html lang>` to the page locale, and `dir="rtl"` for `ar` and `ur`.
- Add `hreflang` alternates on every page for all published languages, plus `x-default` pointing to English. Use `metadata.alternates.languages` in `pageMetadata`.
- The sitemap lists every language URL with its `xhtml:link` alternates.
- JSON-LD uses `inLanguage` with the page locale.
- OG images are generated per language for the home page and tool pages. A tool page may reuse the English image if it has no text.

**Right-to-left (Arabic and Urdu):**

- Use logical CSS properties everywhere (`margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `text-align: start`), so the layout mirrors on its own. Never use `left` or `right` in component CSS.
- Mirror the direction-dependent icons (back and next arrows, chevrons). Leave logos, media controls and image previews unmirrored.
- Numbers and file names inside RTL text get `<bdi>` or `unicode-bidi: isolate`.

**Fonts per script (keeping the 2-family limit from A11):**

- **Latin-script languages and Russian:** the project's own heading and body fonts. The body font must cover Latin Extended and Cyrillic.
- **Arabic:** replace both fonts with one Arabic family, for example Noto Naskh Arabic or IBM Plex Sans Arabic. Headings may keep the Latin heading font for the brand name only.
- **Urdu:** Noto Nastaliq Urdu for headings and short UI text, and Noto Naskh Arabic for long text and form labels if Nastaliq line height breaks the layout. Those are the 2 families on Urdu pages.
- **Hindi:** one Devanagari family (for example Noto Sans Devanagari, Hind or Mukta) for body text, plus the Latin heading font.
- **Chinese:** use the system font stack (`"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`) and download no web font. Chinese fonts are several megabytes.
- Load script fonts only in that locale's layout (`app/[locale]/layout.tsx` picks them), never on English pages.

**Done means, for each language:** all strings are translated, a native-quality review is done, the page passes the RTL check (for `ar` and `ur`), hreflang and the sitemap are correct, and the build passes with the missing-key check at 0.
