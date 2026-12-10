// JSON Schema: inference from samples, an eval-free validator, a schema sanity checker, an example
// generator and a property table. No network: remote $ref values must be supplied in the definitions box.
import { deepEqual } from "./diff.ts";
import { JsonNum, stringifyValue, toPointer, type JValue } from "./json.ts";

type Obj = { [k: string]: JValue };
const isObj = (v: JValue | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof JsonNum);
const has = (o: Obj, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export type Draft = "2020-12" | "2019-09" | "07";

export const DRAFT_URIS: Record<Draft, string> = {
  "2020-12": "https://json-schema.org/draft/2020-12/schema",
  "2019-09": "https://json-schema.org/draft/2019-09/schema",
  "07": "http://json-schema.org/draft-07/schema#",
};

/* ====================== inference ====================== */

export interface InferOptions {
  draft?: Draft;
  /** "all": a key is required when every sample object has it; "none": nothing is required. */
  required?: "all" | "none";
  detectFormats?: boolean;
  /** true / false sets additionalProperties on objects; undefined leaves it out. */
  additionalProperties?: boolean;
  detectEnums?: boolean;
  nullable?: "type-array" | "anyOf";
  extractDefs?: boolean;
  title?: string;
}

interface Shape {
  types: Map<string, number>;
  props: Map<string, Shape>;
  objCount: number;
  propSeen: Map<string, number>;
  items: Shape | null;
  strs: Map<string, number> | null;
  strCount: number;
  fmt: Map<string, number>;
}

const newShape = (): Shape => ({ types: new Map(), props: new Map(), objCount: 0, propSeen: new Map(), items: null, strs: new Map(), strCount: 0, fmt: new Map() });

const FORMATS: [string, RegExp][] = [
  ["date-time", /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})$/],
  ["date", /^\d{4}-\d{2}-\d{2}$/],
  ["time", /^\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})?$/],
  ["uuid", /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/],
  ["email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/],
  ["uri", /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s/?#]+[^\s]*$/],
  ["ipv4", /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/],
];

export function detectFormat(s: string): string | null {
  for (const [name, re] of FORMATS) if (re.test(s)) return name;
  return null;
}

function observe(shape: Shape, v: JValue, depth: number): void {
  let t: string;
  if (v === null) t = "null";
  else if (typeof v === "string") t = "string";
  else if (typeof v === "boolean") t = "boolean";
  else if (typeof v === "bigint") t = "integer";
  else if (typeof v === "number") t = Number.isInteger(v) ? "integer" : "number";
  else if (v instanceof JsonNum) t = /^-?\d+$/.test(v.raw) ? "integer" : "number";
  else if (Array.isArray(v)) t = "array";
  else t = "object";
  shape.types.set(t, (shape.types.get(t) ?? 0) + 1);
  if (depth > 60) return;
  if (t === "string") {
    shape.strCount++;
    const s = v as string;
    const f = detectFormat(s);
    if (f) shape.fmt.set(f, (shape.fmt.get(f) ?? 0) + 1);
    if (shape.strs) {
      shape.strs.set(s, (shape.strs.get(s) ?? 0) + 1);
      if (shape.strs.size > 30) shape.strs = null;
    }
  } else if (t === "array") {
    if (!shape.items) shape.items = newShape();
    for (const el of v as JValue[]) observe(shape.items, el, depth + 1);
  } else if (t === "object") {
    shape.objCount++;
    for (const k of Object.keys(v as Obj)) {
      let p = shape.props.get(k);
      if (!p) {
        p = newShape();
        shape.props.set(k, p);
      }
      shape.propSeen.set(k, (shape.propSeen.get(k) ?? 0) + 1);
      observe(p, (v as Obj)[k], depth + 1);
    }
  }
}

function render(shape: Shape, o: Required<Pick<InferOptions, "required" | "detectFormats" | "detectEnums" | "nullable">> & InferOptions): Obj {
  const types = [...shape.types.keys()];
  const nonNull = types.filter((t) => t !== "null");
  const hasNull = types.includes("null");
  const schemas: Obj[] = [];
  const kinds = new Set(nonNull);
  if (kinds.has("integer") && kinds.has("number")) kinds.delete("integer");
  for (const t of kinds) {
    if (t === "object") {
      const s: Obj = { type: "object" };
      const props: Obj = {};
      for (const [k, p] of shape.props) props[k] = render(p, o);
      s.properties = props;
      if (o.required === "all") {
        const req = [...shape.props.keys()].filter((k) => shape.propSeen.get(k) === shape.objCount);
        if (req.length) s.required = req;
      }
      if (o.additionalProperties !== undefined) s.additionalProperties = o.additionalProperties;
      schemas.push(s);
    } else if (t === "array") {
      schemas.push({ type: "array", items: shape.items && shape.items.types.size ? render(shape.items, o) : {} });
    } else if (t === "string") {
      const s: Obj = { type: "string" };
      if (o.detectFormats && shape.strCount > 0) {
        for (const [f, c] of shape.fmt) {
          if (c === shape.strCount) {
            s.format = f;
            break;
          }
        }
      }
      if (o.detectEnums && shape.strs && !s.format) {
        const distinct = shape.strs.size;
        if (shape.strCount >= 5 && distinct <= 8 && distinct * 2 <= shape.strCount) s.enum = [...shape.strs.keys()].sort();
      }
      schemas.push(s);
    } else schemas.push({ type: t });
  }
  let result: Obj;
  if (schemas.length === 0) result = hasNull ? { type: "null" } : {};
  else if (schemas.length === 1) result = schemas[0];
  else if (schemas.every((s) => Object.keys(s).length === 1)) result = { type: schemas.map((s) => s.type as string) };
  else result = { anyOf: schemas };
  if (schemas.length > 0 && hasNull) {
    if (o.nullable === "type-array" && schemas.length === 1) {
      const t = schemas[0].type;
      result = { ...schemas[0], type: [t as string, "null"] };
      if (Array.isArray(result.enum)) result.enum = [...(result.enum as JValue[]), null];
    } else if (o.nullable === "type-array" && Array.isArray(result.type)) {
      result = { type: [...(result.type as string[]), "null"] };
    } else if (Array.isArray(result.anyOf)) {
      result = { anyOf: [...(result.anyOf as JValue[]), { type: "null" }] };
    } else result = { anyOf: [result, { type: "null" }] };
  }
  return result;
}

const pascal = (s: string) =>
  s
    .replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : ""))
    .replace(/^./, (c) => c.toUpperCase()) || "Item";

