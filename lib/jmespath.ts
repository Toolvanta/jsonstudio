// JMESPath (https://jmespath.org) evaluator in plain TypeScript: projections, filters, slices, pipes,
// multiselect, literals and the common built-in functions.
import { JsonNum, type JValue } from "./json.ts";

type Obj = { [k: string]: JValue };
const isObj = (v: JValue): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof JsonNum);
const isNum = (v: JValue): v is number | bigint => typeof v === "number" || typeof v === "bigint";

export class JmesError extends Error {
  offset: number;
  constructor(message: string, offset: number) {
    super(message);
    this.offset = offset;
  }
}

type Tok = { t: string; v?: JValue; at: number };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const err = (m: string, at = i): never => {
    throw new JmesError(m, at);
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const at = i;
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      toks.push({ t: "ident", v: src.slice(i, j), at });
      i = j;
    } else if (c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
      if (j >= src.length) err("Unterminated quoted identifier", at);
      try {
        toks.push({ t: "quoted", v: JSON.parse(src.slice(i, j + 1)) as string, at });
      } catch {
        err("Invalid quoted identifier", at);
      }
      i = j + 1;
    } else if (c === "'") {
      let j = i + 1;
      let out = "";
      while (j < src.length && src[j] !== "'") {
        if (src[j] === "\\" && (src[j + 1] === "'" || src[j + 1] === "\\")) {
          out += src[j + 1];
          j += 2;
        } else out += src[j++];
      }
      if (j >= src.length) err("Unterminated raw string literal", at);
      toks.push({ t: "literal", v: out, at });
      i = j + 1;
    } else if (c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== "`") j += src[j] === "\\" ? 2 : 1;
      if (j >= src.length) err("Unterminated JSON literal", at);
      const body = src.slice(i + 1, j).replace(/\\`/g, "`");
      try {
        toks.push({ t: "literal", v: JSON.parse(body) as JValue, at });
      } catch {
        try {
          toks.push({ t: "literal", v: JSON.parse(`"${body}"`) as JValue, at });
        } catch {
          err(`Invalid JSON literal \`${body}\``, at);
        }
      }
      i = j + 1;
    } else if (/[0-9]/.test(c) || (c === "-" && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < src.length && /\d/.test(src[j])) j++;
      toks.push({ t: "number", v: Number(src.slice(i, j)), at });
      i = j;
    } else {
      const two = src.slice(i, i + 2);
      if (["==", "!=", "<=", ">=", "||", "&&", "[]", "[?"].includes(two)) {
        toks.push({ t: two, at });
        i += 2;
      } else if ("<>.*[]{}(),:|@&!".includes(c)) {
        toks.push({ t: c, at });
        i++;
      } else err(`Unexpected character "${c}"`);
    }
  }
  toks.push({ t: "eof", at: src.length });
  return toks;
}

type Node =
  | { t: "current" }
  | { t: "field"; name: string }
  | { t: "literal"; v: JValue }
  | { t: "sub"; l: Node; r: Node }
  | { t: "pipe"; l: Node; r: Node }
  | { t: "index"; l: Node; i: number }
  | { t: "slice"; l: Node; a: number | null; b: number | null; c: number | null }
  | { t: "proj"; l: Node; r: Node } // list projection
  | { t: "vproj"; l: Node; r: Node } // object value projection
  | { t: "flatten"; l: Node }
  | { t: "filter"; l: Node; cond: Node }
  | { t: "cmp"; op: string; l: Node; r: Node }
  | { t: "or" | "and"; l: Node; r: Node }
  | { t: "not"; e: Node }
  | { t: "mlist"; items: Node[] }
  | { t: "mhash"; items: [string, Node][] }
  | { t: "fn"; name: string; args: Node[] }
  | { t: "ref"; e: Node };

const BP: Record<string, number> = {
  eof: 0,
  ")": 0,
  "]": 0,
  "}": 0,
  ",": 0,
  ":": 0,
  "|": 1,
  "||": 2,
  "&&": 3,
  "==": 5,
  "!=": 5,
  "<": 5,
  ">": 5,
  "<=": 5,
  ">=": 5,
  ".": 40,
  "[": 55,
  "[?": 21,
  "[]": 9,
  "*": 20,
  "(": 60,
};
// projections stop with this binding power
const PROJ_STOP = 10;

