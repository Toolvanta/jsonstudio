import { hasKey, isBigIntLiteral, isObj, ParseError, setKey, toIssue, type Obj, type Parsed, type Value, type Written } from "./types.ts";

/* ---------- parser (TOML 1.0) ---------- */

class TReader {
  s: string;
  pos = 0;
  line = 1;
  lineStart = 0;
  warnings: string[] = [];
  constructor(s: string) {
    this.s = s;
  }
  col(): number {
    return this.pos - this.lineStart + 1;
  }
  fail(msg: string, hint?: string): never {
    throw new ParseError(msg, this.line, this.col(), hint);
  }
  eof(): boolean {
    return this.pos >= this.s.length;
  }
  peek(): string {
    return this.s[this.pos] ?? "";
  }
  advance(n = 1) {
    for (let i = 0; i < n; i++) {
      if (this.s[this.pos] === "\n") {
        this.line++;
        this.lineStart = this.pos + 1;
      }
      this.pos++;
    }
  }
  skipSpaces() {
    while (this.peek() === " " || this.peek() === "\t") this.pos++;
  }
  skipComment() {
    if (this.peek() === "#") while (!this.eof() && this.peek() !== "\n") this.pos++;
  }
  skipWsComments() {
    for (;;) {
      this.skipSpaces();
      if (this.peek() === "#") this.skipComment();
      else if (this.peek() === "\n" || (this.peek() === "\r" && this.s[this.pos + 1] === "\n")) this.advance(this.peek() === "\r" ? 2 : 1);
      else break;
    }
  }
  endOfStatement() {
    this.skipSpaces();
    this.skipComment();
    if (this.eof()) return;
    if (this.peek() === "\r" && this.s[this.pos + 1] === "\n") this.advance();
    if (this.peek() !== "\n") this.fail(`Unexpected "${this.peek()}" after the value`, "Each key/value pair belongs on its own line.");
    this.advance();
  }
}

const BARE = /[A-Za-z0-9_-]/;

function parseKey(r: TReader): string[] {
  const parts: string[] = [];
  for (;;) {
    r.skipSpaces();
    const c = r.peek();
    if (c === '"') parts.push(parseBasicString(r));
    else if (c === "'") parts.push(parseLiteralString(r));
    else {
      let k = "";
      while (BARE.test(r.peek()) && !r.eof()) {
        k += r.peek();
        r.pos++;
      }
      if (!k) r.fail(c === "" ? "Unexpected end of input" : `Unexpected "${c}" where a key was expected`, "Keys may contain letters, digits, - and _. Quote anything else.");
      parts.push(k);
    }
    r.skipSpaces();
    if (r.peek() === ".") {
      r.pos++;
      continue;
    }
    return parts;
  }
}

function parseBasicString(r: TReader): string {
  if (r.s.startsWith('"""', r.pos)) return parseMultiline(r, '"""', true);
  r.pos++;
  let out = "";
  for (;;) {
    const c = r.peek();
    if (c === "" || c === "\n") r.fail("Unterminated string", 'Add the closing ".');
    if (c === '"') {
      r.pos++;
      return out;
    }
    if (c === "\\") out += parseEscape(r);
    else {
      if (c < " " && c !== "\t") r.fail("Control characters must be escaped in strings");
      out += c;
      r.pos++;
    }
  }
}

function parseEscape(r: TReader): string {
  r.pos++;
  const e = r.peek();
  r.pos++;
  switch (e) {
    case "b":
      return "\b";
    case "t":
      return "\t";
    case "n":
      return "\n";
    case "f":
      return "\f";
    case "r":
      return "\r";
    case '"':
      return '"';
    case "\\":
      return "\\";
    case "u":
    case "U": {
      const len = e === "u" ? 4 : 8;
      const hex = r.s.slice(r.pos, r.pos + len);
      if (!new RegExp(`^[0-9a-fA-F]{${len}}$`).test(hex)) r.fail(`Invalid \\${e} escape`);
      r.pos += len;
      return String.fromCodePoint(parseInt(hex, 16));
    }
    default:
      return r.fail(`Invalid escape "\\${e}"`, "Valid escapes: \\b \\t \\n \\f \\r \\\" \\\\ \\uXXXX \\UXXXXXXXX.");
  }
}

