import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJson, toValue, type JValue } from "./json.ts";
import { queryJsonPath } from "./jsonpath.ts";
import { queryJmes } from "./jmespath.ts";
import { runJq } from "./jq.ts";

const val = (t: string): JValue => {
  const r = parseJson(t);
  if (!r.ok) throw new Error(r.error.message);
  return toValue(r.node);
};

const STORE = val(`{
  "store": {
    "book": [
      { "category": "reference", "author": "Nigel Rees", "title": "Sayings", "price": 8.95 },
      { "category": "fiction", "author": "Evelyn Waugh", "title": "Sword", "price": 12.99 },
      { "category": "fiction", "author": "Herman Melville", "title": "Moby Dick", "isbn": "0-553", "price": 8.99 }
    ],
    "bicycle": { "color": "red", "price": 19.95 }
  },
  "expensive": 10
}`);

/* ---------- JSONPath ---------- */

const jp = (expr: string) => {
  const r = queryJsonPath(STORE, expr);
  assert.ok(r.ok, r.ok ? "" : r.message);
  return r.nodes;
};

test("JSONPath: names, wildcards, indexes, slices", () => {
  assert.deepEqual(jp("$.store.bicycle.color").map((n) => n.value), ["red"]);
  assert.deepEqual(jp("$.store.book[*].author").map((n) => n.value), ["Nigel Rees", "Evelyn Waugh", "Herman Melville"]);
  assert.equal(jp("$.store.book[-1].title")[0].value, "Moby Dick");
  assert.deepEqual(jp("$.store.book[0:2].title").map((n) => n.value), ["Sayings", "Sword"]);
  assert.deepEqual(jp("$.store.book[::2].title").map((n) => n.value), ["Sayings", "Moby Dick"]);
  assert.equal(jp("$.store.book[1]")[0].path, "$.store.book[1]");
  assert.deepEqual(jp("$['store']['bicycle']['color']").map((n) => n.value), ["red"]);
});

test("JSONPath: filters and recursive descent", () => {
  assert.deepEqual(jp("$.store.book[?(@.price < 9)].title").map((n) => n.value), ["Sayings", "Moby Dick"]);
  assert.deepEqual(jp("$.store.book[?(@.isbn)].title").map((n) => n.value), ["Moby Dick"]);
  assert.deepEqual(jp("$.store.book[?@.category == 'fiction' && @.price > 10].title").map((n) => n.value), ["Sword"]);
  assert.equal(jp("$..price").length, 4);
  assert.equal(jp("$..author").length, 3);
  assert.deepEqual(jp("$.store.book[?match(@.author, 'N.*')].title").map((n) => n.value), ["Sayings"]);
  assert.equal(jp("$.nothing").length, 0);
});

test("JSONPath: script expressions are rejected, not executed", () => {
  for (const bad of ["$.store.book[(@.length-1)]", "$.store.book[?(@.price == eval('1'))]", "$..[?(process.exit())]"]) {
    const r = queryJsonPath(STORE, bad);
    assert.equal(r.ok, false, bad);
  }
  const syntax = queryJsonPath(STORE, "$.store[");
  assert.equal(syntax.ok, false);
});

/* ---------- JMESPath ---------- */

const jm = (expr: string) => {
  const r = queryJmes(STORE, expr);
  assert.ok(r.ok, r.ok ? "" : r.message);
  return r.value;
};

test("JMESPath: projections, filters, functions", () => {
  assert.deepEqual(jm("store.book[*].author"), ["Nigel Rees", "Evelyn Waugh", "Herman Melville"]);
  assert.deepEqual(jm("store.book[?price < `9`].title"), ["Sayings", "Moby Dick"]);
  assert.equal(jm("length(store.book)"), 3);
  assert.equal(jm("max(store.book[*].price)"), 12.99);
  assert.deepEqual(jm("store.book[0].{a: author, t: title}"), { a: "Nigel Rees", t: "Sayings" });
  assert.deepEqual(jm("sort(store.book[*].title)"), ["Moby Dick", "Sayings", "Sword"]);
  assert.equal(jm("store.book[-1].isbn"), "0-553");
  assert.deepEqual(jm("keys(store.bicycle)"), ["color", "price"]);
  assert.equal(jm("missing.key"), null);
  assert.equal(queryJmes(STORE, "store.book[").ok, false);
});

