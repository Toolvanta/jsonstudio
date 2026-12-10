// Shared JSON parse layer: an iterative (non-recursive) parser that keeps source offsets, raw number text
// and key order, reports precise line/column errors, and has an optional lenient (JSON5-ish) mode that
// records every repair it would make instead of applying them silently.

export type JKind = "object" | "array" | "string" | "number" | "boolean" | "null";

export interface JEntry {
  key: string; // decoded key
  keyRaw: string; // key as written, with double quotes
  keyStart: number;
  value: JNode;
}

export interface JNode {
  kind: JKind;
  start: number;
  end: number;
  /** Scalars: the text to output (strings keep their quotes and escapes, numbers their exact spelling). */
  raw?: string;
  items?: JNode[];
  entries?: JEntry[];
}

export interface LineCol {
  line: number;
  column: number;
}

export interface JsonError extends LineCol {
  message: string;
  offset: number;
}

export type WarningKind = "duplicate-key" | "invisible" | "lone-surrogate" | "precision" | "negative-zero";

export interface JWarning extends LineCol {
  kind: WarningKind;
  message: string;
  offset: number;
}

export type FixKind =
  | "single-quote"
  | "unquoted-key"
  | "trailing-comma"
  | "comment"
  | "nan"
  | "undefined"
  | "python-literal"
  | "number-format";

export interface JFix extends LineCol {
  kind: FixKind;
  message: string;
  start: number;
  end: number;
  replacement: string;
  before: string;
}

export type ParseResult =
  | { ok: true; node: JNode; warnings: JWarning[]; warningTotal: number; fixes: JFix[] }
  | { ok: false; error: JsonError };

export interface ParseOptions {
  /** Accept single quotes, unquoted keys, trailing commas, comments, NaN/undefined and Python literals; each is reported in `fixes`. */
  lenient?: boolean;
}

export function lineCol(text: string, offset: number): LineCol {
  let line = 1;
  let last = -1;
  const end = Math.min(offset, text.length);
  let i = text.indexOf("\n");
  while (i !== -1 && i < end) {
    line++;
    last = i;
    i = text.indexOf("\n", i + 1);
  }
  return { line, column: end - last };
}

class Fail extends Error {
  offset: number;
  constructor(message: string, offset: number) {
    super(message);
    this.offset = offset;
  }
}

function describeChar(text: string, pos: number): string {
  const c = text[pos];
  if (c === undefined) return "end of input";
  if (c === "\n") return "newline";
  if (/[A-Za-z]/.test(c)) {
    const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(pos, pos + 24));
    if (m) return `"${m[0]}"`;
  }
  return c === '"' ? "`\"`" : `\`${c}\``;
}

const INVISIBLE = /[﻿​‌‍⁠]/;
const WS = new Set([" ", "\t", "\n", "\r"]);
const PY: Record<string, [string, string]> = {
  True: ["true", "Python True"],
  False: ["false", "Python False"],
  None: ["null", "Python None"],
};

interface Frame {
  node: JNode;
  isObj: boolean;
  state: 0 | 1 | 2; // 0 start, 1 after item, 2 after comma
  key: string;
  keyRaw: string;
  keyStart: number;
  seen: Set<string> | null;
  commaPos: number;
}

