// JSON -> typed models: infers one merged type model from one or more samples, then emits
// TypeScript, Go, C#, Java, Python (dataclass / TypedDict / Pydantic v2), Zod or Rust (serde).
import { JsonNum, type JValue } from "./json.ts";
import { detectFormat } from "./schema.ts";

export type Lang = "typescript" | "go" | "csharp" | "java" | "python" | "zod" | "rust";
export type Naming = "auto" | "camel" | "pascal" | "snake" | "keep";

export interface TypeOptions {
  lang: Lang;
  rootName?: string;
  /** inferred: optional when a key is missing in some sample object; all / none force the choice. */
  optional?: "inferred" | "all" | "none";
  /** "null": `T | null`; "optional": a nullable field becomes an optional field instead. */
  nullStyle?: "null" | "optional";
  detectDates?: boolean;
  naming?: Naming;
  readonly?: boolean;
  exportKeyword?: boolean;
  detectMaps?: boolean;
  tsStyle?: "interface" | "type";
  csStyle?: "class" | "record";
  javaStyle?: "pojo" | "record";
  pyStyle?: "dataclass" | "typeddict" | "pydantic";
}

/* ---------- model ---------- */

export interface ObjT {
  k: "object";
  hint: string;
  name: string;
  fields: FieldT[];
  count: number;
  dup?: boolean;
}
export interface FieldT {
  key: string;
  type: T;
  seen: number;
}
export type T =
  | { k: "string"; fmt?: string }
  | { k: "int"; big?: boolean }
  | { k: "float" }
  | { k: "bool" }
  | { k: "null" }
  | { k: "unknown" }
  | { k: "array"; item: T }
  | { k: "map"; value: T }
  | { k: "union"; of: T[] }
  | ObjT;

const MAX_DEPTH = 40;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

interface Cfg {
  detectDates: boolean;
  detectMaps: boolean;
  notes: Set<string>;
}

export function pluralToSingular(word: string): string {
  if (/ies$/i.test(word) && word.length > 3) return word.slice(0, -3) + "y";
  if (/(ss|us|is)$/i.test(word)) return word;
  if (/(sses|xes|ches|shes)$/i.test(word)) return word.slice(0, -2);
  if (/s$/i.test(word) && word.length > 1) return word.slice(0, -1);
  return word;
}

const ID_KEY = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

function numberType(raw: string): T {
  if (/[.eE]/.test(raw)) return { k: "float" };
  let big = false;
  try {
    const n = BigInt(raw);
    big = n > MAX_SAFE || n < -MAX_SAFE;
  } catch {
    /* not an integer spelling */
  }
  return { k: "int", big };
}

function build(v: JValue, hint: string, depth: number, cfg: Cfg): T {
  if (v === null) return { k: "null" };
  switch (typeof v) {
    case "boolean":
      return { k: "bool" };
    case "string": {
      const f = cfg.detectDates ? detectFormat(v) : null;
      return f === "date-time" || f === "date" ? { k: "string", fmt: f } : { k: "string" };
    }
    case "number":
      return Number.isInteger(v) ? { k: "int", big: !Number.isSafeInteger(v) } : { k: "float" };
    case "bigint":
      return { k: "int", big: true };
  }
  if (v instanceof JsonNum) return numberType(v.raw);
  if (depth > MAX_DEPTH) {
    cfg.notes.add(`Nesting deeper than ${MAX_DEPTH} levels was replaced by unknown types.`);
    return { k: "unknown" };
  }
  if (Array.isArray(v)) {
    const childHint = pluralToSingular(hint);
    let item: T = { k: "unknown" };
    for (const el of v) item = merge(item, build(el, childHint === hint ? hint + "Item" : childHint, depth + 1, cfg));
    return { k: "array", item };
  }
  const keys = Object.keys(v);
  if (cfg.detectMaps && keys.length >= 3 && keys.every((k) => ID_KEY.test(k))) {
    let value: T = { k: "unknown" };
    const vh = pluralToSingular(hint);
    for (const k of keys) value = merge(value, build(v[k], vh === hint ? `${hint}Value` : vh, depth + 1, cfg));
    return { k: "map", value };
  }
  return {
    k: "object",
    hint,
    name: "",
    count: 1,
    fields: keys.map((k) => ({ key: k, seen: 1, type: build(v[k], k, depth + 1, cfg) })),
  };
}

function mergeObjects(a: ObjT, b: ObjT): ObjT {
  const fields = new Map<string, FieldT>();
  for (const f of a.fields) fields.set(f.key, { ...f });
  for (const f of b.fields) {
    const e = fields.get(f.key);
    if (e) fields.set(f.key, { key: f.key, seen: e.seen + f.seen, type: merge(e.type, f.type) });
    else fields.set(f.key, { ...f });
  }
  return { k: "object", hint: a.hint, name: "", count: a.count + b.count, fields: [...fields.values()] };
}

