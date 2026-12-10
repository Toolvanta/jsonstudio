// A compact jq interpreter written for the browser (no WASM download, no eval).
// Covers the filters people use daily: paths, slices, iteration, pipes, comma, object/array construction,
// string interpolation, comparison and arithmetic, if/elif/else, try/catch, reduce, `as $x` bindings,
// assignment (=, |=, += ...), del/paths/getpath, ~100 builtins and the @csv/@tsv/@json/@base64/@uri/@html/@sh formats.
// Not supported (reported, never silently ignored): def, foreach, label/break, import, destructuring patterns,
// date builtins, SQL-style builtins and streaming. Runtime is bounded by a step budget and a time limit.
import { cloneValue } from "./diff.ts";
import { JsonNum, stringifyValue, type JValue, type PathSeg } from "./json.ts";

export class JqError extends Error {
  offset: number | null;
  constructor(message: string, offset: number | null = null) {
    super(message);
    this.offset = offset;
  }
}

type Obj = { [k: string]: JValue };
const isObj = (v: JValue): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof JsonNum);
const has = (o: Obj, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------- lexer ---------- */

type Tok =
  | { t: "num"; v: number; pos: number }
  | { t: "str"; parts: (string | Tok[])[]; pos: number }
  | { t: "id"; v: string; pos: number }
  | { t: "var"; v: string; pos: number }
  | { t: "fmt"; v: string; pos: number }
  | { t: "op"; v: string; pos: number }
  | { t: "eof"; pos: number };

const OPS = ["//=", "|=", "+=", "-=", "*=", "/=", "%=", "==", "!=", "<=", ">=", "//", "..", "|", ",", "+", "-", "*", "/", "%", "<", ">", "=", "(", ")", "[", "]", "{", "}", ":", ";", "?", "."];
const IDENT_START = /[A-Za-z_]/;
const IDENT_CHAR = /[A-Za-z0-9_]/;

function tokenize(src: string, start: number, stopAtParen: boolean): { toks: Tok[]; end: number } {
  const toks: Tok[] = [];
  let i = start;
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "#") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === '"') {
      const parts: (string | Tok[])[] = [];
      let cur = "";
      const pos = i;
      i++;
      let closed = false;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '"') {
          closed = true;
          i++;
          break;
        }
        if (ch === "\\") {
          const n = src[i + 1];
          if (n === "(") {
            const sub = tokenize(src, i + 2, true);
            parts.push(cur);
            cur = "";
            parts.push(sub.toks);
            i = sub.end;
            continue;
          }
          const map: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" };
          if (n === "u") {
            const hex = src.slice(i + 2, i + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new JqError("Invalid \\u escape in string", i);
            cur += String.fromCharCode(parseInt(hex, 16));
            i += 6;
            continue;
          }
          if (n in map) {
            cur += map[n];
            i += 2;
            continue;
          }
          throw new JqError(`Invalid escape \\${n ?? ""} in string`, i);
        }
        cur += ch;
        i++;
      }
      if (!closed) throw new JqError("Unterminated string literal", pos);
      parts.push(cur);
      toks.push({ t: "str", parts, pos });
      continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new JqError("Invalid number", i);
      toks.push({ t: "num", v: Number(m[0]), pos: i });
      i += m[0].length;
      continue;
    }
    if (c === "$" || c === "@") {
      let j = i + 1;
      while (j < src.length && (IDENT_CHAR.test(src[j]) || (c === "$" && src[j] === ":" && src[j + 1] === ":"))) j++;
      const name = src.slice(i + 1, j);
      if (!name) throw new JqError(`Expected a name after ${c}`, i);
      toks.push({ t: c === "$" ? "var" : "fmt", v: name, pos: i });
      i = j;
      continue;
    }
    if (IDENT_START.test(c)) {
      let j = i + 1;
      while (j < src.length && (IDENT_CHAR.test(src[j]) || (src[j] === ":" && src[j + 1] === ":" && IDENT_START.test(src[j + 2] ?? "")))) j += src[j] === ":" ? 2 : 1;
      toks.push({ t: "id", v: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new JqError(`Unexpected character ${JSON.stringify(c)}`, i);
    if (stopAtParen) {
      if (op === "(") depth++;
      if (op === ")") {
        if (depth === 0) return { toks, end: i + 1 };
        depth--;
      }
    }
    toks.push({ t: "op", v: op, pos: i });
    i += op.length;
  }
  if (stopAtParen) throw new JqError("Unterminated string interpolation (missing ')')", start);
  return { toks, end: i };
}

/* ---------- AST + parser ---------- */

type N =
  | { t: "id" }
  | { t: "rec" }
  | { t: "lit"; v: JValue }
  | { t: "index"; target: N; idx: N; opt?: boolean }
  | { t: "slice"; target: N; from: N | null; to: N | null }
  | { t: "iter"; target: N }
  | { t: "pipe"; l: N; r: N }
  | { t: "comma"; l: N; r: N }
  | { t: "bin"; op: string; l: N; r: N }
  | { t: "neg"; e: N }
  | { t: "and" | "or" | "alt"; l: N; r: N }
  | { t: "if"; cond: N; then: N; else: N | null }
  | { t: "try"; body: N; handler: N | null }
  | { t: "arr"; e: N | null }
  | { t: "obj"; entries: { k: N; v: N }[] }
  | { t: "str"; parts: (string | N)[]; fmt: string | null }
  | { t: "fmt"; name: string }
  | { t: "var"; name: string }
  | { t: "as"; src: N; name: string; body: N }
  | { t: "reduce"; src: N; name: string; init: N; update: N }
  | { t: "assign"; op: string; l: N; r: N }
  | { t: "call"; name: string; args: N[]; pos: number };

const KEYWORDS = new Set(["if", "then", "elif", "else", "end", "and", "or", "as", "reduce", "foreach", "try", "catch", "def", "import", "include", "label", "__loc__"]);

class Parser {
  toks: Tok[];
  i = 0;
  end: number;
  constructor(toks: Tok[], end: number) {
    this.toks = toks;
    this.end = end;
  }
  get cur(): Tok {
    return this.toks[this.i] ?? { t: "eof", pos: this.end };
  }
  isOp(v: string) {
    const c = this.cur;
    return c.t === "op" && c.v === v;
  }
  isKw(v: string) {
    const c = this.cur;
    return c.t === "id" && c.v === v;
  }
  describe(t: Tok): string {
    return t.t === "eof" ? "end of program" : t.t === "num" ? String(t.v) : t.t === "str" ? "a string" : t.t === "var" ? `$${t.v}` : t.t === "fmt" ? `@${t.v}` : `'${t.v}'`;
  }
  expectOp(v: string) {
    if (!this.isOp(v)) throw new JqError(`Syntax error: expected '${v}' but found ${this.describe(this.cur)}`, this.cur.pos);
    this.i++;
  }
  expectKw(v: string) {
    if (!this.isKw(v)) throw new JqError(`Syntax error: expected '${v}' but found ${this.describe(this.cur)}`, this.cur.pos);
    this.i++;
  }
  parseProgram(): N {
    if (this.toks.length === 0) return { t: "id" };
    if (this.isKw("def")) throw new JqError("Function definitions (def) are not supported in this jq", this.cur.pos);
    const n = this.pipe(false);
    if (this.cur.t !== "eof") throw new JqError(`Syntax error: unexpected ${this.describe(this.cur)}`, this.cur.pos);
    return n;
  }
  pipe(noComma: boolean): N {
    const l = noComma ? this.alt() : this.comma();
    if (this.isOp("|")) {
      this.i++;
      return { t: "pipe", l, r: this.pipe(noComma) };
    }
    return l;
  }
  comma(): N {
    let l = this.alt();
    while (this.isOp(",")) {
      this.i++;
      l = { t: "comma", l, r: this.alt() };
    }
    return l;
  }
  alt(): N {
    const l = this.assign();
    if (this.isOp("//")) {
      this.i++;
      return { t: "alt", l, r: this.alt() };
    }
    return l;
  }
  assign(): N {
    const l = this.or();
    const c = this.cur;
    if (c.t === "op" && ["=", "|=", "+=", "-=", "*=", "/=", "%=", "//="].includes(c.v)) {
      this.i++;
      return { t: "assign", op: c.v, l, r: this.alt() };
    }
    return l;
  }
  or(): N {
    let l = this.and();
    while (this.isKw("or")) {
      this.i++;
      l = { t: "or", l, r: this.and() };
    }
    return l;
  }
  and(): N {
    let l = this.cmp();
    while (this.isKw("and")) {
      this.i++;
      l = { t: "and", l, r: this.cmp() };
    }
    return l;
  }
  cmp(): N {
    const l = this.add();
    const c = this.cur;
    if (c.t === "op" && ["==", "!=", "<", "<=", ">", ">="].includes(c.v)) {
      this.i++;
      return { t: "bin", op: c.v, l, r: this.add() };
    }
    return l;
  }
  add(): N {
    let l = this.mul();
    for (;;) {
      const c = this.cur;
      if (c.t === "op" && (c.v === "+" || c.v === "-")) {
        this.i++;
        l = { t: "bin", op: c.v, l, r: this.mul() };
      } else return l;
    }
  }
  mul(): N {
    let l = this.unary();
    for (;;) {
      const c = this.cur;
      if (c.t === "op" && (c.v === "*" || c.v === "/" || c.v === "%")) {
        this.i++;
        l = { t: "bin", op: c.v, l, r: this.unary() };
      } else return l;
    }
  }
  unary(): N {
    if (this.isOp("-")) {
      this.i++;
      return { t: "neg", e: this.unary() };
    }
    return this.postfix();
  }
  postfix(): N {
    let n = this.primary();
    for (;;) {
      if (this.isOp(".")) {
        const nx = this.toks[this.i + 1];
        if (nx && nx.t === "id") {
          this.i += 2;
          n = { t: "index", target: n, idx: { t: "lit", v: nx.v } };
          continue;
        }
        if (nx && nx.t === "str") {
          this.i += 2;
          n = { t: "index", target: n, idx: this.stringNode(nx, null) };
          continue;
        }
        if (nx && nx.t === "op" && nx.v === "[") {
          this.i++;
          continue;
        }
        throw new JqError("Syntax error: expected a field name after '.'", this.cur.pos);
      }
      if (this.isOp("[")) {
        this.i++;
        n = this.bracket(n);
        continue;
      }
      if (this.isOp("?")) {
        this.i++;
        n = { t: "try", body: n, handler: null };
        continue;
      }
      if (this.isKw("as")) {
        this.i++;
        const v = this.cur;
        if (v.t !== "var") throw new JqError("Destructuring patterns in 'as' are not supported; use a single $name", this.cur.pos);
        this.i++;
        this.expectOp("|");
        return { t: "as", src: n, name: v.v, body: this.pipe(false) };
      }
      return n;
    }
  }
  bracket(target: N): N {
    if (this.isOp("]")) {
      this.i++;
      return { t: "iter", target };
    }
    if (this.isOp(":")) {
      this.i++;
      const to = this.pipe(false);
      this.expectOp("]");
      return { t: "slice", target, from: null, to };
    }
    const first = this.pipe(false);
    if (this.isOp(":")) {
      this.i++;
      if (this.isOp("]")) {
        this.i++;
        return { t: "slice", target, from: first, to: null };
      }
      const to = this.pipe(false);
      this.expectOp("]");
      return { t: "slice", target, from: first, to };
    }
    this.expectOp("]");
    return { t: "index", target, idx: first };
  }
  stringNode(tok: Extract<Tok, { t: "str" }>, fmt: string | null): N {
    const parts = tok.parts.map((p) => (typeof p === "string" ? p : new Parser(p, tok.pos).parseInner()));
    if (parts.length === 1 && typeof parts[0] === "string") return { t: "lit", v: parts[0] };
    return { t: "str", parts, fmt };
  }
  parseInner(): N {
    const n = this.pipe(false);
    if (this.cur.t !== "eof") throw new JqError(`Syntax error: unexpected ${this.describe(this.cur)}`, this.cur.pos);
    return n;
  }
  primary(): N {
    const c = this.cur;
    if (c.t === "num") {
      this.i++;
      return { t: "lit", v: c.v };
    }
    if (c.t === "str") {
      this.i++;
      return this.stringNode(c, null);
    }
    if (c.t === "fmt") {
      this.i++;
      const nx = this.cur;
      if (nx.t === "str") {
        this.i++;
        return this.stringNode(nx, c.v);
      }
      return { t: "fmt", name: c.v };
    }
    if (c.t === "var") {
      this.i++;
      return { t: "var", name: c.v };
    }
    if (c.t === "op") {
      switch (c.v) {
        case "..":
          this.i++;
          return { t: "rec" };
        case ".": {
          this.i++;
          const nx = this.cur;
          if (nx.t === "id" && !KEYWORDS.has(nx.v)) {
            this.i++;
            return { t: "index", target: { t: "id" }, idx: { t: "lit", v: nx.v } };
          }
          if (nx.t === "id" && this.toks[this.i - 1].pos + 1 === nx.pos) {
            this.i++;
            return { t: "index", target: { t: "id" }, idx: { t: "lit", v: nx.v } };
          }
          if (nx.t === "str") {
            this.i++;
            return { t: "index", target: { t: "id" }, idx: this.stringNode(nx, null) };
          }
          if (nx.t === "op" && nx.v === "[") {
            this.i++;
            return this.bracket({ t: "id" });
          }
          return { t: "id" };
        }
        case "(": {
          this.i++;
          const e = this.pipe(false);
          this.expectOp(")");
          return e;
        }
        case "[": {
          this.i++;
          if (this.isOp("]")) {
            this.i++;
            return { t: "arr", e: null };
          }
          const e = this.pipe(false);
          this.expectOp("]");
          return { t: "arr", e };
        }
        case "{":
          this.i++;
          return this.object();
        case "-":
          return this.unary();
      }
      throw new JqError(`Syntax error: unexpected '${c.v}'`, c.pos);
    }
    if (c.t === "id") {
      switch (c.v) {
        case "if":
          return this.ifExpr();
        case "try": {
          this.i++;
          const body = this.postfixNoAs();
          let handler: N | null = null;
          if (this.isKw("catch")) {
            this.i++;
            handler = this.postfixNoAs();
          }
          return { t: "try", body, handler };
        }
        case "reduce": {
          this.i++;
          const src = this.postfixNoAs();
          this.expectKw("as");
          const v = this.cur;
          if (v.t !== "var") throw new JqError("reduce needs 'as $name'", this.cur.pos);
          this.i++;
          this.expectOp("(");
          const init = this.pipe(false);
          this.expectOp(";");
          const update = this.pipe(false);
          this.expectOp(")");
          return { t: "reduce", src, name: v.v, init, update };
        }
        case "foreach":
        case "def":
        case "label":
        case "import":
        case "include":
          throw new JqError(`'${c.v}' is not supported in this jq`, c.pos);
        case "true":
          this.i++;
          return { t: "lit", v: true };
        case "false":
          this.i++;
          return { t: "lit", v: false };
        case "null":
          this.i++;
          return { t: "lit", v: null };
      }
      if (KEYWORDS.has(c.v)) throw new JqError(`Syntax error: unexpected '${c.v}'`, c.pos);
      this.i++;
      const args: N[] = [];
      if (this.isOp("(")) {
        this.i++;
        args.push(this.pipe(false));
        while (this.isOp(";")) {
          this.i++;
          args.push(this.pipe(false));
        }
        this.expectOp(")");
      }
      return { t: "call", name: c.v, args, pos: c.pos };
    }
    throw new JqError(`Syntax error: unexpected ${this.describe(c)}`, c.pos);
  }
  postfixNoAs(): N {
    // postfix chain without consuming a following `as`
    let n = this.primary();
    for (;;) {
      if (this.isOp(".")) {
        const nx = this.toks[this.i + 1];
        if (nx && nx.t === "id") {
          this.i += 2;
          n = { t: "index", target: n, idx: { t: "lit", v: nx.v } };
          continue;
        }
        if (nx && nx.t === "op" && nx.v === "[") {
          this.i++;
          continue;
        }
        if (nx && nx.t === "str") {
          this.i += 2;
          n = { t: "index", target: n, idx: this.stringNode(nx, null) };
          continue;
        }
        break;
      }
      if (this.isOp("[")) {
        this.i++;
        n = this.bracket(n);
        continue;
      }
      if (this.isOp("?")) {
        this.i++;
        n = { t: "try", body: n, handler: null };
        continue;
      }
      break;
    }
    return n;
  }
  ifExpr(): N {
    this.i++; // if / elif
    const cond = this.pipe(false);
    this.expectKw("then");
    const then = this.pipe(false);
    if (this.isKw("elif")) return { t: "if", cond, then, else: this.ifExpr() };
    let els: N | null = null;
    if (this.isKw("else")) {
      this.i++;
      els = this.pipe(false);
    }
    this.expectKw("end");
    return { t: "if", cond, then, else: els };
  }
  object(): N {
    const entries: { k: N; v: N }[] = [];
    if (this.isOp("}")) {
      this.i++;
      return { t: "obj", entries };
    }
    for (;;) {
      const c = this.cur;
      let k: N;
      let v: N | null = null;
      if (c.t === "var") {
        this.i++;
        k = { t: "lit", v: c.v };
        v = { t: "var", name: c.v };
      } else if (c.t === "id") {
        this.i++;
        k = { t: "lit", v: c.v };
      } else if (c.t === "num") {
        this.i++;
        k = { t: "lit", v: String(c.v) };
      } else if (c.t === "str") {
        this.i++;
        k = this.stringNode(c, null);
      } else if (c.t === "fmt" && this.toks[this.i + 1]?.t === "str") {
        this.i += 2;
        k = this.stringNode(this.toks[this.i - 1] as Extract<Tok, { t: "str" }>, c.v);
      } else if (this.isOp("(")) {
        this.i++;
        k = this.pipe(false);
        this.expectOp(")");
      } else throw new JqError(`Syntax error: bad object key ${this.describe(c)}`, c.pos);
      if (this.isOp(":")) {
        this.i++;
        v = this.pipe(true);
      } else if (!v) {
        v = { t: "index", target: { t: "id" }, idx: k };
      }
      entries.push({ k, v });
      if (this.isOp(",")) {
        this.i++;
        continue;
      }
      this.expectOp("}");
      return { t: "obj", entries };
    }
  }
}

export function parseJq(src: string): N {
  const { toks } = tokenize(src, 0, false);
  return new Parser(toks, src.length).parseProgram();
}

/* ---------- values ---------- */

export function typeName(v: JValue): string {
  if (v === null) return "null";
  switch (typeof v) {
    case "boolean":
      return "boolean";
    case "number":
    case "bigint":
      return "number";
    case "string":
      return "string";
  }
  if (v instanceof JsonNum) return "number";
  return Array.isArray(v) ? "array" : "object";
}

const rank = (v: JValue): number => {
  if (v === null) return 0;
  if (v === false) return 1;
  if (v === true) return 2;
  switch (typeName(v)) {
    case "number":
      return 3;
    case "string":
      return 4;
    case "array":
      return 5;
    default:
      return 6;
  }
};

const toNum = (v: JValue): number => (typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : v instanceof JsonNum ? Number(v.raw) : NaN);

export function compare(a: JValue, b: JValue): number {
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  switch (ra) {
    case 3: {
      if (typeof a === "bigint" && typeof b === "bigint") return a < b ? -1 : a > b ? 1 : 0;
      const x = toNum(a);
      const y = toNum(b);
      return x < y ? -1 : x > y ? 1 : 0;
    }
    case 4:
      return (a as string) < (b as string) ? -1 : a === b ? 0 : 1;
    case 5: {
      const x = a as JValue[];
      const y = b as JValue[];
      for (let i = 0; i < Math.min(x.length, y.length); i++) {
        const c = compare(x[i], y[i]);
        if (c) return c;
      }
      return x.length < y.length ? -1 : x.length > y.length ? 1 : 0;
    }
    case 6: {
      const x = a as Obj;
      const y = b as Obj;
      const kx = Object.keys(x).sort();
      const ky = Object.keys(y).sort();
      const c = compare(kx, ky);
      if (c) return c;
      for (const k of kx) {
        const d = compare(x[k], y[k]);
        if (d) return d;
      }
      return 0;
    }
    default:
      return 0;
  }
}

const truthy = (v: JValue) => v !== null && v !== false;
const short = (v: JValue) => {
  const s = stringifyValue(v, 0);
  return s.length > 11 ? s.slice(0, 10) + "..." : s;
};

function tostr(v: JValue): string {
  return typeof v === "string" ? v : stringifyValue(v, 0);
}

/* ---------- evaluator ---------- */

interface Env {
  name: string;
  value: JValue;
  parent: Env | null;
}

interface Cx {
  steps: number;
  maxSteps: number;
  deadline: number;
}

function tick(cx: Cx) {
  if (++cx.steps > cx.maxSteps) throw new JqError("Query stopped: too many steps (possible infinite loop). Narrow the program or limit its output.");
  if ((cx.steps & 4095) === 0 && Date.now() > cx.deadline) throw new JqError("Query stopped: time limit exceeded");
}

function lookup(env: Env | null, name: string): { v: JValue } | null {
  for (let e = env; e; e = e.parent) if (e.name === name) return { v: e.value };
  return null;
}

function index(v: JValue, k: JValue): JValue {
  if (isObj(v) && typeof k === "string") return has(v, k) ? v[k] : null;
  if (Array.isArray(v) && (typeof k === "number" || typeof k === "bigint")) {
    let i = Math.floor(Number(k));
    if (i < 0) i += v.length;
    return i >= 0 && i < v.length ? v[i] : null;
  }
  if (v === null && (typeof k === "string" || typeof k === "number" || k === null)) return null;
  if (Array.isArray(v) && Array.isArray(k)) {
    // indices of a sub-array
    const out: number[] = [];
    for (let i = 0; i + k.length <= v.length; i++) if (k.length && k.every((x, j) => compare(v[i + j], x) === 0)) out.push(i);
    return out;
  }
  throw new JqError(`Cannot index ${typeName(v)} with ${typeof k === "string" ? `string "${k}"` : typeName(k)}`);
}

function slice(v: JValue, from: JValue, to: JValue): JValue {
  if (v === null) return null;
  if (typeof v !== "string" && !Array.isArray(v)) throw new JqError(`Cannot index ${typeName(v)} with object`);
  const len = typeof v === "string" ? [...v].length : v.length;
  const norm = (x: JValue, d: number) => {
    if (x === null) return d;
    if (typeof x !== "number" && typeof x !== "bigint") throw new JqError("Start and end indices of an array slice must be numbers");
    let n = Number(x);
    if (n < 0) n += len;
    return Math.max(0, Math.min(len, n));
  };
  const a = Math.floor(norm(from, 0));
  const b = Math.ceil(norm(to, len));
  if (typeof v === "string") return [...v].slice(a, Math.max(a, b)).join("");
  return v.slice(a, Math.max(a, b));
}

function iterate(v: JValue): JValue[] {
  if (Array.isArray(v)) return v;
  if (isObj(v)) return Object.keys(v).map((k) => v[k]);
  throw new JqError(`Cannot iterate over ${typeName(v)}${v === null ? "" : ` (${short(v)})`}`);
}

function deepMerge(a: Obj, b: Obj): Obj {
  const out: Obj = { ...a };
  for (const k of Object.keys(b)) out[k] = has(out, k) && isObj(out[k]) && isObj(b[k]) ? deepMerge(out[k] as Obj, b[k] as Obj) : b[k];
  return out;
}

function arith(op: string, a: JValue, b: JValue): JValue {
  const bad = (what: string) => new JqError(`${typeName(a)} (${short(a)}) and ${typeName(b)} (${short(b)}) cannot be ${what}`);
  switch (op) {
    case "+":
      if (a === null) return b;
      if (b === null) return a;
      if (typeName(a) === "number" && typeName(b) === "number") return toNum(a) + toNum(b);
      if (typeof a === "string" && typeof b === "string") return a + b;
      if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
      if (isObj(a) && isObj(b)) return { ...a, ...b };
      throw bad("added");
    case "-":
      if (typeName(a) === "number" && typeName(b) === "number") return toNum(a) - toNum(b);
      if (Array.isArray(a) && Array.isArray(b)) return a.filter((x) => !b.some((y) => compare(x, y) === 0));
      throw bad("subtracted");
    case "*":
      if (typeName(a) === "number" && typeName(b) === "number") return toNum(a) * toNum(b);
      if ((typeof a === "string" && typeName(b) === "number") || (typeName(a) === "number" && typeof b === "string")) {
        const s = typeof a === "string" ? a : (b as string);
        const n = toNum(typeof a === "string" ? b : a);
        if (n <= 0) return null;
        if (s.length * Math.ceil(n) > 50_000_000) throw new JqError("String repeat is too large");
        return s.repeat(Math.ceil(n));
      }
      if (isObj(a) && isObj(b)) return deepMerge(a, b);
      throw bad("multiplied");
    case "/":
      if (typeName(a) === "number" && typeName(b) === "number") {
        if (toNum(b) === 0) throw bad("divided because the divisor is zero");
        return toNum(a) / toNum(b);
      }
      if (typeof a === "string" && typeof b === "string") return splitStr(a, b);
      throw bad("divided");
    default: {
      if (typeName(a) === "number" && typeName(b) === "number") {
        const y = Math.trunc(toNum(b));
        if (y === 0) throw bad("divided because the divisor is zero");
        return Math.trunc(toNum(a)) % y;
      }
      throw bad("divided");
    }
  }
}

function splitStr(s: string, sep: string): string[] {
  if (s === "") return [];
  if (sep === "") return [...s];
  return s.split(sep);
}

function makeRegex(re: JValue, flags: JValue): RegExp {
  if (typeof re !== "string") throw new JqError(`${typeName(re)} (${short(re)}) cannot be matched, as it is not a string`);
  let f = "u";
  if (typeof flags === "string") {
    for (const c of flags) {
      if (c === "g" || c === "i") f += c;
      else if (c === "s") f += "s";
      else if (c === "x" || c === "n" || c === "l") continue;
      else throw new JqError(`${flags} is not a valid modifier string`);
    }
  }
  try {
    return new RegExp(re, f);
  } catch (e) {
    throw new JqError(`${re} (at offset 0) is not a valid regex: ${e instanceof Error ? e.message : "invalid"}`);
  }
}

function format(name: string, v: JValue): string {
  switch (name) {
    case "text":
      return tostr(v);
    case "json":
      return stringifyValue(v, 0);
    case "html":
      return tostr(v).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&#39;", '"': "&quot;" })[c] as string);
    case "uri":
      return [...new TextEncoder().encode(tostr(v))].map((b) => (/[A-Za-z0-9\-_.~]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : "%" + b.toString(16).toUpperCase().padStart(2, "0"))).join("");
    case "sh": {
      const one = (x: JValue) => {
        if (Array.isArray(x) || isObj(x)) throw new JqError(`${typeName(x)} (${short(x)}) can not be escaped for shell`);
        return typeof x === "string" ? `'${x.replace(/'/g, "'\\''")}'` : tostr(x);
      };
      return Array.isArray(v) ? v.map(one).join(" ") : one(v);
    }
    case "base64": {
      const bytes = new TextEncoder().encode(tostr(v));
      let bin = "";
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin);
    }
    case "base64d": {
      try {
        const bin = atob(tostr(v).replace(/=+$/, ""));
        return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
      } catch {
        throw new JqError(`${typeName(v)} (${short(v)}) is not valid base64 data`);
      }
    }
    case "csv":
    case "tsv": {
      if (!Array.isArray(v)) throw new JqError(`${typeName(v)} (${short(v)}) cannot be ${name}-formatted, only an array can be`);
      return v
        .map((x) => {
          if (x === null) return "";
          if (typeof x === "boolean") return x ? "true" : "false";
          if (typeName(x) === "number") return String(toNum(x));
          if (typeof x === "string") {
            return name === "csv" ? `"${x.replace(/"/g, '""')}"` : x.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
          }
          throw new JqError(`${typeName(x)} (${short(x)}) is not valid in a csv row`);
        })
        .join(name === "csv" ? "," : "\t");
    }
    default:
      throw new JqError(`${name} is not a valid format`);
  }
}