const singular = (s: string) => (/ies$/i.test(s) ? s.replace(/ies$/i, "y") : /ses$/i.test(s) ? s.slice(0, -2) : /s$/i.test(s) && s.length > 3 ? s.slice(0, -1) : s);

function canon(v: JValue): string {
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (isObj(v)) {
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  }
  return stringifyValue(v, 0);
}

/** Replace repeated object shapes (>= 2 identical occurrences) with $ref to $defs / definitions. */
export function extractDefs(schema: Obj, draft: Draft): Obj {
  const counts = new Map<string, number>();
  const isCandidate = (s: JValue): s is Obj => isObj(s) && s.type === "object" && isObj(s.properties) && Object.keys(s.properties).length > 0;
  const count = (s: JValue) => {
    if (Array.isArray(s)) return s.forEach(count);
    if (!isObj(s)) return;
    if (isCandidate(s)) counts.set(canon(s), (counts.get(canon(s)) ?? 0) + 1);
    for (const k of Object.keys(s)) count(s[k]);
  };
  count(schema);
  const defsKey = draft === "07" ? "definitions" : "$defs";
  const defs: Obj = {};
  const names = new Map<string, string>();
  const nameFor = (key: string, hint: string) => {
    const base = pascal(singular(hint));
    let name = base;
    let i = 2;
    while (Object.values(defs).length && has(defs, name) && canon(defs[name]) !== key) name = base + i++;
    return name;
  };
  const rewrite = (s: JValue, hint: string, isRoot: boolean): JValue => {
    if (Array.isArray(s)) return s.map((x) => rewrite(x, hint, false));
    if (!isObj(s)) return s;
    const out: Obj = {};
    for (const k of Object.keys(s)) {
      const child = s[k];
      if (k === "properties" && isObj(child)) {
        const p: Obj = {};
        for (const pk of Object.keys(child)) p[pk] = rewrite(child[pk], pk, false);
        out[k] = p;
      } else if (k === "items") out[k] = rewrite(child, hint, false);
      else out[k] = rewrite(child, hint, false);
    }
    if (!isRoot && isCandidate(s)) {
      const key = canon(s);
      if ((counts.get(key) ?? 0) >= 2) {
        let name = names.get(key);
        if (!name) {
          name = nameFor(key, hint);
          names.set(key, name);
          defs[name] = out;
        }
        return { $ref: `#/${defsKey}/${name}` };
      }
    }
    return out;
  };
  const rewritten = rewrite(schema, "Root", true) as Obj;
  if (!Object.keys(defs).length) return schema;
  return { ...rewritten, [defsKey]: defs };
}

export function inferSchema(samples: JValue[], options: InferOptions = {}): Obj {
  const o = {
    required: options.required ?? "all",
    detectFormats: options.detectFormats ?? true,
    detectEnums: options.detectEnums ?? false,
    nullable: options.nullable ?? "type-array",
    ...options,
  };
  const draft = options.draft ?? "2020-12";
  const shape = newShape();
  for (const s of samples) observe(shape, s, 0);
  const body = render(shape, o);
  let schema: Obj = { $schema: DRAFT_URIS[draft] };
  if (options.title) schema.title = options.title;
  schema = { ...schema, ...body };
  if (options.extractDefs) schema = extractDefs(schema, draft);
  return schema;
}

/* ====================== validation ====================== */

export interface SchemaError {
  /** JSON pointer into the document, "" for the root. */
  instancePath: string;
  /** JSON pointer into the schema. */
  schemaPath: string;
  keyword: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: SchemaError[];
  /** $ref values that could not be resolved offline. */
  unresolved: string[];
  /** Problems inside the schema itself (e.g. an invalid regular expression). */
  schemaIssues: string[];
  unsupported: string[];
}

export interface ValidateOptions {
  /** Extra schemas for remote $ref: an object with $id, an array of such, or a {url: schema} map. */
  definitions?: JValue;
  assertFormats?: boolean;
  maxErrors?: number;
}