export function parseJson(text: string, opts: ParseOptions = {}): ParseResult {
  const lenient = !!opts.lenient;
  const len = text.length;
  let pos = 0;
  const warnings: JWarning[] = [];
  let warningTotal = 0;
  const fixes: JFix[] = [];

  const warn = (kind: WarningKind, message: string, offset: number) => {
    warningTotal++;
    if (warnings.length < 200) warnings.push({ kind, message, offset, ...lineCol(text, offset) });
  };
  const fix = (kind: FixKind, message: string, start: number, end: number, replacement: string) => {
    fixes.push({ kind, message, start, end, replacement, before: text.slice(start, end), ...lineCol(text, start) });
  };
  const fail = (message: string, offset: number): never => {
    throw new Fail(message, offset);
  };
  const unexpected = (offset: number, hint = ""): never => {
    if (offset >= len) return fail("Unexpected end of JSON input", len);
    return fail(`Unexpected token ${describeChar(text, offset)}${hint}`, offset);
  };
  const where = (offset: number) => {
    const lc = lineCol(text, offset);
    return `line ${lc.line}, column ${lc.column}`;
  };

  const skip = () => {
    while (pos < len) {
      const c = text[pos];
      if (WS.has(c)) pos++;
      else if (INVISIBLE.test(c)) {
        warn("invisible", `Invisible character U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")} ignored`, pos);
        pos++;
      } else if (c === "/" && (text[pos + 1] === "/" || text[pos + 1] === "*")) {
        const s = pos;
        if (text[pos + 1] === "/") {
          let e = text.indexOf("\n", pos);
          if (e === -1) e = len;
          pos = e;
        } else {
          const e = text.indexOf("*/", pos + 2);
          if (e === -1) fail("Unterminated comment", pos);
          pos = e + 2;
        }
        if (!lenient) fail("Unexpected token `/` (comments are not allowed in JSON)", s);
        fix("comment", "Remove comment", s, pos, "");
      } else break;
    }
  };

  const readString = (): { raw: string; value: string } => {
    const s = pos;
    const q = text[pos];
    if (q === "'" && !lenient) unexpected(pos, " (JSON strings use double quotes)");
    pos++;
    let out = "";
    let segStart = pos;
    let hasHigh = false;
    while (true) {
      if (pos >= len) fail("Unterminated string", s);
      const c = text[pos];
      if (c === q) break;
      const code = c.charCodeAt(0);
      if (code < 0x20) fail("Bad control character in string literal (use \\n or \\t)", pos);
      if (code >= 0xd800 && code <= 0xdfff) hasHigh = true;
      if (c === "\\") {
        const n = text[pos + 1];
        if (n === undefined) fail("Unterminated string", s);
        if (n === "u") {
          const hex = text.slice(pos + 2, pos + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail("Bad Unicode escape in string", pos);
          const cp = parseInt(hex, 16);
          if (cp >= 0xd800 && cp <= 0xdbff) {
            const nx = text.slice(pos + 6, pos + 12);
            if (!/^\\u[dD][c-fC-F][0-9a-fA-F]{2}$/.test(nx)) warn("lone-surrogate", "Lone surrogate escape (not valid Unicode)", pos);
          } else if (cp >= 0xdc00 && cp <= 0xdfff) {
            const pv = text.slice(Math.max(s, pos - 6), pos);
            if (!/^\\u[dD][89abAB][0-9a-fA-F]{2}$/.test(pv)) warn("lone-surrogate", "Lone surrogate escape (not valid Unicode)", pos);
          }
          pos += 6;
        } else if ('"\\/bfnrt'.includes(n)) pos += 2;
        else if (q === "'" && n === "'") {
          out += text.slice(segStart, pos) + "'";
          pos += 2;
          segStart = pos;
        } else fail(`Bad escaped character \`\\${n}\``, pos);
      } else if (q === "'" && c === '"') {
        out += text.slice(segStart, pos) + '\\"';
        pos++;
        segStart = pos;
      } else pos++;
    }
    out += text.slice(segStart, pos);
    pos++;
    if (hasHigh && /(?:[\ud800-\udbff](?![\udc00-\udfff]))|(?:(?<![\ud800-\udbff])[\udc00-\udfff])/.test(out)) {
      warn("lone-surrogate", "Lone surrogate character in string", s);
    }
    if (q === "'") {
      const raw = `"${out}"`;
      fix("single-quote", "Use double quotes for string", s, pos, raw);
      return { raw, value: JSON.parse(raw) as string };
    }
    const raw = text.slice(s, pos);
    return { raw, value: out.includes("\\") ? (JSON.parse(raw) as string) : out };
  };

  const NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  const readNumber = (): JNode => {
    const s = pos;
    NUM.lastIndex = pos;
    const m = NUM.exec(text);
    let raw: string;
    const tail = m ? (text[s + m[0].length] ?? "") : "";
    const needsLenient = lenient && m !== null && (/[xX.]/.test(tail) || (/\d/.test(tail) && /^-?0$/.test(m[0])));
    if (m && m[0].length > 0 && m[0] !== "-" && !needsLenient) {
      raw = m[0];
      pos += raw.length;
      if (/[0-9]/.test(text[pos] ?? "") && /^-?0$/.test(raw) && !lenient) {
        fail("Unexpected number: leading zeros are not allowed in JSON", s);
      }
      if (/^[.eE]/.test(text[pos] ?? "") && !lenient) {
        fail(`Unexpected token ${describeChar(text, pos)} in number`, pos);
      }
    } else {
      if (!lenient) {
        if (text[s] === "-" || text[s] === "+" || text[s] === ".") {
          unexpected(text[s] === "-" ? s + 1 : s, " (invalid number)");
        }
        unexpected(s);
      }
      const lm = /^[+-]?(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|Infinity)/.exec(text.slice(s, s + 400));
      if (!lm) return unexpected(s);
      const lit = lm[0];
      pos = s + lit.length;
      if (/Infinity/.test(lit)) {
        fix("nan", "Infinity is not valid JSON; use null", s, pos, "null");
        return { kind: "null", start: s, end: pos, raw: "null" };
      }
      const sign = lit.startsWith("-") ? "-" : "";
      const body = lit.replace(/^[+-]/, "");
      let norm: string;
      if (/^0[xX]/.test(body)) norm = sign + BigInt(body).toString();
      else {
        let b = body;
        if (b.startsWith(".")) b = "0" + b;
        b = b.replace(/\.(?=$|[eE])/, "");
        b = b.replace(/^0+(?=\d)/, "");
        norm = sign + b;
      }
      fix("number-format", "Normalise number to valid JSON", s, pos, norm);
      raw = norm;
    }
    if (raw.length > 15) {
      const intLike = /^-?\d+$/.test(raw);
      const lossy = intLike
        ? !Number.isSafeInteger(Number(raw))
        : !Number.isFinite(Number(raw)) || raw.replace(/[eE].*$/, "").replace(/^-?0?\.?0*|\./g, "").length > 17;
      if (lossy) warn("precision", `Number ${raw.length > 30 ? raw.slice(0, 30) + "…" : raw} cannot be represented exactly as a JavaScript number`, s);
    }
    if (/^-0(?:\.0+)?(?:[eE].*)?$/.test(raw)) warn("negative-zero", "Negative zero (-0) preserved as written", s);
    return { kind: "number", start: s, end: pos, raw };
  };

  const readScalar = (): JNode => {
    const s = pos;
    const c = text[pos];
    if (c === '"' || (c === "'" && lenient)) {
      const r = readString();
      return { kind: "string", start: s, end: pos, raw: r.raw };
    }
    if (c === "-" || (c >= "0" && c <= "9") || (lenient && (c === "+" || c === "." || c === "I"))) return readNumber();
    const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(pos, pos + 16));
    if (m) {
      const w = m[0];
      if (w === "true" || w === "false" || w === "null") {
        pos += w.length;
        return { kind: w === "null" ? "null" : "boolean", start: s, end: pos, raw: w };
      }
      if (lenient) {
        if (PY[w]) {
          pos += w.length;
          fix("python-literal", `${PY[w][1]} is not JSON; use ${PY[w][0]}`, s, pos, PY[w][0]);
          return { kind: PY[w][0] === "null" ? "null" : "boolean", start: s, end: pos, raw: PY[w][0] };
        }
        if (w === "NaN" || w === "undefined") {
          pos += w.length;
          fix(w === "NaN" ? "nan" : "undefined", `${w} is not valid JSON; use null`, s, pos, "null");
          return { kind: "null", start: s, end: pos, raw: "null" };
        }
      }
    }
    return unexpected(s);
  };

  const readKey = (): { raw: string; value: string; start: number } => {
    const s = pos;
    const c = text[pos];
    if (c === '"' || (c === "'" && lenient)) {
      const r = readString();
      return { raw: r.raw, value: r.value, start: s };
    }
    if (lenient) {
      const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(pos, pos + 256));
      if (m) {
        pos += m[0].length;
        const raw = JSON.stringify(m[0]);
        fix("unquoted-key", "Quote property name", s, pos, raw);
        return { raw, value: m[0], start: s };
      }
    }
    if (c === "}" || c === "]" || c === ",") return unexpected(s, c === "}" ? " (expected a property name)" : "");
    if (c === "'") return unexpected(s, " (JSON strings use double quotes)");
    return unexpected(s, " (expected a double-quoted property name)");
  };

  const stack: Frame[] = [];
  let root: JNode | undefined;

  const attach = (node: JNode) => {
    const f = stack[stack.length - 1];
    if (!f) {
      root = node;
      return;
    }
    if (f.isObj) {
      if (f.seen) {
        if (f.seen.has(f.key)) warn("duplicate-key", `Duplicate key ${f.keyRaw}; JSON.parse keeps only the last value`, f.keyStart);
        else f.seen.add(f.key);
      }
      f.node.entries!.push({ key: f.key, keyRaw: f.keyRaw, keyStart: f.keyStart, value: node });
    } else f.node.items!.push(node);
    f.state = 1;
  };

  try {
    let needValue = true;
    const open = (isObj: boolean, s: number) => {
      const node: JNode = isObj ? { kind: "object", start: s, end: s, entries: [] } : { kind: "array", start: s, end: s, items: [] };
      attach(node);
      stack.push({ node, isObj, state: 0, key: "", keyRaw: "", keyStart: 0, seen: isObj ? new Set() : null, commaPos: -1 });
    };
    const close = () => {
      const f = stack.pop()!;
      f.node.end = pos + 1;
      pos++;
    };
    const beginItem = (f: Frame) => {
      if (f.isObj) {
        const k = readKey();
        f.key = k.value;
        f.keyRaw = k.raw;
        f.keyStart = k.start;
        skip();
        if (text[pos] !== ":") {
          if (pos >= len) unexpected(pos);
          unexpected(pos, " (expected ':' after property name)");
        }
        pos++;
      }
      needValue = true;
    };
    const eof = (): never => {
      const f = stack[stack.length - 1];
      if (f) return fail(`Unexpected end of JSON input (unclosed ${f.isObj ? "{" : "["} opened at ${where(f.node.start)})`, len);
      return fail("Unexpected end of JSON input", len);
    };

    while (true) {
      skip();
      if (needValue) {
        if (pos >= len) eof();
        const c = text[pos];
        needValue = false;
        if (c === "{" || c === "[") {
          open(c === "{", pos);
          pos++;
        } else {
          if (stack.length && (c === "}" || c === "]" || c === ",")) {
            unexpected(pos, c === "," ? " (missing value)" : " (expected a value)");
          }
          if (c === ":") unexpected(pos);
          attach(readScalar());
        }
        continue;
      }
      const f = stack[stack.length - 1];
      if (!f) {
        if (pos < len) fail(`Unexpected token ${describeChar(text, pos)} after end of JSON value`, pos);
        break;
      }
      const closer = f.isObj ? "}" : "]";
      if (pos >= len) eof();
      const c = text[pos];
      if (f.state === 0) {
        if (c === closer) close();
        else if (c === "}" || c === "]") fail(`Unexpected token \`${c}\` (expected \`${closer}\`)`, pos);
        else beginItem(f);
      } else if (f.state === 1) {
        if (c === ",") {
          f.commaPos = pos;
          pos++;
          f.state = 2;
        } else if (c === closer) close();
        else if (c === "}" || c === "]") fail(`Unexpected token \`${c}\` (expected \`${closer}\`)`, pos);
        else unexpected(pos, f.isObj ? " (expected ',' or '}' after property value)" : " (expected ',' or ']' after array element)");
      } else {
        if (c === closer) {
          if (!lenient) fail(`Unexpected token \`${c}\` (the trailing comma at ${where(f.commaPos)} is not allowed in JSON)`, pos);
          fix("trailing-comma", "Remove trailing comma", f.commaPos, f.commaPos + 1, "");
          close();
        } else if (c === ",") unexpected(pos, " (double comma)");
        else if (c === "}" || c === "]") fail(`Unexpected token \`${c}\` (expected \`${closer}\`)`, pos);
        else beginItem(f);
      }
    }
    if (!root) fail("Unexpected end of JSON input", len);
    return { ok: true, node: root as JNode, warnings, warningTotal, fixes };
  } catch (e) {
    if (e instanceof Fail) {
      const lc = lineCol(text, e.offset);
      return { ok: false, error: { message: `${e.message} at line ${lc.line}, column ${lc.column}`, offset: e.offset, ...lc } };
    }
    throw e;
  }
}

