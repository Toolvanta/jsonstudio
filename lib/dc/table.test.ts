import { test } from "node:test";
import assert from "node:assert/strict";
import { detectInput, escapeLatex, escapeMarkdownCell, parseTable, removeEmpty, renderTable, sortByColumn, transpose, trimCells, type Table } from "./table.ts";
import { parseToml } from "./toml.ts";

function table(text: string, kind: Parameters<typeof parseTable>[1] = "auto"): Table {
  const r = parseTable(text, kind);
  assert.ok(r.ok, JSON.stringify(r));
  return r.table;
}

test("TSV paste from a spreadsheet, ragged rows padded with a notice", () => {
  const r = parseTable("Name\tQty\nApple\t3\nPear\n", "auto");
  assert.ok(r.ok);
  assert.equal(r.detected, "tsv");
  assert.deepEqual(r.table.rows, [["Name", "Qty"], ["Apple", "3"], ["Pear", ""]]);
  assert.ok(r.warnings.some((w) => w.includes("padded")));
  assert.ok(!parseTable("   ").ok);
});

test("input detection and CSV / JSON / HTML / Markdown parsing", () => {
  assert.equal(detectInput("<table><tr><td>1</td></tr></table>"), "html");
  assert.equal(detectInput('[{"a":1}]'), "json");
  assert.equal(detectInput("| a | b |\n|---|---|\n| 1 | 2 |"), "markdown");
  assert.deepEqual(table('a,b\n"x, y",2').rows, [["a", "b"], ["x, y", "2"]]);
  assert.deepEqual(table('[{"a":1,"b":"x"},{"a":2}]').rows, [["a", "b"], ["1", "x"], ["2", ""]]);
  const bad = parseTable("[{", "json");
  assert.ok(!bad.ok && /line 1/.test(bad.message));
  const html = table("<table><thead><tr><th>H1</th><th>H2</th></tr></thead><tbody><tr><td>a &amp; b</td><td>x<br>y <b>bold</b></td></tr></tbody></table>");
  assert.deepEqual(html.rows, [["H1", "H2"], ["a & b", "x\ny bold"]]);
  assert.equal(html.header, true);
  const span = parseTable("<table><tr><td colspan=2>wide</td></tr><tr><td>a</td><td>b</td></tr></table>", "html");
  assert.ok(span.ok && span.table.rows[0].length === 2 && span.warnings.some((w) => w.includes("Merged")));
  const md = table("| Name | Qty |\n|:---|---:|\n| a \\| b | 2 |");
  assert.deepEqual(md.rows, [["Name", "Qty"], ["a | b", "2"]]);
  assert.deepEqual(md.aligns, ["left", "right"]);
});

test("markdown output: padded, compact, alignment row and escaping", () => {
  const t: Table = { rows: [["Name", "Qty"], ["a|b", "10"]], header: true, aligns: ["left", "right"] };
  assert.equal(renderTable(t, "markdown").text, "| Name | Qty |\n| ---- | --: |\n| a\\|b |  10 |");
  assert.equal(renderTable(t, "markdown", { mdPadded: false }).text, "| Name | Qty |\n| --- | --: |\n| a\\|b | 10 |");
  const c: Table = { ...t, aligns: ["center", "left"] };
  assert.ok(renderTable(c, "markdown").text.split("\n")[1].startsWith("| :--: |"));
  assert.equal(escapeMarkdownCell("a|b\nc"), "a\\|b<br>c");
});

test("markdown <-> html round trip", () => {
  const src = "| A | B |\n| :-- | --: |\n| 1 | 2 |\n| x | y |";
  const html = renderTable(table(src), "html").text;
  const back = renderTable(table(html), "markdown", { mdPadded: false }).text;
  assert.deepEqual(table(back).rows, table(src).rows);
  assert.ok(html.includes("<thead>") && html.includes('<th scope="col">A</th>'));
  assert.ok(html.includes("text-align: right"));
});

test("html output options and escaping", () => {
  const t: Table = { rows: [["<h>", 'a"b & c'], ["1", "2"]], header: true, aligns: ["left", "left"] };
  const h = renderTable(t, "html", { htmlClass: "tbl", htmlSections: false, htmlInlineStyles: true }).text;
  assert.ok(h.startsWith('<table class="tbl" style='));
  assert.ok(h.includes("&lt;h&gt;") && h.includes("a&quot;b &amp; c"));
  assert.ok(!h.includes("<tbody>"));
});

