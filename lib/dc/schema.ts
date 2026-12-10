import { deepEqual, hasKey, isObj, typeOf, type Value } from "./types.ts";

export type SchemaError = { path: string; message: string };

type Schema = { [key: string]: Value };

const MAX_ERRORS = 100;

function typeMatches(v: Value, t: string): boolean {
  switch (t) {
    case "null":
      return v === null;
    case "boolean":
      return typeof v === "boolean";
    case "string":
      return typeof v === "string";
    case "number":
      return typeof v === "number";
    case "integer":
      return typeof v === "number" && Number.isInteger(v);
    case "array":
      return Array.isArray(v);
    case "object":
      return isObj(v);
    default:
      return true;
  }
}

function resolveRef(root: Schema, ref: string): Schema | null {
  if (!ref.startsWith("#")) return null;
  let cur: Value = root;
  for (const part of ref.slice(1).split("/").filter(Boolean)) {
    const key = part.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(cur)) cur = cur[Number(key)] ?? null;
    else if (isObj(cur) && hasKey(cur, key)) cur = cur[key];
    else return null;
  }
  return isObj(cur) ? cur : null;
}

function check(value: Value, schema: Value, path: string, root: Schema, errors: SchemaError[], depth: number): void {
  if (errors.length >= MAX_ERRORS || depth > 60) return;
  if (schema === true || schema === undefined) return;
  if (schema === false) {
    errors.push({ path, message: "No value is allowed here" });
    return;
  }
  if (!isObj(schema)) return;
  const s = schema;
  const add = (message: string) => errors.push({ path, message });

  if (typeof s.$ref === "string") {
    const target = resolveRef(root, s.$ref);
    if (target) check(value, target, path, root, errors, depth + 1);
    return;
  }
  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
    if (!types.some((t) => typeMatches(value, t))) {
      add(`Expected ${types.join(" or ")} but found ${typeOf(value)}`);
      return;
    }
  }
  if (Array.isArray(s.enum) && !s.enum.some((e) => deepEqual(e, value))) add(`Must be one of: ${s.enum.map((e) => JSON.stringify(e)).join(", ")}`);
  if (hasKey(s, "const") && !deepEqual(s.const, value)) add(`Must equal ${JSON.stringify(s.const)}`);

  if (typeof value === "number") {
    if (typeof s.minimum === "number" && value < s.minimum) add(`Must be at least ${s.minimum}`);
    if (typeof s.maximum === "number" && value > s.maximum) add(`Must be at most ${s.maximum}`);
    if (typeof s.exclusiveMinimum === "number" && value <= s.exclusiveMinimum) add(`Must be greater than ${s.exclusiveMinimum}`);
    if (typeof s.exclusiveMaximum === "number" && value >= s.exclusiveMaximum) add(`Must be less than ${s.exclusiveMaximum}`);
    if (typeof s.multipleOf === "number" && s.multipleOf > 0 && Math.abs(value / s.multipleOf - Math.round(value / s.multipleOf)) > 1e-9) add(`Must be a multiple of ${s.multipleOf}`);
  }
  if (typeof value === "string") {
    if (typeof s.minLength === "number" && [...value].length < s.minLength) add(`Must be at least ${s.minLength} characters`);
    if (typeof s.maxLength === "number" && [...value].length > s.maxLength) add(`Must be at most ${s.maxLength} characters`);
    if (typeof s.pattern === "string") {
      try {
        if (!new RegExp(s.pattern, "u").test(value)) add(`Does not match the pattern ${s.pattern}`);
      } catch {
        /* an invalid pattern in the schema is ignored */
      }
    }
  }
  if (Array.isArray(value)) {
    if (typeof s.minItems === "number" && value.length < s.minItems) add(`Needs at least ${s.minItems} item${s.minItems === 1 ? "" : "s"}`);
    if (typeof s.maxItems === "number" && value.length > s.maxItems) add(`Allows at most ${s.maxItems} item${s.maxItems === 1 ? "" : "s"}`);
    if (s.uniqueItems === true && value.some((a, i) => value.some((b, j) => j > i && deepEqual(a, b)))) add("Items must be unique");
    if (Array.isArray(s.items)) s.items.forEach((sub, i) => i < value.length && check(value[i], sub, `${path}/${i}`, root, errors, depth + 1));
    else if (s.items !== undefined) value.forEach((x, i) => check(x, s.items as Value, `${path}/${i}`, root, errors, depth + 1));
  }
  if (isObj(value)) {
    if (Array.isArray(s.required)) for (const k of s.required) if (typeof k === "string" && !hasKey(value, k)) add(`Missing required property "${k}"`);
    const props = isObj(s.properties as Value) ? (s.properties as Schema) : {};
    const patterns = isObj(s.patternProperties as Value) ? (s.patternProperties as Schema) : {};
    for (const [k, v] of Object.entries(value)) {
      let matched = false;
      if (hasKey(props, k)) {
        matched = true;
        check(v, props[k], `${path}/${k}`, root, errors, depth + 1);
      }
      for (const [pat, sub] of Object.entries(patterns)) {
        try {
          if (new RegExp(pat, "u").test(k)) {
            matched = true;
            check(v, sub, `${path}/${k}`, root, errors, depth + 1);
          }
        } catch {
          /* ignore invalid pattern */
        }
      }
      if (!matched && s.additionalProperties === false) errors.push({ path: `${path}/${k}`, message: `Unexpected property "${k}"` });
      else if (!matched && isObj(s.additionalProperties as Value)) check(v, s.additionalProperties as Value, `${path}/${k}`, root, errors, depth + 1);
    }
    if (typeof s.minProperties === "number" && Object.keys(value).length < s.minProperties) add(`Needs at least ${s.minProperties} properties`);
  }
  if (Array.isArray(s.allOf)) for (const sub of s.allOf) check(value, sub, path, root, errors, depth + 1);
  if (Array.isArray(s.anyOf)) {
    const ok = s.anyOf.some((sub) => {
      const e: SchemaError[] = [];
      check(value, sub, path, root, e, depth + 1);
      return e.length === 0;
    });
    if (!ok) add("Does not match any of the allowed shapes (anyOf)");
  }
  if (Array.isArray(s.oneOf)) {
    const n = s.oneOf.filter((sub) => {
      const e: SchemaError[] = [];
      check(value, sub, path, root, e, depth + 1);
      return e.length === 0;
    }).length;
    if (n !== 1) add(n === 0 ? "Does not match any of the allowed shapes (oneOf)" : "Matches more than one of the allowed shapes (oneOf)");
  }
  if (s.not !== undefined) {
    const e: SchemaError[] = [];
    check(value, s.not, path, root, e, depth + 1);
    if (e.length === 0) add("Must not match the excluded shape (not)");
  }
  if (s.if !== undefined) {
    const e: SchemaError[] = [];
    check(value, s.if, path, root, e, depth + 1);
    if (e.length === 0 && s.then !== undefined) check(value, s.then, path, root, errors, depth + 1);
    if (e.length > 0 && s.else !== undefined) check(value, s.else, path, root, errors, depth + 1);
  }
}