/** Error message without the "at line, column" suffix, for display next to a marker. */
export function shortMessage(err: JsonError): string {
  return err.message.replace(/ at line \d+, column \d+$/, "");
}

export function applyFixes(text: string, fixes: JFix[]): string {
  const sorted = [...fixes].sort((a, b) => a.start - b.start);
  let out = "";
  let last = 0;
  for (const f of sorted) {
    if (f.start < last) continue;
    out += text.slice(last, f.start) + f.replacement;
    last = f.end;
  }
  return out + text.slice(last);
}

export type RepairResult = { ok: true; text: string; fixes: JFix[] } | { ok: false; error: JsonError };

/** Lenient parse + apply the recorded fixes to the original text (formatting kept). Result is verified as strict JSON. */
export function repairJson(text: string): RepairResult {
  const r = parseJson(text, { lenient: true });
  if (!r.ok) return r;
  const fixed = applyFixes(text, r.fixes);
  const check = parseJson(fixed);
  if (!check.ok) return check;
  return { ok: true, text: fixed, fixes: r.fixes };
}

/* ---------- output ---------- */

export type Indent = number | "\t";
export interface StringifyOptions {
  indent?: Indent; // 0 = minified
  sortKeys?: "asc" | "desc" | null;
  /** When given, filled with JSON-pointer -> 0-based line of the pretty output. */
  pointerLines?: Map<string, number>;
}