/* ---------- jq ---------- */

const jq = (program: string, doc: JValue = STORE, opts = {}) => {
  const r = runJq([doc], program, opts);
  assert.ok(r.ok, r.ok ? "" : `${program}: ${r.message}`);
  return r.outputs;
};

test("jq: paths, iteration, slices, optional", () => {
  assert.deepEqual(jq(".store.bicycle.color"), ["red"]);
  assert.deepEqual(jq(".store.book[].title").length, 3);
  assert.deepEqual(jq(".store.book[0:2] | map(.title)"), [["Sayings", "Sword"]]);
  assert.deepEqual(jq(".store.book[-1].title"), ["Moby Dick"]);
  assert.deepEqual(jq(".nope.deeper"), [null]);
  assert.deepEqual(jq(".expensive[]?"), []);
  assert.deepEqual(jq('."store"["bicycle"].price'), [19.95]);
  assert.deepEqual(jq(".", 5), [5]);
});

test("jq: select, map, sort_by, group_by, unique, min/max, add", () => {
  assert.deepEqual(jq(".store.book | map(select(.price < 9) | .title)"), [["Sayings", "Moby Dick"]]);
  assert.deepEqual(jq("[.store.book[] | select(.category == \"fiction\") | .price] | add"), [21.98]);
  assert.deepEqual(jq(".store.book | sort_by(.price) | map(.title)"), [["Sayings", "Moby Dick", "Sword"]]);
  assert.deepEqual(jq(".store.book | group_by(.category) | map({c: .[0].category, n: length})"), [[{ c: "fiction", n: 2 }, { c: "reference", n: 1 }]]);
  assert.deepEqual(jq(".store.book | map(.category) | unique"), [["fiction", "reference"]]);
  assert.deepEqual(jq(".store.book | max_by(.price).title"), ["Sword"]);
  assert.deepEqual(jq(".store.book | map(.price) | min"), [8.95]);
  assert.deepEqual(jq("[1,2,3] | map(. * 2)"), [[2, 4, 6]]);
});

test("jq: multiple outputs, comma, object and array construction, interpolation", () => {
  assert.deepEqual(jq(".store.book[] | .title").length, 3);
  assert.deepEqual(jq("1, 2, 3", null), [1, 2, 3]);
  assert.deepEqual(jq("{a: .expensive, b: (.store.book | length)}"), [{ a: 10, b: 3 }]);
  assert.deepEqual(jq('"price: \\(.store.bicycle.price) \\(.store.bicycle.color)"'), ["price: 19.95 red"]);
  assert.deepEqual(jq("{(.store.bicycle.color): 1}"), [{ red: 1 }]);
  assert.deepEqual(jq("{expensive}"), [{ expensive: 10 }]);
  assert.deepEqual(jq("[.store.book[].price] | length"), [3]);
});

test("jq: arithmetic, comparison, logic, conditionals, alternative", () => {
  assert.deepEqual(jq("1 + 2 * 3 - 4 / 2", null), [5]);
  assert.deepEqual(jq('"a" + "b"', null), ["ab"]);
  assert.deepEqual(jq("[1,2] + [3]", null), [[1, 2, 3]]);
  assert.deepEqual(jq("{a:1} + {b:2}", null), [{ a: 1, b: 2 }]);
  assert.deepEqual(jq("10 % 3", null), [1]);
  assert.deepEqual(jq("1 < 2 and 2 < 1 or true", null), [true]);
  assert.deepEqual(jq('if . > 5 then "big" elif . > 2 then "mid" else "small" end', 3), ["mid"]);
  assert.deepEqual(jq(".a // \"default\"", {}), ["default"]);
  assert.deepEqual(jq("null < false, false < true, true < 0, 0 < \"a\", \"a\" < [], [] < {}", null), [true, true, true, true, true, true]);
  assert.deepEqual(jq("[.[] | . == 1]", [1, 1.0, "1"]), [[true, true, false]]);
});

