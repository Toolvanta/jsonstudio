/** Canonical in-memory value every format is converted through. */
export type Value = null | boolean | number | string | Value[] | { [key: string]: Value };
export type Obj = { [key: string]: Value };

/** Plain, structured-clone-safe description of a parse failure (1-based line and column). */
export type ParseIssue = { message: string; line: number; column: number; hint?: string };

/** Thrown inside the parsers, always converted to a ParseIssue before reaching the UI/worker. */
export class ParseError extends Error {
  line: number;
  column: number;
  hint?: string;
  constructor(message: string, line: number, column: number, hint?: string) {
    super(message);
    this.name = "ParseError";
    this.line = line;
    this.column = column;
    this.hint = hint;
  }
}

export function toIssue(e: unknown): ParseIssue {
  if (e instanceof ParseError) return { message: e.message, line: e.line, column: e.column, hint: e.hint };
  return { message: e instanceof Error ? e.message : String(e), line: 1, column: 1 };
}

export type Parsed = { ok: true; value: Value; warnings: string[] } | { ok: false; error: ParseIssue };
export type Written = { ok: true; text: string; warnings: string[] } | { ok: false; error: ParseIssue };

/** 1-based line/column of a character offset. */
export function posFromOffset(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let last = -1;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      last = i;
    }
  }
  return { line, column: end - last };
}

export function isObj(v: Value): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Assigns a key safely (own property even for "__proto__"). */
export function setKey(o: Obj, key: string, value: Value): void {
  if (key === "__proto__") Object.defineProperty(o, key, { value, enumerable: true, writable: true, configurable: true });
  else o[key] = value;
}

export function hasKey(o: Obj, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key);
}

/** True when an integer literal cannot be held exactly in a JS number. */
export function isBigIntLiteral(s: string): boolean {
  const digits = s.replace(/^[-+]/, "").replace(/^0+(?=\d)/, "");
  if (digits.length < 16) return false;
  if (digits.length > 16) return true;
  return digits > "9007199254740991";
}

const NUM_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/** Text cell -> number/boolean/null when it clearly is one; otherwise the same string. Dates stay strings. */
export function inferScalar(s: string, emptyAsNull = true): Value {
  if (s === "") return emptyAsNull ? null : "";
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null") return null;
  if (NUM_RE.test(s)) {
    if (/^-?\d+$/.test(s) && isBigIntLiteral(s)) return s;
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

/** Deep equality for plain values (key order ignored). */
export function deepEqual(a: Value, b: Value): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (typeof a === "object") {
    if (Array.isArray(b) || typeof b !== "object") return false;
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => hasKey(b, k) && deepEqual((a as Obj)[k], (b as Obj)[k]));
  }
  return false;
}

/** Paths where two values differ (for the round-trip check). */
export function diffValues(a: Value, b: Value, path = "$", out: string[] = [], limit = 50): string[] {
  if (out.length >= limit || deepEqual(a, b)) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n && out.length < limit; i++) {
      if (i >= a.length) out.push(`${path}[${i}] was added`);
      else if (i >= b.length) out.push(`${path}[${i}] was lost`);
      else diffValues(a[i], b[i], `${path}[${i}]`, out, limit);
    }
    return out;
  }
  if (isObj(a) && isObj(b)) {
    for (const k of Object.keys(a)) {
      if (out.length >= limit) break;
      if (!hasKey(b, k)) out.push(`${path}.${k} was lost`);
      else diffValues(a[k], b[k], `${path}.${k}`, out, limit);
    }
    for (const k of Object.keys(b)) if (!hasKey(a, k) && out.length < limit) out.push(`${path}.${k} was added`);
    return out;
  }
  out.push(`${path}: ${JSON.stringify(a)} became ${JSON.stringify(b)}`);
  return out;
}

/** Flattens nested objects/arrays to joined keys; scalars and empty containers stay as they are. */
export function flatten(v: Value, sep: string, prefix = "", out: Obj = {}): Obj {
  if (Array.isArray(v) ? v.length > 0 : isObj(v) && Object.keys(v).length > 0) {
    const entries: [string, Value][] = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v as Obj);
    for (const [k, x] of entries) flatten(x, sep, prefix ? prefix + sep + k : k, out);
  } else setKey(out, prefix, v);
  return out;
}

/** Inverse of flatten for object keys (numeric segments stay object keys). */
export function unflatten(flat: Obj, sep: string): Obj {
  const root: Obj = {};
  for (const [key, val] of Object.entries(flat)) {
    const parts = sep ? key.split(sep) : [key];
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const existing = hasKey(cur, parts[i]) ? cur[parts[i]] : undefined;
      if (existing !== undefined && isObj(existing)) cur = existing;
      else {
        const next: Obj = {};
        setKey(cur, parts[i], next);
        cur = next;
      }
    }
    setKey(cur, parts[parts.length - 1], val);
  }
  return root;
}

export function typeOf(v: Value): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isInteger(v) ? "integer" : "number";
  return typeof v;
}