const escPtr = (s: string) => s.replace(/~/g, "~0").replace(/\//g, "~1");

export function sortedEntries(entries: JEntry[], dir: "asc" | "desc"): JEntry[] {
  const out = entries.slice();
  out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) * (dir === "asc" ? 1 : -1));
  return out;
}

/** Iterative pretty/minified output that keeps number and string spelling exactly. */
export function stringifyNode(root: JNode, opts: StringifyOptions = {}): string {
  const indent = opts.indent === undefined ? 2 : opts.indent;
  const unit = indent === "\t" ? "\t" : " ".repeat(indent);
  const pretty = indent === "\t" || indent > 0;
  const colon = pretty ? ": " : ":";
  const lines = opts.pointerLines;
  let line = 0;
  const parts: string[] = [];
  let chunk = "";
  const emit = (s: string) => {
    chunk += s;
    if (chunk.length > 65536) {
      parts.push(chunk);
      chunk = "";
    }
  };
  const newline = (depth: number) => {
    if (!pretty) return;
    emit("\n" + unit.repeat(depth));
    line++;
  };
  interface It {
    node: JNode;
    i: number;
    entries?: JEntry[];
    ptr: string;
  }
  const stack: It[] = [];
  const begin = (node: JNode, ptr: string) => {
    if (lines) lines.set(ptr, line);
    if (node.kind === "object" || node.kind === "array") {
      const n = (node.kind === "object" ? node.entries! : node.items!).length;
      if (n === 0) {
        emit(node.kind === "object" ? "{}" : "[]");
        return;
      }
      emit(node.kind === "object" ? "{" : "[");
      stack.push({
        node,
        i: 0,
        entries: node.kind === "object" ? (opts.sortKeys ? sortedEntries(node.entries!, opts.sortKeys) : node.entries!) : undefined,
        ptr,
      });
    } else emit(node.raw!);
  };
  begin(root, "");
  while (stack.length) {
    const it = stack[stack.length - 1];
    const isObj = it.node.kind === "object";
    const total = isObj ? it.entries!.length : it.node.items!.length;
    if (it.i >= total) {
      stack.pop();
      newline(stack.length);
      emit(isObj ? "}" : "]");
      continue;
    }
    if (it.i > 0) emit(",");
    newline(stack.length);
    if (isObj) {
      const e = it.entries![it.i];
      emit(e.keyRaw + colon);
      it.i++;
      begin(e.value, lines ? `${it.ptr}/${escPtr(e.key)}` : "");
    } else {
      const child = it.node.items![it.i];
      const idx = it.i;
      it.i++;
      begin(child, lines ? `${it.ptr}/${idx}` : "");
    }
  }
  parts.push(chunk);
  return parts.join("");
}

