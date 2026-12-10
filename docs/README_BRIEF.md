# Brief: write the README for one project

Every project in `apps/<slug>/` gets a `README.md` that works as a **build prompt for an AI agent**. An agent handed only that README must be able to finish the project to a high standard.

The README must make five things non-negotiable:

1. **Feature-rich tools** with the best UI and UX in their niche.
2. **English plus the top 10 languages.**
3. **Strong technical SEO and on-page SEO.**
4. **Hand-made content**: nothing that reads or looks vibe coded.
5. **A visual identity** (theme, layout, colour tone, fonts, logo) that no other project shares.

There are 25 projects. Their identities are fixed in `docs/BRAND_REGISTRY.md`, so every project looks different. Use your project's row exactly and do not change the registry.

## Inputs to read for each project

| Input | What it gives you |
|---|---|
| `apps/<slug>/README.md` (current) | Facts about finished tools: their real features. **Carry every finished-tool feature over accurately.** This file is replaced by your new README. |
| `apps/<slug>/site.config.ts` | The tool list: slugs, names, descriptions, `ready` flags. This is the source of truth for routes and status. |
| `apps/<slug>/app/` and `lib/` | What is really built. Skim the components to confirm features and spot gaps. |
| `catalog/projects.json` | Project name, live domain and category. The domain may differ from the folder: csvtoolkit is csvbench, jsonstudio is jsonbench, fileconvertly is fileconvertlab. |
| `docs/BRAND_REGISTRY.md` | Your project's identity: heading font, body font, brand colour, tone, layout archetype and logo motif. |
| `docs/PROJECT_RULES.md` | Shared site rules: owner contact, sponsor list, analytics and consent, legal pages, blog rules, banned phrases. Reference them; do not copy them in full. |
| `node_modules/next/dist/compiled/@next/font/dist/google/font-data.json` | Font subsets, for example whether a font has Cyrillic. |
| `apps/<sister>/README.md` for the other projects in your category | Read whichever are already written, so yours clearly differs. |

`apps/imgshrink` (Image Studio) is the most complete existing project and is good to study for quality.

## Exact structure (headings must match: the checker looks for them)

```
# <Project name> (<live domain>)

<2 to 3 sentences: what the site is, who it is for, and that this README is the build prompt.>

## 1. Project at a glance
## 2. Prompt for the AI agent
## 3. Tools and features
## 4. UI and UX
## 5. Visual identity
## 6. Languages
## 7. Technical SEO
## 8. On-page SEO
## 9. Quality bar: not vibe coded
## 10. Definition of done
```

### 1. Project at a glance

A table with the following rows:

- folder, live URL, category and sister projects;
- local dev port (from `package.json` or the current README);
- tools ready out of total;
- main audiences, with a concrete description of each;
- the one-line promise.

### 2. Prompt for the AI agent

One direct prompt of about 250 to 400 words addressed to the agent ("You are building..."). It covers:

- the product goal;
- who the users are and what they are trying to get done;
- the standard to beat: name the kind of competitor, not brands you cannot verify;
- the hard constraints:
  - browser only: no server, uploads, database or paid API;
  - Next.js static export;
  - English plus 10 languages;
  - the identity from section 5;
  - SEO from sections 7 and 8;
  - quality from section 9;
- the order of work.

Write it so it can be pasted on its own into an agent.

### 3. Tools and features

A summary table of every tool in `site.config.ts`: name, route, status (Finished or Coming soon) and priority. Then a subsection for **every** tool.

For **finished tools**:

- list the existing features in short bullets, accurate to the code and current README;
- add **"Upgrades"**: 3 to 8 concrete improvements that make it best in class.

For **coming-soon tools**, write a full spec:

- **Default flow**: the one-click result with sensible defaults.
- **Inputs and controls**: every field, with units, ranges and defaults.
- **Outputs**: results, charts, breakdowns, export (copy, CSV, PDF, PNG, print, share link).
- **Advanced options.**
- **Validation and edge cases**: real ones for this domain, such as zero, negative, very large, missing, wrong file or locale number formats.
- **Presets and examples**: real-world examples relevant to the audience, including Pakistan where relevant.
- **Formula or method**: what the calculation is, with a source type ("as published by the State Bank of Pakistan"). Never invent numbers or rates, and say they must be verified before launch.
- **Privacy note**: what stays in the browser and what is saved in `localStorage`.