test("jq: strings, regex, formats", () => {
  assert.deepEqual(jq('"a,b,c" | split(",")', null), [["a", "b", "c"]]);
  assert.deepEqual(jq('["a","b"] | join("-")', null), ["a-b"]);
  assert.deepEqual(jq('"Hello" | ascii_downcase, ascii_upcase, length', null), ["hello", "HELLO", 5]);
  assert.deepEqual(jq('"foo-123" | test("\\\\d+")', null), [true]);
  assert.deepEqual(jq('"aXbX" | gsub("X"; "-")', null), ["a-b-"]);
  assert.deepEqual(jq('"abc" | sub("(?<x>b)"; "[" + .x + "]")', null), ["a[b]c"]);
  assert.deepEqual(jq('"abc" | startswith("a"), endswith("z"), ltrimstr("a")', null), [true, false, "bc"]);
  assert.deepEqual(jq('[1,"a b",null,true] | @csv', null), ['1,"a b",,true']);
  assert.deepEqual(jq('"x y" | @uri, @base64, @json', null), ["x%20y", "eCB5", '"x y"']);
  assert.deepEqual(jq('"eCB5" | @base64d', null), ["x y"]);
  assert.deepEqual(jq('"<a&b>" | @html', null), ["&lt;a&amp;b&gt;"]);
  assert.deepEqual(jq('"5" | tonumber + 1', null), [6]);
  assert.deepEqual(jq("[1,2] | tostring, tojson", null), ["[1,2]", "[1,2]"]);
  assert.deepEqual(jq('"[1,2]" | fromjson', null), [[1, 2]]);
});

test("jq: keys, entries, paths, update and delete", () => {
  assert.deepEqual(jq("{b:1,a:2} | (keys, keys_unsorted, to_entries) | length", null), [2, 2, 2]);
  assert.deepEqual(jq('{a:1,b:2} | with_entries(.value += 1)', null), [{ a: 2, b: 3 }]);
  assert.deepEqual(jq('[{"key":"x","value":1}] | from_entries', null), [{ x: 1 }]);
  assert.deepEqual(jq("{a:{b:1}} | [paths]", null), [[["a"], ["a", "b"]]]);
  assert.deepEqual(jq("{a:{b:1}} | getpath([\"a\",\"b\"])", null), [1]);
  assert.deepEqual(jq(".a.b |= . + 1", { a: { b: 1 } }), [{ a: { b: 2 } }]);
  assert.deepEqual(jq(".[] |= . * 2", [1, 2]), [[2, 4]]);
  assert.deepEqual(jq(".a = 5 | .c = .a", { a: 1 }), [{ a: 5, c: 5 }]);
  assert.deepEqual(jq("del(.a)", { a: 1, b: 2 }), [{ b: 2 }]);
  assert.deepEqual(jq("del(.[] | select(. > 1))", [1, 2, 3]), [[1]]);
  assert.deepEqual(jq(".price += 1", { price: 1 }), [{ price: 2 }]);
  assert.deepEqual(jq("map_values(. + 1)", { a: 1 }), [{ a: 2 }]);
  assert.deepEqual(jq("walk(if type == \"number\" then . + 1 else . end)", [1, [2]]), [[2, [3]]]);
  assert.deepEqual(jq("[..|numbers]", { a: [1, { b: 2 }] }), [[1, 2]]);
});

