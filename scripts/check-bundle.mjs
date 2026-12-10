// Usage: node scripts/check-bundle.mjs
// Checks every rendered route HTML in out/ and fails if first-load JS
// (modern <script> tags, excluding noModule legacy polyfills) exceeds 150 KB gzip.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET_BYTES = 150 * 1024;
const apps = ["jsonstudio"];

function htmlFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === "_next" || entry === "og") continue;
      results.push(...htmlFiles(full));
    } else if (entry.endsWith(".html")) {
      results.push(full);
    }
  }
  return results;
}

let failed = false;
const gzCache = new Map();

for (const app of apps) {
  const outDir = join(process.cwd(), "out");
  if (!existsSync(outDir)) {
    console.error(`✗ ${app}: missing out/ directory (run build first)`);
    failed = true;
    continue;
  }

  let worstRoute = "";
  let worstBytes = 0;

  for (const file of htmlFiles(outDir)) {
    const html = readFileSync(file, "utf8");
    const scriptTags = html.match(/<script\b[^>]*>/gi) ?? [];
    const chunks = new Set();
    for (const tag of scriptTags) {
      if (/\bnomodule\b/i.test(tag)) continue;
      const src = tag.match(/\bsrc="([^"]*\/_next\/static\/chunks\/[^"]+\.js)"/i);
      if (src) chunks.add(src[1]);
    }

    let totalGz = 0;
    for (const chunkPath of chunks) {
      const diskPath = join(outDir, chunkPath);
      if (!gzCache.has(diskPath)) {
        gzCache.set(diskPath, gzipSync(readFileSync(diskPath)).length);
      }
      totalGz += gzCache.get(diskPath);
    }

    const route = relative(outDir, file).replace(/\\/g, "/");
    if (totalGz > worstBytes) {
      worstBytes = totalGz;
      worstRoute = route;
    }
    if (totalGz > BUDGET_BYTES) {
      console.error(
        `✗ ${app} (${route}): ${(totalGz / 1024).toFixed(1)} KB gzip exceeds ${(BUDGET_BYTES / 1024).toFixed(0)} KB budget`,
      );
      failed = true;
    }
  }

  if (worstRoute) {
    const kb = (worstBytes / 1024).toFixed(1);
    const mark = worstBytes <= BUDGET_BYTES ? "✓" : "✗";
    console.log(`${mark} ${app}: max first-load JS ${kb} KB gzip (${worstRoute})`);
  }
}

if (failed) process.exit(1);

