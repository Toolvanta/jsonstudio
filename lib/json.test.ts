import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectNdjson,
  escapeJsonString,
  formatJson,
  formatNdjson,
  minifyJson,
  parseJson,
  repairJson,
  sortKeysJson,
  statsOf,
  stringifyNode,
  stringifyValue,
  toJsonPath,
  toPointer,
  toValue,
  unescapeJsonString,
} from "./json.ts";

const CORPUS = [
  '{"a":1,"b":[1,2,3],"c":{"d":null}}',
  '{"unicode":"héllo \\u00e9 \\ud83d\\ude00","esc":"line\\nbreak \\"q\\" \\\\ \\/"}',
  '{"big":12345678901234567890,"neg":-9007199254740993,"e":1E5,"f":1.0,"z":-0,"d":0.1e-2}',
  "[]",
  "{}",
  '"x"',
  "42",
  "null",
  '[[],{},[[]],{"a":{}}]',
];

test("format/minify round trip keeps every spelling", () => {
  for (const src of CORPUS) {
    const pretty = formatJson(src, 2);
    assert.ok(pretty.ok, src);
    const back = minifyJson(pretty.text);
    assert.ok(back.ok);
    assert.equal(back.text, src, `round trip ${src}`);
  }
});

test("big integers survive formatting", () => {
  const r = formatJson('{"id":12345678901234567890}', 2);
  assert.ok(r.ok);
  assert.match(r.text, /12345678901234567890/);
  const p = parseJson('{"id":12345678901234567890}');
  assert.ok(p.ok);
  assert.equal(p.warningTotal, 1);
  assert.equal(p.warnings[0].kind, "precision");
  const v = toValue(p.node) as { id: bigint };
  assert.equal(typeof v.id, "bigint");
  assert.equal(stringifyValue(v, 0), '{"id":12345678901234567890}');
});

test("indent options", () => {
  assert.equal(formatJson('{"a":[1]}', 4).ok && (formatJson('{"a":[1]}', 4) as { text: string }).text, '{\n    "a": [\n        1\n    ]\n}');
  assert.equal((formatJson('{"a":1}', "\t") as { text: string }).text, '{\n\t"a": 1\n}');
});

function err(src: string) {
  const r = parseJson(src);
  assert.ok(!r.ok, `expected error for ${src}`);
  return r.error;
}