function parseLiteralString(r: TReader): string {
  if (r.s.startsWith("'''", r.pos)) return parseMultiline(r, "'''", false);
  r.pos++;
  const end = r.s.indexOf("'", r.pos);
  const nl = r.s.indexOf("\n", r.pos);
  if (end < 0 || (nl >= 0 && nl < end)) r.fail("Unterminated literal string", "Add the closing '.");
  const out = r.s.slice(r.pos, end);
  r.pos = end + 1;
  return out;
}

function parseMultiline(r: TReader, delim: string, escapes: boolean): string {
  const startLine = r.line;
  const startCol = r.col();
  r.advance(3);
  if (r.peek() === "\r" && r.s[r.pos + 1] === "\n") r.advance(2);
  else if (r.peek() === "\n") r.advance();
  let out = "";
  for (;;) {
    if (r.eof()) throw new ParseError("Unterminated multi-line string", startLine, startCol, `Close it with ${delim}.`);
    if (r.s.startsWith(delim, r.pos)) {
      let extra = 0;
      while (r.s[r.pos + 3 + extra] === delim[0] && extra < 2) extra++;
      out += delim[0].repeat(extra);
      r.pos += 3 + extra;
      return out;
    }
    const c = r.peek();
    if (escapes && c === "\\") {
      if (/^\\[ \t]*\r?\n/.test(r.s.slice(r.pos, r.pos + 80))) {
        r.pos++;
        while (/[ \t\r\n]/.test(r.peek()) && !r.eof()) r.advance();
      } else out += parseEscape(r);
    } else {
      if (c === "\r" && r.s[r.pos + 1] === "\n") {
        r.pos++;
        continue;
      }
      out += c;
      r.advance();
    }
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?$|^\d{2}:\d{2}:\d{2}(?:\.\d+)?$/;

function parseValue(r: TReader, depth: number): Value {
  if (depth > 200) r.fail("Nesting is too deep");
  const c = r.peek();
  if (c === '"') return parseBasicString(r);
  if (c === "'") return parseLiteralString(r);
  if (c === "[") return parseArray(r, depth);
  if (c === "{") return parseInline(r, depth);
  let m = /^[^\s,\]}#]+(?: \d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?/.exec(r.s.slice(r.pos, r.pos + 200));
  if (!m) return r.fail(c === "" ? "Missing value" : `Unexpected "${c}"`, "A value is required after =.");
  let tok = m[0];
  if (!DATE_RE.test(tok) && tok.includes(" ")) {
    m = /^[^\s,\]}#]+/.exec(tok);
    tok = m ? m[0] : tok;
  }
  r.pos += tok.length;
  if (tok === "true") return true;
  if (tok === "false") return false;
  if (DATE_RE.test(tok)) {
    if (!r.warnings.includes("Dates and times are kept as strings so they are never reformatted.")) r.warnings.push("Dates and times are kept as strings so they are never reformatted.");
    return tok;
  }
  if (/^[+-]?inf$/.test(tok)) return tok[0] === "-" ? -Infinity : Infinity;
  if (/^[+-]?nan$/.test(tok)) return NaN;
  let t: string;
  if (/^[+-]?(?:0|[1-9](?:_?\d)*)$/.test(tok)) {
    t = tok.replace(/_/g, "");
    if (isBigIntLiteral(t)) {
      r.warnings.push(`${tok} is beyond 2^53, so it is kept as a string.`);
      return t.replace(/^\+/, "");
    }
    return Number(t);
  }
  if (/^0x[0-9a-fA-F](?:_?[0-9a-fA-F])*$/.test(tok)) return parseInt(tok.slice(2).replace(/_/g, ""), 16);
  if (/^0o[0-7](?:_?[0-7])*$/.test(tok)) return parseInt(tok.slice(2).replace(/_/g, ""), 8);
  if (/^0b[01](?:_?[01])*$/.test(tok)) return parseInt(tok.slice(2).replace(/_/g, ""), 2);
  if (/^[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?$/.test(tok)) return Number(tok.replace(/_/g, ""));
  r.pos -= tok.length;
  return r.fail(`Invalid value "${tok}"`, "Strings need quotes. Numbers cannot have leading zeros or stray characters.");
}

function parseArray(r: TReader, depth: number): Value {
  r.pos++;
  const out: Value[] = [];
  for (;;) {
    r.skipWsComments();
    if (r.peek() === "]") {
      r.pos++;
      return out;
    }
    out.push(parseValue(r, depth + 1));
    r.skipWsComments();
    if (r.peek() === ",") r.pos++;
    else if (r.peek() === "]") {
      r.pos++;
      return out;
    } else r.fail(`Expected "," or "]" but found ${r.eof() ? "end of input" : `"${r.peek()}"`}`);
  }
}

function assignPath(r: TReader, root: Obj, parts: string[], value: Value, inlineSet: WeakSet<object>) {
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    const existing = hasKey(cur, k) ? cur[k] : undefined;
    if (existing === undefined) {
      const next: Obj = {};
      setKey(cur, k, next);
      cur = next;
    } else if (isObj(existing) && !inlineSet.has(existing)) cur = existing;
    else r.fail(`Key "${k}" is already defined as a value`, "A key cannot be both a value and a table.");
  }
  const last = parts[parts.length - 1];
  if (hasKey(cur, last)) r.fail(`Duplicate key "${last}"`, "Each key may be defined once per table.");
  setKey(cur, last, value);
}