type Path = PathSeg[];

function getPath(v: JValue, p: Path): JValue {
  let cur = v;
  for (const s of p) {
    if (cur === null) return null;
    cur = index(cur, s);
  }
  return cur;
}

function setPath(root: JValue, p: Path, nv: JValue): JValue {
  if (!p.length) return nv;
  const [head, ...rest] = p;
  let base = root;
  if (base === null) base = typeof head === "number" ? [] : {};
  if (typeof head === "number") {
    if (!Array.isArray(base)) throw new JqError(`Cannot index ${typeName(base)} with number`);
    let i = head;
    if (i < 0) i += base.length;
    if (i < 0) throw new JqError("Out of bounds negative array index");
    while (base.length <= i) base.push(null);
    base[i] = setPath(base[i], rest, nv);
    return base;
  }
  if (!isObj(base)) throw new JqError(`Cannot index ${typeName(base)} with "${head}"`);
  base[head] = setPath(has(base, head) ? base[head] : null, rest, nv);
  return base;
}

function delPaths(root: JValue, paths: Path[]): JValue {
  const sorted = [...paths].sort((a, b) => compare(b as JValue[], a as JValue[]));
  const out = root;
  for (const p of sorted) {
    if (!p.length) return null;
    const parent = getPath(out, p.slice(0, -1));
    const last = p[p.length - 1];
    if (Array.isArray(parent) && typeof last === "number") {
      const i = last < 0 ? last + parent.length : last;
      if (i >= 0 && i < parent.length) parent.splice(i, 1);
    } else if (isObj(parent) && typeof last === "string") {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete parent[last];
    }
  }
  return out;
}

