import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptMatches,
  formatBytes,
  formatNumber,
  loadOnce,
  replaceExtension,
  toCsv,
  uniqueNames,
  valid,
} from "./index.ts";

test("formatNumber, valid, toCsv", () => {
  assert.equal(formatNumber(1234567.891), "1,234,567.89");
  assert.equal(formatNumber(2.5, 0), "3");
  assert.equal(formatNumber(NaN), "—");
  assert.equal(valid(1, 0, -2), true);
  assert.equal(valid(1, NaN), false);
  assert.equal(
    toCsv([
      ["a", 'say "hi"'],
      [1, "x,y"],
    ]),
    'a,"say ""hi"""\r\n1,"x,y"',
  );
});
import { zipBlobs } from "./zip.ts";
import { unzipSync } from "fflate";

test("uniqueNames", () => {
  assert.deepEqual(uniqueNames(["a.jpg", "A.jpg", "a.jpg", "b"]), ["a.jpg", "A (2).jpg", "a (3).jpg", "b"]);
});

test("zipBlobs stores every file under a unique name", async () => {
  const zip = await zipBlobs([
    { name: "x.txt", blob: new Blob(["one"]) },
    { name: "x.txt", blob: new Blob(["two"]) },
  ]);
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.deepEqual(Object.keys(files), ["x.txt", "x (2).txt"]);
  assert.equal(new TextDecoder().decode(files["x (2).txt"]), "two");
});

test("formatBytes", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.50 KB");
  assert.equal(formatBytes(20 * 1024 * 1024), "20.0 MB");
  assert.equal(formatBytes(-1), "0 B");
});

test("replaceExtension", () => {
  assert.equal(replaceExtension("photo.heic", "jpg"), "photo.jpg");
  assert.equal(replaceExtension("my.photo.png", "webp"), "my.photo.webp");
  assert.equal(replaceExtension("noext", "png"), "noext.png");
  assert.equal(replaceExtension(".hidden", "png"), ".hidden.png");
});

test("loadOnce caches resolved promise and resets on rejection", async () => {
  let calls = 0;
  let shouldFail = true;
  const get = loadOnce(async () => {
    calls++;
    if (shouldFail) throw new Error("boom");
    return 42;
  });
  await assert.rejects(() => get(), /boom/);
  shouldFail = false;
  assert.equal(await get(), 42);
  assert.equal(await get(), 42);
  assert.equal(calls, 2);
});

test("acceptMatches filters by extension, wildcard MIME, and exact MIME", () => {
  assert.equal(acceptMatches({ name: "a.PNG", type: "image/png" }, "image/*"), true);
  assert.equal(acceptMatches({ name: "a.pdf", type: "application/pdf" }, "image/*,.pdf"), true);
  assert.equal(acceptMatches({ name: "a.txt", type: "text/plain" }, "image/*,.pdf"), false);
  assert.equal(acceptMatches({ name: "a.bin", type: "" }, undefined), true);
});

import { OWNER, SPONSORS, SPONSOR_SLOTS, createTranslator, formatLocaleBytes, isActiveGaId, isRtlLocale } from "./index.ts";

test("owner, sponsors, analytics, and i18n helpers", () => {
  assert.equal(OWNER.name, "Shoaib Arif");
  assert.equal(SPONSOR_SLOTS, 5);
  assert.equal(SPONSORS[0].url, "https://toolenhancer.com/");
  assert.equal(isActiveGaId(undefined), false);
  assert.equal(isActiveGaId("G-XXXXXXX"), false);
  assert.equal(isActiveGaId("G-12345ABCD"), true);
  assert.equal(isRtlLocale("ur"), true);
  assert.equal(isRtlLocale("ar"), true);
  assert.equal(isRtlLocale("hi"), false);

  const t = createTranslator({ files: { one: "{count} file", other: "{count} files" }, hello: "Hi {name}" }, undefined, "en");
  assert.equal(t("files", { count: 1 }), "1 file");
  assert.equal(t("files", { count: 4 }), "4 files");
  assert.equal(t("hello", { name: "Shoaib" }), "Hi Shoaib");
  assert.match(formatLocaleBytes(2048, "en"), /2\s*KB/);
});