function parseInline(r: TReader, depth: number): Value {
  r.pos++;
  const out: Obj = {};
  const sealed = new WeakSet<object>();
  r.skipSpaces();
  if (r.peek() === "}") {
    r.pos++;
    return out;
  }
  for (;;) {
    r.skipSpaces();
    const key = parseKey(r);
    r.skipSpaces();
    if (r.peek() !== "=") r.fail('Expected "=" after the key');
    r.pos++;
    r.skipSpaces();
    assignPath(r, out, key, parseValue(r, depth + 1), sealed);
    r.skipSpaces();
    if (r.peek() === ",") r.pos++;
    else if (r.peek() === "}") {
      r.pos++;
      return out;
    } else r.fail(`Expected "," or "}" but found ${r.eof() ? "end of input" : `"${r.peek()}"`}`, "Inline tables must stay on one line.");
  }
}

export function parseToml(input: string): Parsed {
  try {
    const r = new TReader(input.charCodeAt(0) === 0xfeff ? input.slice(1) : input);
    const root: Obj = {};
    const inlineSet = new WeakSet<object>();
    const arrayTables = new WeakSet<object>();
    const definedTables = new Set<object>();
    let current: Obj = root;
    for (;;) {
      r.skipWsComments();
      if (r.eof()) break;
      if (r.peek() === "[") {
        const isArr = r.s[r.pos + 1] === "[";
        r.pos += isArr ? 2 : 1;
        const path = parseKey(r);
        r.skipSpaces();
        if (!r.s.startsWith(isArr ? "]]" : "]", r.pos)) r.fail(`Expected "${isArr ? "]]" : "]"}" to close the table header`);
        r.pos += isArr ? 2 : 1;
        let cur = root;
        for (let i = 0; i < path.length; i++) {
          const k = path[i];
          const last = i === path.length - 1;
          const existing = hasKey(cur, k) ? cur[k] : undefined;
          if (last && isArr) {
            if (existing === undefined) {
              const arr: Value[] = [];
              arrayTables.add(arr);
              setKey(cur, k, arr);
              const t: Obj = {};
              arr.push(t);
              cur = t;
            } else if (Array.isArray(existing) && arrayTables.has(existing)) {
              const t: Obj = {};
              existing.push(t);
              cur = t;
            } else r.fail(`"${k}" is already defined and cannot become an array of tables`);
          } else if (existing === undefined) {
            const t: Obj = {};
            setKey(cur, k, t);
            cur = t;
            if (last) definedTables.add(t);
          } else if (Array.isArray(existing) && arrayTables.has(existing)) {
            cur = existing[existing.length - 1] as Obj;
          } else if (isObj(existing) && !inlineSet.has(existing)) {
            if (last) {
              if (definedTables.has(existing)) r.fail(`Table [${path.join(".")}] is defined more than once`, "Each table header may appear only once.");
              definedTables.add(existing);
            }
            cur = existing;
          } else r.fail(`"${k}" is already defined as a value`);
        }
        current = cur;
        r.endOfStatement();
        continue;
      }
      const key = parseKey(r);
      r.skipSpaces();
      if (r.peek() !== "=") r.fail('Expected "=" after the key', "Write key = value.");
      r.pos++;
      r.skipSpaces();
      const v = parseValue(r, 0);
      if (isObj(v)) inlineSet.add(v);
      assignPath(r, current, key, v, inlineSet);
      r.endOfStatement();
    }
    return { ok: true, value: root, warnings: r.warnings };
  } catch (e) {
    return { ok: false, error: toIssue(e) };
  }
}