export function parseJmes(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const err = (m: string, at = peek().at): never => {
    throw new JmesError(m, at);
  };
  const expect = (t: string) => {
    if (peek().t !== t) err(`Expected "${t}" but found ${peek().t === "eof" ? "end of expression" : `"${peek().t}"`}`);
    return next();
  };

  const projectRight = (lbp: number): Node => {
    const t = peek().t;
    if ((BP[t] ?? 0) < PROJ_STOP) return { t: "current" };
    if (t === ".") {
      next();
      return dotRight(lbp);
    }
    if (t === "[" || t === "[?") return expr(lbp);
    return { t: "current" };
  };

  const dotRight = (rbp: number): Node => {
    const t = peek().t;
    if (t === "ident" || t === "quoted" || t === "*" || t === "{" || t === "[" || t === "&") return expr(rbp);
    return err("Expected a field name, \"*\" or multiselect after \".\"");
  };

  const nud = (): Node => {
    const tk = next();
    switch (tk.t) {
      case "ident":
        if (peek().t === "(") {
          next();
          const args: Node[] = [];
          if (peek().t !== ")") {
            while (true) {
              args.push(expr(0));
              if (peek().t === ",") {
                next();
                continue;
              }
              break;
            }
          }
          expect(")");
          return { t: "fn", name: tk.v as string, args };
        }
        return { t: "field", name: tk.v as string };
      case "quoted":
        return { t: "field", name: tk.v as string };
      case "literal":
        return { t: "literal", v: tk.v as JValue };
      case "@":
        return { t: "current" };
      case "&":
        return { t: "ref", e: expr(0) };
      case "!":
        return { t: "not", e: expr(45) };
      case "(": {
        const e = expr(0);
        expect(")");
        return e;
      }
      case "*":
        return { t: "vproj", l: { t: "current" }, r: projectRight(20) };
      case "[]":
        return { t: "proj", l: { t: "flatten", l: { t: "current" } }, r: projectRight(9) };
      case "[?": {
        const cond = expr(0);
        expect("]");
        return { t: "proj", l: { t: "filter", l: { t: "current" }, cond }, r: projectRight(21) };
      }
      case "{": {
        const items: [string, Node][] = [];
        while (true) {
          const k = next();
          if (k.t !== "ident" && k.t !== "quoted") err("Expected a key in multiselect hash", k.at);
          expect(":");
          items.push([k.v as string, expr(0)]);
          if (peek().t === ",") {
            next();
            continue;
          }
          break;
        }
        expect("}");
        return { t: "mhash", items };
      }
      case "[": {
        // [0], [1:3], [*] or multiselect list when starting an expression
        const t = peek();
        if (t.t === "number" || t.t === ":") return bracketRest({ t: "current" });
        if (t.t === "*") {
          next();
          expect("]");
          return { t: "proj", l: { t: "current" }, r: projectRight(20) };
        }
        const items: Node[] = [];
        while (true) {
          items.push(expr(0));
          if (peek().t === ",") {
            next();
            continue;
          }
          break;
        }
        expect("]");
        return { t: "mlist", items };
      }
      default:
        return err(tk.t === "eof" ? "Unexpected end of expression" : `Unexpected "${tk.t}"`, tk.at);
    }
  };

  // after '[' consumed: number | slice | handled by caller for '*'
  const bracketRest = (left: Node): Node => {
    const parts: (number | null)[] = [];
    let colons = 0;
    let cur: number | null = null;
    while (peek().t !== "]") {
      const t = next();
      if (t.t === "number") cur = t.v as number;
      else if (t.t === ":") {
        parts.push(cur);
        cur = null;
        colons++;
        if (colons > 2) err("Too many colons in slice", t.at);
      } else err("Invalid index or slice", t.at);
      if (peek().t === "eof") err('Missing "]"');
    }
    next();
    if (colons === 0) return { t: "index", l: left, i: cur as number };
    parts.push(cur);
    return { t: "proj", l: { t: "slice", l: left, a: parts[0] ?? null, b: parts[1] ?? null, c: parts[2] ?? null }, r: projectRight(20) };
  };

  const led = (left: Node, tk: Tok): Node => {
    switch (tk.t) {
      case ".": {
        const t = peek().t;
        if (t === "*") {
          next();
          return { t: "vproj", l: left, r: projectRight(20) };
        }
        return { t: "sub", l: left, r: dotRight(BP["."]) };
      }
      case "|":
        return { t: "pipe", l: left, r: expr(1) };
      case "||":
        return { t: "or", l: left, r: expr(2) };
      case "&&":
        return { t: "and", l: left, r: expr(3) };
      case "==":
      case "!=":
      case "<":
      case ">":
      case "<=":
      case ">=":
        return { t: "cmp", op: tk.t, l: left, r: expr(5) };
      case "[]":
        return { t: "proj", l: { t: "flatten", l: left }, r: projectRight(9) };
      case "[?": {
        const cond = expr(0);
        expect("]");
        return { t: "proj", l: { t: "filter", l: left, cond }, r: projectRight(21) };
      }
      case "[": {
        if (peek().t === "*") {
          next();
          expect("]");
          return { t: "proj", l: left, r: projectRight(20) };
        }
        return bracketRest(left);
      }
      default:
        return err(`Unexpected "${tk.t}"`, tk.at);
    }
  };

  const expr = (rbp: number): Node => {
    let left = nud();
    while (rbp < (BP[peek().t] ?? 0)) left = led(left, next());
    return left;
  };

  const ast = expr(0);
  if (peek().t !== "eof") err(`Unexpected "${peek().t}"`);
  return ast;
}