function* cartesian(args: N[], input: JValue, env: Env | null, cx: Cx): Generator<JValue[]> {
  if (!args.length) {
    yield [];
    return;
  }
  const rec = function* (i: number, acc: JValue[]): Generator<JValue[]> {
    if (i < 0) {
      yield acc;
      return;
    }
    for (const v of ev(args[i], input, env, cx)) yield* rec(i - 1, [v, ...acc]);
  };
  yield* rec(args.length - 1, []);
}

function sortKeys(o: Obj): string[] {
  return Object.keys(o).sort();
}

function keyedBy(arr: JValue[], f: N, env: Env | null, cx: Cx): { k: JValue[]; v: JValue }[] {
  return arr.map((v) => ({ k: [...ev(f, v, env, cx)], v }));
}

function* ev(n: N, input: JValue, env: Env | null, cx: Cx): Generator<JValue> {
  tick(cx);
  switch (n.t) {
    case "id":
      yield input;
      return;
    case "lit":
      yield n.v;
      return;
    case "rec":
      yield* recurseAll(input, cx);
      return;
    case "var": {
      const f = lookup(env, n.name);
      if (!f) {
        if (n.name === "__prog_args") {
          yield null;
          return;
        }
        throw new JqError(`$${n.name} is not defined`);
      }
      yield f.v;
      return;
    }
    case "index":
      for (const t of ev(n.target, input, env, cx)) for (const k of ev(n.idx, input, env, cx)) yield index(t, k);
      return;
    case "slice":
      for (const t of ev(n.target, input, env, cx))
        for (const to of n.to ? ev(n.to, input, env, cx) : [null as JValue])
          for (const from of n.from ? ev(n.from, input, env, cx) : [null as JValue]) yield slice(t, from, to);
      return;
    case "iter":
      for (const t of ev(n.target, input, env, cx)) yield* iterate(t);
      return;
    case "pipe":
      for (const a of ev(n.l, input, env, cx)) yield* ev(n.r, a, env, cx);
      return;
    case "comma":
      yield* ev(n.l, input, env, cx);
      yield* ev(n.r, input, env, cx);
      return;
    case "neg":
      for (const v of ev(n.e, input, env, cx)) {
        if (typeName(v) !== "number") throw new JqError(`${typeName(v)} (${short(v)}) cannot be negated`);
        yield -toNum(v);
      }
      return;
    case "and":
      for (const a of ev(n.l, input, env, cx)) {
        if (!truthy(a)) yield false;
        else for (const b of ev(n.r, input, env, cx)) yield truthy(b);
      }
      return;
    case "or":
      for (const a of ev(n.l, input, env, cx)) {
        if (truthy(a)) yield true;
        else for (const b of ev(n.r, input, env, cx)) yield truthy(b);
      }
      return;
    case "alt": {
      let any = false;
      try {
        for (const a of ev(n.l, input, env, cx)) {
          if (truthy(a)) {
            any = true;
            yield a;
          }
        }
      } catch (e) {
        if (!(e instanceof JqError) || any) {
          if (any) return;
          throw e;
        }
      }
      if (!any) yield* ev(n.r, input, env, cx);
      return;
    }
    case "bin":
      for (const b of ev(n.r, input, env, cx))
        for (const a of ev(n.l, input, env, cx)) {
          switch (n.op) {
            case "==":
              yield compare(a, b) === 0;
              break;
            case "!=":
              yield compare(a, b) !== 0;
              break;
            case "<":
              yield compare(a, b) < 0;
              break;
            case "<=":
              yield compare(a, b) <= 0;
              break;
            case ">":
              yield compare(a, b) > 0;
              break;
            case ">=":
              yield compare(a, b) >= 0;
              break;
            default:
              yield arith(n.op, a, b);
          }
        }
      return;
    case "if":
      for (const c of ev(n.cond, input, env, cx)) {
        if (truthy(c)) yield* ev(n.then, input, env, cx);
        else if (n.else) yield* ev(n.else, input, env, cx);
        else yield input;
      }
      return;
    case "try":
      try {
        for (const v of ev(n.body, input, env, cx)) yield v;
      } catch (e) {
        if (!(e instanceof JqError) || e.message.startsWith("Query stopped")) throw e;
        if (n.handler) yield* ev(n.handler, e.message, env, cx);
      }
      return;
    case "arr": {
      const out: JValue[] = [];
      if (n.e) for (const v of ev(n.e, input, env, cx)) out.push(v);
      yield out;
      return;
    }
    case "obj": {
      const build = function* (i: number, acc: Obj): Generator<JValue> {
        if (i === n.entries.length) {
          yield acc;
          return;
        }
        const { k, v } = n.entries[i];
        for (const key of ev(k, input, env, cx)) {
          if (typeof key !== "string") throw new JqError(`Object keys must be strings (got ${typeName(key)})`);
          for (const val of ev(v, input, env, cx)) yield* build(i + 1, { ...acc, [key]: val });
        }
      };
      yield* build(0, {});
      return;
    }
    case "str": {
      const build = function* (i: number, acc: string): Generator<JValue> {
        if (i === n.parts.length) {
          yield acc;
          return;
        }
        const p = n.parts[i];
        if (typeof p === "string") yield* build(i + 1, acc + p);
        else for (const v of ev(p, input, env, cx)) yield* build(i + 1, acc + (n.fmt ? format(n.fmt, v) : tostr(v)));
      };
      yield* build(0, "");
      return;
    }
    case "fmt":
      yield format(n.name, input);
      return;
    case "as":
      for (const v of ev(n.src, input, env, cx)) yield* ev(n.body, input, { name: n.name, value: v, parent: env }, cx);
      return;
    case "reduce": {
      for (const init of ev(n.init, input, env, cx)) {
        let acc: JValue | undefined = init;
        for (const item of ev(n.src, input, env, cx)) {
          let last: JValue | undefined;
          for (const r of ev(n.update, acc as JValue, { name: n.name, value: item, parent: env }, cx)) last = r;
          acc = last === undefined ? null : last;
        }
        yield acc as JValue;
      }
      return;
    }
    case "assign":
      yield* assign(n, input, env, cx);
      return;
    case "call":
      yield* call(n, input, env, cx);
      return;
  }
}