/** Iterative pre-order traversal. */
export function walk(root: JNode, fn: (node: JNode, depth: number) => void): void {
  const stack: { n: JNode; d: number }[] = [{ n: root, d: 1 }];
  while (stack.length) {
    const { n, d } = stack.pop()!;
    fn(n, d);
    if (n.items) for (let i = n.items.length - 1; i >= 0; i--) stack.push({ n: n.items[i], d: d + 1 });
    else if (n.entries) for (let i = n.entries.length - 1; i >= 0; i--) stack.push({ n: n.entries[i].value, d: d + 1 });
  }
}

export interface JsonStats {
  bytes: number;
  depth: number;
  keys: number;
  objects: number;
  arrays: number;
  strings: number;
  numbers: number;
  booleans: number;
  nulls: number;
  nodes: number;
  longestString: number;
}

export function statsOf(root: JNode, text: string): JsonStats {
  const s: JsonStats = {
    bytes: new TextEncoder().encode(text).length,
    depth: 0,
    keys: 0,
    objects: 0,
    arrays: 0,
    strings: 0,
    numbers: 0,
    booleans: 0,
    nulls: 0,
    nodes: 0,
    longestString: 0,
  };
  walk(root, (n, d) => {
    s.nodes++;
    if (d > s.depth) s.depth = d;
    switch (n.kind) {
      case "object":
        s.objects++;
        s.keys += n.entries!.length;
        break;
      case "array":
        s.arrays++;
        break;
      case "string":
        s.strings++;
        if (n.raw!.length - 2 > s.longestString) s.longestString = n.raw!.length - 2;
        break;
      case "number":
        s.numbers++;
        break;
      case "boolean":
        s.booleans++;
        break;
      default:
        s.nulls++;
    }
  });
  return s;
}