/* ---------- evaluation ---------- */

function eq(a: JValue, b: JValue): boolean {
  if (a === b) return true;
  if (isNum(a) && isNum(b)) return Number(a) === Number(b);
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && eq(a[k], b[k]));
  }
  return false;
}

const truthyJ = (v: JValue | undefined): boolean => {
  if (v === undefined || v === null || v === false || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (isObj(v)) return Object.keys(v).length > 0;
  return true;
};

const typeName = (v: JValue): string => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "boolean" ? "boolean" : typeof v === "string" ? "string" : isNum(v) ? "number" : "object");

type Val = JValue | undefined; // undefined = JMESPath null/missing for projections

function sliceIdx(len: number, a: number | null, b: number | null, c: number | null): number[] {
  const step = c ?? 1;
  if (step === 0) throw new JmesError("Slice step cannot be 0", 0);
  const clamp = (x: number | null, def: number, lo: number, hi: number) => {
    if (x === null) return def;
    const n = x < 0 ? x + len : x;
    return Math.min(Math.max(n, lo), hi);
  };
  const out: number[] = [];
  if (step > 0) {
    const s = clamp(a, 0, 0, len);
    const e = clamp(b, len, 0, len);
    for (let i = s; i < e; i += step) out.push(i);
  } else {
    const s = clamp(a, len - 1, -1, len - 1);
    const e = clamp(b, -1, -1, len - 1);
    for (let i = s; i > e; i += step) out.push(i);
  }
  return out;
}