function* recurseAll(v: JValue, cx: Cx): Generator<JValue> {
  const stack: JValue[] = [v];
  while (stack.length) {
    tick(cx);
    const x = stack.pop() as JValue;
    yield x;
    if (Array.isArray(x)) for (let i = x.length - 1; i >= 0; i--) stack.push(x[i]);
    else if (isObj(x)) {
      const ks = Object.keys(x);
      for (let i = ks.length - 1; i >= 0; i--) stack.push(x[ks[i]]);
    }
  }
}

/* ---------- path expressions ---------- */

function* pathsOf(n: N, input: JValue, cur: Path, env: Env | null, cx: Cx): Generator<{ p: Path; v: JValue }> {
  tick(cx);
  switch (n.t) {
    case "id":
      yield { p: cur, v: input };
      return;
    case "rec": {
      const rec = function* (v: JValue, p: Path): Generator<{ p: Path; v: JValue }> {
        tick(cx);
        yield { p, v };
        if (Array.isArray(v)) for (let i = 0; i < v.length; i++) yield* rec(v[i], [...p, i]);
        else if (isObj(v)) for (const k of Object.keys(v)) yield* rec(v[k], [...p, k]);
      };
      yield* rec(input, cur);
      return;
    }
    case "index":
      for (const t of pathsOf(n.target, input, cur, env, cx))
        for (const k of ev(n.idx, input, env, cx)) {
          if (typeof k !== "string" && typeof k !== "number") throw new JqError("Invalid path expression");
          yield { p: [...t.p, k], v: index(t.v, k) };
        }
      return;
    case "iter":
      for (const t of pathsOf(n.target, input, cur, env, cx)) {
        const v = t.v;
        if (Array.isArray(v)) for (let i = 0; i < v.length; i++) yield { p: [...t.p, i], v: v[i] };
        else if (isObj(v)) for (const k of Object.keys(v)) yield { p: [...t.p, k], v: v[k] };
        else throw new JqError(`Cannot iterate over ${typeName(v)}${v === null ? "" : ` (${short(v)})`}`);
      }
      return;
    case "pipe":
      for (const a of pathsOf(n.l, input, cur, env, cx)) yield* pathsOf(n.r, a.v, a.p, env, cx);
      return;
    case "comma":
      yield* pathsOf(n.l, input, cur, env, cx);
      yield* pathsOf(n.r, input, cur, env, cx);
      return;
    case "if":
      for (const c of ev(n.cond, input, env, cx)) {
        if (truthy(c)) yield* pathsOf(n.then, input, cur, env, cx);
        else if (n.else) yield* pathsOf(n.else, input, cur, env, cx);
        else yield { p: cur, v: input };
      }
      return;
    case "alt": {
      let any = false;
      for (const a of pathsOf(n.l, input, cur, env, cx)) {
        if (truthy(a.v)) {
          any = true;
          yield a;
        }
      }
      if (!any) yield* pathsOf(n.r, input, cur, env, cx);
      return;
    }
    case "try":
      try {
        for (const x of pathsOf(n.body, input, cur, env, cx)) yield x;
      } catch (e) {
        if (!(e instanceof JqError) || e.message.startsWith("Query stopped")) throw e;
      }
      return;
    case "call":
      if (n.name === "empty") return;
      if (n.name === "select" && n.args.length === 1) {
        for (const c of ev(n.args[0], input, env, cx)) if (truthy(c)) yield { p: cur, v: input };
        return;
      }
      if (n.name === "recurse" && n.args.length === 0) {
        yield* pathsOf({ t: "rec" }, input, cur, env, cx);
        return;
      }
      if (n.name === "getpath" && n.args.length === 1) {
        for (const p of ev(n.args[0], input, env, cx)) {
          if (!Array.isArray(p)) throw new JqError("Path must be specified as an array");
          yield { p: [...cur, ...(p as Path)], v: getPath(input, p as Path) };
        }
        return;
      }
      if (n.name === "first" && n.args.length === 0) {
        yield { p: [...cur, 0], v: index(input, 0) };
        return;
      }
      if (n.name === "last" && n.args.length === 0) {
        yield { p: [...cur, -1], v: index(input, -1) };
        return;
      }
      if (["map", "map_values"].includes(n.name) || ["arrays", "objects", "values", "scalars", "strings", "numbers", "booleans", "nulls", "iterables"].includes(n.name)) {
        if (n.name === "map" || n.name === "map_values") throw new JqError("Invalid path expression with result of " + n.name);
        for (const v of ev(n, input, env, cx)) yield { p: cur, v };
        return;
      }
      throw new JqError(`Invalid path expression with result of ${n.name}`);
    default:
      throw new JqError("Invalid path expression");
  }
}