Be specific: name fields, units and behaviours. No filler bullets like "user-friendly interface".

Finish the section with build order, from highest search demand and lowest effort first.

### 4. UI and UX

Project-specific, not generic:

- the home page layout and how tools are grouped (named groups when there are more than 8 tools);
- the tool page anatomy (where input, result, explainer, FAQ, related tools and sponsor list sit);
- the states:
  - empty state with an example loaded;
  - loading or progress for heavy work in a Web Worker;
  - errors written for humans;
  - success, with the next action;
- mobile behaviour at 360 px;
- keyboard and screen reader support (WCAG 2.2 AA);
- autosave in `localStorage` with a clear reset;
- undo where it fits;
- sharable URLs for calculator state where useful;
- print styles where useful;
- performance budget: under 150 KB gzip JS per tool route, LCP under 2.5 s on 4G, CLS under 0.1, INP under 200 ms.

### 5. Visual identity

Use your registry row. It must include all of the following.

**Theme name and mood**, built from the registry tone.

**Fonts**: the registry heading and body fonts (exactly 2 families):

- their roles and weights (2 at most each);
- a `next/font/google` snippet with the correct import names (spaces become underscores) and the subsets they actually have, checked in font-data.json.

**Colour tokens** in a table with light and dark values:

- `--tk-brand` (must equal the registry brand colour);
- `--tk-brand-ink` (text on brand), `--tk-accent-2`, `--tk-bg`, `--tk-surface`, `--tk-ink`, `--tk-muted`, `--tk-border`;
- semantic `--tk-success`, `--tk-warning` and `--tk-danger`.

Measure contrast with `node scripts/contrast.mjs "#fg" "#bg" ...` and write the measured ratios in the README for at least:

- ink on bg, and muted on bg;
- accent-2 on bg and on surface;
- brand-ink on brand;
- the same pairs in dark mode.

Body text pairs must be 4.5:1 or better: adjust colours until they pass. A bright brand colour (such as yellow) is used for fills with dark ink on top, never as text colour on white.

**Layout**: the registry archetype, described concretely:

- the header (logo placement, menu style, language switcher);
- the home page structure and the tool page grid;
- card or panel style, corner radius, borders and shadows, and the icon style;
- **one signature detail** unique to this project, for example a ruler edge on buildcalc or a receipt tear on shopcalc;
- motion: what animates, with duration and `prefers-reduced-motion` respected.

Add a short "How this differs from its sisters" paragraph that names the other projects in the category.

**Logo prompt**: a full image-model prompt from the registry logo motif, covering:

- the concept, with the colours as hex;
- the style (flat vector, geometric, with the stroke weight);
- "no text";
- readable at 16 px.

Then add a negative prompt, and variants: favicon, a horizontal lockup with the name in the heading font, and a dark-mode version. Deliverables go in `public/brand/` (svg, favicon.ico, apple-touch-icon 180, og 1200x630).

### 6. Languages

English at the root, and 10 more locales under prefixes: `es` Spanish, `pt` Portuguese, `fr` French, `de` German, `ru` Russian, `ar` Arabic, `ur` Urdu, `hi` Hindi, `id` Indonesian, `zh` Chinese (Simplified).

**Routing:**

- `app/[locale]/...` with `generateStaticParams`;
- English slugs kept in every locale;
- no automatic redirects by IP or browser language, but a dismissible suggestion banner instead.

**Messages:**

- typed JSON message files per locale;
- missing keys fall back to English and fail CI.

**Formatting:** `Intl.NumberFormat` and `Intl.DateTimeFormat` for numbers, currency and dates, plus locale-specific details:

- `ar` uses Arabic-Indic digits or Latin digits as a user setting;
- `ur` uses the lakh/crore grouping option for PKR where it applies;
- `hi` uses lakh grouping (`en-IN` style).

**RTL for `ar` and `ur`:**

- `dir="rtl"` and CSS logical properties;
- mirrored icons where direction matters;
- charts and number inputs kept LTR.

**Fonts per script.** The two-family limit applies per locale:

- Arabic: Noto Naskh Arabic;
- Urdu: Noto Nastaliq Urdu, with extra line height;
- Hindi: Noto Sans Devanagari;
- Chinese: system font stack (no web font);
- Russian headings fall back to the body font when the heading font lacks Cyrillic.