/* ---------- values ---------- */

/** Number kept with its exact spelling (used for strict 1 vs 1.0 comparisons). */
export class JsonNum {
  raw: string;
  constructor(raw: string) {
    this.raw = raw;
  }
  toJSON() {
    return Number(this.raw);
  }
}

export type JValue = null | boolean | number | bigint | string | JsonNum | JValue[] | { [k: string]: JValue };

export interface ToValueOptions {
  /** "native": numbers become JS numbers, integers beyond 2^53 become bigint. "raw": every number is a JsonNum. */
  numbers?: "native" | "raw";
}

export function numberValue(raw: string): number | bigint {
  if (/^-?\d+$/.test(raw)) {
    const n = Number(raw);
    if (Number.isSafeInteger(n)) return n;
    return BigInt(raw);
  }
  return Number(raw);
}

export function scalarValue(node: JNode, opts: ToValueOptions = {}): JValue {
  switch (node.kind) {
    case "string":
      return JSON.parse(node.raw!) as string;
    case "number":
      return opts.numbers === "raw" ? new JsonNum(node.raw!) : numberValue(node.raw!);
    case "boolean":
      return node.raw === "true";
    default:
      return null;
  }
}

function setKey(o: Record<string, JValue>, k: string, v: JValue) {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  else o[k] = v;
}