function* assign(n: Extract<N, { t: "assign" }>, input: JValue, env: Env | null, cx: Cx): Generator<JValue> {
  const targets = [...pathsOf(n.l, input, [], env, cx)];
  if (n.op === "|=") {
    const out = cloneValue(input);
    let result = out;
    const toDelete: Path[] = [];
    for (const t of targets) {
      const curVal = getPath(result, t.p);
      let nv: JValue | undefined;
      for (const r of ev(n.r, curVal, env, cx)) {
        nv = r;
        break;
      }
      if (nv === undefined) toDelete.push(t.p);
      else result = setPath(result, t.p, nv);
    }
    yield toDelete.length ? delPaths(result, toDelete) : result;
    return;
  }
  for (const rv of ev(n.r, input, env, cx)) {
    let result = cloneValue(input);
    for (const t of targets) {
      const curVal = getPath(result, t.p);
      let nv: JValue;
      if (n.op === "=") nv = rv;
      else if (n.op === "//=") nv = truthy(curVal) ? curVal : rv;
      else nv = arith(n.op.slice(0, -1), curVal, rv);
      result = setPath(result, t.p, nv);
    }
    yield result;
  }
}

/* ---------- builtins ---------- */

function* call(n: Extract<N, { t: "call" }>, input: JValue, env: Env | null, cx: Cx): Generator<JValue> {
  const { name, args } = n;
  const arity = args.length;
  const need = (k: number) => {
    if (arity !== k) throw new JqError(`${name}/${arity} is not defined`, n.pos);
  };
  const one = function* (fn: (a: JValue) => JValue): Generator<JValue> {
    for (const a of ev(args[0], input, env, cx)) yield fn(a);
  };
  const two = function* (fn: (a: JValue, b: JValue) => JValue): Generator<JValue> {
    for (const [a, b] of cartesian(args, input, env, cx) as Generator<[JValue, JValue]>) yield fn(a, b);
  };
  const arr = (what: string): JValue[] => {
    if (!Array.isArray(input)) throw new JqError(`${typeName(input)} (${short(input)}) cannot be ${what}`);
    return input;
  };
  const sortedBy = (f: N) => keyedBy(arr("sorted, as it is not an array"), f, env, cx).sort((a, b) => compare(a.k, b.k));
  const mathFn = (fn: (x: number) => number) => {
    if (typeName(input) !== "number") throw new JqError(`${typeName(input)} (${short(input)}) number required`);
    return fn(toNum(input));
  };

  switch (name) {
    case "empty":
      need(0);
      return;
    case "error":
      if (arity === 0) throw new JqError(typeof input === "string" ? input : `${stringifyValue(input, 0)} (not a string)`);
      for (const m of ev(args[0], input, env, cx)) throw new JqError(typeof m === "string" ? m : `${stringifyValue(m, 0)} (not a string)`);
      return;
    case "not":
      need(0);
      yield !truthy(input);
      return;
    case "select":
      need(1);
      for (const c of ev(args[0], input, env, cx)) if (truthy(c)) yield input;
      return;
    case "map":
      need(1);
      {
        const out: JValue[] = [];
        for (const x of iterate(input)) for (const r of ev(args[0], x, env, cx)) out.push(r);
        yield out;
      }
      return;
    case "map_values":
      need(1);
      if (Array.isArray(input)) {
        const out: JValue[] = [];
        for (const x of input) for (const r of ev(args[0], x, env, cx)) { out.push(r); break; }
        yield out;
      } else if (isObj(input)) {
        const out: Obj = {};
        for (const k of Object.keys(input)) for (const r of ev(args[0], input[k], env, cx)) { out[k] = r; break; }
        yield out;
      } else throw new JqError(`Cannot iterate over ${typeName(input)}`);
      return;
    case "recurse":
      if (arity === 0) {
        yield* recurseAll(input, cx);
        return;
      }
      {
        const rec = function* (v: JValue): Generator<JValue> {
          tick(cx);
          yield v;
          for (const c of ev(args[0], v, env, cx)) if (arity === 1 || firstTruthy(ev(args[1], c, env, cx))) yield* rec(c);
        };
        yield* rec(input);
      }
      return;
    case "repeat": {
      need(1);
      const rec = function* (v: JValue): Generator<JValue> {
        tick(cx);
        yield v;
        for (const c of ev(args[0], v, env, cx)) yield* rec(c);
      };
      yield* rec(input);
      return;
    }
    case "while":
    case "until": {
      need(2);
      let v = input;
      for (;;) {
        tick(cx);
        const c = firstTruthy(ev(args[0], v, env, cx));
        if (name === "while") {
          if (!c) return;
          yield v;
        } else if (c) {
          yield v;
          return;
        }
        const nx = first(ev(args[1], v, env, cx));
        if (nx === undefined) return;
        v = nx;
      }
    }
    case "range": {
      if (arity === 0 || arity > 3) throw new JqError(`range/${arity} is not defined`, n.pos);
      for (const vals of cartesian(args, input, env, cx)) {
        const [a, b, c] = vals.map((x) => {
          if (typeName(x) !== "number") throw new JqError("Range bounds must be numeric");
          return toNum(x);
        });
        const from = arity === 1 ? 0 : a;
        const to = arity === 1 ? a : b;
        const step = arity === 3 ? c : 1;
        if (step > 0) for (let x = from; x < to; x += step) { tick(cx); yield x; }
        else if (step < 0) for (let x = from; x > to; x += step) { tick(cx); yield x; }
        else if (from < to) for (;;) { tick(cx); yield from; }
      }
      return;
    }
    case "limit":
      need(2);
      for (const cnt of ev(args[0], input, env, cx)) {
        let left = toNum(cnt);
        if (left <= 0) continue;
        for (const v of ev(args[1], input, env, cx)) {
          yield v;
          if (--left <= 0) break;
        }
      }
      return;
    case "first":
      if (arity === 0) {
        yield index(input, 0);
        return;
      }
      need(1);
      for (const v of ev(args[0], input, env, cx)) {
        yield v;
        return;
      }
      return;
    case "last":
      if (arity === 0) {
        yield index(input, -1);
        return;
      }
      need(1);
      {
        let last: JValue | undefined;
        for (const v of ev(args[0], input, env, cx)) last = v;
        if (last !== undefined) yield last;
      }
      return;
    case "nth":
      if (arity === 1) {
        yield* one((i) => index(input, i));
        return;
      }
      need(2);
      for (const i of ev(args[0], input, env, cx)) {
        let k = toNum(i);
        for (const v of ev(args[1], input, env, cx)) if (k-- === 0) { yield v; break; }
      }
      return;
    case "isempty":
      need(1);
      for (const _v of ev(args[0], input, env, cx)) { void _v; yield false; return; }
      yield true;
      return;
    case "any":
    case "all": {
      const isAny = name === "any";
      let src: Iterable<JValue>;
      let cond: N | null = null;
      if (arity === 0) src = iterate(input);
      else if (arity === 1) {
        src = iterate(input);
        cond = args[0];
      } else {
        src = ev(args[0], input, env, cx);
        cond = args[1];
      }
      for (const x of src) {
        const vals = cond ? ev(cond, x, env, cx) : [x];
        for (const v of vals) if (truthy(v) === isAny) { yield isAny; return; }
      }
      yield !isAny;
      return;
    }
    case "length":
      need(0);
      if (input === null) yield 0;
      else if (typeof input === "string") yield [...input].length;
      else if (Array.isArray(input)) yield input.length;
      else if (isObj(input)) yield Object.keys(input).length;
      else if (typeName(input) === "number") yield Math.abs(toNum(input));
      else throw new JqError(`boolean (${short(input)}) has no length`);
      return;
    case "utf8bytelength":
      need(0);
      if (typeof input !== "string") throw new JqError(`${typeName(input)} (${short(input)}) only strings have UTF-8 byte length`);
      yield new TextEncoder().encode(input).length;
      return;
    case "keys":
    case "keys_unsorted":
      need(0);
      if (isObj(input)) yield name === "keys" ? sortKeys(input) : Object.keys(input);
      else if (Array.isArray(input)) yield input.map((_, i) => i);
      else throw new JqError(`${typeName(input)} (${short(input)}) has no keys`);
      return;
    case "values":
      need(0);
      if (input !== null) yield input;
      return;
    case "has":
      need(1);
      yield* one((k) => {
        if (isObj(input) && typeof k === "string") return has(input, k);
        if (Array.isArray(input) && typeName(k) === "number") return toNum(k) >= 0 && toNum(k) < input.length;
        throw new JqError(`Cannot check whether ${typeName(input)} has a ${typeName(k)} key`);
      });
      return;
    case "in":
      need(1);
      for (const o of ev(args[0], input, env, cx)) {
        if (isObj(o) && typeof input === "string") yield has(o, input);
        else if (Array.isArray(o) && typeName(input) === "number") yield toNum(input) >= 0 && toNum(input) < o.length;
        else throw new JqError(`Cannot check whether ${typeName(o)} has a ${typeName(input)} key`);
      }
      return;
    case "contains":
      need(1);
      yield* one((b) => contains(input, b));
      return;
    case "inside":
      need(1);
      yield* one((b) => contains(b, input));
      return;
    case "add":
      if (arity === 0) {
        let acc: JValue = null;
        for (const x of iterate(input)) acc = arith("+", acc, x);
        yield acc;
        return;
      }
      need(1);
      {
        let acc: JValue = null;
        for (const x of ev(args[0], input, env, cx)) acc = arith("+", acc, x);
        yield acc;
      }
      return;
    case "flatten": {
      const depth = arity === 0 ? [1e9] : [...ev(args[0], input, env, cx)].map(toNum);
      for (const d of depth) {
        if (d < 0) throw new JqError("flatten depth must not be negative");
        const flat = (a: JValue[], lvl: number): JValue[] => a.flatMap((x) => (Array.isArray(x) && lvl > 0 ? flat(x, lvl - 1) : [x]));
        yield flat(arr("flattened"), d);
      }
      return;
    }
    case "reverse":
      need(0);
      if (typeof input === "string") yield [...input].reverse().join("");
      else if (input === null) yield [];
      else yield [...arr("reversed")].reverse();
      return;
    case "sort":
      need(0);
      yield [...arr("sorted, as it is not an array")].sort(compare);
      return;
    case "sort_by":
      need(1);
      yield sortedBy(args[0]).map((x) => x.v);
      return;
    case "group_by": {
      need(1);
      const out: JValue[][] = [];
      let lastKey: JValue[] | null = null;
      for (const x of sortedBy(args[0])) {
        if (lastKey && compare(lastKey, x.k) === 0) out[out.length - 1].push(x.v);
        else out.push([x.v]);
        lastKey = x.k;
      }
      yield out;
      return;
    }
    case "unique":
      need(0);
      {
        const s = [...arr("sorted, as it is not an array")].sort(compare);
        yield s.filter((x, i) => i === 0 || compare(s[i - 1], x) !== 0);
      }
      return;
    case "unique_by": {
      need(1);
      const s = sortedBy(args[0]);
      yield s.filter((x, i) => i === 0 || compare(s[i - 1].k, x.k) !== 0).map((x) => x.v);
      return;
    }
    case "min":
    case "max": {
      need(0);
      const a = arr("iterated over");
      if (!a.length) yield null;
      else yield a.reduce((m, x) => ((name === "min" ? compare(x, m) < 0 : compare(x, m) >= 0) ? x : m));
      return;
    }
    case "min_by":
    case "max_by": {
      need(1);
      const k = keyedBy(arr("iterated over"), args[0], env, cx);
      if (!k.length) yield null;
      else yield k.reduce((m, x) => ((name === "min_by" ? compare(x.k, m.k) < 0 : compare(x.k, m.k) >= 0) ? x : m)).v;
      return;
    }
    case "to_entries":
      need(0);
      if (!isObj(input)) throw new JqError(`${typeName(input)} (${short(input)}) has no keys`);
      yield Object.keys(input).map((k) => ({ key: k, value: input[k] }));
      return;
    case "from_entries": {
      need(0);
      const out: Obj = {};
      for (const e of iterate(input)) {
        if (!isObj(e)) throw new JqError(`Cannot use ${typeName(e)} (${short(e)}) as object entry`);
        const k = ["key", "k", "name", "Name", "Key", "K"].map((f) => e[f]).find((x) => x !== undefined && x !== null && x !== false);
        const v = ["value", "v", "Value", "V"].map((f) => e[f]).find((x) => x !== undefined);
        if (typeof k === "string") out[k] = v === undefined ? null : v;
        else if (typeName(k as JValue) === "number" || typeof k === "boolean") out[String(typeName(k as JValue) === "number" ? toNum(k as JValue) : k)] = v === undefined ? null : v;
        else if (k === undefined || k === null) out["null"] = v === undefined ? null : v;
        else throw new JqError(`Cannot use ${typeName(k)} (${short(k)}) as object key`);
      }
      yield out;
      return;
    }
    case "with_entries": {
      need(1);
      if (!isObj(input)) throw new JqError(`${typeName(input)} (${short(input)}) has no keys`);
      const entries: JValue[] = [];
      for (const k of Object.keys(input)) for (const r of ev(args[0], { key: k, value: input[k] }, env, cx)) entries.push(r);
      yield* call({ t: "call", name: "from_entries", args: [], pos: n.pos }, entries, env, cx);
      return;
    }
    case "walk": {
      need(1);
      const w = function* (v: JValue): Generator<JValue> {
        let nv: JValue = v;
        if (Array.isArray(v)) nv = v.flatMap((x) => [...w(x)]);
        else if (isObj(v)) {
          const o: Obj = {};
          for (const k of Object.keys(v)) for (const r of w(v[k])) { o[k] = r; break; }
          nv = o;
        }
        yield* ev(args[0], nv, env, cx);
      };
      yield* w(input);
      return;
    }
    case "paths":
      if (arity === 0) {
        for (const p of pathsOf({ t: "rec" }, input, [], env, cx)) if (p.p.length) yield p.p;
        return;
      }
      need(1);
      for (const p of pathsOf({ t: "rec" }, input, [], env, cx)) if (p.p.length && firstTruthy(ev(args[0], p.v, env, cx))) yield p.p;
      return;
    case "leaf_paths":
      for (const p of pathsOf({ t: "rec" }, input, [], env, cx)) if (p.p.length && !Array.isArray(p.v) && !isObj(p.v)) yield p.p;
      return;
    case "path":
      need(1);
      for (const p of pathsOf(args[0], input, [], env, cx)) yield p.p;
      return;
    case "getpath":
      need(1);
      yield* one((p) => {
        if (!Array.isArray(p)) throw new JqError("Path must be specified as an array");
        try {
          return getPath(input, p as Path);
        } catch {
          return null;
        }
      });
      return;
    case "setpath":
      need(2);
      yield* two((p, v) => {
        if (!Array.isArray(p)) throw new JqError("Path must be specified as an array");
        return setPath(cloneValue(input), p as Path, v);
      });
      return;
    case "delpaths":
      need(1);
      yield* one((ps) => {
        if (!Array.isArray(ps)) throw new JqError("Paths must be specified as an array");
        return delPaths(cloneValue(input), ps as Path[]);
      });
      return;
    case "del": {
      need(1);
      const ps = [...pathsOf(args[0], input, [], env, cx)].map((x) => x.p);
      yield delPaths(cloneValue(input), ps);
      return;
    }
    case "to_array":
    case "toarray":
      yield Array.isArray(input) ? input : [input];
      return;
    case "tostring":
      yield tostr(input);
      return;
    case "tojson":
      yield stringifyValue(input, 0);
      return;
    case "fromjson": {
      if (typeof input !== "string") throw new JqError(`${typeName(input)} (${short(input)}) cannot be parsed as JSON`);
      try {
        yield JSON.parse(input) as JValue;
      } catch (e) {
        throw new JqError(`${e instanceof Error ? e.message : "Invalid JSON"} (while parsing '${input.slice(0, 20)}')`);
      }
      return;
    }
    case "tonumber": {
      if (typeName(input) === "number") yield input;
      else if (typeof input === "string" && input.trim() !== "" && Number.isFinite(Number(input))) yield Number(input);
      else throw new JqError(`Cannot parse ${typeof input === "string" ? JSON.stringify(input) : short(input)} as a number`);
      return;
    }
    case "type":
      yield typeName(input);
      return;
    case "infinite":
      yield Infinity;
      return;
    case "nan":
      yield NaN;
      return;
    case "isinfinite":
      yield typeName(input) === "number" && Math.abs(toNum(input)) === Infinity;
      return;
    case "isnan":
      yield typeName(input) === "number" && Number.isNaN(toNum(input));
      return;
    case "isnormal":
      yield typeName(input) === "number" && Number.isFinite(toNum(input)) && toNum(input) !== 0;
      return;
    case "floor":
      yield mathFn(Math.floor);
      return;
    case "ceil":
      yield mathFn(Math.ceil);
      return;
    case "round":
      yield mathFn((x) => (x < 0 ? -Math.round(-x) : Math.round(x)));
      return;
    case "sqrt":
      yield mathFn(Math.sqrt);
      return;
    case "fabs":
    case "abs":
      yield mathFn(Math.abs);
      return;
    case "log":
      yield mathFn(Math.log);
      return;
    case "log10":
      yield mathFn(Math.log10);
      return;
    case "log2":
      yield mathFn(Math.log2);
      return;
    case "exp":
      yield mathFn(Math.exp);
      return;
    case "pow":
      need(2);
      yield* two((a, b) => Math.pow(toNum(a), toNum(b)));
      return;
    case "objects":
    case "arrays":
    case "strings":
    case "numbers":
    case "booleans":
    case "nulls":
    case "iterables":
    case "scalars": {
      const t = typeName(input);
      const ok =
        name === "objects" ? t === "object" : name === "arrays" ? t === "array" : name === "strings" ? t === "string" : name === "numbers" ? t === "number" : name === "booleans" ? t === "boolean" : name === "nulls" ? t === "null" : name === "iterables" ? t === "array" || t === "object" : t !== "array" && t !== "object";
      if (ok) yield input;
      return;
    }
    case "ascii_downcase":
    case "ascii_upcase":
      if (typeof input !== "string") throw new JqError(`${name} input must be a string`);
      yield input.replace(/[A-Za-z]/g, (c) => (name === "ascii_downcase" ? c.toLowerCase() : c.toUpperCase()));
      return;
    case "trim":
    case "ltrim":
    case "rtrim":
      if (typeof input !== "string") throw new JqError(`${typeName(input)} (${short(input)}) cannot be trimmed`);
      yield name === "trim" ? input.trim() : name === "ltrim" ? input.trimStart() : input.trimEnd();
      return;
    case "explode":
      if (typeof input !== "string") throw new JqError(`${typeName(input)} (${short(input)}) cannot be exploded`);
      yield [...input].map((c) => c.codePointAt(0) as number);
      return;
    case "implode":
      yield String.fromCodePoint(...(arr("imploded") as number[]));
      return;
    case "startswith":
    case "endswith":
      need(1);
      yield* one((s) => {
        if (typeof input !== "string" || typeof s !== "string") throw new JqError(`${name}() requires string inputs`);
        return name === "startswith" ? input.startsWith(s) : input.endsWith(s);
      });
      return;
    case "ltrimstr":
    case "rtrimstr":
      need(1);
      yield* one((s) => {
        if (typeof input !== "string" || typeof s !== "string") return input;
        if (name === "ltrimstr") return input.startsWith(s) ? input.slice(s.length) : input;
        return s !== "" && input.endsWith(s) ? input.slice(0, -s.length) : input;
      });
      return;
    case "split":
      if (arity === 1) {
        yield* one((s) => {
          if (typeof input !== "string" || typeof s !== "string") throw new JqError("split input and separator must be strings");
          return splitStr(input, s);
        });
        return;
      }
      need(2);
      yield* two((re, fl) => {
        if (typeof input !== "string") throw new JqError("split input must be a string");
        return input.split(makeRegex(re, typeof fl === "string" ? fl.replace("g", "") : fl));
      });
      return;
    case "join":
      need(1);
      yield* one((sep) => {
        const a = arr("iterated over");
        if (!a.length) return "";
        if (typeof sep !== "string") throw new JqError(`${typeName(sep)} (${short(sep)}) and ${typeName(a[0])} cannot be added`);
        return a.map((x) => (x === null ? "" : typeof x === "string" ? x : typeof x === "boolean" || typeName(x) === "number" ? tostr(x) : (() => { throw new JqError(`Cannot join with ${typeName(x)}`); })())).join(sep);
      });
      return;
    case "test":
    case "match":
    case "capture": {
      if (arity === 0 || arity > 2) throw new JqError(`${name}/${arity} is not defined`, n.pos);
      for (const vals of cartesian(args, input, env, cx)) {
        if (typeof input !== "string") throw new JqError(`${typeName(input)} (${short(input)}) cannot be matched, as it is not a string`);
        const re = makeRegex(vals[0], vals[1] ?? null);
        if (name === "test") {
          yield re.test(input);
          continue;
        }
        const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags);
        const matches = re.flags.includes("g") ? [...input.matchAll(new RegExp(g.source, g.flags))] : ([g.exec(input)].filter(Boolean) as RegExpExecArray[]);
        for (const m of matches) {
          if (name === "capture") yield { ...(m.groups ?? {}) } as Obj;
          else yield { offset: m.index ?? 0, length: m[0].length, string: m[0], captures: m.slice(1).map((c) => ({ string: c ?? null })) };
        }
      }
      return;
    }
    case "sub":
    case "gsub": {
      if (arity < 2 || arity > 3) throw new JqError(`${name}/${arity} is not defined`, n.pos);
      if (typeof input !== "string") throw new JqError(`${typeName(input)} (${short(input)}) cannot be matched, as it is not a string`);
      for (const re0 of ev(args[0], input, env, cx)) {
        const flags = arity === 3 ? first(ev(args[2], input, env, cx)) : null;
        const re = makeRegex(re0, (name === "gsub" ? "g" : "") + (typeof flags === "string" ? flags : ""));
        let out = "";
        let last = 0;
        const matches = re.global ? [...input.matchAll(re)] : ([re.exec(input)].filter(Boolean) as RegExpExecArray[]);
        for (const m of matches) {
          const idx = m.index ?? 0;
          const repl = first(ev(args[1], { ...(m.groups ?? {}) } as Obj, env, cx));
          if (typeof repl !== "string") throw new JqError(`${typeName(repl as JValue)} (${short(repl as JValue)}) cannot be added to a string`);
          out += input.slice(last, idx) + repl;
          last = idx + m[0].length;
        }
        yield out + input.slice(last);
      }
      return;
    }
    case "index":
    case "rindex":
    case "indices":
      need(1);
      yield* one((s) => {
        let out: number[] = [];
        if (typeof input === "string" && typeof s === "string") {
          if (s !== "") for (let i = input.indexOf(s); i !== -1; i = input.indexOf(s, i + 1)) out.push(i);
        } else if (Array.isArray(input)) {
          out = (index(input, Array.isArray(s) ? s : [s]) as number[]) ?? [];
        } else if (input === null) return null;
        else throw new JqError(`Cannot determine indices in ${typeName(input)}`);
        if (name === "indices") return out;
        return out.length ? (name === "index" ? out[0] : out[out.length - 1]) : null;
      });
      return;
    case "transpose": {
      const rows = arr("transposed") as JValue[][];
      const w = Math.max(0, ...rows.map((r) => r.length));
      yield Array.from({ length: w }, (_, i) => rows.map((r) => (i < r.length ? r[i] : null)));
      return;
    }
    case "combinations":
      throw new JqError("combinations is not supported in this jq", n.pos);
    case "tostream":
    case "fromstream":
    case "input":
    case "inputs":
    case "debug":
    case "stderr":
    case "env":
    case "now":
    case "todate":
    case "fromdate":
    case "strptime":
    case "strftime":
    case "mktime":
    case "gmtime":
    case "localtime":
    case "input_filename":
      if (name === "debug" || name === "stderr") {
        yield input;
        return;
      }
      throw new JqError(`${name}/${arity} is not supported in this jq (date, stream and environment builtins are not available)`, n.pos);
    case "ascii":
      yield String.fromCharCode(toNum(input));
      return;
    case "splits":
      need(1);
      for (const re of ev(args[0], input, env, cx)) {
        if (typeof input !== "string") throw new JqError("splits input must be a string");
        yield* input.split(makeRegex(re, null));
      }
      return;
    case "halt":
    case "halt_error":
      throw new JqError(`${name} is not supported in this jq`, n.pos);
    default:
      throw new JqError(`${name}/${arity} is not defined`, n.pos);
  }
}

