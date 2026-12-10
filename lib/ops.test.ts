import assert from "node:assert/strict";
import { test } from "node:test";
import { runFormat } from "./ops-format.ts";
import { runDiff } from "./ops-diff.ts";
import { runSchema } from "./ops-schema.ts";
import { runQuery } from "./ops-query.ts";
import { runTypes } from "./ops-types.ts";
import { pathForms } from "./paths.ts";

test("format ops: analyze, repair offer, ndjson, unescape", () => {
  const ok = runFormat({ op: "analyze", text: '{"a":[1,2]}' });
  assert.ok(ok.op === "analyze" && ok.ok && ok.stats.depth >= 2);
  const bad = runFormat({ op: "analyze", text: "{'a': 1,}" });
  assert.ok(bad.op === "analyze" && !bad.ok && bad.repair && bad.repair.total === 2);
  const nd = runFormat({ op: "analyze", text: '{"a":1}\n{"a":2}' });
  assert.ok(nd.op === "analyze" && !nd.ok && nd.ndjson?.lines === 2);
  const twice = runFormat({ op: "analyze", text: JSON.stringify(JSON.stringify({ a: 1 })) });
  assert.ok(twice.op === "analyze" && twice.ok && twice.stringLayers === 1);
  const un = runFormat({ op: "unescape", text: JSON.stringify(JSON.stringify({ a: 1 })) });
  assert.ok(un.op === "text" && un.ok && un.text === '{"a":1}');
  const fmt = runFormat({ op: "transform", text: '{"id":12345678901234567890,"b":1,"a":2}', mode: "sort", indent: 2, sort: "asc" });
  assert.ok(fmt.op === "text" && fmt.ok && fmt.text.indexOf('"a"') < fmt.text.indexOf('"b"') && fmt.text.includes("12345678901234567890"));
});

test("diff ops: per-side errors, changes with line spans, apply patch", () => {
  const err = runDiff({ op: "diff", left: "{", right: "{}", options: {} });
  assert.ok(err.op === "diff" && err.leftError && !err.rightError && err.result === null);
  const r = runDiff({ op: "diff", left: '{"a":1,"b":[1,2]}', right: '{"b":[1,3],"a":1,"c":true}', options: {} });
  assert.ok(r.op === "diff" && r.result);
  assert.equal(r.result.added, 1);
  assert.equal(r.result.changed, 1);
  assert.ok(r.result.changes.every((c) => c.leftLines || c.rightLines));
  const patched = runDiff({ op: "apply", doc: '{"a":1}', patch: r.result.patch.replace(/"\/b[^]*/, "]"), kind: "json-patch" });
  assert.equal(patched.op, "apply");
  const same = runDiff({ op: "diff", left: "[1]", right: "[1]", options: {} });
  assert.ok(same.op === "diff" && same.result?.equal);
  const lines = runDiff({ op: "lines", left: '{"a":1}', right: '{"a":2}', formatFirst: true });
  assert.ok(lines.op === "lines" && lines.ops.some((o) => o.type === "add"));
});

test("schema ops: infer, validate with offsets, example, table", () => {
  const inf = runSchema({ op: "infer", samples: ['{"a":1}', '{"a":2,"b":"x"}'], options: {} });
  assert.ok(inf.op === "infer" && inf.ok);
  const v = runSchema({ op: "validate", schema: '{"type":"object","properties":{"age":{"type":"integer","minimum":0}}}', doc: '{\n  "age": -1\n}', definitions: "", assertFormats: false });
  assert.ok(v.op === "validate" && !v.valid && v.errors[0].line === 2 && v.errors[0].instancePath === "/age");
  const bad = runSchema({ op: "validate", schema: "{", doc: "{}", definitions: "", assertFormats: false });
  assert.ok(bad.op === "validate" && bad.schemaError);
  const ex = runSchema({ op: "example", schema: '{"type":"object","required":["n"],"properties":{"n":{"type":"integer"}}}', definitions: "", seed: 3 });
  assert.ok(ex.op === "text" && ex.ok);
  const tb = runSchema({ op: "table", schema: '{"type":"object","properties":{"n":{"type":"integer"}}}', definitions: "" });
  assert.ok(tb.op === "table" && tb.ok && tb.rows.length === 1);
});

const EMPTY = { raw: false, compact: false, slurp: false, nullInput: false, args: {} };

test("query ops: all languages, NDJSON, errors", () => {
  const doc = '{"a":[{"x":1},{"x":2}]}';
  const jp = runQuery({ doc, lang: "jsonpath", expr: "$.a[*].x", jq: EMPTY });
  assert.ok(jp.ok && jp.items.length === 2 && jp.items[1].path === "$.a[1].x");
  const jq = runQuery({ doc, lang: "jq", expr: ".a | map(.x)", jq: EMPTY });
  assert.ok(jq.ok && jq.items[0].text.includes("2"));
  const jm = runQuery({ doc, lang: "jmespath", expr: "a[*].x", jq: EMPTY });
  assert.ok(jm.ok && jm.matched);
  const nd = runQuery({ doc: '{"x":1}\n{"x":2}', lang: "jq", expr: ".x", jq: EMPTY });
  assert.ok(nd.ok && nd.items.length === 2 && nd.docs === 2);
  const badDoc = runQuery({ doc: "{", lang: "jq", expr: ".", jq: EMPTY });
  assert.ok(!badDoc.ok && badDoc.kind === "doc");
  const badQ = runQuery({ doc, lang: "jq", expr: ".a[", jq: EMPTY });
  assert.ok(!badQ.ok && badQ.kind === "query");
  const none = runQuery({ doc, lang: "jsonpath", expr: "$.zzz", jq: EMPTY });
  assert.ok(none.ok && !none.matched);
  const args = runQuery({ doc, lang: "jq", expr: "$k", jq: { ...EMPTY, args: { k: "v" } } });
  assert.ok(args.ok && args.items[0].text === '"v"');
});

test("types ops and path forms", () => {
  const t = runTypes({ op: "generate", samples: ['{"a":1}'], options: { lang: "go" } });
  assert.ok(t.op === "generate" && t.ok && t.code.includes("type Root struct"));
  const bad = runTypes({ op: "generate", samples: ["{", ""], options: { lang: "go" } });
  assert.ok(!bad.ok && bad.sample === 0);
  const v = runTypes({ op: "verify", samples: ['{"a":1}'], check: '{"a":"x"}', options: { lang: "go" } });
  assert.ok(v.op === "verify" && v.ok && v.problems.length === 1);
  const f = pathForms(["a-b", 0, "c"]);
  assert.equal(f.jsonpath, "$['a-b'][0].c");
  assert.equal(f.jq, '.["a-b"][0].c');
  assert.equal(f.jmespath, '"a-b"[0].c');
  assert.equal(f.lodash, '["a-b"][0].c');
  assert.equal(f.pointer, "/a-b/0/c");
  assert.equal(pathForms([]).jq, ".");
});