type Sch = Obj | boolean;

const IPV6 = /^(([0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(([0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::(([0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?)$/i;
const FORMAT_CHECKS: Record<string, (s: string) => boolean> = {
  "date-time": (s) => /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.test(s) && !Number.isNaN(Date.parse(s.replace(" ", "T"))),
  date: (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s),
  time: (s) => /^\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.test(s),
  email: (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s),
  uuid: (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s),
  uri: (s) => /^[a-zA-Z][a-zA-Z0-9+.-]*:[^\s]*$/.test(s),
  ipv4: (s) => /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/.test(s),
  ipv6: (s) => IPV6.test(s),
  hostname: (s) => /^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(s),
  regex: (s) => {
    try {
      new RegExp(s, "u");
      return true;
    } catch {
      return false;
    }
  },
};

const UNSUPPORTED = ["unevaluatedProperties", "unevaluatedItems", "$dynamicRef", "$recursiveRef", "contentSchema"];

export function typeOf(v: JValue): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return "boolean";
  if (typeof v === "string") return "string";
  if (typeof v === "bigint") return "integer";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  if (v instanceof JsonNum) return /^-?\d+(\.0+)?([eE]\+?0+)?$/.test(v.raw) || Number.isInteger(Number(v.raw)) ? "integer" : "number";
  return Array.isArray(v) ? "array" : "object";
}

const isNumeric = (v: JValue): v is number | bigint | JsonNum => typeof v === "number" || typeof v === "bigint" || v instanceof JsonNum;
const num = (v: JValue): number => (v instanceof JsonNum ? Number(v.raw) : Number(v));

export function validate(schema: JValue, doc: JValue, options: ValidateOptions = {}): ValidationResult {
  const maxErrors = options.maxErrors ?? 500;
  const registry = new Map<string, Obj>();
  const unresolved = new Set<string>();
  const schemaIssues = new Set<string>();
  const unsupported = new Set<string>();
  const regexCache = new Map<string, RegExp | null>();

  const register = (s: JValue) => {
    if (isObj(s)) {
      if (typeof s.$id === "string") registry.set(s.$id.replace(/#$/, ""), s);
      if (typeof s.id === "string") registry.set(s.id.replace(/#$/, ""), s);
    }
  };
  const defs = options.definitions;
  if (Array.isArray(defs)) defs.forEach(register);
  else if (isObj(defs)) {
    if (typeof defs.$id === "string") register(defs);
    else
      for (const k of Object.keys(defs)) {
        const sub = defs[k];
        if (isObj(sub)) {
          registry.set(k.replace(/#$/, ""), sub);
          register(sub);
        }
      }
  }
  // $id'd subschemas of the root
  const collectIds = (s: JValue, depth: number) => {
    if (depth > 50) return;
    if (Array.isArray(s)) return s.forEach((x) => collectIds(x, depth + 1));
    if (!isObj(s)) return;
    register(s);
    for (const k of Object.keys(s)) collectIds(s[k], depth + 1);
  };
  collectIds(schema, 0);

  const rootSchema = schema as Sch;

  const getRegex = (p: string): RegExp | null => {
    if (regexCache.has(p)) return regexCache.get(p)!;
    let re: RegExp | null = null;
    try {
      re = new RegExp(p, "u");
    } catch {
      schemaIssues.add(`Invalid regular expression "${p}" (JavaScript syntax)`);
    }
    regexCache.set(p, re);
    return re;
  };

  const byPointer = (root: JValue, frag: string): JValue | undefined => {
    let cur: JValue = root;
    const segs = frag === "" ? [] : frag.slice(1).split("/").map((s) => decodeURIComponent(s).replace(/~1/g, "/").replace(/~0/g, "~"));
    for (const s of segs) {
      if (Array.isArray(cur) && /^\d+$/.test(s)) cur = cur[Number(s)];
      else if (isObj(cur) && has(cur, s)) cur = cur[s];
      else return undefined;
    }
    return cur;
  };

  const findAnchor = (root: JValue, name: string, depth = 0): Obj | undefined => {
    if (depth > 50) return undefined;
    if (Array.isArray(root)) {
      for (const x of root) {
        const r = findAnchor(x, name, depth + 1);
        if (r) return r;
      }
    } else if (isObj(root)) {
      if (root.$anchor === name || root.$id === `#${name}`) return root;
      for (const k of Object.keys(root)) {
        const r = findAnchor(root[k], name, depth + 1);
        if (r) return r;
      }
    }
    return undefined;
  };

  const resolveRef = (ref: string, base: Sch): Sch | undefined => {
    const hashAt = ref.indexOf("#");
    const urlPart = hashAt === -1 ? ref : ref.slice(0, hashAt);
    const frag = hashAt === -1 ? "" : ref.slice(hashAt + 1);
    let root: JValue | undefined;
    if (urlPart === "") root = base as JValue;
    else {
      root = registry.get(urlPart);
      if (!root) {
        for (const [k, v] of registry) {
          if (k.endsWith("/" + urlPart) || urlPart.endsWith("/" + k) || k.split("/").pop() === urlPart.split("/").pop()) {
            root = v;
            break;
          }
        }
      }
    }
    if (root === undefined) return undefined;
    if (frag === "") return root as Sch;
    if (frag.startsWith("/")) return byPointer(root, frag) as Sch | undefined;
    return findAnchor(root, frag);
  };

  const errors: SchemaError[] = [];
  let full = false;

  const run = (sch: Sch, inst: JValue, ip: string, sp: string, out: SchemaError[], base: Sch, depth: number): void => {
    if (full) return;
    const add = (keyword: string, message: string, spSuffix = keyword) => {
      out.push({ instancePath: ip, schemaPath: `${sp}/${spSuffix}`, keyword, message });
      if (out === errors && errors.length >= maxErrors) full = true;
    };
    if (sch === true) return;
    if (sch === false) {
      add("false schema", "is not allowed (schema is false)", "");
      return;
    }
    if (!isObj(sch)) return;
    if (depth > 200) {
      schemaIssues.add("Schema recursion is too deep (cyclic $ref without data progress?)");
      return;
    }
    for (const u of UNSUPPORTED) if (has(sch, u)) unsupported.add(u);
    const t = typeOf(inst);

    if (typeof sch.$ref === "string") {
      const target = resolveRef(sch.$ref, base);
      if (target === undefined) {
        unresolved.add(sch.$ref);
      } else {
        const newBase = isObj(target) && typeof target.$id === "string" && !sch.$ref.startsWith("#") ? target : base;
        run(target, inst, ip, `${sp}/$ref`, out, newBase, depth + 1);
      }
    }

    if (has(sch, "type")) {
      const types = (Array.isArray(sch.type) ? sch.type : [sch.type]) as string[];
      const ok = types.some((x) => x === t || (x === "number" && t === "integer"));
      if (!ok) add("type", `must be ${types.join(" or ")} (got ${t})`);
    }
    if (Array.isArray(sch.enum) && !sch.enum.some((e) => deepEqual(e, inst))) {
      add("enum", `must be one of ${sch.enum.map((e) => stringifyValue(e, 0)).join(", ")}`);
    }
    if (has(sch, "const") && !deepEqual(sch.const, inst)) add("const", `must equal ${stringifyValue(sch.const, 0)}`);

    if (isNumeric(inst)) {
      const n = num(inst);
      if (isNumeric(sch.minimum) && n < num(sch.minimum)) add("minimum", `must be >= ${num(sch.minimum)}`);
      if (isNumeric(sch.maximum) && n > num(sch.maximum)) add("maximum", `must be <= ${num(sch.maximum)}`);
      if (isNumeric(sch.exclusiveMinimum) && n <= num(sch.exclusiveMinimum)) add("exclusiveMinimum", `must be > ${num(sch.exclusiveMinimum)}`);
      if (isNumeric(sch.exclusiveMaximum) && n >= num(sch.exclusiveMaximum)) add("exclusiveMaximum", `must be < ${num(sch.exclusiveMaximum)}`);
      if (sch.exclusiveMinimum === true && isNumeric(sch.minimum) && n === num(sch.minimum)) add("exclusiveMinimum", `must be > ${num(sch.minimum)}`);
      if (sch.exclusiveMaximum === true && isNumeric(sch.maximum) && n === num(sch.maximum)) add("exclusiveMaximum", `must be < ${num(sch.maximum)}`);
      if (isNumeric(sch.multipleOf) && num(sch.multipleOf) > 0) {
        const q = n / num(sch.multipleOf);
        if (Math.abs(q - Math.round(q)) > 1e-9) add("multipleOf", `must be a multiple of ${num(sch.multipleOf)}`);
      }
    }
    if (typeof inst === "string") {
      const len = [...inst].length;
      if (isNumeric(sch.minLength) && len < num(sch.minLength)) add("minLength", `must have at least ${num(sch.minLength)} characters`);
      if (isNumeric(sch.maxLength) && len > num(sch.maxLength)) add("maxLength", `must have at most ${num(sch.maxLength)} characters`);
      if (typeof sch.pattern === "string") {
        const re = getRegex(sch.pattern);
        if (re && !re.test(inst)) add("pattern", `must match pattern ${sch.pattern}`);
      }
      if (typeof sch.format === "string" && options.assertFormats !== false) {
        const f = FORMAT_CHECKS[sch.format];
        if (f && !f(inst)) add("format", `must be a valid ${sch.format}`);
      }
    }
    if (Array.isArray(inst)) {
      if (isNumeric(sch.minItems) && inst.length < num(sch.minItems)) add("minItems", `must have at least ${num(sch.minItems)} items`);
      if (isNumeric(sch.maxItems) && inst.length > num(sch.maxItems)) add("maxItems", `must have at most ${num(sch.maxItems)} items`);
      if (sch.uniqueItems === true) {
        const seen = new Map<string, number>();
        for (let i = 0; i < inst.length; i++) {
          const k = canon(inst[i]);
          if (seen.has(k)) {
            add("uniqueItems", `must not contain duplicates (items ${seen.get(k)} and ${i} are equal)`);
            break;
          }
          seen.set(k, i);
        }
      }
      let tupleLen = 0;
      if (Array.isArray(sch.prefixItems)) {
        tupleLen = sch.prefixItems.length;
        sch.prefixItems.forEach((s, i) => {
          if (i < inst.length) run(s as Sch, inst[i], `${ip}/${i}`, `${sp}/prefixItems/${i}`, out, base, depth + 1);
        });
        if (has(sch, "items")) for (let i = tupleLen; i < inst.length; i++) run(sch.items as Sch, inst[i], `${ip}/${i}`, `${sp}/items`, out, base, depth + 1);
      } else if (Array.isArray(sch.items)) {
        tupleLen = sch.items.length;
        sch.items.forEach((s, i) => {
          if (i < inst.length) run(s as Sch, inst[i], `${ip}/${i}`, `${sp}/items/${i}`, out, base, depth + 1);
        });
        if (has(sch, "additionalItems")) for (let i = tupleLen; i < inst.length; i++) run(sch.additionalItems as Sch, inst[i], `${ip}/${i}`, `${sp}/additionalItems`, out, base, depth + 1);
      } else if (has(sch, "items")) {
        for (let i = 0; i < inst.length; i++) run(sch.items as Sch, inst[i], `${ip}/${i}`, `${sp}/items`, out, base, depth + 1);
      }
      if (has(sch, "contains")) {
        let matches = 0;
        for (let i = 0; i < inst.length; i++) {
          const tmp: SchemaError[] = [];
          run(sch.contains as Sch, inst[i], `${ip}/${i}`, `${sp}/contains`, tmp, base, depth + 1);
          if (!tmp.length) matches++;
        }
        const min = isNumeric(sch.minContains) ? num(sch.minContains) : 1;
        if (matches < min) add("contains", `must contain at least ${min} item(s) matching the schema (found ${matches})`);
        if (isNumeric(sch.maxContains) && matches > num(sch.maxContains)) add("maxContains", `must contain at most ${num(sch.maxContains)} matching item(s)`);
      }
    }
    if (isObj(inst)) {
      const keys = Object.keys(inst);
      if (isNumeric(sch.minProperties) && keys.length < num(sch.minProperties)) add("minProperties", `must have at least ${num(sch.minProperties)} properties`);
      if (isNumeric(sch.maxProperties) && keys.length > num(sch.maxProperties)) add("maxProperties", `must have at most ${num(sch.maxProperties)} properties`);
      if (Array.isArray(sch.required)) {
        for (const r of sch.required) {
          if (typeof r === "string" && !has(inst, r)) {
            out.push({ instancePath: ip, schemaPath: `${sp}/required`, keyword: "required", message: `must have required property '${r}'` });
          }
        }
      }
      const props = isObj(sch.properties) ? sch.properties : {};
      const patterns = isObj(sch.patternProperties) ? Object.keys(sch.patternProperties) : [];
      for (const k of keys) {
        let matched = false;
        const kp = `${ip}/${toPointer([k]).slice(1)}`;
        if (has(props, k)) {
          matched = true;
          run(props[k] as Sch, inst[k], kp, `${sp}/properties/${toPointer([k]).slice(1)}`, out, base, depth + 1);
        }
        for (const p of patterns) {
          const re = getRegex(p);
          if (re && re.test(k)) {
            matched = true;
            run((sch.patternProperties as Obj)[p] as Sch, inst[k], kp, `${sp}/patternProperties/${toPointer([p]).slice(1)}`, out, base, depth + 1);
          }
        }
        if (!matched && has(sch, "additionalProperties")) {
          if (sch.additionalProperties === false) {
            out.push({ instancePath: ip, schemaPath: `${sp}/additionalProperties`, keyword: "additionalProperties", message: `must NOT have additional property '${k}'` });
          } else run(sch.additionalProperties as Sch, inst[k], kp, `${sp}/additionalProperties`, out, base, depth + 1);
        }
      }
      if (has(sch, "propertyNames")) {
        for (const k of keys) run(sch.propertyNames as Sch, k, ip, `${sp}/propertyNames`, out, base, depth + 1);
      }
      const dr = isObj(sch.dependentRequired) ? sch.dependentRequired : isObj(sch.dependencies) ? sch.dependencies : null;
      if (dr) {
        for (const k of Object.keys(dr)) {
          const need = dr[k];
          if (has(inst, k) && Array.isArray(need)) {
            for (const n of need) if (typeof n === "string" && !has(inst, n)) add("dependentRequired", `must have property '${n}' when '${k}' is present`, "dependentRequired");
          } else if (has(inst, k) && (isObj(need) || typeof need === "boolean")) run(need as Sch, inst, ip, `${sp}/dependencies/${k}`, out, base, depth + 1);
        }
      }
      if (isObj(sch.dependentSchemas)) {
        for (const k of Object.keys(sch.dependentSchemas)) if (has(inst, k)) run(sch.dependentSchemas[k] as Sch, inst, ip, `${sp}/dependentSchemas/${k}`, out, base, depth + 1);
      }
    }
    if (Array.isArray(sch.allOf)) sch.allOf.forEach((s, i) => run(s as Sch, inst, ip, `${sp}/allOf/${i}`, out, base, depth + 1));
    if (Array.isArray(sch.anyOf)) {
      let any = false;
      const all: SchemaError[] = [];
      for (let i = 0; i < sch.anyOf.length && !any; i++) {
        const tmp: SchemaError[] = [];
        run(sch.anyOf[i] as Sch, inst, ip, `${sp}/anyOf/${i}`, tmp, base, depth + 1);
        if (!tmp.length) any = true;
        else all.push(...tmp);
      }
      if (!any) {
        add("anyOf", "must match at least one schema in anyOf");
        for (const e of all.slice(0, 8)) if (out === errors && errors.length < maxErrors) out.push({ ...e, message: `${e.message} (anyOf branch ${e.schemaPath.match(/anyOf\/(\d+)/)?.[1] ?? "?"})` });
      }
    }
    if (Array.isArray(sch.oneOf)) {
      let count = 0;
      const all: SchemaError[] = [];
      sch.oneOf.forEach((s, i) => {
        const tmp: SchemaError[] = [];
        run(s as Sch, inst, ip, `${sp}/oneOf/${i}`, tmp, base, depth + 1);
        if (!tmp.length) count++;
        else all.push(...tmp);
      });
      if (count === 0) {
        add("oneOf", "must match exactly one schema in oneOf (matches none)");
        for (const e of all.slice(0, 8)) if (out === errors && errors.length < maxErrors) out.push({ ...e, message: `${e.message} (oneOf branch ${e.schemaPath.match(/oneOf\/(\d+)/)?.[1] ?? "?"})` });
      } else if (count > 1) add("oneOf", `must match exactly one schema in oneOf (matches ${count})`);
    }
    if (has(sch, "not")) {
      const tmp: SchemaError[] = [];
      run(sch.not as Sch, inst, ip, `${sp}/not`, tmp, base, depth + 1);
      if (!tmp.length) add("not", "must NOT be valid against the schema in not");
    }
    if (has(sch, "if")) {
      const tmp: SchemaError[] = [];
      run(sch.if as Sch, inst, ip, `${sp}/if`, tmp, base, depth + 1);
      if (!tmp.length) {
        if (has(sch, "then")) run(sch.then as Sch, inst, ip, `${sp}/then`, out, base, depth + 1);
      } else if (has(sch, "else")) run(sch.else as Sch, inst, ip, `${sp}/else`, out, base, depth + 1);
    }
  };

  run(rootSchema, doc, "", "#", errors, rootSchema, 0);
  return {
    valid: errors.length === 0,
    errors,
    unresolved: [...unresolved],
    schemaIssues: [...schemaIssues],
    unsupported: [...unsupported],
  };
}

export function formatError(e: SchemaError): string {
  return `${e.instancePath === "" ? "(root)" : e.instancePath} ${e.message}`;
}

/* ====================== schema sanity check ====================== */

const TYPE_NAMES = ["string", "number", "integer", "object", "array", "boolean", "null"];
const SCHEMA_KEYS = ["items", "additionalItems", "contains", "additionalProperties", "propertyNames", "not", "if", "then", "else"];
const SCHEMA_MAPS = ["properties", "patternProperties", "dependentSchemas", "$defs", "definitions"];
const SCHEMA_LISTS = ["allOf", "anyOf", "oneOf", "prefixItems"];
const NUMERIC_KEYS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "minItems", "maxItems", "minProperties", "maxProperties", "minContains", "maxContains"];

/** Cheap structural meta-schema check: wrong keyword types, bad regexes, bad $ref syntax. */
export function checkSchema(schema: JValue): { pointer: string; message: string }[] {
  const issues: { pointer: string; message: string }[] = [];
  const add = (ptr: string, message: string) => issues.push({ pointer: ptr, message });
  const rec = (s: JValue, ptr: string, depth: number) => {
    if (depth > 100) return;
    if (typeof s === "boolean") return;
    if (!isObj(s)) {
      add(ptr, "a schema must be an object or a boolean");
      return;
    }
    if (has(s, "type")) {
      const ts = Array.isArray(s.type) ? s.type : [s.type];
      for (const t of ts) if (typeof t !== "string" || !TYPE_NAMES.includes(t)) add(`${ptr}/type`, `"type" must be one of ${TYPE_NAMES.join(", ")} (got ${stringifyValue(t, 0)})`);
    }
    if (has(s, "required") && (!Array.isArray(s.required) || s.required.some((r) => typeof r !== "string"))) add(`${ptr}/required`, '"required" must be an array of strings');
    if (has(s, "enum") && (!Array.isArray(s.enum) || s.enum.length === 0)) add(`${ptr}/enum`, '"enum" must be a non-empty array');
    for (const k of NUMERIC_KEYS) {
      if (has(s, k) && !(isNumeric(s[k]) || (typeof s[k] === "boolean" && (k === "exclusiveMinimum" || k === "exclusiveMaximum")))) add(`${ptr}/${k}`, `"${k}" must be a number`);
    }
    if (has(s, "pattern")) {
      if (typeof s.pattern !== "string") add(`${ptr}/pattern`, '"pattern" must be a string');
      else {
        try {
          new RegExp(s.pattern, "u");
        } catch (e) {
          add(`${ptr}/pattern`, `invalid regular expression: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    if (has(s, "format") && typeof s.format !== "string") add(`${ptr}/format`, '"format" must be a string');
    if (has(s, "$ref") && typeof s.$ref !== "string") add(`${ptr}/$ref`, '"$ref" must be a string');
    if (has(s, "uniqueItems") && typeof s.uniqueItems !== "boolean") add(`${ptr}/uniqueItems`, '"uniqueItems" must be a boolean');
    for (const k of SCHEMA_KEYS) {
      if (!has(s, k)) continue;
      const v = s[k];
      if (k === "items" && Array.isArray(v)) v.forEach((x, i) => rec(x, `${ptr}/items/${i}`, depth + 1));
      else rec(v, `${ptr}/${k}`, depth + 1);
    }
    for (const k of SCHEMA_MAPS) {
      if (!has(s, k)) continue;
      const v = s[k];
      if (!isObj(v)) add(`${ptr}/${k}`, `"${k}" must be an object`);
      else for (const n of Object.keys(v)) rec(v[n], `${ptr}/${k}/${toPointer([n]).slice(1)}`, depth + 1);
    }
    for (const k of SCHEMA_LISTS) {
      if (!has(s, k)) continue;
      const v = s[k];
      if (!Array.isArray(v) || (v.length === 0 && k !== "prefixItems")) add(`${ptr}/${k}`, `"${k}" must be a non-empty array of schemas`);
      else v.forEach((x, i) => rec(x, `${ptr}/${k}/${i}`, depth + 1));
    }
  };
  rec(schema, "", 0);
  return issues;
}

/* ====================== example generation ====================== */

export function generateExample(schema: JValue, seed = 1, definitions?: JValue): JValue {
  let state = seed >>> 0 || 1;
  const rnd = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const resolve = (ref: string): JValue | undefined => {
    if (ref.startsWith("#")) {
      const segs = ref === "#" ? [] : ref.slice(2).split("/").map((s) => decodeURIComponent(s).replace(/~1/g, "/").replace(/~0/g, "~"));
      let cur: JValue = schema;
      for (const s of segs) {
        if (isObj(cur) && has(cur, s)) cur = cur[s];
        else return undefined;
      }
      return cur;
    }
    if (isObj(definitions)) return Object.values(definitions).find((d) => isObj(d) && ref.includes(String(d.$id ?? "\u0000")));
    return undefined;
  };
  const WORDS = ["alpha", "bravo", "delta", "echo", "sample", "value", "example", "north", "river", "stone"];
  const str = (s: Obj): string => {
    const f = s.format;
    if (f === "date-time") return "2024-05-17T09:30:00Z";
    if (f === "date") return "2024-05-17";
    if (f === "time") return "09:30:00Z";
    if (f === "email") return "user@example.com";
    if (f === "uuid") return "3fa85f64-5717-4562-b3fc-2c963f66afa6";
    if (f === "uri") return "https://example.com/resource";
    if (f === "ipv4") return "192.168.1.10";
    if (f === "ipv6") return "2001:db8::1";
    if (f === "hostname") return "example.com";
    let out = WORDS[Math.floor(rnd() * WORDS.length)];
    const min = isNumeric(s.minLength) ? num(s.minLength) : 0;
    const max = isNumeric(s.maxLength) ? num(s.maxLength) : Infinity;
    while (out.length < min) out += WORDS[Math.floor(rnd() * WORDS.length)];
    return out.slice(0, Math.max(max, 0) === Infinity ? out.length : max);
  };
  const gen = (s: JValue, depth: number): JValue => {
    if (s === true || !isObj(s)) return {};
    if (depth > 8) return null;
    if (typeof s.$ref === "string") {
      const t = resolve(s.$ref);
      if (t !== undefined) return gen(t, depth + 1);
    }
    if (has(s, "const")) return s.const;
    if (Array.isArray(s.enum) && s.enum.length) return s.enum[Math.floor(rnd() * s.enum.length)];
    if (Array.isArray(s.allOf)) {
      const merged: Obj = {};
      for (const part of s.allOf) {
        const r = isObj(part) && typeof part.$ref === "string" ? resolve(part.$ref) : part;
        if (isObj(r)) {
          for (const k of Object.keys(r)) {
            if (k === "properties" && isObj(merged.properties) && isObj(r.properties)) merged.properties = { ...merged.properties, ...r.properties };
            else if (k === "required" && Array.isArray(merged.required) && Array.isArray(r.required)) merged.required = [...merged.required, ...r.required];
            else merged[k] = r[k];
          }
        }
      }
      const { allOf: _a, ...rest } = s;
      void _a;
      return gen({ ...merged, ...rest }, depth + 1);
    }
    const alt = Array.isArray(s.oneOf) ? s.oneOf : Array.isArray(s.anyOf) ? s.anyOf : null;
    if (alt && alt.length) {
      const nonNull = alt.find((a) => !(isObj(a) && a.type === "null")) ?? alt[0];
      return gen(nonNull, depth + 1);
    }
    let type = s.type;
    if (Array.isArray(type)) type = type.find((t) => t !== "null") ?? "null";
    if (type === undefined) {
      if (isObj(s.properties)) type = "object";
      else if (has(s, "items")) type = "array";
      else return null;
    }
    switch (type) {
      case "string":
        return str(s);
      case "integer":
      case "number": {
        const lo = isNumeric(s.minimum) ? num(s.minimum) : isNumeric(s.exclusiveMinimum) ? num(s.exclusiveMinimum) + 1 : 0;
        let hi = isNumeric(s.maximum) ? num(s.maximum) : isNumeric(s.exclusiveMaximum) ? num(s.exclusiveMaximum) - 1 : lo + 100;
        if (hi < lo) hi = lo;
        if (isNumeric(s.multipleOf) && num(s.multipleOf) > 0) {
          const m = num(s.multipleOf);
          let v = Math.ceil(lo / m) * m;
          if (v > hi) v = Math.floor(hi / m) * m;
          return type === "integer" ? Math.round(v) : v;
        }
        const raw = lo + rnd() * (hi - lo);
        return type === "integer" ? Math.min(Math.max(Math.round(raw), Math.ceil(lo)), Math.floor(hi)) : Math.round(raw * 100) / 100;
      }
      case "boolean":
        return rnd() < 0.5;
      case "null":
        return null;
      case "array": {
        const min = isNumeric(s.minItems) ? num(s.minItems) : 1;
        const max = isNumeric(s.maxItems) ? num(s.maxItems) : Math.max(min, 2);
        const n = Math.max(min, Math.min(2, max));
        const out: JValue[] = [];
        if (Array.isArray(s.prefixItems)) s.prefixItems.forEach((p) => out.push(gen(p, depth + 1)));
        else if (Array.isArray(s.items)) s.items.forEach((p) => out.push(gen(p, depth + 1)));
        const item = Array.isArray(s.items) ? s.additionalItems : s.items;
        while (out.length < n) out.push(gen(item === undefined ? {} : item, depth + 1));
        return out;
      }
      default: {
        const o: Obj = {};
        const props = isObj(s.properties) ? s.properties : {};
        for (const k of Object.keys(props)) o[k] = gen(props[k], depth + 1);
        if (Array.isArray(s.required)) for (const r of s.required) if (typeof r === "string" && !has(o, r)) o[r] = "value";
        return o;
      }
    }
  };
  return gen(schema, 0);
}

/* ====================== property table ====================== */

export interface PropertyRow {
  path: string;
  type: string;
  required: boolean;
  description: string;
  details: string;
}

export function propertyTable(schema: JValue, definitions?: JValue): PropertyRow[] {
  const rows: PropertyRow[] = [];
  const resolve = (ref: string): JValue | undefined => {
    if (!ref.startsWith("#")) return undefined;
    const segs = ref === "#" ? [] : ref.slice(2).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
    let cur: JValue = schema;
    for (const s of segs) {
      if (isObj(cur) && has(cur, s)) cur = cur[s];
      else return undefined;
    }
    return cur;
  };
  void definitions;
  const typeLabel = (s: Obj): string => {
    if (typeof s.$ref === "string") return `ref ${s.$ref.split("/").pop()}`;
    if (Array.isArray(s.type)) return s.type.join(" | ");
    if (typeof s.type === "string") return s.type === "array" && isObj(s.items) && typeof s.items.type === "string" ? `array of ${s.items.type}` : s.type;
    if (Array.isArray(s.anyOf)) return s.anyOf.map((a) => (isObj(a) ? typeLabel(a) : "any")).join(" | ");
    if (Array.isArray(s.oneOf)) return s.oneOf.map((a) => (isObj(a) ? typeLabel(a) : "any")).join(" | ");
    return "any";
  };
  const details = (s: Obj): string => {
    const d: string[] = [];
    if (typeof s.format === "string") d.push(`format: ${s.format}`);
    if (Array.isArray(s.enum)) d.push(`enum: ${s.enum.map((e) => stringifyValue(e, 0)).join(", ")}`);
    for (const k of ["minimum", "maximum", "minLength", "maxLength", "pattern", "minItems", "maxItems"]) if (has(s, k)) d.push(`${k}: ${stringifyValue(s[k], 0)}`);
    return d.join("; ");
  };
  const withoutType = (o: Obj): Obj => Object.fromEntries(Object.entries(o).filter(([k]) => k !== "type"));
  const rec = (s: JValue, path: string, required: boolean, depth: number, seenRefs: string[]) => {
    if (!isObj(s) || depth > 12) return;
    if (path) rows.push({ path, type: typeLabel(s), required, description: typeof s.description === "string" ? s.description : "", details: details(s) });
    let node: Obj = s;
    if (typeof s.$ref === "string") {
      if (seenRefs.includes(s.$ref)) return;
      const t = resolve(s.$ref);
      if (isObj(t)) {
        node = t;
        seenRefs = [...seenRefs, s.$ref];
      }
    }
    if (isObj(node.properties)) {
      const req = Array.isArray(node.required) ? node.required : [];
      for (const k of Object.keys(node.properties)) rec(node.properties[k], path ? `${path}.${k}` : k, req.includes(k), depth + 1, seenRefs);
    }
    if (isObj(node.items)) rec(node.items, `${path}[]`, true, depth + 1, seenRefs);
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      const list = node[key];
      if (Array.isArray(list)) for (const sub of list) if (isObj(sub) && (isObj(sub.properties) || isObj(sub.items))) rec(withoutType(sub), path, required, depth + 1, seenRefs);
    }
  };
  if (isObj(schema)) {
    const root = schema;
    rec({ ...root }, "", true, 0, []);
    if (!rows.length && isObj(root.items)) rec(root.items, "[]", true, 0, []);
  }
  return rows;
}