export function merge(a: T, b: T): T {
  return normalize([a, b]);
}

function normalize(list: T[]): T {
  const out: T[] = [];
  const add = (t: T) => {
    if (t.k === "union") {
      t.of.forEach(add);
      return;
    }
    const numeric = t.k === "int" || t.k === "float";
    const i = out.findIndex((o) => o.k === t.k || (numeric && (o.k === "int" || o.k === "float")));
    if (i < 0) {
      out.push(t);
      return;
    }
    const o = out[i];
    if (o.k === "object" && t.k === "object") out[i] = mergeObjects(o, t);
    else if (o.k === "array" && t.k === "array") out[i] = { k: "array", item: merge(o.item, t.item) };
    else if (o.k === "map" && t.k === "map") out[i] = { k: "map", value: merge(o.value, t.value) };
    else if (o.k === "string" && t.k === "string") out[i] = o.fmt === t.fmt ? o : { k: "string" };
    else if ((o.k === "int" || o.k === "float") && (t.k === "int" || t.k === "float")) {
      out[i] = o.k === "float" || t.k === "float" ? { k: "float" } : { k: "int", big: !!(o.k === "int" && o.big) || !!t.big };
    }
  };
  list.forEach(add);
  const known = out.filter((t) => t.k !== "unknown");
  const real = known.length ? known : out;
  real.sort((x, y) => Number(x.k === "null") - Number(y.k === "null"));
  return real.length === 1 ? real[0] : { k: "union", of: real };
}

/** Splits `T | null` into the non-null part (undefined when only null was seen) and a nullable flag. */
export function splitNull(t: T): { base: T | undefined; nullable: boolean } {
  if (t.k === "null") return { base: undefined, nullable: true };
  if (t.k !== "union") return { base: t, nullable: false };
  const rest = t.of.filter((x) => x.k !== "null");
  const nullable = rest.length !== t.of.length;
  if (!rest.length) return { base: undefined, nullable };
  return { base: rest.length === 1 ? rest[0] : { k: "union", of: rest }, nullable };
}

/* ---------- identifiers ---------- */

