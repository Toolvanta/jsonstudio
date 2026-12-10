import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMergePatch, applyPatch, deepEqual, diffValues, findSuggestedKey, lineDiff, makeMergePatch, makePatch, textReport } from "./diff.ts";
import { parseJson, toValue, type JValue } from "./json.ts";

const v = (s: string, raw = false): JValue => {
  const r = parseJson(s);
  assert.ok(r.ok);
  return toValue(r.node, { numbers: raw ? "raw" : "native" });
};

test("nested diff returns exact paths", () => {
  const a = v('{"users":[{"id":1,"email":"a@x"},{"id":2,"email":"b@x"}],"meta":{"v":1,"gone":true}}');
  const b = v('{"users":[{"id":1,"email":"a@x"},{"id":2,"email":"c@x"},{"id":3}],"meta":{"v":1,"new":[1]}}');
  const d = diffValues(a, b);
  const byPath = Object.fromEntries(d.changes.map((c) => [c.path, c.op]));
  assert.deepEqual(byPath, { "$.users[1].email": "replace", "$.users[2]": "add", "$.meta.gone": "remove", "$.meta.new": "add" });
  assert.equal(d.added, 2);
  assert.equal(d.removed, 1);
  assert.equal(d.changed, 1);
  assert.match(textReport(d), /~ \$\.users\[1\]\.email: "b@x" -> "c@x"/);
});

test("key order is ignored by default and detectable", () => {
  const a = v('{"a":1,"b":{"x":1,"y":2}}');
  const b = v('{"b":{"y":2,"x":1},"a":1}');
  assert.ok(diffValues(a, b).equal);
  assert.ok(!diffValues(a, b, { keyOrder: true }).equal);
});

test("null differs from a missing key", () => {
  const d = diffValues(v('{"a":null}'), v("{}"));
  assert.equal(d.removed, 1);
  const d2 = diffValues(v('{"a":null}'), v('{"a":0}'));
  assert.equal(d2.changed, 1);
});

test("arrays matched by key", () => {
  const a = v('[{"id":1,"n":"a"},{"id":2,"n":"b"},{"id":3,"n":"c"}]');
  const b = v('[{"id":3,"n":"c"},{"id":1,"n":"A"},{"id":4,"n":"d"}]');
  const byIndex = diffValues(a, b);
  assert.ok(byIndex.changes.length >= 4);
  assert.equal(findSuggestedKey(a, b), "id");
  assert.ok(byIndex.hints.length > 0);
  const byKey = diffValues(a, b, { arrayKey: "id" });
  const m = Object.fromEntries(byKey.changes.map((c) => [c.path, c.op]));
  assert.deepEqual(m, { "$[id=1].n": "replace", "$[id=2]": "remove", "$[id=4]": "add" });
});

test("ignore path globs", () => {
  const a = v('{"users":[{"id":1,"updated":"x"},{"id":2,"updated":"y"}],"meta":{"ts":1,"deep":{"ts":2}}}');
  const b = v('{"users":[{"id":1,"updated":"z"},{"id":2,"updated":"w"}],"meta":{"ts":9,"deep":{"ts":8}}}');
  assert.ok(diffValues(a, b, { ignorePaths: ["users[*].updated", "**.ts"] }).equal);
  assert.ok(diffValues(a, b, { ignorePaths: ["$.users.*.updated", "meta.**.ts"] }).equal);
  assert.equal(diffValues(a, b, { ignorePaths: ["users.*.updated"] }).changes.length, 2);
});

test("case-insensitive strings and 1 vs 1.0", () => {
  assert.ok(diffValues(v('{"a":"Hello"}'), v('{"a":"hello"}'), { caseInsensitive: true }).equal);
  assert.ok(!diffValues(v('{"a":"Hello"}'), v('{"a":"hello"}')).equal);
  assert.ok(diffValues(v('{"a":1}'), v('{"a":1.0}')).equal);
  assert.ok(!diffValues(v('{"a":1}', true), v('{"a":1.0}', true), { looseNumbers: false }).equal);
  assert.ok(diffValues(v('{"a":1}', true), v('{"a":1.0}', true), { looseNumbers: true }).equal);
});

test("big integers are compared exactly", () => {
  const d = diffValues(v('{"id":12345678901234567890}'), v('{"id":12345678901234567891}'));
  assert.equal(d.changed, 1);
  assert.ok(diffValues(v('{"id":12345678901234567890}'), v('{"id":12345678901234567890}')).equal);
});

// deterministic pseudo-random documents
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function randomDoc(r: () => number, depth = 0): JValue {
  const t = r();
  if (depth > 3 || t < 0.3) {
    const s = r();
    if (s < 0.25) return Math.floor(r() * 5);
    if (s < 0.5) return "s" + Math.floor(r() * 4);
    if (s < 0.65) return r() < 0.5;
    if (s < 0.75) return null;
    return Math.floor(r() * 100) / 10;
  }
  if (t < 0.65) return Array.from({ length: Math.floor(r() * 5) }, () => randomDoc(r, depth + 1));
  const o: { [k: string]: JValue } = {};
  const n = Math.floor(r() * 5);
  for (let i = 0; i < n; i++) o["k" + Math.floor(r() * 6)] = randomDoc(r, depth + 1);
  return o;
}

test("property: patch(a,b) applied to a equals b", () => {
  const r = rng(42);
  for (let i = 0; i < 400; i++) {
    const a = randomDoc(r);
    const b = randomDoc(r);
    const patch = makePatch(a, b);
    const res = applyPatch(a, patch);
    assert.ok(res.ok, res.ok ? "" : res.message);
    assert.ok(deepEqual(res.value, b), `case ${i}`);
    const mp = makeMergePatch(a, b);
    // merge patch cannot express null values; only check when b has no nulls
    if (!JSON.stringify(b).includes("null")) assert.ok(deepEqual(applyMergePatch(a, mp), b), `merge ${i}`);
  }
});

test("patch operations: move, copy, test, errors", () => {
  const doc = v('{"a":{"b":1},"arr":[1,2,3]}');
  const r = applyPatch(doc, [
    { op: "copy", from: "/a/b", path: "/c" },
    { op: "move", from: "/arr/0", path: "/arr/2" },
    { op: "add", path: "/arr/-", value: 9 },
    { op: "test", path: "/c", value: 1 },
  ]);
  assert.ok(r.ok);
  assert.ok(deepEqual(r.value, v('{"a":{"b":1},"arr":[2,3,1,9],"c":1}')));
  const bad = applyPatch(doc, [{ op: "remove", path: "/nope" }]);
  assert.ok(!bad.ok);
  const t = applyPatch(doc, [{ op: "test", path: "/a/b", value: 2 }]);
  assert.ok(!t.ok);
});

test("merge patch generation", () => {
  const a = v('{"a":1,"b":{"c":2,"d":3},"e":[1]}');
  const b = v('{"a":1,"b":{"c":5},"e":[1,2],"f":true}');
  const mp = makeMergePatch(a, b);
  assert.ok(deepEqual(mp, v('{"b":{"c":5,"d":null},"e":[1,2],"f":true}')));
});

test("line diff", () => {
  const ops = lineDiff("a\nb\nc\nd", "a\nB\nc\nd\ne");
  const sig = ops.map((o) => (o.type === "eq" ? "=" : o.type === "add" ? "+" : "-") + o.text).join("|");
  assert.equal(sig, "=a|-b|+B|=c|=d|+e");
  assert.ok(lineDiff("x", "x").every((o) => o.type === "eq"));
});