Add a table for this project:

- which tools need localised content beyond words, such as units, currencies, tax or legal differences and local examples;
- a rollout order of the 10 locales for this project's audience, with the reason.

**SEO per locale:**

- translated title, description, H1, intro and FAQ, written natively and not machine-literal;
- hreflang for all 11 plus `x-default`;
- a locale sitemap.

### 7. Technical SEO

Concrete for this project:

- **Rendering:** static export with content rendered at build time, and tool UI as client islands.
- **URLs:** trailing slashes, lowercase, one canonical per page.
- **Robots and sitemap:**
  - `robots.txt`;
  - `sitemap.xml` with hreflang alternates;
  - noindex and kept out of the sitemap: coming-soon tools.
- **Metadata:** Open Graph and Twitter cards with a generated OG image per tool.
- **JSON-LD:**
  - `WebSite` and `Organization` on home;
  - `WebApplication` (or `SoftwareApplication`) per tool;
  - `BreadcrumbList`;
  - `FAQPage` only where the FAQ is visible;
  - `HowTo` where steps are shown.
- **Error pages:** a custom 404 with tool search.
- **Performance:**
  - a font `display` strategy;
  - preloads limited to the heading font;
  - images in AVIF/WebP with width and height set;
  - workers and heavy libraries loaded on demand.
- **Headers:** cache headers in `netlify.toml`, and security headers (CSP suitable for a static site with GA4).
- **Internal links:** related tools, the category hub, and sister sites through the shared catalog.
- **Monitoring:** Search Console and Bing Webmaster verification files, Lighthouse CI thresholds (all 95+), and a link checker in CI.

### 8. On-page SEO

For each tool:

- target search intent and 3 to 6 keyword phrases, plausible and with no invented volumes;
- a title (60 characters or fewer) and a meta description (140 to 160 characters);
- the H1, and an intro of 2 to 3 sentences that states the result;
- "How to use" steps;
- 4 to 6 FAQ questions that real users ask;
- related tools.

Also give titles and descriptions for Home, About, Contact, Privacy, Cookies and Sponsors. Count lengths.

Finish with two blog post outlines for this audience, each with a slug, angle, sections, the tools it links to, and what must be measured or verified first.

### 9. Quality bar: not vibe coded

Project-specific rules that make the site feel hand-made.

**Writing:**

- no em dashes or en dashes;
- no stock phrases (see the banned list in `docs/PROJECT_RULES.md`): "unlock", "seamless", "elevate", "in today's fast-paced world", "delve", "robust" and similar;
- no fake testimonials, user counts or statistics;
- copy is written in a plain, specific voice with real examples, such as real Pakistani city names, units and situations where relevant.

**Design:**

- no generic gradient hero, no emoji icon soup, no lorem ipsum;
- no default component-library look;
- consistent 4 or 8 px spacing scale;
- real empty states.

**Code:**

- typed;
- pure calculation functions in `lib/` with unit tests that use real worked examples, including edge cases;
- no dead code or commented-out blocks;
- the bundle check passes.

**Accuracy:**

- each formula has a test, and the source is noted in code comments;
- rates and slabs that change, such as tax, tariffs, gold or Zakat nisab, live in one dated data file with a "last checked" date shown on the page.

### 10. Definition of done

A checklist with `- [ ]` boxes covering:

- every tool finished;
- the 11 locales;
- the SEO items;
- identity applied and logo files in place;
- accessibility checks;
- tests and the bundle check;
- Lighthouse;
- legal pages and the sponsor list;
- deployed to the live domain.

## Rules for writers

- **Accuracy:** be specific to this project and accurate about its real state. Read the files. Never invent existing features.
- **No em dashes (U+2014) or en dashes (U+2013)** anywhere in the file. Use "-", commas or new sentences.
- **Length:** the README is usually 4,000 to 8,000 words. Bigger tool lists can go longer, but stay specific rather than padded.
- **Scope:** edit only `apps/<slug>/README.md` for your assigned projects. No code changes, no git commands that change state, no npm install.
- **Check:** after each README, run `node scripts/check-readmes.mjs <slug>` from the repo root and fix every problem until it passes. Finish one project fully before starting the next.
- **Final reply:** one line per project (OK, or the problem).