/** Iterative AST -> plain value (duplicate keys: last wins, like JSON.parse). */
export function toValue(root: JNode, opts: ToValueOptions = {}): JValue {
  if (root.kind !== "object" && root.kind !== "array") return scalarValue(root, opts);
  const make = (n: JNode): JValue => (n.kind === "object" ? {} : []);
  const top = make(root);
  const stack: { n: JNode; v: JValue }[] = [{ n: root, v: top }];
  while (stack.length) {
    const { n, v } = stack.pop()!;
    if (n.kind === "object") {
      for (const e of n.entries!) {
        const c = e.value;
        if (c.kind === "object" || c.kind === "array") {
          const cv = make(c);
          setKey(v as Record<string, JValue>, e.key, cv);
          stack.push({ n: c, v: cv });
        } else setKey(v as Record<string, JValue>, e.key, scalarValue(c, opts));
      }
    } else {
      for (const c of n.items!) {
        if (c.kind === "object" || c.kind === "array") {
          const cv = make(c);
          (v as JValue[]).push(cv);
          stack.push({ n: c, v: cv });
        } else (v as JValue[]).push(scalarValue(c, opts));
      }
    }
  }
  return top;
}

export function stringifyValue(v: JValue, indent: Indent = 2): string {
  const unit = indent === "\t" ? "\t" : " ".repeat(indent);
  const pretty = indent === "\t" || indent > 0;
  const walkV = (x: JValue, lv: number): string => {
    if (x === null) return "null";
    switch (typeof x) {
      case "boolean":
        return x ? "true" : "false";
      case "number":
        return Number.isFinite(x) ? (Object.is(x, -0) ? "-0" : String(x)) : "null";
      case "bigint":
        return x.toString();
      case "string":
        return JSON.stringify(x);
    }
    if (x instanceof JsonNum) return x.raw;
    const pad = pretty ? "\n" + unit.repeat(lv + 1) : "";
    const end = pretty ? "\n" + unit.repeat(lv) : "";
    if (Array.isArray(x)) {
      if (!x.length) return "[]";
      return "[" + pad + x.map((i) => walkV(i, lv + 1)).join("," + pad) + end + "]";
    }
    const keys = Object.keys(x);
    if (!keys.length) return "{}";
    return "{" + pad + keys.map((k) => JSON.stringify(k) + (pretty ? ": " : ":") + walkV(x[k], lv + 1)).join("," + pad) + end + "}";
  };
  return walkV(v, 0);
}

/* ---------- paths ---------- */

export type PathSeg = string | number;

const IDENT = /^[A-Za-z_$][\w$]*$/;

/** Dot/bracket JSONPath, e.g. $.users[2].email or $['first-name']. */
export function toJsonPath(path: PathSeg[]): string {
  let s = "$";
  for (const p of path) {
    if (typeof p === "number") s += `[${p}]`;
    else if (IDENT.test(p)) s += `.${p}`;
    else s += `['${p.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`;
  }
  return s;
}

export function toPointer(path: PathSeg[]): string {
  return path.map((p) => "/" + escPtr(String(p))).join("");
}