function evalNode(n: Node, v: Val): Val {
  switch (n.t) {
    case "current":
      return v;
    case "field":
      return isObj(v as JValue) && v !== undefined && Object.prototype.hasOwnProperty.call(v, n.name) ? (v as Obj)[n.name] : undefined;
    case "literal":
      return n.v;
    case "sub":
    case "pipe":
      return evalNode(n.r, evalNode(n.l, v));
    case "index": {
      const b = evalNode(n.l, v);
      if (!Array.isArray(b)) return undefined;
      return b[n.i < 0 ? b.length + n.i : n.i];
    }
    case "slice": {
      const b = evalNode(n.l, v);
      if (!Array.isArray(b)) return undefined;
      return sliceIdx(b.length, n.a, n.b, n.c).map((i) => b[i]);
    }
    case "proj": {
      const b = evalNode(n.l, v);
      if (!Array.isArray(b)) return undefined;
      const out: JValue[] = [];
      for (const el of b) {
        const r = evalNode(n.r, el);
        if (r !== undefined && r !== null) out.push(r);
      }
      return out;
    }
    case "vproj": {
      const b = evalNode(n.l, v);
      if (!isObj(b as JValue) || b === undefined) return undefined;
      const out: JValue[] = [];
      for (const k of Object.keys(b as Obj)) {
        const r = evalNode(n.r, (b as Obj)[k]);
        if (r !== undefined && r !== null) out.push(r);
      }
      return out;
    }
    case "flatten": {
      const b = evalNode(n.l, v);
      if (!Array.isArray(b)) return undefined;
      const out: JValue[] = [];
      for (const el of b) {
        if (Array.isArray(el)) out.push(...el);
        else out.push(el);
      }
      return out;
    }
    case "filter": {
      const b = evalNode(n.l, v);
      if (!Array.isArray(b)) return undefined;
      return b.filter((el) => truthyJ(evalNode(n.cond, el)));
    }
    case "cmp": {
      const l = evalNode(n.l, v) ?? null;
      const r = evalNode(n.r, v) ?? null;
      if (n.op === "==") return eq(l, r);
      if (n.op === "!=") return !eq(l, r);
      if (!isNum(l) || !isNum(r)) return null;
      const a = Number(l);
      const b = Number(r);
      return n.op === "<" ? a < b : n.op === ">" ? a > b : n.op === "<=" ? a <= b : a >= b;
    }
    case "or": {
      const l = evalNode(n.l, v);
      return truthyJ(l) ? l : evalNode(n.r, v);
    }
    case "and": {
      const l = evalNode(n.l, v);
      return truthyJ(l) ? evalNode(n.r, v) : l;
    }
    case "not":
      return !truthyJ(evalNode(n.e, v));
    case "mlist": {
      if (v === undefined || v === null) return undefined;
      return n.items.map((i) => evalNode(i, v) ?? null);
    }
    case "mhash": {
      if (v === undefined || v === null) return undefined;
      const o: Obj = {};
      for (const [k, e] of n.items) o[k] = evalNode(e, v) ?? null;
      return o;
    }
    case "ref":
      return undefined;
    case "fn":
      return callFunction(n, v);
  }
}

