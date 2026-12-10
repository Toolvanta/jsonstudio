import { test } from "node:test";
import assert from "node:assert/strict";
import { CONVERT_DEFAULTS, convert, detectFormat, parseAs, parseQuery, stringifyQuery, writeAs, type Format } from "./convert.ts";
import { csvToValue, detectDelimiter, parseCsvRows, uniqueHeaders, valueToCsv } from "./csv.ts";
import { parseJson, stringifyJson } from "./json.ts";
import { deepEqual, type Value } from "./types.ts";

const O = CONVERT_DEFAULTS;

const CANONICAL: Value = {
  name: "Widget",
  price: 9.5,
  tags: ["a", "b"],
  active: true,
  nested: { x: 1, y: { z: "deep" } },
  list: [
    { id: 1, label: "one" },
    { id: 2, label: "two" },
  ],
};

function parseOk(format: Format, text: string, opts = O): Value {
  const r = parseAs(format, text, opts);
  assert.ok(r.ok, `parse ${format} failed: ${JSON.stringify(r)}`);
  return r.value;
}
function writeOk(format: Format, v: Value, opts = O): string {
  const r = writeAs(format, v, opts);
  assert.ok(r.ok, `write ${format} failed: ${JSON.stringify(r)}`);
  return r.text;
}

test("lossless formats round-trip the canonical document through every pair", () => {
  const lossless: Format[] = ["json", "yaml", "toml"];
  for (const a of lossless) {
    for (const b of lossless) {
      const text = writeOk(a, CANONICAL);
      const mid = writeOk(b, parseOk(a, text));
      assert.ok(deepEqual(parseOk(b, mid), CANONICAL), `${a} -> ${b}`);
    }
  }
});

test("XML round-trips with arrays, attributes and text", () => {
  const v: Value = { root: { "@_id": "7", name: "A", item: ["x", "y"], note: { "@_lang": "en", "#text": "hi" } } };
  const xml = writeOk("xml", v);
  assert.ok(xml.includes('<root id="7">'));
  assert.ok(xml.includes('<note lang="en">hi</note>'));
  assert.deepEqual(parseOk("xml", xml), v);
});

test("YAML and JSON via query string and env", () => {
  const q = parseQuery("a=1&b[x]=2&c[]=3&c[]=4&d=hello+world", true);
  assert.ok(q.ok);
  assert.deepEqual(q.value, { a: 1, b: { x: 2 }, c: [3, 4], d: "hello world" });
  const s = stringifyQuery({ a: "x y", c: [1, 2], o: { k: "v" } });
  assert.ok(s.ok);
  assert.equal(s.text, "a=x%20y&c%5B%5D=1&c%5B%5D=2&o%5Bk%5D=v");
  assert.deepEqual(parseOk("env", writeOk("env", { A: "1", B: "two words" })), { A: "1", B: "two words" });
});

test("JSON parser reports line and column and big numbers stay strings", () => {
  const bad = parseJson('{\n  "a": 1,\n  "b": ,\n}');
  assert.ok(!bad.ok);
  assert.equal(bad.error.line, 3);
  assert.equal(bad.error.column, 8);
  const trailing = parseJson('{"a":1,}');
  assert.ok(!trailing.ok);
  assert.match(trailing.error.message, /Trailing comma/);
  const big = parseJson('{"id": 12345678901234567890, "ok": 12}');
  assert.ok(big.ok);
  assert.deepEqual(big.value, { id: "12345678901234567890", ok: 12 });
  assert.equal(big.warnings.length, 1);
  assert.ok(!parseJson("").ok);
  assert.ok(!parseJson("{'a':1}").ok);
  assert.equal(stringifyJson({ a: [1] }, "min"), '{"a":[1]}');
  assert.equal(stringifyJson({ a: 1 }, "tab"), '{\n\t"a": 1\n}');
});

test("CSV: quotes, embedded newlines, doubled quotes, BOM and CRLF", () => {
  const r = parseCsvRows('\ufeffname,note\r\n"Smith, J","He said ""hi""\nthere"\r\nplain,x\r\n');
  assert.ok(r.ok);
  assert.deepEqual(r.rows, [
    ["name", "note"],
    ["Smith, J", 'He said "hi"\nthere'],
    ["plain", "x"],
  ]);
});

test("CSV: semicolon and tab delimiters are detected", () => {
  assert.equal(detectDelimiter("a;b;c\n1;2;3\n"), ";");
  assert.equal(detectDelimiter("a\tb\n1\t2\n"), "\t");
  assert.equal(detectDelimiter("a|b|c\n1|2|3"), "|");
  assert.equal(detectDelimiter('"a;b",c\n1,2'), ",");
  assert.deepEqual(parseOk("csv", "a;b\n1;2"), [{ a: 1, b: 2 }]);
});

test("CSV: ragged rows warn with the row number and duplicate headers are suffixed", () => {
  const r = csvToValue("a,b,c\n1,2\n1,2,3,4\n", { delimiter: ",", header: true, infer: false, unflattenSep: "" });
  assert.ok(r.ok);
  assert.ok(r.warnings.some((w) => w.includes("Row 2")));
  assert.deepEqual(r.value, [
    { a: "1", b: "2", c: "" },
    { a: "1", b: "2", c: "3" },
  ]);
  assert.deepEqual(uniqueHeaders(["id", "id", "id", ""]).headers, ["id", "id_2", "id_3", "column_4"]);
});