test("jq: variables, reduce, try/catch, limits", () => {
  assert.deepEqual(jq(".expensive as $x | .store.bicycle.price + $x"), [29.95]);
  assert.deepEqual(jq("reduce .[] as $i (0; . + $i)", [1, 2, 3]), [6]);
  assert.deepEqual(jq("[limit(3; range(100))]", null), [[0, 1, 2]]);
  assert.deepEqual(jq("[range(0; 10; 3)]", null), [[0, 3, 6, 9]]);
  assert.deepEqual(jq("first(range(10)), last(range(10))", null), [0, 9]);
  assert.deepEqual(jq("try error(\"boom\") catch .", null), ["boom"]);
  assert.deepEqual(jq("[.[] | try (if . == 2 then error(\"x\") else . end)]", [1, 2, 3]), [[1, 3]]);
  assert.deepEqual(jq("$name + \"!\"", null, { args: { name: "hi" } }), ["hi!"]);
  assert.deepEqual(jq("[.[] | numbers]", [1, "a", 2]), [[1, 2]]);
  assert.deepEqual(jq("any(. > 2), all(. > 0)", [1, 2, 3]), [true, true]);
  assert.deepEqual(jq("flatten", [1, [2, [3]]]), [[1, 2, 3]]);
  assert.deepEqual(jq("contains([2])", [1, 2]), [true]);
  assert.deepEqual(jq("has(\"a\"), has(\"z\")", { a: 1 }), [true, false]);
  assert.deepEqual(jq("[.[] | floor]", [1.7, -1.2]), [[1, -2]]);
  assert.deepEqual(jq("index(\"b\"), (. | length)", "abcb"), [1, 4]);
});

test("jq: output options", () => {
  const raw = runJq([["a", 1]], ".[]", { raw: true });
  assert.ok(raw.ok);
  assert.deepEqual(raw.lines, ["a", "1"]);
  const compact = runJq([{ a: [1, 2] }], ".", { compact: true });
  assert.ok(compact.ok);
  assert.deepEqual(compact.lines, ['{"a":[1,2]}']);
  const pretty = runJq([{ a: 1 }], ".");
  assert.ok(pretty.ok);
  assert.equal(pretty.lines[0], '{\n  "a": 1\n}');
  const slurp = runJq([1, 2, 3], "add", { slurp: true });
  assert.ok(slurp.ok);
  assert.deepEqual(slurp.outputs, [6]);
  const many = runJq([1, 2], ". * 10");
  assert.ok(many.ok);
  assert.deepEqual(many.outputs, [10, 20]);
  const nul = runJq([5], "1 + 1", { nullInput: true });
  assert.ok(nul.ok);
  assert.deepEqual(nul.outputs, [2]);
});

test("jq: syntax and runtime errors are reported with a message (and offset when syntactic)", () => {
  const syn = runJq([{}], ".a | | .b");
  assert.equal(syn.ok, false);
  if (!syn.ok) assert.equal(typeof syn.offset, "number");
  const open = runJq([{}], ".a[");
  assert.equal(open.ok, false);
  const rt = runJq([5], ".a");
  assert.equal(rt.ok, false);
  if (!rt.ok) assert.match(rt.message, /Cannot index number with string "a"/);
  const it = runJq([5], ".[]");
  assert.equal(it.ok, false);
  if (!it.ok) assert.match(it.message, /Cannot iterate over number/);
  const undef = runJq([1], "nosuchfn");
  assert.equal(undef.ok, false);
  if (!undef.ok) assert.match(undef.message, /nosuchfn\/0 is not defined/);
  const def = runJq([1], "def f: 1; f");
  assert.equal(def.ok, false);
  const bad = runJq([1], '"unterminated');
  assert.equal(bad.ok, false);
});

test("jq: runaway programs are stopped and outputs are capped", () => {
  const t0 = Date.now();
  const lazy = runJq([null], "repeat(1)", { maxOutputs: 100 });
  assert.ok(lazy.ok && lazy.truncated);
  const inf = runJq([null], "[repeat(1)] | length", { maxSteps: 100_000 });
  assert.equal(inf.ok, false);
  if (!inf.ok) assert.match(inf.message, /Query stopped/);
  const big = runJq([null], "[range(1000000000)] | length", { maxSteps: 300_000 });
  assert.equal(big.ok, false);
  const wh = runJq([0], "[while(true; . + 1)] | length", { maxSteps: 100_000 });
  assert.equal(wh.ok, false);
  const capped = runJq([null], "range(100000)", { maxOutputs: 50 });
  assert.ok(capped.ok);
  if (capped.ok) {
    assert.equal(capped.outputs.length, 50);
    assert.equal(capped.truncated, true);
  }
  assert.ok(Date.now() - t0 < 5000);
});