test("latex output: special characters, booktabs, caption and notes", () => {
  assert.equal(escapeLatex("50% & $5_a #1 {x} ~ ^ \\"), "50\\% \\& \\$5\\_a \\#1 \\{x\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}");
  const t: Table = { rows: [["Item", "Cost"], ["A_b", "5%"]], header: true, aligns: ["left", "right"] };
  const r = renderTable(t, "latex", { latexCaption: "Costs", latexLabel: "tab costs" });
  assert.ok(r.text.includes("\\begin{tabular}{lr}"));
  assert.ok(r.text.includes("\\toprule") && r.text.includes("\\midrule") && r.text.includes("\\bottomrule"));
  assert.ok(r.text.includes("A\\_b & 5\\% \\\\"));
  assert.ok(r.text.includes("\\caption{Costs}") && r.text.includes("\\label{tab-costs}"));
  assert.ok(r.notes.some((n) => n.includes("booktabs")));
  const plain = renderTable(t, "latex", { latexBooktabs: false }).text;
  assert.ok(plain.includes("{|l|r|}") && plain.includes("\\hline"));
  const wide: Table = { rows: [Array.from({ length: 10 }, (_, i) => `c${i}`)], header: true, aligns: Array(10).fill("left") };
  assert.ok(renderTable(wide, "latex").notes.some((n) => n.includes("Wide")));
  const uni: Table = { rows: [["h"], ["caf\u00e9"]], header: true, aligns: ["left"] };
  assert.ok(renderTable(uni, "latex").notes.some((n) => n.includes("inputenc")));
});

test("other targets: csv, tsv, json, sql, mediawiki, rst", () => {
  const t: Table = { rows: [["id", "name"], ["1", "O'Neil"], ["2", ""]], header: true, aligns: ["left", "left"] };
  assert.equal(renderTable(t, "csv").text, "id,name\n1,O'Neil\n2,");
  assert.equal(renderTable(t, "tsv").text, "id\tname\n1\tO'Neil\n2\t");
  assert.deepEqual(JSON.parse(renderTable(t, "json").text), [{ id: "1", name: "O'Neil" }, { id: "2", name: "" }]);
  assert.deepEqual(JSON.parse(renderTable(t, "json", { jsonAsObjects: false }).text)[0], ["id", "name"]);
  assert.equal(renderTable(t, "sql", { sqlTable: "people" }).text, "INSERT INTO people (id, name) VALUES (1, 'O''Neil');\nINSERT INTO people (id, name) VALUES (2, NULL);");
  assert.equal(renderTable(t, "mediawiki").text, '{| class="wikitable"\n! id !! name\n|-\n| 1 || O\'Neil\n|-\n| 2 || \n|}');
  const rst = renderTable(t, "rst").text.split("\n");
  assert.equal(rst[0], "+-----+--------+");
  assert.equal(rst[1], "| id  | name   |");
  assert.equal(rst[2], "+=====+========+");
  assert.equal(rst[3], "| 1   | O'Neil |");
});

test("transforms: transpose, trim, sort, remove empty", () => {
  const t: Table = { rows: [["n", "v"], [" b ", "10"], ["a", "9"], ["", ""]], header: true, aligns: ["left", "left"] };
  assert.deepEqual(transpose(t).rows, [["n", " b ", "a", ""], ["v", "10", "9", ""]]);
  assert.deepEqual(trimCells(t).rows[1], ["b", "10"]);
  assert.deepEqual(sortByColumn(t, 1).rows.map((r) => r[1]), ["v", "", "9", "10"]);
  assert.deepEqual(sortByColumn(t, 1, true).rows.map((r) => r[1]), ["v", "10", "9", ""]);
  assert.equal(removeEmpty(t).rows.length, 3);
});

test("TOML parser: tables, array tables, inline tables, strings, numbers and errors", () => {
  const src = [
    "# c",
    'title = "T" # trailing',
    "n = 1_000",
    "f = 3.5e2",
    "h = 0xFF",
    "b = true",
    "d = 2024-01-05T10:00:00Z",
    "arr = [1, 2,",
    "  3]",
    "lit = 'C:\\path'",
    'ml = """',
    "a",
    'b"""',
    "inl = { x = 1, y.z = 2 }",
    "a.b.c = 1",
    "[server]",
    'host = "h"',
    "[server.tls]",
    "on = true",
    "[[items]]",
    "id = 1",
    "[[items]]",
    "id = 2",
  ].join("\n");
  const r = parseToml(src);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(r.value, {
    title: "T",
    n: 1000,
    f: 350,
    h: 255,
    b: true,
    d: "2024-01-05T10:00:00Z",
    arr: [1, 2, 3],
    lit: "C:\\path",
    ml: 'a\nb',
    inl: { x: 1, y: { z: 2 } },
    a: { b: { c: 1 } },
    server: { host: "h", tls: { on: true } },
    items: [{ id: 1 }, { id: 2 }],
  });
  const dup = parseToml("a = 1\na = 2");
  assert.ok(!dup.ok && dup.error.line === 2);
  const bad = parseToml("a = \nb = 1");
  assert.ok(!bad.ok && bad.error.line === 1);
  const unterminated = parseToml('a = "x');
  assert.ok(!unterminated.ok && /Unterminated/.test(unterminated.error.message));
  const redefined = parseToml("[a]\nx = 1\n[a]\ny = 2");
  assert.ok(!redefined.ok && redefined.error.line === 3);
  assert.ok(!parseToml("a = 1 b = 2").ok);
});