export function words(key: string): string[] {
  return key
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

export function caseName(key: string, style: "camel" | "pascal" | "snake", fallback = "field"): string {
  let w = words(key);
  if (!w.length) w = [fallback];
  if (/^\p{N}/u.test(w[0])) w = ["n", ...w];
  if (style === "snake") return w.map((x) => x.toLowerCase()).join("_");
  const p = w.map(cap);
  return style === "pascal" ? p.join("") : p[0].toLowerCase() + p.slice(1).join("");
}

export const RESERVED: Record<Lang, string[]> = {
  typescript: [],
  zod: [],
  go: ["break", "default", "func", "interface", "select", "case", "defer", "go", "map", "struct", "chan", "else", "goto", "package", "switch", "const", "fallthrough", "if", "range", "type", "continue", "for", "import", "return", "var"],
  csharp: ["abstract", "as", "base", "bool", "break", "byte", "case", "catch", "char", "checked", "class", "const", "continue", "decimal", "default", "delegate", "do", "double", "else", "enum", "event", "explicit", "extern", "false", "finally", "fixed", "float", "for", "foreach", "goto", "if", "implicit", "in", "int", "interface", "internal", "is", "lock", "long", "namespace", "new", "null", "object", "operator", "out", "override", "params", "private", "protected", "public", "readonly", "ref", "return", "sbyte", "sealed", "short", "sizeof", "stackalloc", "static", "string", "struct", "switch", "this", "throw", "true", "try", "typeof", "uint", "ulong", "unchecked", "unsafe", "ushort", "using", "virtual", "void", "volatile", "while"],
  java: ["abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "continue", "default", "do", "double", "else", "enum", "extends", "final", "finally", "float", "for", "goto", "if", "implements", "import", "instanceof", "int", "interface", "long", "native", "new", "package", "private", "protected", "public", "return", "short", "static", "strictfp", "super", "switch", "synchronized", "this", "throw", "throws", "transient", "try", "void", "volatile", "while", "true", "false", "null", "record", "var"],
  python: ["False", "None", "True", "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del", "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with", "yield", "match", "case", "type"],
  rust: ["as", "break", "const", "continue", "crate", "else", "enum", "extern", "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub", "ref", "return", "self", "Self", "static", "struct", "super", "trait", "true", "type", "unsafe", "use", "where", "while", "async", "await", "dyn"],
};

const RESERVED_TYPES: Record<Lang, string[]> = {
  typescript: ["Object", "String", "Number", "Boolean", "Array", "Date", "Record", "Map", "Set", "Function", "Symbol", "Promise", "Error", "Partial", "Readonly"],
  zod: ["Object", "String", "Number", "Boolean", "Array", "Date", "Record", "Map", "Set", "Function"],
  go: ["String", "Time", "Error"],
  csharp: ["Object", "String", "Int32", "Boolean", "Double", "List", "Dictionary", "DateTime", "DateTimeOffset", "Type"],
  java: ["Object", "String", "Integer", "Long", "Double", "Boolean", "List", "Map", "Instant", "LocalDate", "Class", "Record", "Void"],
  python: ["Any", "List", "Dict", "Optional", "Union", "BaseModel", "Field", "TypedDict", "NotRequired"],
  rust: ["String", "Vec", "Option", "HashMap", "Box", "Value", "Self"],
};

const TS_IDENT = /^[A-Za-z_$][\w$]*$/;
export const isIdentifier = (s: string) => TS_IDENT.test(s);

function defaultNaming(lang: Lang): "camel" | "pascal" | "snake" | "keep" {
  switch (lang) {
    case "typescript":
    case "zod":
      return "keep";
    case "go":
    case "csharp":
      return "pascal";
    case "java":
      return "camel";
    default:
      return "snake";
  }
}

/* ---------- naming pass ---------- */

function sigOf(t: T, memo: Map<ObjT, string>): string {
  switch (t.k) {
    case "object": {
      const m = memo.get(t);
      if (m) return m;
      const s = `{${t.fields.map((f) => `${f.key}:${sigOf(f.type, memo)}${f.seen < t.count ? "?" : ""}`).join(",")}}`;
      memo.set(t, s);
      return s;
    }
    case "array":
      return `[${sigOf(t.item, memo)}]`;
    case "map":
      return `<${sigOf(t.value, memo)}>`;
    case "union":
      return `(${t.of.map((x) => sigOf(x, memo)).join("|")})`;
    case "string":
      return t.fmt ? `s:${t.fmt}` : "s";
    case "int":
      return t.big ? "I" : "i";
    default:
      return t.k;
  }
}

/** Gives every distinct object shape a unique PascalCase name; returns the unique declarations (root first). */
function assignNames(root: T, lang: Lang, rootName: string): ObjT[] {
  const memo = new Map<ObjT, string>();
  const bySig = new Map<string, ObjT>();
  const used = new Set<string>();
  const decls: ObjT[] = [];
  const reserved = new Set([...RESERVED_TYPES[lang], ...RESERVED[lang].map((r) => r.charAt(0).toUpperCase() + r.slice(1))]);
  const queue: { t: T; hint: string }[] = [{ t: root, hint: rootName }];
  const visited = new Set<ObjT>();
  for (let qi = 0; qi < queue.length; qi++) {
    const { t, hint } = queue[qi];
    if (t.k === "array") queue.push({ t: t.item, hint });
    else if (t.k === "map") queue.push({ t: t.value, hint });
    else if (t.k === "union") for (const x of t.of) queue.push({ t: x, hint });
    else if (t.k === "object") {
      if (visited.has(t)) continue;
      visited.add(t);
      const sig = sigOf(t, memo);
      const prior = bySig.get(sig);
      if (prior) {
        t.name = prior.name;
        t.dup = true;
      } else {
        let base = caseName(qi === 0 ? rootName : t.hint, "pascal", "Item");
        if (reserved.has(base)) base += "Model";
        let name = base;
        for (let n = 2; used.has(name); n++) name = `${base}${n}`;
        used.add(name);
        t.name = name;
        bySig.set(sig, t);
        decls.push(t);
      }
      for (const f of t.fields) queue.push({ t: f.type, hint: f.key });
    }
  }
  return decls;
}

/** Children before parents (Python / Zod need definitions before use). */
function childrenFirst(decls: ObjT[]): ObjT[] {
  const out: ObjT[] = [];
  const state = new Map<ObjT, number>();
  const byName = new Map(decls.map((d) => [d.name, d]));
  const deps = (t: T, acc: ObjT[]) => {
    if (t.k === "object") acc.push(byName.get(t.name) ?? t);
    else if (t.k === "array") deps(t.item, acc);
    else if (t.k === "map") deps(t.value, acc);
    else if (t.k === "union") t.of.forEach((x) => deps(x, acc));
  };
  const visit = (d: ObjT) => {
    if (state.has(d)) return;
    state.set(d, 1);
    const acc: ObjT[] = [];
    d.fields.forEach((f) => deps(f.type, acc));
    acc.forEach(visit);
    out.push(d);
  };
  decls.forEach(visit);
  return out;
}

/* ---------- field naming ---------- */

interface FieldView {
  json: string;
  name: string;
  renamed: boolean;
  base: T | undefined;
  nullable: boolean;
  optional: boolean;
}

function fieldViews(obj: ObjT, o: Required<Pick<TypeOptions, "lang" | "optional" | "nullStyle">> & { naming: Naming }): FieldView[] {
  const style = o.naming === "auto" ? defaultNaming(o.lang) : o.naming;
  const reserved = new Set(RESERVED[o.lang]);
  const taken = new Set<string>();
  return obj.fields.map((f) => {
    const { base, nullable: nl } = splitNull(f.type);
    let nullable = nl && !!base;
    let optional = o.optional === "all" ? true : o.optional === "none" ? false : f.seen < obj.count;
    if (nl && o.nullStyle === "optional") {
      optional = true;
      nullable = false;
    }
    let name: string;
    if (style === "keep") {
      name = f.key;
    } else {
      name = caseName(f.key, style);
      if (reserved.has(name)) name += "_";
    }
    let candidate = name;
    for (let n = 2; taken.has(candidate); n++) candidate = `${name}${n}`;
    taken.add(candidate);
    return { json: f.key, name: candidate, renamed: candidate !== f.key, base, nullable, optional };
  });
}

/* ---------- emitters ---------- */

const q = (s: string) => JSON.stringify(s);

function unionNote(notes: Set<string>, what: string) {
  notes.add(`Mixed types (${what}) have no direct equivalent in this language and were emitted as a generic type.`);
}

interface Ctx {
  o: Required<Pick<TypeOptions, "lang" | "optional" | "nullStyle" | "detectDates" | "readonly" | "exportKeyword" | "tsStyle" | "csStyle" | "javaStyle" | "pyStyle">> & { naming: Naming };
  notes: Set<string>;
  imports: Set<string>;
}

function describe(t: T): string {
  return t.k === "union" ? t.of.map(describe).join(" | ") : t.k === "object" ? t.name : t.k;
}

function nullOnlyNote(ctx: Ctx, f: FieldView, obj: ObjT) {
  if (!f.base) ctx.notes.add(`${obj.name}.${f.json} was always null or an empty array in the samples, so its type is unknown.`);
}

/* TypeScript */
function tsType(t: T | undefined, ctx: Ctx): string {
  if (!t) return "unknown";
  switch (t.k) {
    case "string":
      return "string";
    case "int":
      if (t.big) ctx.notes.add("Integers beyond 2^53-1 lose precision as a JavaScript number; consider keeping them as strings or bigint.");
      return "number";
    case "float":
      return "number";
    case "bool":
      return "boolean";
    case "null":
      return "null";
    case "unknown":
      return "unknown";
    case "object":
      return t.name;
    case "array": {
      const inner = tsType(t.item, ctx);
      return /[|&]/.test(inner) ? `(${inner})[]` : `${inner}[]`;
    }
    case "map":
      return `Record<string, ${tsType(t.value, ctx)}>`;
    case "union":
      return t.of.map((x) => tsType(x, ctx)).join(" | ");
  }
}
function emitTs(decls: ObjT[], ctx: Ctx): string {
  const ex = ctx.o.exportKeyword ? "export " : "";
  const ro = ctx.o.readonly ? "readonly " : "";
  const blocks = decls.map((d) => {
    const lines = fieldViews(d, ctx.o).map((f) => {
      nullOnlyNote(ctx, f, d);
      const key = isIdentifier(f.name) ? f.name : q(f.name);
      let ty = tsType(f.base, ctx);
      if (f.nullable) ty += " | null";
      const note = f.renamed && f.name !== f.json ? ` // JSON key: ${q(f.json)}` : "";
      return `  ${ro}${key}${f.optional ? "?" : ""}: ${ty};${note}`;
    });
    if (ctx.o.tsStyle === "type") return `${ex}type ${d.name} = {\n${lines.join("\n")}\n};`;
    return `${ex}interface ${d.name} {\n${lines.join("\n")}\n}`;
  });
  return blocks.join("\n\n");
}

/* Zod */
function zodType(t: T | undefined, ctx: Ctx): string {
  if (!t) return "z.unknown()";
  switch (t.k) {
    case "string":
      return t.fmt === "date-time" ? "z.string().datetime()" : t.fmt === "date" ? "z.string().date()" : "z.string()";
    case "int":
      if (t.big) ctx.notes.add("Integers beyond 2^53-1 lose precision as a JavaScript number.");
      return "z.number().int()";
    case "float":
      return "z.number()";
    case "bool":
      return "z.boolean()";
    case "null":
      return "z.null()";
    case "unknown":
      return "z.unknown()";
    case "object":
      return t.name;
    case "array":
      return `z.array(${zodType(t.item, ctx)})`;
    case "map":
      return `z.record(z.string(), ${zodType(t.value, ctx)})`;
    case "union":
      return `z.union([${t.of.map((x) => zodType(x, ctx)).join(", ")}])`;
  }
}
function emitZod(decls: ObjT[], ctx: Ctx): string {
  const ordered = childrenFirst(decls);
  const ex = ctx.o.exportKeyword ? "export " : "";
  const parts = ordered.map((d) => {
    const lines = fieldViews(d, ctx.o).map((f) => {
      nullOnlyNote(ctx, f, d);
      let ty = zodType(f.base, ctx);
      if (f.nullable) ty += ".nullable()";
      if (f.optional) ty += ".optional()";
      return `  ${isIdentifier(f.name) ? f.name : q(f.name)}: ${ty},`;
    });
    return `${ex}const ${d.name} = z.object({\n${lines.join("\n")}\n});\n${ex}type ${d.name} = z.infer<typeof ${d.name}>;`;
  });
  return `import { z } from "zod";\n\n${parts.join("\n\n")}`;
}

/* Go */
function goType(t: T | undefined, ctx: Ctx): string {
  if (!t) return "interface{}";
  switch (t.k) {
    case "string":
      if (t.fmt) {
        ctx.imports.add("time");
        return "time.Time";
      }
      return "string";
    case "int":
      return t.big ? "int64" : "int";
    case "float":
      return "float64";
    case "bool":
      return "bool";
    case "null":
    case "unknown":
      return "interface{}";
    case "object":
      return t.name;
    case "array":
      return `[]${goType(t.item, ctx)}`;
    case "map":
      return `map[string]${goType(t.value, ctx)}`;
    case "union":
      unionNote(ctx.notes, describe(t));
      return "interface{}";
  }
}
function emitGo(decls: ObjT[], ctx: Ctx): string {
  const blocks = decls.map((d) => {
    const views = fieldViews(d, ctx.o);
    const rows = views.map((f) => {
      nullOnlyNote(ctx, f, d);
      let ty = goType(f.base, ctx);
      const pointerOk = !ty.startsWith("[]") && !ty.startsWith("map[") && ty !== "interface{}";
      if ((f.nullable || f.optional) && pointerOk) ty = `*${ty}`;
      const tag = `\`json:"${f.json.replace(/"/g, '\\"')}${f.optional ? ",omitempty" : ""}"\``;
      return [f.name, ty, tag];
    });
    const w1 = Math.max(0, ...rows.map((r) => r[0].length));
    const w2 = Math.max(0, ...rows.map((r) => r[1].length));
    const body = rows.map((r) => `\t${r[0].padEnd(w1)} ${r[1].padEnd(w2)} ${r[2]}`);
    return `type ${d.name} struct {\n${body.join("\n")}\n}`;
  });
  const imp = [...ctx.imports];
  return `package main\n\n${imp.length ? `import ${imp.length === 1 ? q(imp[0]) : `(\n${imp.map((i) => `\t${q(i)}`).join("\n")}\n)`}\n\n` : ""}${blocks.join("\n\n")}`;
}

/* C# */
function csType(t: T | undefined, ctx: Ctx): string {
  if (!t) return "object";
  switch (t.k) {
    case "string":
      return t.fmt ? "DateTimeOffset" : "string";
    case "int":
      return t.big ? "long" : "int";
    case "float":
      return "double";
    case "bool":
      return "bool";
    case "null":
    case "unknown":
      return "object";
    case "object":
      return t.name;
    case "array":
      ctx.imports.add("System.Collections.Generic");
      return `List<${csType(t.item, ctx)}>`;
    case "map":
      ctx.imports.add("System.Collections.Generic");
      return `Dictionary<string, ${csType(t.value, ctx)}>`;
    case "union":
      unionNote(ctx.notes, describe(t));
      return "object";
  }
}
function emitCs(decls: ObjT[], ctx: Ctx): string {
  ctx.imports.add("System.Text.Json.Serialization");
  const blocks = decls.map((d) => {
    const views = fieldViews(d, ctx.o);
    const typed = views.map((f) => {
      nullOnlyNote(ctx, f, d);
      let ty = csType(f.base, ctx);
      if ((f.nullable || f.optional) && !ty.endsWith("?")) ty += "?";
      return { f, ty };
    });
    if (ctx.o.csStyle === "record") {
      const ps = typed.map(({ f, ty }) => `    [property: JsonPropertyName(${q(f.json)})] ${ty} ${f.name}${f.optional ? " = default" : ""}`);
      return `public record ${d.name}(\n${ps.join(",\n")}\n);`;
    }
    const ps = typed.map(({ f, ty }) => `    [JsonPropertyName(${q(f.json)})]\n    public ${ty} ${f.name} { get; set; }`);
    return `public class ${d.name}\n{\n${ps.join("\n\n")}\n}`;
  });
  const usings = [...ctx.imports].sort((a, b) => (a < b ? -1 : 1)).map((i) => `using ${i};`);
  const needsDate = blocks.some((b) => b.includes("DateTimeOffset"));
  if (needsDate) usings.unshift("using System;");
  return `${usings.join("\n")}\n\n${blocks.join("\n\n")}`;
}

/* Java */
function javaType(t: T | undefined, ctx: Ctx, boxed: boolean): string {
  if (!t) return "Object";
  switch (t.k) {
    case "string":
      if (t.fmt) {
        ctx.imports.add(t.fmt === "date" ? "java.time.LocalDate" : "java.time.Instant");
        return t.fmt === "date" ? "LocalDate" : "Instant";
      }
      return "String";
    case "int":
      return t.big ? (boxed ? "Long" : "long") : boxed ? "Integer" : "int";
    case "float":
      return boxed ? "Double" : "double";
    case "bool":
      return boxed ? "Boolean" : "boolean";
    case "null":
    case "unknown":
      return "Object";
    case "object":
      return t.name;
    case "array":
      ctx.imports.add("java.util.List");
      return `List<${javaType(t.item, ctx, true)}>`;
    case "map":
      ctx.imports.add("java.util.Map");
      return `Map<String, ${javaType(t.value, ctx, true)}>`;
    case "union":
      unionNote(ctx.notes, describe(t));
      return "Object";
  }
}
function emitJava(decls: ObjT[], ctx: Ctx): string {
  ctx.imports.add("com.fasterxml.jackson.annotation.JsonProperty");
  const blocks = decls.map((d, i) => {
    const vis = i === 0 ? "public " : "";
    const views = fieldViews(d, ctx.o).map((f) => {
      nullOnlyNote(ctx, f, d);
      return { f, ty: javaType(f.base, ctx, f.nullable || f.optional) };
    });
    if (ctx.o.javaStyle === "record") {
      const ps = views.map(({ f, ty }) => `    @JsonProperty(${q(f.json)}) ${ty} ${f.name}`);
      return `${vis}record ${d.name}(\n${ps.join(",\n")}\n) {}`;
    }
    const fields = views.map(({ f, ty }) => `    @JsonProperty(${q(f.json)})\n    private ${ty} ${f.name};`);
    const acc = views.map(({ f, ty }) => {
      const cc = f.name.charAt(0).toUpperCase() + f.name.slice(1);
      const g = ty === "boolean" ? `is${cc}` : `get${cc}`;
      return `    public ${ty} ${g}() { return ${f.name}; }\n    public void set${cc}(${ty} ${f.name}) { this.${f.name} = ${f.name}; }`;
    });
    return `${vis}class ${d.name} {\n${fields.join("\n\n")}\n\n${acc.join("\n")}\n}`;
  });
  const imps = [...ctx.imports].sort().map((i) => `import ${i};`);
  return `${imps.join("\n")}\n\n${blocks.join("\n\n")}`;
}

/* Python */
function pyType(t: T | undefined, ctx: Ctx): string {
  if (!t) {
    ctx.imports.add("typing.Any");
    return "Any";
  }
  switch (t.k) {
    case "string":
      if (t.fmt) {
        ctx.imports.add(t.fmt === "date" ? "datetime.date" : "datetime.datetime");
        return t.fmt === "date" ? "date" : "datetime";
      }
      return "str";
    case "int":
      return "int";
    case "float":
      return "float";
    case "bool":
      return "bool";
    case "null":
      return "None";
    case "unknown":
      ctx.imports.add("typing.Any");
      return "Any";
    case "object":
      return t.name;
    case "array":
      return `list[${pyType(t.item, ctx)}]`;
    case "map":
      return `dict[str, ${pyType(t.value, ctx)}]`;
    case "union":
      return t.of.map((x) => pyType(x, ctx)).join(" | ");
  }
}
function emitPy(decls: ObjT[], ctx: Ctx): string {
  const ordered = childrenFirst(decls);
  const style = ctx.o.pyStyle;
  if (style === "dataclass") ctx.imports.add("dataclasses.dataclass");
  if (style === "typeddict") ctx.imports.add("typing.TypedDict");
  if (style === "pydantic") ctx.imports.add("pydantic.BaseModel");
  const blocks = ordered.map((d) => {
    let views = fieldViews(d, ctx.o);
    if (style === "typeddict") views = views.map((f) => ({ ...f, name: f.json, renamed: false }));
    const typed = views.map((f) => {
      nullOnlyNote(ctx, f, d);
      let ty = pyType(f.base, ctx);
      if (f.nullable) ty += " | None";
      return { f, ty };
    });
    if (style === "typeddict") {
      const simple = typed.every(({ f }) => isIdentifier(f.name) && !RESERVED.python.includes(f.name));
      const wrap = (f: FieldView, ty: string) => {
        if (!f.optional) return ty;
        ctx.imports.add("typing.NotRequired");
        return `NotRequired[${ty}]`;
      };
      if (simple) return `class ${d.name}(TypedDict):\n${typed.length ? typed.map(({ f, ty }) => `    ${f.name}: ${wrap(f, ty)}`).join("\n") : "    pass"}`;
      return `${d.name} = TypedDict(${q(d.name)}, {\n${typed.map(({ f, ty }) => `    ${q(f.json)}: ${wrap(f, ty)},`).join("\n")}\n})`;
    }
    if (style === "pydantic") {
      const lines = typed.map(({ f, ty }) => {
        const opt = f.optional ? " = None" : "";
        const needAlias = f.name !== f.json;
        if (needAlias) ctx.imports.add("pydantic.Field");
        const t2 = f.optional && !ty.includes("| None") ? `${ty} | None` : ty;
        if (needAlias) return `    ${f.name}: ${t2} = Field(${f.optional ? "default=None, " : ""}alias=${q(f.json)})`;
        return `    ${f.name}: ${t2}${opt}`;
      });
      return `class ${d.name}(BaseModel):\n${lines.length ? lines.join("\n") : "    pass"}`;
    }
    // dataclass: defaults must come last
    const sorted = [...typed.filter((x) => !x.f.optional), ...typed.filter((x) => x.f.optional)];
    const lines = sorted.map(({ f, ty }) => {
      const t2 = f.optional && !ty.includes("| None") ? `${ty} | None` : ty;
      const cmt = f.name !== f.json ? `  # JSON key: ${q(f.json)}` : "";
      return `    ${f.name}: ${t2}${f.optional ? " = None" : ""}${cmt}`;
    });
    return `@dataclass\nclass ${d.name}:\n${lines.length ? lines.join("\n") : "    pass"}`;
  });
  const byMod = new Map<string, string[]>();
  for (const i of [...ctx.imports].sort()) {
    const dot = i.lastIndexOf(".");
    const mod = i.slice(0, dot);
    byMod.set(mod, [...(byMod.get(mod) ?? []), i.slice(dot + 1)]);
  }
  const imp = [...byMod].map(([m, names]) => `from ${m} import ${names.join(", ")}`);
  return `from __future__ import annotations\n\n${imp.join("\n")}\n\n\n${blocks.join("\n\n\n")}`;
}

/* Rust */
function rustType(t: T | undefined, ctx: Ctx): string {
  if (!t) return "serde_json::Value";
  switch (t.k) {
    case "string":
      return "String";
    case "int":
      return "i64";
    case "float":
      return "f64";
    case "bool":
      return "bool";
    case "null":
    case "unknown":
      return "serde_json::Value";
    case "object":
      return t.name;
    case "array":
      return `Vec<${rustType(t.item, ctx)}>`;
    case "map":
      ctx.imports.add("std::collections::HashMap");
      return `HashMap<String, ${rustType(t.value, ctx)}>`;
    case "union":
      unionNote(ctx.notes, describe(t));
      return "serde_json::Value";
  }
}
function emitRust(decls: ObjT[], ctx: Ctx): string {
  const blocks = decls.map((d) => {
    const lines = fieldViews(d, ctx.o).map((f) => {
      nullOnlyNote(ctx, f, d);
      let ty = rustType(f.base, ctx);
      if (f.nullable || f.optional) ty = `Option<${ty}>`;
      const attrs: string[] = [];
      if (f.name !== f.json) attrs.push(`rename = ${q(f.json)}`);
      if (f.optional) attrs.push('default', 'skip_serializing_if = "Option::is_none"');
      return `${attrs.length ? `    #[serde(${attrs.join(", ")})]\n` : ""}    pub ${f.name}: ${ty},`;
    });
    return `#[derive(Debug, Clone, Serialize, Deserialize)]\npub struct ${d.name} {\n${lines.join("\n")}\n}`;
  });
  const imps = ["serde::{Deserialize, Serialize}", ...[...ctx.imports].sort()].map((i) => `use ${i};`);
  return `${imps.join("\n")}\n\n${blocks.join("\n\n")}`;
}

/* ---------- public API ---------- */

export interface TypesResult {
  code: string;
  notes: string[];
  model: T;
  fileName: string;
}

const FILE_NAMES: Record<Lang, string> = {
  typescript: "types.ts",
  zod: "schema.ts",
  go: "models.go",
  csharp: "Models.cs",
  java: "Models.java",
  python: "models.py",
  rust: "models.rs",
};

export function inferModel(samples: JValue[], opts: Pick<TypeOptions, "detectDates" | "detectMaps"> = {}): { model: T; notes: string[] } {
  const cfg: Cfg = { detectDates: opts.detectDates !== false, detectMaps: opts.detectMaps !== false, notes: new Set() };
  let model: T = { k: "unknown" };
  for (const s of samples) model = merge(model, build(s, "Root", 0, cfg));
  return { model, notes: [...cfg.notes] };
}

export function generateTypes(samples: JValue[], options: TypeOptions): TypesResult {
  const o = {
    lang: options.lang,
    optional: options.optional ?? "inferred",
    nullStyle: options.nullStyle ?? "null",
    detectDates: options.detectDates !== false,
    naming: options.naming ?? "auto",
    readonly: !!options.readonly,
    exportKeyword: options.exportKeyword !== false,
    tsStyle: options.tsStyle ?? "interface",
    csStyle: options.csStyle ?? "class",
    javaStyle: options.javaStyle ?? "pojo",
    pyStyle: options.pyStyle ?? "dataclass",
  };
  const { model: raw, notes: buildNotes } = inferModel(samples, { detectDates: o.detectDates, detectMaps: options.detectMaps });
  const rootName = caseName(options.rootName?.trim() || "Root", "pascal", "Root");
  const ctx: Ctx = { o, notes: new Set(buildNotes), imports: new Set() };

  // The root may be an array / scalar / union: wrap non-objects so something useful is still emitted.
  const model = raw;
  let alias = "";
  const decls = assignNames(model, o.lang, rootName);
  if (model.k !== "object") {
    alias = emitAlias(model, rootName, ctx);
  }
  if (!decls.length && !alias) return { code: "// No objects found in the sample.", notes: [...ctx.notes], model, fileName: FILE_NAMES[o.lang] };

  let code: string;
  switch (o.lang) {
    case "typescript":
      code = emitTs(decls, ctx);
      break;
    case "zod":
      code = emitZod(decls, ctx);
      break;
    case "go":
      code = emitGo(decls, ctx);
      break;
    case "csharp":
      code = emitCs(decls, ctx);
      break;
    case "java":
      code = emitJava(decls, ctx);
      break;
    case "python":
      code = emitPy(decls, ctx);
      break;
    default:
      code = emitRust(decls, ctx);
  }
  if (alias) code = injectAlias(code, alias, o.lang);
  return { code, notes: [...ctx.notes], model, fileName: FILE_NAMES[o.lang] };
}

function emitAlias(model: T, rootName: string, ctx: Ctx): string {
  const ex = ctx.o.exportKeyword ? "export " : "";
  switch (ctx.o.lang) {
    case "typescript":
      return `${ex}type ${rootName} = ${tsType(model, ctx)};`;
    case "zod":
      return `${ex}const ${rootName} = ${zodType(model, ctx)};\n${ex}type ${rootName} = z.infer<typeof ${rootName}>;`;
    case "go":
      return `type ${rootName} = ${goType(model, ctx)}`;
    case "python":
      return `${rootName} = ${pyType(model, ctx)}`;
    case "rust":
      return `pub type ${rootName} = ${rustType(model, ctx)};`;
    default:
      ctx.notes.add("The root value is not an object, so no named root type was generated; use the nested types directly.");
      return "";
  }
}

function injectAlias(code: string, alias: string, lang: Lang): string {
  if (lang === "go") return code.replace(/\n\n/, `\n\n${alias}\n\n`);
  return `${code}\n\n${alias}`;
}

/* ---------- round-trip check ---------- */

/** Lightweight structural check of a sample against the inferred model (used for the "verify" button). */
export function checkSample(model: T, sample: JValue, limit = 20): string[] {
  const problems: string[] = [];
  const at = (path: string, msg: string) => {
    if (problems.length < limit) problems.push(`${path}: ${msg}`);
  };
  const walk = (t: T, v: JValue, path: string, depth: number) => {
    if (depth > 200 || problems.length >= limit) return;
    switch (t.k) {
      case "union": {
        const ok = t.of.some((m) => {
          const before = problems.length;
          walk(m, v, path, depth + 1);
          const fine = problems.length === before;
          problems.length = before;
          return fine;
        });
        if (!ok) at(path, `does not match any of ${describe(t)}`);
        return;
      }
      case "unknown":
        return;
      case "null":
        if (v !== null) at(path, "expected null");
        return;
      case "string":
        if (typeof v !== "string") at(path, "expected string");
        return;
      case "bool":
        if (typeof v !== "boolean") at(path, "expected boolean");
        return;
      case "int":
      case "float":
        if (!(typeof v === "number" || typeof v === "bigint" || v instanceof JsonNum)) at(path, "expected number");
        else if (t.k === "int" && v instanceof JsonNum && /[.eE]/.test(v.raw)) at(path, "expected integer");
        return;
      case "array":
        if (!Array.isArray(v)) at(path, "expected array");
        else v.forEach((x, i) => walk(t.item, x, `${path}[${i}]`, depth + 1));
        return;
      case "map":
        if (typeof v !== "object" || v === null || Array.isArray(v) || v instanceof JsonNum) at(path, "expected object");
        else for (const k of Object.keys(v)) walk(t.value, v[k], `${path}.${k}`, depth + 1);
        return;
      case "object": {
        if (typeof v !== "object" || v === null || Array.isArray(v) || v instanceof JsonNum) {
          at(path, "expected object");
          return;
        }
        const obj = v as { [k: string]: JValue };
        for (const f of t.fields) {
          if (Object.prototype.hasOwnProperty.call(obj, f.key)) walk(f.type, obj[f.key], `${path}.${f.key}`, depth + 1);
          else if (f.seen >= t.count) at(`${path}.${f.key}`, "missing required field");
        }
        return;
      }
    }
  };
  walk(model, sample, "$", 0);
  return problems;
}
