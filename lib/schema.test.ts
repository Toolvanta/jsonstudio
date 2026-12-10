import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSchema, detectFormat, formatError, generateExample, inferSchema, propertyTable, validate } from "./schema.ts";
import { parseJson, toValue, type JValue } from "./json.ts";

const v = (s: string): JValue => {
  const r = parseJson(s);
  assert.ok(r.ok);
  return toValue(r.node);
};

test("inference snapshot for mixed samples", () => {
  const s = inferSchema([v('{"id":1,"name":"Ada","score":1.5,"tags":["a"],"ok":true,"n":null,"when":"2024-01-02T03:04:05Z"}')]);
  assert.deepEqual(s, {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    properties: {
      id: { type: "integer" },
      name: { type: "string" },
      score: { type: "number" },
      tags: { type: "array", items: { type: "string" } },
      ok: { type: "boolean" },
      n: { type: "null" },
      when: { type: "string", format: "date-time" },
    },
    required: ["id", "name", "score", "tags", "ok", "n", "when"],
  });
});

test("merging samples makes missing keys optional and widens types", () => {
  const s = inferSchema([v('{"a":1,"b":"x"}'), v('{"a":2.5,"c":true}')]) as { required: string[]; properties: Record<string, { type: string }> };
  assert.deepEqual(s.required, ["a"]);
  assert.equal(s.properties.a.type, "number");
  assert.ok("b" in s.properties && "c" in s.properties);
});

test("options: required none, additionalProperties, nullable, drafts", () => {
  const sample = v('{"a":"x","b":null,"c":[1,"s"],"d":[]}');
  const none = inferSchema([sample], { required: "none", additionalProperties: false, draft: "07" }) as Record<string, unknown>;
  assert.equal(none.required, undefined);
  assert.equal(none.additionalProperties, false);
  assert.equal(none.$schema, "http://json-schema.org/draft-07/schema#");
  const p = (none.properties as Record<string, Record<string, unknown>>);
  assert.deepEqual(p.c.items, { type: ["integer", "string"] });
  assert.deepEqual(p.d.items, {});
  const nul = inferSchema([v('[{"a":"x"},{"a":null}]')]) as { items: { properties: { a: unknown } } };
  assert.deepEqual(nul.items.properties.a, { type: ["string", "null"] });
  const any = inferSchema([v('[{"a":"x"},{"a":null}]')], { nullable: "anyOf" }) as { items: { properties: { a: unknown } } };
  assert.deepEqual(any.items.properties.a, { anyOf: [{ type: "string" }, { type: "null" }] });
});

test("heterogeneous arrays use anyOf", () => {
  const s = inferSchema([v('{"x":[1,{"a":1}]}')]) as { properties: { x: { items: { anyOf: unknown[] } } } };
  assert.equal(s.properties.x.items.anyOf.length, 2);
});

test("format and enum detection", () => {
  assert.equal(detectFormat("a@b.co"), "email");
  assert.equal(detectFormat("3fa85f64-5717-4562-b3fc-2c963f66afa6"), "uuid");
  assert.equal(detectFormat("https://x.io/a"), "uri");
  assert.equal(detectFormat("10.0.0.1"), "ipv4");
  assert.equal(detectFormat("2024-02-03"), "date");
  assert.equal(detectFormat("hello"), null);
  const rows = Array.from({ length: 8 }, (_, i) => ({ status: i % 2 ? "open" : "closed", email: `u${i}@x.com` }));
  const s = inferSchema([rows as JValue], { detectEnums: true }) as { items: { properties: Record<string, Record<string, unknown>> } };
  assert.deepEqual(s.items.properties.status.enum, ["closed", "open"]);
  assert.equal(s.items.properties.email.format, "email");
  const off = inferSchema([rows as JValue], { detectFormats: false }) as { items: { properties: Record<string, Record<string, unknown>> } };
  assert.equal(off.items.properties.email.format, undefined);
});

test("$defs extraction for repeated shapes", () => {
  const s = inferSchema([v('{"home":{"street":"a","zip":"1"},"work":{"street":"b","zip":"2"},"other":{"q":1}}')], { extractDefs: true }) as Record<string, unknown>;
  const defs = s.$defs as Record<string, unknown>;
  assert.ok(defs);
  assert.equal(Object.keys(defs).length, 1);
  const props = s.properties as Record<string, { $ref?: string }>;
  assert.equal(props.home.$ref, props.work.$ref);
  assert.ok(props.home.$ref?.startsWith("#/$defs/"));
  // a validator resolves the refs
  assert.ok(validate(s as JValue, v('{"home":{"street":"a","zip":"1"},"work":{"street":"b","zip":"2"},"other":{"q":1}}')).valid);
});

test("inferred schema validates its own samples", () => {
  const sample = v('{"a":[{"b":1,"c":"x"},{"b":2}],"d":{"e":null}}');
  const s = inferSchema([sample]);
  assert.ok(validate(s, sample).valid);
  assert.deepEqual(checkSchema(s), []);
});

