import { test } from "node:test";
import assert from "node:assert/strict";
import { formatYaml, parseYaml, parseYamlDocs, resolvePlain, stringifyYaml, stringifyYamlDocs } from "./yaml.ts";
import { validateYaml } from "./yamlTools.ts";
import { STARTER_SCHEMAS, validateSchema } from "./schema.ts";
import { deepEqual, type Value } from "./types.ts";

function ok(text: string): Value {
  const r = parseYaml(text);
  assert.ok(r.ok, JSON.stringify(r));
  return r.value;
}
function fail(text: string) {
  const r = parseYaml(text);
  assert.ok(!r.ok, "expected a parse error for: " + JSON.stringify(text));
  return r.error;
}

test("block mappings, sequences and nesting", () => {
  assert.deepEqual(ok("a: 1\nb:\n  c: [1, 2]\n  d:\n    - x\n    - y: 1\n      z: 2\n"), { a: 1, b: { c: [1, 2], d: ["x", { y: 1, z: 2 }] } });
  assert.deepEqual(ok("- - a\n  - b\n- c\n"), [["a", "b"], "c"]);
  assert.deepEqual(ok("key:\n- a\n- b\n"), { key: ["a", "b"] });
  assert.deepEqual(ok("empty:\nnext: 1"), { empty: null, next: 1 });
  assert.equal(ok("just a string"), "just a string");
  assert.equal(ok(""), null);
  assert.deepEqual(ok("a: 1 # trailing comment\n# full line\nb: 'x # not a comment'\nc: url#frag\n"), { a: 1, b: "x # not a comment", c: "url#frag" });
});

test("scalars: quoting, escapes, multi-line, block scalars", () => {
  assert.deepEqual(ok("a: \"tab\\there\\u00e9\"\nb: 'it''s'\n"), { a: "tab\there\u00e9", b: "it's" });
  assert.deepEqual(ok("a: |\n  line1\n  line2\nb: >\n  folded\n  text\n\n  para\nc: |-\n  keep\nd: |+\n  x\n\ne: end\n"), { a: "line1\nline2\n", b: "folded text\npara\n", c: "keep", d: "x\n\n", e: "end" });
  assert.deepEqual(ok("a: word\n  continues\n  here\n"), { a: "word continues here" });
  assert.deepEqual(ok('a: "one\n  two"\n'), { a: "one two" });
  assert.deepEqual(ok("a: !!str 123\nb: !!int '7'\n"), { a: "123", b: 7 });
});

test("flow collections incl. nesting and multi-line", () => {
  assert.deepEqual(ok("a: {x: 1, y: [a, 'b', \"c\"], z: {}}\n"), { a: { x: 1, y: ["a", "b", "c"], z: {} } });
  assert.deepEqual(ok("a: [\n  1,\n  2, # c\n  3\n]\n"), { a: [1, 2, 3] });
  assert.deepEqual(ok("{a: , b}"), { a: null, b: null });
});

test("type resolution: YAML 1.2 vs 1.1", () => {
  assert.deepEqual(resolvePlain("010", "1.2").value, 10);
  assert.deepEqual(resolvePlain("010", "1.1").value, 8);
  assert.equal(resolvePlain("1e3", "1.2").value, 1000);
  assert.equal(resolvePlain("0x1F").value, 31);
  assert.equal(resolvePlain("~").value, null);
  assert.equal(resolvePlain(".inf").value, Infinity);
  assert.equal(resolvePlain("2024-01-05").value, "2024-01-05");
  assert.equal(resolvePlain("12345678901234567890").value, "12345678901234567890");
  assert.equal(resolvePlain("yes", "1.1").value, true);
  assert.equal(resolvePlain("yes", "1.2").value, "yes");
  assert.equal(resolvePlain("NO", "1.2").type, "string");
  assert.equal(resolvePlain("Yes", "1.2").note?.includes("Norway"), true);
});

test("errors: tabs, bad indentation, duplicate keys, colons, quotes with line/column", () => {
  const tab = fail("a:\n\tb: 1\n");
  assert.equal(tab.line, 2);
  assert.match(tab.message, /Tabs/);
  assert.match(tab.hint ?? "", /spaces/);
  const indent = fail("a: 1\n  b: 2\n");
  assert.equal(indent.line, 2);
  const indent2 = fail("a:\n  b: 1\n c: 2\n");
  assert.equal(indent2.line, 3);
  assert.match(indent2.message, /indentation/i);
  const dup = fail("a: 1\nb: 2\na: 3\n");
  assert.equal(dup.line, 3);
  assert.equal(dup.column, 1);
  assert.match(dup.message, /Duplicate key "a"/);
  const colon = fail("msg: hello: world\n");
  assert.equal(colon.line, 1);
  assert.match(colon.hint ?? "", /quote/i);
  assert.equal(fail("a: \"open\n").line, 1);
  assert.match(fail("a: [1, 2\n").message, /Unterminated flow/);
  assert.match(fail("a: *nope\n").message, /Unknown anchor/);
  assert.match(fail("just text\nkey: value\n").message, /Mapping values|Unexpected|Bad indentation|colon/i);
});