function firstTruthy(g: Iterable<JValue>): boolean {
  for (const v of g) return truthy(v);
  return false;
}

function first(g: Iterable<JValue>): JValue | undefined {
  for (const v of g) return v;
  return undefined;
}

function contains(a: JValue, b: JValue): boolean {
  if (isObj(a) && isObj(b)) return Object.keys(b).every((k) => has(a, k) && contains(a[k], b[k]));
  if (Array.isArray(a) && Array.isArray(b)) return b.every((y) => a.some((x) => contains(x, y)));
  if (typeof a === "string" && typeof b === "string") return a.includes(b);
  if (typeName(a) === typeName(b)) return compare(a, b) === 0;
  throw new JqError(`${typeName(a)} (${short(a)}) and ${typeName(b)} (${short(b)}) cannot have their containment checked`);
}

/* ---------- public API ---------- */

export interface JqOptions {
  /** -r: print strings without quotes. */
  raw?: boolean;
  /** -c: one line per result. */
  compact?: boolean;
  /** -s: treat all inputs as one array. */
  slurp?: boolean;
  /** -n: run once with null as input. */
  nullInput?: boolean;
  /** --arg / --argjson variables, available as $name. */
  args?: Record<string, JValue>;
  indent?: number | "\t";
  maxOutputs?: number;
  maxSteps?: number;
  timeoutMs?: number;
}