test("validator catches type/required/enum/pattern/min/max with pointers", () => {
  const schema = v(`{
    "type":"object","required":["name","items"],
    "properties":{
      "name":{"type":"string","minLength":2,"pattern":"^[A-Z]"},
      "role":{"enum":["admin","user"]},
      "items":{"type":"array","items":{"type":"object","properties":{"age":{"type":"integer","minimum":0,"maximum":150}}}}
    },
    "additionalProperties":false}`);
  const doc = v('{"name":"a","role":"guest","items":[{"age":1},{"age":2},{"age":-3},{"age":"x"}],"extra":1}');
  const r = validate(schema, doc);
  assert.ok(!r.valid);
  const msgs = r.errors.map((e) => `${e.instancePath}|${e.keyword}`).sort();
  assert.deepEqual(msgs, ["|additionalProperties", "/items/2/age|minimum", "/items/3/age|type", "/name|minLength", "/name|pattern", "/role|enum"].sort());
  const age = r.errors.find((e) => e.instancePath === "/items/2/age")!;
  assert.equal(formatError(age), "/items/2/age must be >= 0");
  const missing = validate(schema, v("{}"));
  assert.ok(missing.errors.some((e) => e.keyword === "required" && /'name'/.test(e.message)));
});

test("oneOf, anyOf, not, if/then/else, const, uniqueItems, multipleOf, contains", () => {
  assert.ok(!validate(v('{"oneOf":[{"type":"integer"},{"minimum":0}]}'), 5).valid, "matches both");
  assert.ok(validate(v('{"oneOf":[{"type":"integer"},{"type":"string"}]}'), 5).valid);
  assert.ok(!validate(v('{"oneOf":[{"type":"integer"},{"type":"string"}]}'), true).valid);
  assert.ok(validate(v('{"anyOf":[{"type":"integer"},{"type":"string"}]}'), "x").valid);
  assert.ok(!validate(v('{"not":{"type":"string"}}'), "x").valid);
  const cond = v('{"if":{"properties":{"k":{"const":"a"}}},"then":{"required":["x"]},"else":{"required":["y"]}}');
  assert.ok(validate(cond, v('{"k":"a","x":1}')).valid);
  assert.ok(!validate(cond, v('{"k":"b","x":1}')).valid);
  assert.ok(!validate(v('{"uniqueItems":true}'), v("[1,2,1]")).valid);
  assert.ok(!validate(v('{"multipleOf":0.1}'), 0.35).valid);
  assert.ok(validate(v('{"multipleOf":0.1}'), 0.3).valid);
  assert.ok(!validate(v('{"contains":{"const":3}}'), v("[1,2]")).valid);
  assert.ok(validate(v('{"prefixItems":[{"type":"string"},{"type":"integer"}],"items":false}'), v('["a",1]')).valid);
  assert.ok(!validate(v('{"prefixItems":[{"type":"string"}],"items":false}'), v('["a",1]')).valid);
});

test("big integers validate as integers", () => {
  assert.ok(validate(v('{"type":"integer"}'), v("12345678901234567890")).valid);
});

test("format assertion", () => {
  const s = v('{"properties":{"e":{"format":"email"},"d":{"format":"date"}}}');
  assert.ok(validate(s, v('{"e":"a@b.co","d":"2024-02-29"}')).valid);
  const r = validate(s, v('{"e":"nope","d":"2024-02-30"}'));
  assert.equal(r.errors.length, 2);
});

test("local $ref, $defs and recursion", () => {
  const s = v('{"$defs":{"node":{"type":"object","properties":{"v":{"type":"integer"},"next":{"$ref":"#/$defs/node"}}}},"$ref":"#/$defs/node"}');
  assert.ok(validate(s, v('{"v":1,"next":{"v":2,"next":{"v":3}}}')).valid);
  const bad = validate(s, v('{"v":1,"next":{"v":"x"}}'));
  assert.equal(bad.errors[0].instancePath, "/next/v");
});

test("remote $ref is not fetched and is reported; definitions box resolves it", () => {
  const s = v('{"properties":{"a":{"$ref":"https://example.com/address.json"}}}');
  const r = validate(s, v('{"a":{"zip":1}}'));
  assert.deepEqual(r.unresolved, ["https://example.com/address.json"]);
  const def = v('{"$id":"https://example.com/address.json","type":"object","properties":{"zip":{"type":"string"}}}');
  const r2 = validate(s, v('{"a":{"zip":1}}'), { definitions: def });
  assert.deepEqual(r2.unresolved, []);
  assert.equal(r2.errors[0].instancePath, "/a/zip");
});

test("invalid schemas are reported, not thrown", () => {
  const bad = v('{"type":"strin","required":"a","minimum":"x","pattern":"(","properties":{"a":{"enum":[]}}}');
  const issues = checkSchema(bad);
  assert.ok(issues.length >= 5);
  const r = validate(v('{"pattern":"("}'), "x");
  assert.ok(r.schemaIssues.length > 0);
  assert.ok(checkSchema(v("5")).length > 0);
});

test("example generator output validates", () => {
  const schema = v(`{"type":"object","required":["id","email"],"properties":{
    "id":{"type":"integer","minimum":10,"maximum":20},"email":{"type":"string","format":"email"},
    "tags":{"type":"array","items":{"type":"string","minLength":3},"minItems":2},
    "kind":{"enum":["a","b"]},"when":{"type":"string","format":"date-time"},"ref":{"$ref":"#/$defs/p"}},
    "$defs":{"p":{"type":"object","properties":{"x":{"type":"number","minimum":1,"maximum":2}}}}}`);
  for (let seed = 1; seed < 20; seed++) {
    const ex = generateExample(schema, seed);
    const r = validate(schema, ex);
    assert.ok(r.valid, JSON.stringify(r.errors));
  }
});

test("property table", () => {
  const s = inferSchema([v('{"a":{"b":[1]},"c":"x"}')]);
  const rows = propertyTable(s);
  assert.deepEqual(
    rows.map((r) => [r.path, r.type, r.required]),
    [
      ["a", "object", true],
      ["a.b", "array of integer", true],
      ["a.b[]", "integer", true],
      ["c", "string", true],
    ],
  );
});