/** Validates a value against a JSON Schema (draft-07 core subset). Paths are JSON-pointer-like ("/a/0/b"). */
export function validateSchema(value: Value, schema: Value): SchemaError[] {
  const errors: SchemaError[] = [];
  check(value, schema, "", isObj(schema) ? schema : {}, errors, 0);
  return errors;
}

/* ---------- bundled offline starter schemas (deliberately small) ---------- */

export const STARTER_SCHEMAS: { id: string; label: string; schema: Value }[] = [
  {
    id: "github-actions",
    label: "GitHub Actions workflow",
    schema: {
      type: "object",
      required: ["on", "jobs"],
      properties: {
        name: { type: "string" },
        on: { type: ["string", "array", "object"] },
        env: { type: "object" },
        permissions: { type: ["string", "object"] },
        jobs: {
          type: "object",
          minProperties: 1,
          additionalProperties: {
            type: "object",
            properties: {
              name: { type: "string" },
              "runs-on": { type: ["string", "array", "object"] },
              needs: { type: ["string", "array"] },
              if: { type: ["string", "boolean"] },
              steps: {
                type: "array",
                items: {
                  type: "object",
                  properties: { name: { type: "string" }, uses: { type: "string" }, run: { type: "string" }, with: { type: "object" }, env: { type: "object" }, id: { type: "string" } },
                  not: { required: ["uses", "run"] },
                },
              },
            },
          },
        },
      },
    },
  },
  {
    id: "docker-compose",
    label: "docker-compose file",
    schema: {
      type: "object",
      properties: {
        version: { type: ["string", "number"] },
        name: { type: "string" },
        services: {
          type: "object",
          additionalProperties: {
            type: "object",
            properties: {
              image: { type: "string" },
              build: { type: ["string", "object"] },
              command: { type: ["string", "array"] },
              ports: { type: "array", items: { type: ["string", "number", "object"] } },
              environment: { type: ["object", "array"] },
              volumes: { type: "array" },
              depends_on: { type: ["array", "object"] },
              restart: { enum: ["no", "always", "on-failure", "unless-stopped"] },
            },
          },
        },
        volumes: { type: ["object", "null"] },
        networks: { type: ["object", "null"] },
      },
      anyOf: [{ required: ["services"] }, { required: ["include"] }],
    },
  },
  {
    id: "openapi-root",
    label: "OpenAPI 3.0 root",
    schema: {
      type: "object",
      required: ["openapi", "info", "paths"],
      properties: {
        openapi: { type: "string", pattern: "^3\\.[01]\\.\\d+$" },
        info: { type: "object", required: ["title", "version"], properties: { title: { type: "string" }, version: { type: "string" }, description: { type: "string" } } },
        servers: { type: "array", items: { type: "object", required: ["url"], properties: { url: { type: "string" } } } },
        paths: { type: "object" },
        components: { type: "object" },
        tags: { type: "array", items: { type: "object", required: ["name"] } },
      },
    },
  },
];