test("multi-document streams give per-document results", () => {
  const r = parseYamlDocs("---\na: 1\n---\nb: 2\n---\n");
  assert.ok(r.ok);
  assert.equal(r.docs.length, 3);
  assert.deepEqual(r.docs.map((d) => d.value), [{ a: 1 }, { b: 2 }, null]);
  assert.equal(r.docs[2].empty, true);
  const bad = parseYamlDocs("a: 1\n---\nb: [\n---\nc: 3\n");
  assert.ok(!bad.ok);
  assert.equal(bad.docs.length, 3);
  assert.ok(bad.docs[1].error);
  assert.deepEqual(bad.docs[2].value, { c: 3 });
  const asArray = parseYaml("a: 1\n---\nb: 2\n");
  assert.ok(asArray.ok && Array.isArray(asArray.value) && asArray.warnings.length === 1);
});

test("anchors, aliases and merge keys; alias bomb limit", () => {
  assert.deepEqual(ok("d: &d {a: 1}\nx:\n  <<: *d\n  b: 2\ny: *d\n"), { d: { a: 1 }, x: { a: 1, b: 2 }, y: { a: 1 } });
  assert.deepEqual(ok("base: &b\n  k: 1\nlist:\n  - *b\n  - *b\n"), { base: { k: 1 }, list: [{ k: 1 }, { k: 1 }] });
  const r = parseYaml("a: &a [1,2,3]\nb: &b [*a,*a,*a]\nc: [*b,*b,*b]\n", { maxExpanded: 10 });
  assert.ok(!r.ok);
  assert.match(r.error.message, /Alias expansion/);
});

test("stringify: quoting rules and styles", () => {
  const v: Value = { s: "plain", e: "", t: "true", n: "123", y: "yes", c: "a: b", h: "# x", d: "2024-01-01", l: " pad", m: "line1\nline2\n", u: "caf\u00e9", q: "it's" };
  const text = (stringifyYaml(v) as { text: string }).text;
  assert.ok(deepEqual(ok(text), v), text);
  assert.match(text, /^s: plain$/m);
  assert.match(text, /^'y': 'yes'$/m);
  assert.match(text, /^m: \|$/m);
  const dq = (stringifyYaml({ a: "x", b: 1 }, { quote: "double" }) as { text: string }).text;
  assert.equal(dq, 'a: "x"\nb: 1\n');
  const sq = (stringifyYaml({ a: "x" }, { quote: "single" }) as { text: string }).text;
  assert.equal(sq, "a: 'x'\n");
  assert.equal((stringifyYaml({ a: [1, { b: 2 }], c: {} }, { indent: 4 }) as { text: string }).text, "a:\n    - 1\n    - b: 2\nc: {}\n");
  assert.equal((stringifyYaml({ a: [1, 2], b: { c: "x" } }, { flow: "flow" }) as { text: string }).text, "{a: [1, 2], b: {c: x}}\n");
  assert.equal((stringifyYaml({ a: [1, 2], b: { c: [{ d: 1 }] } }, { flow: "leaves" }) as { text: string }).text, "a: [1, 2]\nb:\n  c:\n    - d: 1\n");
  assert.equal((stringifyYaml([[1, 2], []]) as { text: string }).text, "- - 1\n  - 2\n- []\n");
  assert.equal(stringifyYamlDocs([{ a: 1 }, { b: 2 }]), "a: 1\n---\nb: 2\n");
});

test("stringify then parse is stable for nested data", () => {
  const v: Value = { list: [{ a: [1, [2, 3]], b: null }, "x", [{ k: "v" }]], deep: { x: { y: { z: [true, false] } } }, num: [1.5, -2, 1e21], str: ["multi\nline", "  ", "-", "?", "&a", "*b", "!t", "%x", "@y", "`z", "a #b", "k:"] };
  const t = (stringifyYaml(v) as { text: string }).text;
  assert.ok(deepEqual(ok(t), v), t);
  const f = (stringifyYaml(v, { flow: "flow" }) as { text: string }).text;
  assert.ok(deepEqual(ok(f), v), f);
});

test("format keeps comments and re-indents", () => {
  const src = "a:\n    b: 1 # keep\n    # about c\n    c:\n        - x\n        - y: 1\n          z: 2\n    d: |\n        raw\n          indented\n\n\n\ne: 'q'   \n";
  const r = formatYaml(src, { indent: 2, trimTrailing: true, collapseBlank: true });
  assert.ok(r.ok);
  assert.equal(r.text, "a:\n  b: 1 # keep\n  # about c\n  c:\n    - x\n    - y: 1\n      z: 2\n  d: |\n      raw\n        indented\n\ne: 'q'\n");
  assert.ok(deepEqual(ok(r.text), ok(src)));
  const idem = formatYaml(r.text);
  assert.ok(idem.ok && idem.text === r.text);
  assert.ok(!formatYaml("a: [1").ok);
  const four = formatYaml("a:\n  b:\n    - c: 1\n      d: 2\n", { indent: 4, trimTrailing: true, collapseBlank: true });
  assert.ok(four.ok);
  assert.equal(four.text, "a:\n    b:\n        - c: 1\n          d: 2\n");
});