function cmpVals(a: JValue, b: JValue): number {
  if (isNum(a) && isNum(b)) return a < b ? -1 : a > b ? 1 : 0;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function callFunction(n: Extract<Node, { t: "fn" }>, v: Val): Val {
  const fail = (m: string): never => {
    throw new JmesError(`${n.name}(): ${m}`, 0);
  };
  const arity = (min: number, max = min) => {
    if (n.args.length < min || n.args.length > max) fail(`expected ${min === max ? min : `${min}-${max}`} argument(s), got ${n.args.length}`);
  };
  const ev = (i: number): JValue => evalNode(n.args[i], v) ?? null;
  const expRef = (i: number): ((x: JValue) => JValue) => {
    const a = n.args[i];
    if (a.t !== "ref") return fail("argument must be an expression reference like &field");
    return (x) => evalNode((a as { t: "ref"; e: Node }).e, x) ?? null;
  };
  const arr = (x: JValue): JValue[] => (Array.isArray(x) ? x : fail(`expected an array, got ${typeName(x)}`));
  const numArr = (x: JValue): number[] => arr(x).map((e) => (isNum(e) ? Number(e) : fail("array must contain only numbers")));

  switch (n.name) {
    case "abs":
      arity(1);
      return Math.abs(Number(ev(0)));
    case "ceil":
      arity(1);
      return Math.ceil(Number(ev(0)));
    case "floor":
      arity(1);
      return Math.floor(Number(ev(0)));
    case "avg": {
      arity(1);
      const a = numArr(ev(0));
      return a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
    }
    case "sum":
      arity(1);
      return numArr(ev(0)).reduce((s, x) => s + x, 0);
    case "contains": {
      arity(2);
      const s = ev(0);
      const x = ev(1);
      if (typeof s === "string") return typeof x === "string" && s.includes(x);
      return arr(s).some((e) => eq(e, x));
    }
    case "ends_with": {
      arity(2);
      const s = ev(0);
      const x = ev(1);
      return typeof s === "string" && typeof x === "string" && s.endsWith(x);
    }
    case "starts_with": {
      arity(2);
      const s = ev(0);
      const x = ev(1);
      return typeof s === "string" && typeof x === "string" && s.startsWith(x);
    }
    case "keys": {
      arity(1);
      const o = ev(0);
      return isObj(o) ? Object.keys(o) : fail("expected an object");
    }
    case "values": {
      arity(1);
      const o = ev(0);
      return isObj(o) ? Object.values(o) : fail("expected an object");
    }
    case "length": {
      arity(1);
      const x = ev(0);
      if (typeof x === "string") return [...x].length;
      if (Array.isArray(x)) return x.length;
      if (isObj(x)) return Object.keys(x).length;
      return fail("expected a string, array or object");
    }
    case "join": {
      arity(2);
      const g = ev(0);
      const a = arr(ev(1));
      if (typeof g !== "string") fail("glue must be a string");
      return a.map((e) => (typeof e === "string" ? e : fail("array must contain only strings"))).join(g as string);
    }
    case "map": {
      arity(2);
      const f = expRef(0);
      return arr(ev(1)).map((e) => f(e));
    }
    case "max":
    case "min": {
      arity(1);
      const a = arr(ev(0));
      if (!a.length) return null;
      return a.reduce((m, x) => ((n.name === "max" ? cmpVals(x, m) > 0 : cmpVals(x, m) < 0) ? x : m));
    }
    case "max_by":
    case "min_by": {
      arity(2);
      const a = arr(ev(0));
      const f = expRef(1);
      if (!a.length) return null;
      return a.reduce((m, x) => ((n.name === "max_by" ? cmpVals(f(x), f(m)) > 0 : cmpVals(f(x), f(m)) < 0) ? x : m));
    }
    case "merge": {
      const out: Obj = {};
      for (let i = 0; i < n.args.length; i++) {
        const o = ev(i);
        if (!isObj(o)) fail("expected objects");
        Object.assign(out, o);
      }
      return out;
    }
    case "not_null": {
      for (let i = 0; i < n.args.length; i++) {
        const x = ev(i);
        if (x !== null) return x;
      }
      return null;
    }
    case "reverse": {
      arity(1);
      const x = ev(0);
      if (typeof x === "string") return [...x].reverse().join("");
      return [...arr(x)].reverse();
    }
    case "sort": {
      arity(1);
      return [...arr(ev(0))].sort(cmpVals);
    }
    case "sort_by": {
      arity(2);
      const f = expRef(1);
      return [...arr(ev(0))].map((x) => [f(x), x] as const).sort((a, b) => cmpVals(a[0], b[0])).map((p) => p[1]);
    }
    case "to_array": {
      arity(1);
      const x = ev(0);
      return Array.isArray(x) ? x : [x];
    }
    case "to_string": {
      arity(1);
      const x = ev(0);
      return typeof x === "string" ? x : JSON.stringify(x, (_k, val: unknown) => (typeof val === "bigint" ? val.toString() : val));
    }
    case "to_number": {
      arity(1);
      const x = ev(0);
      if (isNum(x)) return x;
      if (typeof x === "string" && x.trim() !== "" && !Number.isNaN(Number(x))) return Number(x);
      return null;
    }
    case "type":
      arity(1);
      return typeName(ev(0));
    case "group_by": {
      arity(2);
      const f = expRef(1);
      const o: Obj = {};
      for (const x of arr(ev(0))) {
        const k = f(x);
        const ks = typeof k === "string" ? k : JSON.stringify(k);
        (o[ks] = (o[ks] as JValue[] | undefined) ?? []).push(x);
      }
      return o;
    }
    default:
      return fail(`unknown function "${n.name}"`);
  }
}

export type JmesResult = { ok: true; value: JValue | null; matched: boolean } | { ok: false; message: string; offset: number };

export function queryJmes(doc: JValue, expr: string): JmesResult {
  try {
    const ast = parseJmes(expr);
    const r = evalNode(ast, doc);
    return { ok: true, value: r === undefined ? null : r, matched: r !== undefined };
  } catch (e) {
    if (e instanceof JmesError) return { ok: false, message: e.message, offset: e.offset };
    if (e instanceof RangeError) return { ok: false, message: "Expression too deep to evaluate", offset: 0 };
    throw e;
  }
}