test("CSV: unterminated quote reports the opening line and column", () => {
  const r = parseCsvRows('a,b\n1,"oops\n2,3');
  assert.ok(!r.ok);
  assert.equal(r.error.line, 2);
  assert.equal(r.error.column, 3);
});

test("CSV: type inference toggle, arrays of arrays, unflatten", () => {
  const text = "id,ok,v,date,big\n1,true,,2024-01-05,12345678901234567890\n";
  const inferred = parseOk("csv", text) as Value[];
  assert.deepEqual(inferred[0], { id: 1, ok: true, v: null, date: "2024-01-05", big: "12345678901234567890" });
  const plain = parseOk("csv", text, { ...O, csvInfer: false }) as Value[];
  assert.deepEqual(plain[0], { id: "1", ok: "true", v: "", date: "2024-01-05", big: "12345678901234567890" });
  assert.deepEqual(parseOk("csv", "1,2\n3,4", { ...O, csvHeader: false }), [[1, 2], [3, 4]]);
  assert.deepEqual(parseOk("csv", "user.name,user.city\nA,B", { ...O, csvUnflatten: true }), [{ user: { name: "A", city: "B" } }]);
});

test("CSV writer: flattening, JSON cells, quoting, eol, BOM and formula guard", () => {
  const data: Value = [{ a: 1, u: { n: "x,y", t: [1, 2] } }];
  assert.equal(valueToCsv(data).text, 'a,u.n,u.t.0,u.t.1\n1,"x,y",1,2\n');
  assert.equal(valueToCsv(data, { nested: "json" }).text, 'a,u\n1,"{""n"":""x,y"",""t"":[1,2]}"\n');
  assert.equal(valueToCsv([{ a: "q" }], { quoteAll: true, eol: "crlf" }).text, '"a"\r\n"q"\r\n');
  assert.ok(valueToCsv([{ a: 1 }], { bom: true }).text.charCodeAt(0) === 0xfeff);
  const guarded = valueToCsv([{ a: "=SUM(A1)", b: "+1", c: "-x", d: "@cmd", e: "ok", f: -5 }], { formulaGuard: true });
  assert.equal(guarded.text, "a,b,c,d,e,f\n'=SUM(A1),'+1,'-x,'@cmd,ok,-5\n");
  assert.equal(valueToCsv([{ a: "=1" }]).text, "a\n=1\n");
  assert.equal(valueToCsv([[1, "a b"], [2]]).text, "1,a b\n2,\n");
  assert.equal(valueToCsv([{ a: 1 }, { b: 2 }]).text, "a,b\n1,\n,2\n");
  assert.equal(valueToCsv([{ a: "x;y" }], { delimiter: ";" }).text, 'a\n"x;y"\n');
  assert.ok(valueToCsv({ a: 1 }).warnings.some((w) => w.includes("single CSV row")));
});

test("YAML 1.1 versus 1.2 booleans (Norway problem) and octal", () => {
  const y = "country: NO\nflag: yes\nmode: 010\nreal: true\n";
  assert.deepEqual(parseOk("yaml", y), { country: "NO", flag: "yes", mode: 10, real: true });
  assert.deepEqual(parseOk("yaml", y, { ...O, yamlVersion: "1.1" }), { country: false, flag: true, mode: 8, real: true });
  // Writing always quotes strings that a 1.1 parser would read as booleans.
  assert.match(writeOk("yaml", { country: "NO" }), /country: 'NO'/);
});

test("YAML alias bomb is rejected, small aliases expand", () => {
  const lines = ["a: &a [x,x,x,x,x,x,x,x,x]"];
  let prev = "a";
  for (let i = 0; i < 9; i++) {
    const n = String.fromCharCode(98 + i);
    lines.push(`${n}: &${n} [${Array(9).fill("*" + prev).join(",")}]`);
    prev = n;
  }
  const r = parseAs("yaml", lines.join("\n"));
  assert.ok(!r.ok);
  assert.match(r.error.message, /Alias expansion/);
  assert.deepEqual(parseOk("yaml", "base: &b {k: 1}\ncopy: *b\nmerged:\n  <<: *b\n  z: 2\n"), { base: { k: 1 }, copy: { k: 1 }, merged: { k: 1, z: 2 } });
});

test("XML to JSON mapping: attributes, text, arrays, empty elements, CDATA, entities", () => {
  const xml = '<r a="1"><i>x</i><i>y</i><e/><t k="v">text</t><c><![CDATA[<raw>&]]></c><m>a &amp; b &#65;</m></r>';
  assert.deepEqual(parseOk("xml", xml), { r: { "@_a": "1", i: ["x", "y"], e: "", t: { "@_k": "v", "#text": "text" }, c: "<raw>&", m: "a & b A" } });
  assert.deepEqual(parseOk("xml", '<r a="1">x</r>', { ...O, xmlAttrPrefix: "_", xmlTextKey: "$" }), { r: { _a: "1", $: "x" } });
  assert.deepEqual(parseOk("xml", "<r><n>12</n><b>true</b></r>", { ...O, xmlInfer: true }), { r: { n: 12, b: true } });
});