test("validator: types table, lint rules, multi doc and implicit typing notes", () => {
  const rep = validateYaml("name: x   \nflag: yes\nmode: 010\nver: 1.10\nlong: " + "a".repeat(130) + "\n", { version: "1.1" });
  assert.ok(rep.ok);
  const rows = rep.docs[0].types;
  assert.equal(rows.find((r) => r.raw === "yes")?.type, "bool");
  assert.equal(rows.find((r) => r.raw === "010")?.value, "8");
  assert.equal(rows.find((r) => r.raw === "1.10")?.value, "1.1");
  const rules = rep.lint.map((l) => l.rule);
  assert.ok(rules.includes("trailing-spaces"));
  assert.ok(rules.includes("truthy"));
  assert.ok(rules.includes("line-length"));
  const off = validateYaml("a: yes   \n", { rules: { truthy: false, trailingSpaces: false } });
  assert.equal(off.lint.length, 0);
  const order = validateYaml("b: 1\na: 2\n", { rules: { keyOrdering: true } });
  assert.ok(order.lint.some((l) => l.rule === "key-ordering" && l.line === 2));
  const ind = validateYaml("a:\n  b: 1\n   c: 2\n");
  assert.ok(!ind.ok && ind.docs[0].error?.line === 3);
  const odd = validateYaml("a:\n  b: 1\n  c:\n     d: 1\n");
  assert.ok(odd.lint.some((l) => l.rule === "indentation"));
  const multi = validateYaml("a: 1\n---\nb: [\n---\nc: 3\n");
  assert.equal(multi.docs.length, 3);
  assert.equal(multi.docs[1].error?.line, 3);
  assert.equal(multi.docs[2].json.replace(/\s/g, ""), '{"c":3}');
  assert.ok(validateYaml("a: &x 1\nb: *x\n").anchors[0].aliases.length === 1);
});

test("validator: JSON Schema with bundled starter schemas and line mapping", () => {
  const gh = STARTER_SCHEMAS.find((s) => s.id === "github-actions")?.schema as Value;
  const good = "name: CI\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n";
  assert.equal(validateYaml(good, { schema: gh }).docs[0].schemaErrors.length, 0);
  const bad = "name: CI\njobs:\n  build:\n    runs-on: 5\n    steps:\n      - uses: a\n        run: b\n";
  const rep = validateYaml(bad, { schema: gh });
  assert.ok(!rep.ok);
  const errs = rep.docs[0].schemaErrors;
  assert.ok(errs.some((e) => e.message.includes('Missing required property "on"')));
  assert.ok(errs.some((e) => e.path === "/jobs/build/runs-on" && e.line === 4));
  assert.ok(errs.some((e) => e.path.startsWith("/jobs/build/steps/0")));
  assert.ok(validateYaml("a: 1", { schema: "{ nope" }).schemaError?.includes("not valid JSON"));
  assert.deepEqual(validateSchema({ a: 1 }, { type: "object", properties: { a: { type: "string" } }, additionalProperties: false }).map((e) => e.path), ["/a"]);
  assert.equal(validateSchema([1, 1], { type: "array", uniqueItems: true }).length, 1);
  assert.equal(validateSchema({ a: 1 }, { $ref: "#/definitions/x", definitions: { x: { type: "object", required: ["b"] } } }).length, 1);
  const dc = STARTER_SCHEMAS.find((s) => s.id === "docker-compose")?.schema as Value;
  assert.equal(validateYaml("services:\n  web:\n    image: nginx\n    restart: sometimes\n", { schema: dc }).docs[0].schemaErrors.length, 1);
  const oa = STARTER_SCHEMAS.find((s) => s.id === "openapi-root")?.schema as Value;
  assert.equal(validateYaml("openapi: 3.0\ninfo:\n  title: T\n  version: '1'\npaths: {}\n", { schema: oa }).docs[0].schemaErrors.length, 1, "an unquoted 3.0 is a number, not the required string");
});

test("empty and comment-only documents are null; unicode and emoji keys survive", () => {
  assert.equal(ok("# only a comment\n"), null);
  assert.deepEqual(ok("\u00fc\u00f1\u00ee: 1\n\ud83d\ude00: two\n"), { "\u00fc\u00f1\u00ee": 1, "\ud83d\ude00": "two" });
  assert.deepEqual(ok("a: 1\r\nb: 2\r\n"), { a: 1, b: 2 });
});
