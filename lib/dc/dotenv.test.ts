import { test } from "node:test";
import assert from "node:assert/strict";
import { compareEnv, envToValue, exportEnv, expandEnv, flatEnvPairs, looksSecret, makeExample, maskValue, parseEnv, quoteEnvValue, utf8ToBase64, valueToEnv } from "./dotenv.ts";

function entries(text: string) {
  const r = parseEnv(text);
  assert.ok(r.ok, JSON.stringify(r));
  return r;
}
function map(text: string): Record<string, string> {
  return Object.fromEntries(entries(text).entries.map((e) => [e.key, e.value]));
}

test("dotenv fixtures: quotes, escapes, comments, export, blanks", () => {
  const text = [
    "# comment",
    "",
    "PLAIN=value",
    "export EXPORTED=yes",
    'DOUBLE="line1\\nline2 \\"q\\""',
    "SINGLE='literal \\n $HOME'",
    "SPACED = padded value  ",
    "INLINE=abc # trailing comment",
    "HASH=abc#notcomment",
    'QUOTED_HASH="a # b"',
    "EQ=a=b=c",
    "EMPTY=",
    "BACKTICK=`tick`",
  ].join("\n");
  assert.deepEqual(map(text), {
    PLAIN: "value",
    EXPORTED: "yes",
    DOUBLE: 'line1\nline2 "q"',
    SINGLE: "literal \\n $HOME",
    SPACED: "padded value",
    INLINE: "abc",
    HASH: "abc#notcomment",
    QUOTED_HASH: "a # b",
    EQ: "a=b=c",
    EMPTY: "",
    BACKTICK: "tick",
  });
  assert.equal(entries("export A=1").entries[0].hasExport, true);
});

test("multi-line quoted values and Windows line endings", () => {
  const r = entries('KEY="line one\r\nline two"\r\nNEXT=1\r\n');
  assert.deepEqual(Object.fromEntries(r.entries.map((e) => [e.key, e.value])), { KEY: "line one\nline two", NEXT: "1" });
  assert.equal(r.entries[0].line, 1);
  assert.equal(r.entries[0].endLine, 2);
  assert.equal(r.entries[1].line, 3);
});

test("errors: unterminated quote reports the line; not KEY=value reports the line", () => {
  const a = parseEnv('A=1\nB="never closed\nC=3');
  assert.ok(!a.ok);
  assert.equal(a.error.line, 2);
  assert.match(a.error.message, /Unterminated/);
  const b = parseEnv("A=1\njust words\n");
  assert.ok(!b.ok);
  assert.equal(b.error.line, 2);
});

test("warnings: duplicates (last wins) and invalid names", () => {
  const r = entries("A=1\nB=2\nA=3\n1BAD=x\nHAS SPACE=y\n");
  assert.equal(map("A=1\nA=3").A, "3");
  assert.ok(r.warnings.some((w) => w.includes('"A" was already defined on line 1')));
  assert.ok(r.warnings.some((w) => w.includes("1BAD")));
  assert.ok(r.warnings.some((w) => w.includes("HAS SPACE")));
});

test("variable expansion with defaults, quotes, undefined and cycles", () => {
  const r = entries("HOST=db\nURL=postgres://${HOST}:5432/$NAME\nLIT='${HOST}'\nDEF=${MISSING:-fallback}\nA=${B}\nB=${A}\nNAME=app\nNOPE=$GONE");
  const ex = expandEnv(r.entries);
  assert.equal(ex.values.URL, "postgres://db:5432/app");
  assert.equal(ex.values.LIT, "${HOST}");
  assert.equal(ex.values.DEF, "fallback");
  assert.ok(ex.unresolved.some((u) => u.reason === "circular"));
  assert.deepEqual(ex.unresolved.filter((u) => u.reason === "undefined").map((u) => u.ref), ["GONE"]);
  assert.equal(ex.values.NOPE, "$GONE");
});