export type JqResult =
  | { ok: true; outputs: JValue[]; lines: string[]; truncated: boolean }
  | { ok: false; message: string; offset: number | null };

export function runJq(docs: JValue[], program: string, opts: JqOptions = {}): JqResult {
  let ast: N;
  try {
    ast = parseJq(program);
  } catch (e) {
    if (e instanceof JqError) return { ok: false, message: e.message, offset: e.offset };
    throw e;
  }
  let env: Env | null = null;
  for (const [k, v] of Object.entries(opts.args ?? {})) env = { name: k, value: v, parent: env };
  const cx: Cx = { steps: 0, maxSteps: opts.maxSteps ?? 3_000_000, deadline: Date.now() + (opts.timeoutMs ?? 5000) };
  const max = opts.maxOutputs ?? 10_000;
  const inputs: JValue[] = opts.nullInput ? [null] : opts.slurp ? [docs] : docs;
  const outputs: JValue[] = [];
  let truncated = false;
  try {
    outer: for (const doc of inputs) {
      for (const v of ev(ast, doc, env, cx)) {
        if (outputs.length >= max) {
          truncated = true;
          break outer;
        }
        outputs.push(v);
      }
    }
  } catch (e) {
    if (e instanceof JqError) return { ok: false, message: e.message, offset: e.offset };
    if (e instanceof RangeError) return { ok: false, message: "Query stopped: recursion too deep", offset: null };
    throw e;
  }
  const indent = opts.compact ? 0 : (opts.indent ?? 2);
  const lines = outputs.map((v) => (opts.raw && typeof v === "string" ? v : stringifyValue(v, indent)));
  return { ok: true, outputs, lines, truncated };
}