test("error positions for classic mistakes", () => {
  let e = err('{\n  "a": 1,\n  "b": 2,\n}');
  assert.equal(e.line, 4);
  assert.equal(e.column, 1);
  assert.match(e.message, /trailing comma/);
  e = err("{'a':1}");
  assert.equal(e.line, 1);
  assert.equal(e.column, 2);
  assert.match(e.message, /double quotes/);
  e = err('{"a":1 "b":2}');
  assert.equal(e.column, 8);
  assert.match(e.message, /expected ','/);
  e = err("{a:1}");
  assert.equal(e.column, 2);
  e = err('{"a":}');
  assert.equal(e.column, 6);
  e = err('[1,2');
  assert.match(e.message, /Unexpected end of JSON input/);
  assert.match(e.message, /unclosed \[/);
  e = err('{"a":1} x');
  assert.equal(e.column, 9);
  e = err('{"a": "x\ny"}');
  assert.match(e.message, /control character/);
  e = err('{"a":01}');
  assert.match(e.message, /leading zeros/);
  e = err("// hi\n{}");
  assert.match(e.message, /comments/);
  e = err("");
  assert.match(e.message, /end of JSON/);
  e = err('{"a":NaN}');
  assert.equal(e.column, 6);
  e = err('["a",,"b"]');
  assert.match(e.message, /double comma/);
});

test("duplicate keys, invisible characters and lone surrogates warn", () => {
  const p = parseJson('﻿{"a":1,"a":2,"s":"\\ud800"}');
  assert.ok(p.ok);
  const kinds = p.warnings.map((w) => w.kind).sort();
  assert.deepEqual(kinds, ["duplicate-key", "invisible", "lone-surrogate"]);
  const dup = p.warnings.find((w) => w.kind === "duplicate-key")!;
  assert.equal(dup.line, 1);
  assert.equal((toValue(p.node) as { a: number }).a, 2);
});

test("-0 and \\u0000 are preserved", () => {
  const r = formatJson('{"z":-0,"n":"a\\u0000b"}', 0);
  assert.ok(r.ok);
  assert.equal(r.text, '{"z":-0,"n":"a\\u0000b"}');
});

test("sort keys is recursive, stable and leaves arrays alone", () => {
  const r = sortKeysJson('{"b":1,"a":{"d":1,"c":2},"arr":[{"y":1,"x":2},3,1]}', "asc", 0);
  assert.ok(r.ok);
  assert.equal(r.text, '{"a":{"c":2,"d":1},"arr":[{"x":2,"y":1},3,1],"b":1}');
  const d = sortKeysJson('{"a":1,"b":2}', "desc", 0);
  assert.ok(d.ok);
  assert.equal(d.text, '{"b":2,"a":1}');
});

test("integer-like keys keep their order", () => {
  const r = minifyJson('{"b":1,"2":2,"1":3}');
  assert.ok(r.ok);
  assert.equal(r.text, '{"b":1,"2":2,"1":3}');
});

test("repair offers parseable output for common mistakes", () => {
  const cases = [
    "{'a': 'it\\'s', b: [1, 2,],}",
    '{"a": NaN, "b": undefined, "c": True, "d": None, "e": False}',
    '{\n // c\n "a": 1, /* x */ "b": 2\n}',
    '{"h": 0xFF, "p": +5, "d": .5, "i": Infinity}',
  ];
  for (const c of cases) {
    const r = repairJson(c);
    assert.ok(r.ok, c);
    assert.ok(r.fixes.length > 0);
    assert.ok(parseJson(r.text).ok, r.text);
  }
  const r = repairJson("{'a': 1, b: True,}");
  assert.ok(r.ok);
  assert.equal(r.text, '{"a": 1, "b": true}');
  assert.deepEqual(
    r.fixes.map((f) => f.kind),
    ["single-quote", "unquoted-key", "python-literal", "trailing-comma"],
  );
});

test("repair fails clearly on hopeless input", () => {
  const r = repairJson("{'a': }");
  assert.ok(!r.ok);
});

test("NDJSON detection and formatting", () => {
  const nd = '{"a":1}\n{"a":2}\n\n{"a":3}';
  assert.deepEqual(detectNdjson(nd), { isNdjson: true, lines: 3 });
  assert.equal(detectNdjson('{"a":1}').isNdjson, false);
  assert.equal(detectNdjson('{"a":1}\n{bad').isNdjson, false);
  const arr = formatNdjson('{"a": 1}\n{"a": 2}', "array");
  assert.ok(arr.ok);
  assert.equal(JSON.parse(arr.text).length, 2);
  const bad = formatNdjson('{"a":1}\n{"a":', "lines");
  assert.ok(!bad.ok);
  assert.equal(bad.error.line, 2);
});

test("depth 5000 does not throw", () => {
  const n = 5000;
  const src = "[".repeat(n) + "1" + "]".repeat(n);
  const p = parseJson(src);
  assert.ok(p.ok);
  const out = stringifyNode(p.node, { indent: 0 });
  assert.equal(out, src);
  assert.equal(statsOf(p.node, src).depth, n + 1);
  const v = toValue(p.node);
  assert.ok(Array.isArray(v));
  const pretty = stringifyNode(p.node, { indent: 2 });
  assert.ok(pretty.length > src.length);
});

test("unescape / stringified-twice detection", () => {
  const once = unescapeJsonString('"{\\"a\\":1}"');
  assert.ok(once.ok);
  assert.equal(once.text, '{"a":1}');
  assert.equal(once.layers, 1);
  const twice = unescapeJsonString(JSON.stringify(JSON.stringify(JSON.stringify({ a: 1 }))));
  assert.ok(twice.ok);
  assert.equal(twice.text, '{"a":1}');
  assert.equal(twice.layers, 2);
  assert.ok(!unescapeJsonString("{}").ok);
  assert.equal(escapeJsonString('{"a":1}'), '"{\\"a\\":1}"');
});

test("paths", () => {
  assert.equal(toJsonPath(["users", 2, "e-mail", "it's"]), "$.users[2]['e-mail']['it\\'s']");
  assert.equal(toPointer(["a/b", "c~d", 0]), "/a~1b/c~0d/0");
});

test("top-level scalars are valid", () => {
  for (const s of ['"x"', "42", "true", "null", "-1.5e+3"]) assert.ok(parseJson(s).ok, s);
});

test("pointer lines map to pretty output lines", () => {
  const p = parseJson('{"a":[1,{"b":2}],"c":3}');
  assert.ok(p.ok);
  const map = new Map<string, number>();
  const out = stringifyNode(p.node, { indent: 2, pointerLines: map });
  const lines = out.split("\n");
  assert.match(lines[map.get("/a/1/b")!], /"b": 2/);
  assert.match(lines[map.get("/c")!], /"c": 3/);
});