test("nesting by separator and back; inference; key case; sort", () => {
  const r = envToValue("DB__HOST=h\nDB__PORT=5432\nDEBUG=true\nA_B_C=1", { nest: "__", infer: true });
  assert.ok(r.ok);
  assert.deepEqual(r.value, { DB: { HOST: "h", PORT: 5432 }, DEBUG: true, A_B_C: 1 });
  const single = envToValue("DB_HOST=h\nDB_PORT=1", { nest: "_" });
  assert.ok(single.ok);
  assert.deepEqual(single.value, { DB: { HOST: "h", PORT: "1" } });
  const back = valueToEnv({ DB: { HOST: "h", PORT: 5432 }, list: ["a", "b"] }, { sep: "__" });
  assert.equal(back.text, "DB__HOST=h\nDB__PORT=5432\nlist__0=a\nlist__1=b\n");
  const lower = envToValue("Z=1\nA=2", { keyCase: "lower", sort: true });
  assert.ok(lower.ok);
  assert.deepEqual(Object.keys(lower.value as object), ["a", "z"]);
  const conflict = envToValue("A=1\nA__B=2", { nest: "__" });
  assert.ok(conflict.ok);
  assert.ok(conflict.warnings.some((w) => w.includes("could not be nested")));
  const roundtrip = envToValue(valueToEnv({ A: { B: "x y", C: "1" } }).text, { nest: "__" });
  assert.ok(roundtrip.ok);
  assert.deepEqual(roundtrip.value, { A: { B: "x y", C: "1" } });
});

test("writer quoting rules", () => {
  assert.equal(quoteEnvValue("simple"), "simple");
  assert.equal(quoteEnvValue(""), "");
  assert.equal(quoteEnvValue("has space"), '"has space"');
  assert.equal(quoteEnvValue("a#b"), '"a#b"');
  assert.equal(quoteEnvValue("cost $5"), "'cost $5'");
  assert.equal(quoteEnvValue("it's here"), '"it\'s here"');
  assert.equal(quoteEnvValue("line1\nline2"), '"line1\\nline2"');
  assert.equal(quoteEnvValue('say "hi"'), '"say \\"hi\\""');
  for (const v of ["has space", "a#b", "cost $5", "it's", "l1\nl2", 'q"q', " lead", "back\\slash", "a=b"]) {
    assert.equal(map("K=" + quoteEnvValue(v)).K, v, v);
  }
  assert.ok(flatEnvPairs({ a: null }).warnings.some((w) => w.includes("null")));
  assert.ok(valueToEnv({ a: 1 }, { exportPrefix: true }).text.startsWith("export a=1"));
});

test("export formats: docker, compose, ConfigMap, Secret (base64), GitHub, shell", () => {
  const pairs: [string, string][] = [
    ["A", "1"],
    ["B", "it's ok"],
    ["C", "café"],
  ];
  assert.equal(exportEnv(pairs, "docker").text, "A=1\nB=it's ok\nC=café\n");
  assert.ok(exportEnv(pairs, "compose").text.startsWith("environment:\n  A: \"1\"\n  B: \"it's ok\""));
  const secret = exportEnv(pairs, "secret");
  assert.ok(secret.text.includes("kind: Secret"));
  assert.ok(secret.text.includes("  A: MQ=="));
  assert.ok(secret.warnings.some((w) => w.includes("not encryption")));
  assert.equal(utf8ToBase64("café"), "Y2Fm w6k=".replace(" ", ""));
  assert.ok(exportEnv(pairs, "configmap").text.includes("kind: ConfigMap"));
  assert.ok(exportEnv(pairs, "github").text.startsWith("env:"));
  assert.equal(exportEnv(pairs, "shell").text, "export A='1'\nexport B='it'\\''s ok'\nexport C='café'\n");
  assert.ok(exportEnv([["M", "a\nb"]], "docker").warnings.some((w) => w.includes("line break")));
});

test("compare two env files and generate .env.example", () => {
  const c = compareEnv("A=1\nB=2\nC=3", "B=2\nC=changed\nD=4");
  assert.ok(c.ok);
  assert.deepEqual(c.diff, { onlyA: ["A"], onlyB: ["D"], different: ["C"], same: ["B"] });
  const bad = compareEnv("A=1", 'B="x');
  assert.ok(!bad.ok && bad.which === "B");
  const ex = makeExample('# db\nexport HOST=localhost\nPASS="multi\nline"\n\nTOKEN=abc # secret\n');
  assert.ok(ex.ok);
  assert.equal(ex.text, "# db\nexport HOST=\nPASS=\n\nTOKEN=\n");
});

test("secret detection and masking", () => {
  for (const k of ["API_KEY", "DB_PASSWORD", "GITHUB_TOKEN", "SECRET", "AWS_SECRET_ACCESS_KEY", "PRIVATE_KEY", "KEY"]) assert.ok(looksSecret(k), k);
  for (const k of ["HOST", "PORT", "NODE_ENV", "MONKEY_COUNT"]) assert.ok(!looksSecret(k), k);
  assert.equal(maskValue(""), "");
  assert.equal(maskValue("abc").length, 4);
});