test("XML writer: root name, item name, declaration and invalid names", () => {
  assert.equal(writeOk("xml", [1, 2], { ...O, xmlDeclaration: false, xmlRoot: "list", xmlItemName: "n" }), "<list>\n  <n>1</n>\n  <n>2</n>\n</list>\n");
  const r = writeAs("xml", { a: 1, b: 2 }, { ...O, xmlRoot: "doc" });
  assert.ok(r.ok);
  assert.ok(r.text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<doc>'));
  const bad = writeAs("xml", { "1 bad name": "x" }, { ...O, xmlDeclaration: false });
  assert.ok(bad.ok);
  assert.ok(bad.text.includes("<_1_bad_name>x</_1_bad_name>"));
  assert.ok(bad.warnings.length > 0);
});

test("TOML null warning, top-level array wrapping and the drop/empty options", () => {
  const dropped = writeAs("toml", { a: 1, b: null, c: [1, null] });
  assert.ok(dropped.ok);
  assert.equal(dropped.text, "a = 1\nc = [1]\n");
  assert.ok(dropped.warnings.some((w) => w.includes("no null")));
  const empty = writeAs("toml", { a: null }, { ...O, tomlNulls: "empty" });
  assert.ok(empty.ok);
  assert.equal(empty.text, 'a = ""\n');
  const wrapped = writeAs("toml", [1, 2]);
  assert.ok(wrapped.ok);
  assert.equal(wrapped.text, "data = [1, 2]\n");
  assert.ok(wrapped.warnings.length === 1);
  const inline = writeAs("toml", { t: { a: 1, b: { c: 2 } }, arr: [{ x: 1 }] }, { ...O, tomlInline: true });
  assert.ok(inline.ok);
  assert.equal(inline.text, "t = { a = 1, b = { c = 2 } }\narr = [{ x = 1 }]\n");
});

test("conversion warnings list what is lost", () => {
  const r = convert({ from: "yaml", to: "json", text: "# note\na: &x 1\nb: *x\n", options: O });
  assert.ok(r.ok);
  assert.ok(r.losses.some((l) => l.includes("comments")));
  assert.ok(r.losses.some((l) => l.includes("anchors")));
  const x = convert({ from: "xml", to: "json", text: '<a id="1"/>', options: O });
  assert.ok(x.ok && x.losses.some((l) => l.includes("attributes")));
  const c = convert({ from: "json", to: "csv", text: '[{"a":{"b":1}}]', options: O });
  assert.ok(c.ok && c.losses.some((l) => l.includes("flat")));
  assert.ok(c.ok && c.preview?.columns[0].name === "a");
});

test("round trip check reports differences", () => {
  const same = convert({ from: "json", to: "yaml", text: JSON.stringify(CANONICAL), options: O, roundTrip: true });
  assert.ok(same.ok && same.roundTrip?.identical);
  const lossy = convert({ from: "json", to: "csv", text: '[{"a":1,"b":{"c":2}}]', options: O, roundTrip: true });
  assert.ok(lossy.ok && lossy.roundTrip && !lossy.roundTrip.identical && lossy.roundTrip.differences.length > 0);
});

test("errors carry stage and position", () => {
  const r = convert({ from: "json", to: "yaml", text: '{"a": }', options: O });
  assert.ok(!r.ok && r.stage === "input" && r.error.line === 1);
  const t = convert({ from: "json", to: "query", text: "[1]", options: O });
  assert.ok(!t.ok && t.stage === "output");
});

test("format auto-detect", () => {
  assert.equal(detectFormat('{"a":1}'), "json");
  assert.equal(detectFormat("[1,2]"), "json");
  assert.equal(detectFormat("<a><b/></a>"), "xml");
  assert.equal(detectFormat("a: 1\nb:\n  - x\n"), "yaml");
  assert.equal(detectFormat('[server]\nhost = "x"\nport = 80\n'), "toml");
  assert.equal(detectFormat("DB_HOST=localhost\nDB_PORT=5432\n"), "env");
  assert.equal(detectFormat("a=1&b=2"), "query");
  assert.equal(detectFormat("a,b\n1,2\n3,4\n"), "csv");
  assert.equal(detectFormat("a\tb\n1\t2\n"), "tsv");
  assert.equal(detectFormat("   "), null);
});

test("big inputs convert (worker path uses the same function)", () => {
  const rows = Array.from({ length: 20000 }, (_, i) => ({ id: i, name: `n${i}`, tags: ["a", "b"] }));
  const r = convert({ from: "json", to: "yaml", text: JSON.stringify(rows), options: O });
  assert.ok(r.ok);
  const back = convert({ from: "yaml", to: "json", text: r.text, options: { ...O, jsonIndent: "min" } });
  assert.ok(back.ok);
  assert.equal(back.text, JSON.stringify(rows));
});
