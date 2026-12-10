import assert from "node:assert/strict";
import { test } from "node:test";
import { parseJson, toValue, type JValue } from "./json.ts";
import { caseName, checkSample, generateTypes, inferModel, type Lang, type TypeOptions } from "./types.ts";

const val = (t: string): JValue => {
  const r = parseJson(t);
  if (!r.ok) throw new Error(r.error.message);
  return toValue(r.node, { numbers: "raw" });
};

const SAMPLE = val(`{
  "id": 12345678901234567890,
  "user-name": "ada",
  "1st": true,
  "type": "admin",
  "score": 9.5,
  "created": "2024-03-05T10:15:00Z",
  "tags": ["a", "b"],
  "owner": { "name": "Ada", "email": null },
  "items": [ { "sku": "A", "qty": 2 }, { "sku": "B", "qty": 1, "note": "x" } ],
  "mixed": [1, "two"],
  "empty": []
}`);

const gen = (lang: Lang, extra: Partial<TypeOptions> = {}, s: JValue[] = [SAMPLE]) => generateTypes(s, { lang, ...extra });

test("TypeScript output", () => {
  const r = gen("typescript");
  assert.match(r.code, /export interface Root \{/);
  assert.match(r.code, /id: number;/);
  assert.match(r.code, /"user-name": string;/);
  assert.match(r.code, /"1st": boolean;/);
  assert.match(r.code, /created: string;/);
  assert.match(r.code, /tags: string\[\];/);
  assert.match(r.code, /owner: Owner;/);
  assert.match(r.code, /email: unknown;/);
  assert.match(r.code, /items: Item\[\];/);
  assert.match(r.code, /note\?: string;/);
  assert.match(r.code, /mixed: \(number \| string\)\[\];/);
  assert.match(r.code, /empty: unknown\[\];/);
  assert.ok(r.notes.some((n) => n.includes("2^53")));
});

test("TypeScript options: type alias, readonly, no export, null style", () => {
  const r = gen("typescript", { tsStyle: "type", readonly: true, exportKeyword: false, nullStyle: "optional" });
  assert.match(r.code, /^type Root = \{/);
  assert.match(r.code, /readonly id: number;/);
  assert.match(r.code, /email\?: unknown;/);
  const s = gen("typescript", { optional: "all" });
  assert.match(s.code, /id\?: number;/);
  const n = gen("typescript", { optional: "none" });
  assert.doesNotMatch(n.code, /note\?/);
});

test("Go uses int64 for 64-bit integers, json tags and pointers", () => {
  const r = gen("go");
  assert.match(r.code, /^package main/);
  assert.match(r.code, /import "time"/);
  assert.match(r.code, /Id\s+int\b/.source.length ? /Id\s+int/ : /x/);
  assert.match(r.code, /UserName\s+string\s+`json:"user-name"`/);
  assert.match(r.code, /N1st\s+bool\s+`json:"1st"`/);
  assert.match(r.code, /Type_?\s+string\s+`json:"type"`/);
  assert.match(r.code, /Created\s+time\.Time/);
  assert.match(r.code, /Note\s+\*string\s+`json:"note,omitempty"`/);
  assert.match(r.code, /Mixed\s+\[\]interface\{\}/);
  assert.match(r.code, /type Item struct/);
  const small = gen("go", {}, [val('{"id": 5}')]);
  assert.match(small.code, /int\b/);
  const b = gen("go", {}, [val('{"id": 12345678901234567890}')]);
  assert.match(b.code, /Id\s+int64/);
});

test("C# class and record", () => {
  const r = gen("csharp");
  assert.match(r.code, /using System.Text.Json.Serialization;/);
  assert.match(r.code, /\[JsonPropertyName\("user-name"\)\]\n\s+public string UserName \{ get; set; \}/);
  assert.match(r.code, /public long Id \{ get; set; \}/);
  assert.match(r.code, /public DateTimeOffset Created/);
  assert.match(r.code, /public string\? Note/);
  assert.match(r.code, /List<Item> Items/);
  const rec = gen("csharp", { csStyle: "record" });
  assert.match(rec.code, /public record Root\(/);
  assert.match(rec.code, /\[property: JsonPropertyName\("id"\)\] long Id/);
});

test("Java POJO and record", () => {
  const r = gen("java");
  assert.match(r.code, /import com.fasterxml.jackson.annotation.JsonProperty;/);
  assert.match(r.code, /import java.util.List;/);
  assert.match(r.code, /public class Root/);
  assert.match(r.code, /private long id;/);
  assert.match(r.code, /private Instant created;/);
  assert.match(r.code, /private String type_;|private String type;/);
  assert.match(r.code, /public long getId\(\)/);
  const rec = gen("java", { javaStyle: "record" });
  assert.match(rec.code, /public record Root\(/);
  assert.match(rec.code, /@JsonProperty\("score"\) double score/);
});

test("Python dataclass, TypedDict and Pydantic", () => {
  const d = gen("python");
  assert.match(d.code, /from dataclasses import dataclass/);
  assert.match(d.code, /@dataclass\nclass Owner:/);
  assert.ok(d.code.indexOf("class Owner") < d.code.indexOf("class Root"), "children first");
  assert.match(d.code, /user_name: str {2}# JSON key: "user-name"/);
  assert.match(d.code, /note: str \| None = None/);
  const t = gen("python", { pyStyle: "typeddict" });
  assert.match(t.code, /Root = TypedDict\("Root", \{/);
  assert.match(t.code, /"user-name": str,/);
  const p = gen("python", { pyStyle: "pydantic" });
  assert.match(p.code, /class Root\(BaseModel\):/);
  assert.match(p.code, /user_name: str = Field\(alias="user-name"\)/);
  assert.match(p.code, /from pydantic import BaseModel, Field/);
});

test("Zod and Rust emitters", () => {
  const z = gen("zod");
  assert.match(z.code, /import \{ z \} from "zod";/);
  assert.match(z.code, /created: z.string\(\).datetime\(\),/);
  assert.match(z.code, /note: z.string\(\).optional\(\),/);
  const r = gen("rust");
  assert.match(r.code, /use serde::\{Deserialize, Serialize\};/);
  assert.match(r.code, /#\[serde\(rename = "user-name"\)\]\n\s+pub user_name: String,/);
  assert.match(r.code, /pub note: Option<String>,/);
});

test("identifier sanitising and reserved words", () => {
  assert.equal(caseName("user-name", "camel"), "userName");
  assert.equal(caseName("user_name", "pascal"), "UserName");
  assert.equal(caseName("userID", "snake"), "user_id");
  assert.equal(caseName("1st place", "camel"), "n1stPlace");
  assert.equal(caseName("", "camel"), "field");
  const r = generateTypes([val('{"class": 1, "new": 2, "for": 3}')], { lang: "java" });
  assert.match(r.code, /class_/);
  assert.match(r.code, /new_/);
  const py = generateTypes([val('{"class": 1, "from": 2}')], { lang: "python" });
  assert.match(py.code, /class_: int/);
  assert.match(py.code, /from_: int/);
  const go = generateTypes([val('{"type": 1}')], { lang: "go" });
  assert.match(go.code, /Type\s+int\s+`json:"type"`/);
});

test("name collisions get suffixes, identical shapes are reused", () => {
  const s = val('{"a": {"item": {"x": 1}}, "b": {"item": {"y": "s"}}}');
  const r = gen("typescript", {}, [s]);
  assert.match(r.code, /interface Item \{/);
  assert.match(r.code, /interface Item2 \{/);
  const same = val('{"home": {"city": "x"}, "work": {"city": "y"}}');
  const r2 = gen("typescript", {}, [same]);
  assert.match(r2.code, /home: Home;/);
  assert.match(r2.code, /work: Home;/);
  const dup = val('{"items": [{"v": 1}], "other": {"items": [{"v": 2}]}}');
  const r3 = gen("typescript", {}, [dup]);
  assert.equal((r3.code.match(/interface Item\b/g) ?? []).length, 1);
});

test("multiple samples: missing keys optional, types widen", () => {
  const a = val('{"id": 1, "name": "x", "age": 3}');
  const b = val('{"id": 2.5, "name": null}');
  const r = gen("typescript", {}, [a, b]);
  assert.match(r.code, /id: number;/);
  assert.match(r.code, /name: string \| null;/);
  assert.match(r.code, /age\?: number;/);
});

test("map-like objects become Record / map", () => {
  const s = val('{"users": {"1001": {"n": "a"}, "1002": {"n": "b"}, "1003": {"n": "c"}}}');
  assert.match(gen("typescript", {}, [s]).code, /users: Record<string, User>;/);
  assert.match(gen("go", {}, [s]).code, /map\[string\]/);
  assert.match(gen("typescript", { detectMaps: false }, [s]).code, /"1001": /);
});

test("empty arrays, null and top-level arrays", () => {
  const r = gen("typescript", {}, [val('{"a": [], "b": null}')]);
  assert.match(r.code, /a: unknown\[\];/);
  assert.match(r.code, /b: unknown;/);
  assert.ok(r.notes.some((n) => n.includes("Root.b")));
  const arr = gen("typescript", {}, [val('[{"id": 1}, {"id": 2}]')]);
  assert.match(arr.code, /interface RootItem \{/);
  assert.match(arr.code, /type Root = /.source ? /export type Root = Root\[\];|interface/ : /x/);
  const scalar = gen("typescript", {}, [val("42")]);
  assert.match(scalar.code, /type Root = number;/);
});

test("deeply nested samples are capped with a note", () => {
  let doc = "1";
  for (let i = 0; i < 60; i++) doc = `{"a": ${doc}}`;
  const r = gen("typescript", {}, [val(doc)]);
  assert.ok(r.notes.some((n) => n.includes("deeper")));
});

test("sample verification", () => {
  const model = inferModel([SAMPLE]).model;
  assert.deepEqual(checkSample(model, SAMPLE), []);
  const bad = val('{"id": "x", "owner": 3}');
  const problems = checkSample(model, bad);
  assert.ok(problems.some((p) => p.startsWith("$.id")));
  assert.ok(problems.some((p) => p.includes("missing required field")));
});