/* ---------- writer ---------- */

export type TomlWriteOptions = {
  /** Write nested tables as inline tables ({ a = 1 }) instead of [sections]. */
  inline: boolean;
  /** What to do with null (TOML has no null). */
  nulls: "drop" | "empty";
  /** Key to wrap a top-level array/scalar under (TOML documents must be tables). */
  wrapKey: string;
};

export const TOML_WRITE_DEFAULTS: TomlWriteOptions = { inline: false, nulls: "drop", wrapKey: "data" };

function tomlKey(k: string): string {
  return /^[A-Za-z0-9_-]+$/.test(k) ? k : tomlString(k);
}

function tomlString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else if (code < 0x20 || code === 0x7f) out += "\\u" + code.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + '"';
}

function tomlScalar(v: Value): string {
  if (typeof v === "string") return tomlString(v);
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number") {
    if (Number.isNaN(v)) return "nan";
    if (v === Infinity) return "inf";
    if (v === -Infinity) return "-inf";
    return String(v);
  }
  return '""';
}

export function stringifyToml(value: Value, opts: Partial<TomlWriteOptions> = {}): Written {
  const o = { ...TOML_WRITE_DEFAULTS, ...opts };
  const warnings: string[] = [];
  let nullCount = 0;
  let root: Obj;
  if (isObj(value)) root = value;
  else {
    root = {};
    setKey(root, o.wrapKey, value);
    warnings.push(`TOML documents must be tables, so the ${Array.isArray(value) ? "list" : "value"} is stored under the key "${o.wrapKey}".`);
  }
  const clean = (v: Value): Value | undefined => {
    if (v === null) {
      nullCount++;
      return o.nulls === "empty" ? "" : undefined;
    }
    if (Array.isArray(v)) {
      const out: Value[] = [];
      for (const x of v) {
        const c = clean(x);
        if (c !== undefined) out.push(c);
      }
      return out;
    }
    if (isObj(v)) {
      const out: Obj = {};
      for (const [k, x] of Object.entries(v)) {
        const c = clean(x);
        if (c !== undefined) setKey(out, k, c);
      }
      return out;
    }
    return v;
  };
  root = clean(root) as Obj;
  if (nullCount) warnings.push(o.nulls === "empty" ? `TOML has no null: ${nullCount} null value${nullCount === 1 ? " was" : "s were"} written as an empty string.` : `TOML has no null: ${nullCount} null value${nullCount === 1 ? " was" : "s were"} dropped.`);

  const inlineValue = (v: Value): string => {
    if (Array.isArray(v)) return `[${v.map(inlineValue).join(", ")}]`;
    if (isObj(v)) {
      const e = Object.entries(v);
      return e.length ? `{ ${e.map(([k, x]) => `${tomlKey(k)} = ${inlineValue(x)}`).join(", ")} }` : "{}";
    }
    return tomlScalar(v);
  };
  const isTable = (v: Value): v is Obj => isObj(v);
  const isTableArray = (v: Value): v is Obj[] => Array.isArray(v) && v.length > 0 && v.every(isTable);

  const lines: string[] = [];
  const emit = (tbl: Obj, path: string[]) => {
    const simple: [string, Value][] = [];
    const subs: [string, Obj][] = [];
    const arrs: [string, Obj[]][] = [];
    for (const [k, v] of Object.entries(tbl)) {
      if (isTable(v) && !o.inline) subs.push([k, v]);
      else if (isTableArray(v) && !o.inline) arrs.push([k, v]);
      else simple.push([k, v]);
    }
    for (const [k, v] of simple) lines.push(`${tomlKey(k)} = ${inlineValue(v)}`);
    for (const [k, v] of subs) {
      const p = [...path, tomlKey(k)];
      if (lines.length) lines.push("");
      lines.push(`[${p.join(".")}]`);
      emit(v, p);
    }
    for (const [k, list] of arrs) {
      const p = [...path, tomlKey(k)];
      for (const item of list) {
        if (lines.length) lines.push("");
        lines.push(`[[${p.join(".")}]]`);
        emit(item, p);
      }
    }
  };
  emit(root, []);
  return { ok: true, text: lines.join("\n") + (lines.length ? "\n" : ""), warnings };
}