export function fromPointer(ptr: string): string[] {
  if (ptr === "") return [];
  if (!ptr.startsWith("/")) throw new Error(`Invalid JSON pointer: ${ptr}`);
  return ptr
    .slice(1)
    .split("/")
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/* ---------- convenience operations ---------- */

export type Analysis =
  | { ok: true; node: JNode; warnings: JWarning[]; warningTotal: number; stats: JsonStats }
  | { ok: false; error: JsonError };

export function analyze(text: string): Analysis {
  const r = parseJson(text);
  if (!r.ok) return r;
  return { ok: true, node: r.node, warnings: r.warnings, warningTotal: r.warningTotal, stats: statsOf(r.node, text) };
}

export type FormatResult = { ok: true; text: string; warnings: JWarning[] } | { ok: false; error: JsonError };

export function formatJson(text: string, indent: Indent = 2, sortKeys: "asc" | "desc" | null = null): FormatResult {
  const r = parseJson(text);
  if (!r.ok) return r;
  return { ok: true, text: stringifyNode(r.node, { indent, sortKeys }), warnings: r.warnings };
}

export function minifyJson(text: string): FormatResult {
  return formatJson(text, 0);
}

export function sortKeysJson(text: string, dir: "asc" | "desc" = "asc", indent: Indent = 2): FormatResult {
  return formatJson(text, indent, dir);
}

/** Layers of JSON-in-a-string: "{\"a\":1}" has 1, a string holding a string holding JSON has 2. */
export function unescapeJsonString(
  text: string,
): { ok: true; text: string; layers: number } | { ok: false; message: string } {
  let cur = text.trim();
  let layers = 0;
  for (let i = 0; i < 10; i++) {
    const r = parseJson(cur);
    if (!r.ok) return layers ? { ok: true, text: cur, layers } : { ok: false, message: r.error.message };
    if (r.node.kind !== "string") {
      return layers
        ? { ok: true, text: cur, layers }
        : { ok: false, message: "Input is not a JSON string literal (it must start and end with double quotes)." };
    }
    cur = JSON.parse(r.node.raw!) as string;
    layers++;
    const inner = parseJson(cur);
    if (!inner.ok || inner.node.kind !== "string") break;
  }
  return { ok: true, text: cur, layers };
}

export function escapeJsonString(text: string): string {
  return JSON.stringify(text);
}

export function detectNdjson(text: string): { isNdjson: boolean; lines: number; badLine?: number } {
  const lines = text.split(/\r?\n/);
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    const r = parseJson(l);
    if (!r.ok) return { isNdjson: false, lines: count, badLine: i + 1 };
    count++;
  }
  return { isNdjson: count >= 2, lines: count };
}

export function formatNdjson(
  text: string,
  mode: "lines" | "array" | "pretty",
  indent: Indent = 2,
): { ok: true; text: string; count: number } | { ok: false; error: JsonError } {
  const out: string[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const r = parseJson(lines[i]);
    if (!r.ok) {
      return { ok: false, error: { ...r.error, line: i + 1, message: `Line ${i + 1}: ${shortMessage(r.error)} at column ${r.error.column}` } };
    }
    out.push(stringifyNode(r.node, { indent: mode === "pretty" ? indent : 0 }));
  }
  if (mode === "array") return { ok: true, count: out.length, text: "[\n" + out.map((l) => "  " + l).join(",\n") + "\n]" };
  return { ok: true, count: out.length, text: out.join(mode === "pretty" ? "\n\n" : "\n") };
}

export function maxDepth(root: JNode): number {
  let d = 0;
  walk(root, (_n, depth) => {
    if (depth > d) d = depth;
  });
  return d;
}

export const SAMPLE_JSON = `{
  "id": 12345678901234567890,
  "name": "JSON Studio",
  "tags": ["format", "validate", "tree"],
  "active": true,
  "score": 98.60,
  "owner": { "name": "Ada", "email": "ada@example.com", "joined": "2024-03-05T10:15:00Z" },
  "items": [
    { "sku": "A-1", "qty": 2, "price": 9.5 },
    { "sku": "B-7", "qty": 1, "price": 24 }
  ],
  "notes": null
}`;
