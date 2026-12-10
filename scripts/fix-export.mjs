// Runs after `next build`: node scripts/fix-export.mjs
// 1. Copies Next 16 static-export prefetch files from nested folders to flat names
//    so Netlify doesn't 404 on client-side link transitions.
// 2. Generates 1200x630 OG PNG images in out/og/<slug|home>.png for every tool in site.config.ts.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og.js";
import ts from "typescript";

const cwd = process.cwd();
const out = join(cwd, "out");
if (!existsSync(out)) {
  console.error("fix-export: no out/ folder (run next build first)");
  process.exit(1);
}

let copied = 0;
const filesIn = (dir, prefix = []) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path, [...prefix, name]) : [{ path, parts: [...prefix, name] }];
  });

const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!statSync(path).isDirectory()) continue;
    if (name.startsWith("__next.")) {
      for (const file of filesIn(path)) {
        const flat = join(dir, [name, ...file.parts].join("."));
        if (!existsSync(flat)) {
          copyFileSync(file.path, flat);
          copied++;
        }
      }
    } else {
      walk(path);
    }
  }
};
walk(out);

// Generate OG PNG images for each tool defined in site.config.ts
let ogCount = 0;
const configPath = join(cwd, "site.config.ts");
if (existsSync(configPath)) {
  const source = readFileSync(configPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const mod = await import(`data:text/javascript;base64,${Buffer.from(outputText, "utf8").toString("base64")}`);
  const site = mod.site;
  if (site && Array.isArray(site.tools)) {
    const accent = site.theme?.accent ?? "#ffc727";
    const ogDir = join(out, "og");
    mkdirSync(ogDir, { recursive: true });
    for (const tool of site.tools) {
      const fileName = `${tool.slug ? tool.slug.replace(/[^a-z0-9_-]/gi, "-") : "home"}.png`;
      const title = tool.slug ? tool.name : site.name;
      const subtitle = tool.slug ? tool.description : site.tagline;
      await renderOgImage(ogDir, fileName, site, accent, title, subtitle);
    }

    // Generate OG images for blog posts if content/blog-meta.json or content/blog.ts exports BLOG_POSTS
    const blogPath = join(cwd, "content", "blog-meta.ts");
    if (existsSync(blogPath)) {
      const bSrc = readFileSync(blogPath, "utf8");
      const { outputText: bJs } = ts.transpileModule(bSrc, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      const bMod = await import(`data:text/javascript;base64,${Buffer.from(bJs, "utf8").toString("base64")}`);
      if (Array.isArray(bMod.BLOG_POSTS)) {
        for (const post of bMod.BLOG_POSTS) {
          const fileName = `blog-${post.slug.replace(/[^a-z0-9_-]/gi, "-")}.png`;
          await renderOgImage(ogDir, fileName, site, accent, post.title, post.description);
        }
      }
    }
  }
}

async function renderOgImage(ogDir, fileName, site, accent, title, subtitle) {
  const el = {
    type: "div",
    props: {
      style: {
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "1200px",
        height: "630px",
        padding: "64px 72px",
        background: "#121212",
        color: "#f5f5f2",
        borderTop: `14px solid ${accent}`,
      },
      children: [
        {
          type: "div",
          props: {
            style: { display: "flex", alignItems: "center", justifyContent: "space-between" },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    alignItems: "center",
                    gap: "16px",
                    fontSize: 30,
                    fontWeight: 700,
                    color: accent,
                  },
                  children: site.name,
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    padding: "10px 22px",
                    borderRadius: "999px",
                    border: "2px solid #3a3a3a",
                    fontSize: 22,
                    color: "#f5f5f2",
                  },
                  children: "100% Free - Runs in Browser",
                },
              },
            ],
          },
        },
        {
          type: "div",
          props: {
            style: { display: "flex", flexDirection: "column", gap: "20px" },
            children: [
              {
                type: "div",
                props: {
                  style: { fontSize: 68, fontWeight: 800, lineHeight: 1.1, color: "#ffffff" },
                  children: title,
                },
              },
              {
                type: "div",
                props: {
                  style: { fontSize: 28, lineHeight: 1.4, color: "#a3a39c", maxWidth: "980px" },
                  children: subtitle.length > 140 ? `${subtitle.slice(0, 137)}...` : subtitle,
                },
              },
            ],
          },
        },
        {
          type: "div",
          props: {
            style: { display: "flex", fontSize: 22, color: accent, fontWeight: 600 },
            children: site.url.replace(/^https?:\/\//, ""),
          },
        },
      ],
    },
  };
  const img = new ImageResponse(el, { width: 1200, height: 630 });
  writeFileSync(join(ogDir, fileName), Buffer.from(await img.arrayBuffer()));
  ogCount++;
}

console.log(`fix-export: ${copied} prefetch file(s) copied to flat names, ${ogCount} OG image(s) generated`);
