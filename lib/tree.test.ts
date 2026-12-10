import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJson, toJsonPath, type JNode } from "./json.ts";
import { expandToLevel, flattenTree, nodeText, preview, searchTree } from "./tree.ts";
import { sortRows, tableFromNode, tableToCsv } from "./table.ts";

const node = (t: string): JNode => {
  const r = parseJson(t);
  if (!r.ok) throw new Error(r.error.message);
  return r.node;
};

const DOC = node('{"users":[{"id":1,"name":"Ada","tags":["x","y"]},{"id":2,"name":"Bob"}],"meta":{"count":2,"big":12345678901234567890}}');

test("collapsed root shows one row; expanding reveals children in order", () => {
  assert.equal(flattenTree(DOC, new Set()).length, 1);
  const { set } = expandToLevel(DOC, 2);
  const rows = flattenTree(DOC, set);
  assert.deepEqual(
    rows.map((r) => r.label),
    [null, "users", 0, 1, "meta", "count", "big"],
  );
  assert.equal(rows[1].childCount, 2);
  assert.equal(rows[2].open, false);
  assert.equal(toJsonPath(rows[2].path), "$.users[0]");
});

test("expand all and level limits", () => {
  const all = expandToLevel(DOC, 99);
  assert.equal(flattenTree(DOC, all.set).length, 14);
  const capped = expandToLevel(DOC, 99, 2);
  assert.equal(capped.capped, true);
  assert.equal(capped.set.size, 2);
});

test("tree search by key, value and path with ancestors forced open", () => {
  const byKey = searchTree(DOC, "name");
  assert.equal(byKey.count, 2);
  const rows = flattenTree(DOC, new Set(), byKey.filter);
  assert.deepEqual(
    rows.map((r) => r.label),
    [null, "users", 0, "name", 1, "name"],
  );
  assert.equal(searchTree(DOC, "ada").count, 1);
  assert.equal(searchTree(DOC, "ada", { values: false }).count, 0);
  assert.equal(searchTree(DOC, "users[1]", { paths: true, keys: false, values: false }).count, 3);
  assert.equal(searchTree(DOC, "").count, 0);
  assert.equal(searchTree(DOC, "1", { maxMatches: 1 }).truncated, true);
});

test("node text keeps big numbers; preview of scalars and containers", () => {
  const big = (DOC.entries as NonNullable<JNode["entries"]>)[1].value;
  assert.match(nodeText(big), /12345678901234567890/);
  assert.equal(preview(DOC), "{2}");
  assert.equal(preview(node("[1,2,3]")), "[3]");
  assert.equal(preview(node('"x"')), '"x"');
});

test("deep documents flatten without recursion", () => {
  const depth = 3000;
  const doc = node("[".repeat(depth) + "]".repeat(depth));
  const { set } = expandToLevel(doc, depth + 1);
  assert.equal(flattenTree(doc, set).length, depth);
});

test("table from array of objects, union of columns, sort and CSV", () => {
  const t = tableFromNode(node('[{"a":2,"b":"x,y"},{"a":10,"c":null},{"a":1,"b":"q\\"z","d":[1]}]'));
  assert.ok(t);
  assert.deepEqual(t.columns, ["a", "b", "c", "d"]);
  assert.equal(t.rows[1][1].kind, "missing");
  assert.equal(t.rows[2][3].text, "[1]");
  const asc = sortRows(t.rows, 0, "asc").map((r) => r[0].text);
  assert.deepEqual(asc, ["1", "2", "10"]);
  const desc = sortRows(t.rows, 1, "desc").map((r) => r[1].kind);
  assert.equal(desc[2], "missing");
  const csv = tableToCsv(t);
  assert.equal(csv.split("\r\n")[0], "a,b,c,d");
  assert.match(csv, /"x,y"/);
  assert.match(csv, /"q""z"/);
  assert.equal(tableFromNode(node("[1,2]")), null);
  assert.equal(tableFromNode(node("{}")), null);
  assert.equal(tableFromNode(node("[]")), null);
});

test("nodeAtPath resolves keys and indexes", async () => {
  const { nodeAtPath } = await import("./tree.ts");
  const n = nodeAtPath(DOC, ["users", 1, "name"]);
  assert.ok(n);
  assert.equal(n.raw, '"Bob"');
  assert.equal(nodeAtPath(DOC, ["users", 5]), null);
  assert.equal(nodeAtPath(DOC, ["meta", "nope"]), null);
  assert.equal(nodeAtPath(DOC, []), DOC);
  assert.equal(nodeAtPath(DOC, ["users", "1"])?.kind, "object");
});
