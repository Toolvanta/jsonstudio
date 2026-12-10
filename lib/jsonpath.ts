// JSONPath (RFC 9535) evaluator. Pure TypeScript, no eval and no `new Function`: script expressions
// such as [(@.length-1)] are rejected with a clear message instead of being executed.
import { JsonNum, toJsonPath, type JValue, type PathSeg } from "./json.ts";

type Obj = { [k: string]: JValue };
const isObj = (v: JValue): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof JsonNum);
const has = (o: Obj, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export interface PathNode {
  path: PathSeg[];
  value: JValue;
}

export class JsonPathError extends Error {
  offset: number;
  constructor(message: string, offset: number) {
    super(message);
    this.offset = offset;
  }
}

type Selector =
  | { t: "name"; name: string }
  | { t: "index"; index: number }
  | { t: "wild" }
  | { t: "slice"; start: number | null; end: number | null; step: number | null }
  | { t: "filter"; expr: Expr };

interface Segment {
  descendant: boolean;
  selectors: Selector[];
}

interface Query {
  root: boolean; // $ vs @
  segments: Segment[];
}

type Expr =
  | { t: "or" | "and"; l: Expr; r: Expr }
  | { t: "not"; e: Expr }
  | { t: "cmp"; op: string; l: Operand; r: Operand }
  | { t: "test"; q: Query }
  | { t: "fn"; name: string; args: Operand[] };

type Operand = { t: "lit"; v: JValue } | { t: "query"; q: Query } | { t: "fn"; name: string; args: Operand[] };

const IDENT_START = /[A-Za-z_\u0080-￿]/;
const IDENT_CHAR = /[A-Za-z0-9_\u0080-￿]/;

const FUNCS: Record<string, number> = { length: 1, count: 1, match: 2, search: 2, value: 1 };

export function parsePath(src: string): Query {
  let pos = 0;
  const err = (m: string, at = pos): never => {
    throw new JsonPathError(m, at);
  };
  const ws = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  };

  const parseString = (): string => {
    const q = src[pos++];
    let out = "";
    while (pos < src.length && src[pos] !== q) {
      if (src[pos] === "\\") {
        const n = src[pos + 1];
        pos += 2;
        if (n === "u") {
          const hex = src.slice(pos, pos + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) err("Invalid \\u escape", pos - 2);
          out += String.fromCharCode(parseInt(hex, 16));
          pos += 4;
        } else if (n === "n") out += "\n";
        else if (n === "t") out += "\t";
        else if (n === "r") out += "\r";
        else if (n === "b") out += "\b";
        else if (n === "f") out += "\f";
        else if (n === q || n === "\\" || n === "/" || n === '"' || n === "'") out += n;
        else err(`Invalid escape \\${n ?? ""}`, pos - 2);
      } else out += src[pos++];
    }
    if (pos >= src.length) err("Unterminated string");
    pos++;
    return out;
  };

  const parseInt_ = (): number => {
    const m = /^-?(0|[1-9]\d*)/.exec(src.slice(pos));
    if (!m) return err("Expected an integer");
    pos += m[0].length;
    return Number(m[0]);
  };

  const parseNumberLit = (): number => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(pos));
    if (!m) return err("Expected a number");
    pos += m[0].length;
    return Number(m[0]);
  };

  const parseQuery = (): Query => {
    const root = src[pos] === "$";
    pos++;
    return { root, segments: parseSegments() };
  };

  const parseSegments = (): Segment[] => {
    const segs: Segment[] = [];
    while (pos < src.length) {
      const save = pos;
      ws();
      const c = src[pos];
      if (c === ".") {
        if (src[pos + 1] === ".") {
          pos += 2;
          if (src[pos] === "[") segs.push({ descendant: true, selectors: parseBracket() });
          else if (src[pos] === "*") {
            pos++;
            segs.push({ descendant: true, selectors: [{ t: "wild" }] });
          } else segs.push({ descendant: true, selectors: [{ t: "name", name: parseMemberName() }] });
        } else {
          pos++;
          if (src[pos] === "*") {
            pos++;
            segs.push({ descendant: false, selectors: [{ t: "wild" }] });
          } else segs.push({ descendant: false, selectors: [{ t: "name", name: parseMemberName() }] });
        }
      } else if (c === "[") segs.push({ descendant: false, selectors: parseBracket() });
      else {
        pos = save;
        break;
      }
    }
    return segs;
  };

  const parseMemberName = (): string => {
    if (!IDENT_START.test(src[pos] ?? "")) {
      if (src[pos] === undefined) return err("Expected a member name after '.'");
      return err(`Unexpected "${src[pos]}" after '.'; use a name, * or ['quoted'] notation`);
    }
    const s = pos;
    while (pos < src.length && IDENT_CHAR.test(src[pos])) pos++;
    return src.slice(s, pos);
  };

  const parseBracket = (): Selector[] => {
    const open = pos;
    pos++; // [
    const sels: Selector[] = [];
    ws();
    if (src[pos] === "(") err("Script expressions like [(@.length-1)] are not supported (no eval). Use a filter ?(...) or a slice such as [-1:]", pos);
    while (true) {
      ws();
      const c = src[pos];
      if (c === "*") {
        pos++;
        sels.push({ t: "wild" });
      } else if (c === "'" || c === '"') sels.push({ t: "name", name: parseString() });
      else if (c === "?") {
        pos++;
        ws();
        sels.push({ t: "filter", expr: parseOr() });
      } else if (c === "-" || c === ":" || (c >= "0" && c <= "9")) {
        let a: number | null = null;
        if (c !== ":") a = parseInt_();
        ws();
        if (src[pos] === ":") {
          pos++;
          ws();
          let b: number | null = null;
          let step: number | null = null;
          if (src[pos] === "-" || (src[pos] >= "0" && src[pos] <= "9")) b = parseInt_();
          ws();
          if (src[pos] === ":") {
            pos++;
            ws();
            if (src[pos] === "-" || (src[pos] >= "0" && src[pos] <= "9")) step = parseInt_();
          }
          sels.push({ t: "slice", start: a, end: b, step });
        } else sels.push({ t: "index", index: a as number });
      } else if (c === undefined) err(`Unclosed '[' opened at position ${open}`, open);
      else err(`Unexpected "${c}" inside [ ]`);
      ws();
      if (src[pos] === ",") {
        pos++;
        continue;
      }
      if (src[pos] === "]") {
        pos++;
        break;
      }
      if (src[pos] === undefined) err(`Unclosed '[' opened at position ${open}`, open);
      err(`Expected ',' or ']' but found "${src[pos]}"`);
    }
    return sels;
  };

  const parseOr = (): Expr => {
    let l = parseAnd();
    ws();
    while (src.startsWith("||", pos)) {
      pos += 2;
      ws();
      l = { t: "or", l, r: parseAnd() };
      ws();
    }
    return l;
  };
  const parseAnd = (): Expr => {
    let l = parseBasic();
    ws();
    while (src.startsWith("&&", pos)) {
      pos += 2;
      ws();
      l = { t: "and", l, r: parseBasic() };
      ws();
    }
    return l;
  };

  const parseOperandOrTest = (): { operand?: Operand; query?: Query } => {
    ws();
    const c = src[pos];
    if (c === "@" || c === "$") {
      const q = parseQuery();
      return { query: q, operand: { t: "query", q } };
    }
    if (c === "'" || c === '"') return { operand: { t: "lit", v: parseString() } };
    if (c === "-" || (c >= "0" && c <= "9")) return { operand: { t: "lit", v: parseNumberLit() } };
    const m = /^[a-z][a-z0-9_]*/.exec(src.slice(pos));
    if (m) {
      const name = m[0];
      if (name === "true" || name === "false" || name === "null") {
        pos += name.length;
        return { operand: { t: "lit", v: name === "null" ? null : name === "true" } };
      }
      pos += name.length;
      if (src[pos] !== "(") err(`Unknown identifier "${name}" in filter (functions are length, count, match, search, value)`, pos - name.length);
      if (!(name in FUNCS)) err(`Unknown function ${name}()`, pos - name.length);
      pos++;
      const args: Operand[] = [];
      ws();
      if (src[pos] !== ")") {
        while (true) {
          const a = parseOperandOrTest();
          if (!a.operand) err("Expected a function argument");
          args.push(a.operand!);
          ws();
          if (src[pos] === ",") {
            pos++;
            continue;
          }
          break;
        }
      }
      ws();
      if (src[pos] !== ")") err("Expected ')' after function arguments");
      pos++;
      if (args.length !== FUNCS[name]) err(`${name}() takes ${FUNCS[name]} argument(s)`, pos);
      return { operand: { t: "fn", name, args } };
    }
    return err(c === undefined ? "Unexpected end of filter expression" : `Unexpected "${c}" in filter expression`);
  };

  const CMP = ["==", "!=", "<=", ">=", "<", ">"];
  const parseBasic = (): Expr => {
    ws();
    if (src[pos] === "!") {
      pos++;
      ws();
      return { t: "not", e: parseBasic() };
    }
    if (src[pos] === "(") {
      pos++;
      const e = parseOr();
      ws();
      if (src[pos] !== ")") err("Expected ')'");
      pos++;
      return e;
    }
    const left = parseOperandOrTest();
    ws();
    const op = CMP.find((o) => src.startsWith(o, pos));
    if (op) {
      pos += op.length;
      const right = parseOperandOrTest();
      if (!right.operand) err("Expected a value after comparison operator");
      if (!left.operand) err("Expected a value before comparison operator");
      return { t: "cmp", op, l: left.operand!, r: right.operand! };
    }
    if (left.query) return { t: "test", q: left.query };
    const o = left.operand!;
    if (o.t === "fn") return { t: "fn", name: o.name, args: o.args };
    return err("A literal must be compared to something (e.g. @.x == 1)");
  };

  ws();
  if (src[pos] !== "$") err(src.length === 0 ? "Empty query: start with $" : 'A JSONPath must start with "$"', pos);
  const q = parseQuery();
  ws();
  if (pos < src.length) err(`Unexpected "${src[pos]}"`);
  return q;
}

/* ---------- evaluation ---------- */

const NOTHING = Symbol("nothing");
type Val = JValue | typeof NOTHING;

function cmpEq(a: Val, b: Val): boolean {
  if (a === NOTHING || b === NOTHING) return a === b;
  if (a === b) return true;
  const na = typeof a === "number" || typeof a === "bigint" || a instanceof JsonNum;
  const nb = typeof b === "number" || typeof b === "bigint" || b instanceof JsonNum;
  if (na && nb) return Number(a instanceof JsonNum ? a.raw : a) === Number(b instanceof JsonNum ? b.raw : b);
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => cmpEq(x, b[i]));
  if (isObj(a as JValue) && isObj(b as JValue)) {
    const ka = Object.keys(a as Obj);
    return ka.length === Object.keys(b as Obj).length && ka.every((k) => has(b as Obj, k) && cmpEq((a as Obj)[k], (b as Obj)[k]));
  }
  return false;
}

function cmpLt(a: Val, b: Val): boolean {
  if (a === NOTHING || b === NOTHING) return false;
  if (typeof a === "string" && typeof b === "string") return a < b;
  const na = typeof a === "number" || typeof a === "bigint";
  const nb = typeof b === "number" || typeof b === "bigint";
  if (na && nb) return (a as number) < (b as number);
  return false;
}

export interface EvalOptions {
  /** Abort after this many node visits (guards against pathological queries). */
  maxSteps?: number;
}

export function evalPath(q: Query, root: JValue, opts: EvalOptions = {}): PathNode[] {
  let steps = 0;
  const maxSteps = opts.maxSteps ?? 5_000_000;
  const tick = () => {
    if (++steps > maxSteps) throw new JsonPathError("Query aborted: too many steps (try a more specific path)", 0);
  };

  const children = (n: PathNode): PathNode[] => {
    const v = n.value;
    if (Array.isArray(v)) return v.map((x, i) => ({ path: [...n.path, i], value: x }));
    if (isObj(v)) return Object.keys(v).map((k) => ({ path: [...n.path, k], value: v[k] }));
    return [];
  };

  const applySelector = (s: Selector, n: PathNode, cur: PathNode, out: PathNode[]) => {
    const v = n.value;
    switch (s.t) {
      case "name":
        if (isObj(v) && has(v, s.name)) out.push({ path: [...n.path, s.name], value: v[s.name] });
        break;
      case "index":
        if (Array.isArray(v)) {
          const i = s.index < 0 ? v.length + s.index : s.index;
          if (i >= 0 && i < v.length) out.push({ path: [...n.path, i], value: v[i] });
        }
        break;
      case "wild":
        out.push(...children(n));
        break;
      case "slice":
        if (Array.isArray(v)) {
          const len = v.length;
          const step = s.step ?? 1;
          if (step === 0) break;
          const norm = (i: number) => (i >= 0 ? i : len + i);
          let lo: number;
          let hi: number;
          if (step > 0) {
            lo = Math.min(Math.max(norm(s.start ?? 0), 0), len);
            hi = Math.min(Math.max(norm(s.end ?? len), 0), len);
            for (let i = lo; i < hi; i += step) out.push({ path: [...n.path, i], value: v[i] });
          } else {
            lo = Math.min(Math.max(norm(s.start ?? len - 1), -1), len - 1);
            hi = Math.min(Math.max(norm(s.end ?? -len - 1), -1), len - 1);
            for (let i = lo; i > hi; i += step) out.push({ path: [...n.path, i], value: v[i] });
          }
        }
        break;
      case "filter":
        for (const c of children(n)) {
          tick();
          if (truthy(s.expr, c, cur)) out.push(c);
        }
        break;
    }
  };

  const runQuery = (qq: Query, start: PathNode, at: PathNode): PathNode[] => {
    let nodes: PathNode[] = [qq.root ? { path: [], value: rootNode.value } : at];
    void start;
    for (const seg of qq.segments) {
      const out: PathNode[] = [];
      for (const n of nodes) {
        tick();
        if (!seg.descendant) for (const s of seg.selectors) applySelector(s, n, at, out);
        else {
          const stack: PathNode[] = [n];
          while (stack.length) {
            const d = stack.pop()!;
            tick();
            for (const s of seg.selectors) applySelector(s, d, at, out);
            const ch = children(d);
            for (let i = ch.length - 1; i >= 0; i--) stack.push(ch[i]);
          }
        }
      }
      nodes = out;
    }
    return nodes;
  };

  const singular = (qq: Query): boolean => qq.segments.every((s) => !s.descendant && s.selectors.length === 1 && (s.selectors[0].t === "name" || s.selectors[0].t === "index"));

  const operandValue = (o: Operand, at: PathNode, cur: PathNode): Val => {
    if (o.t === "lit") return o.v;
    if (o.t === "query") {
      const nodes = runQuery(o.q, rootNode, at);
      if (!singular(o.q)) return nodes.length === 1 ? nodes[0].value : NOTHING;
      return nodes.length === 1 ? nodes[0].value : NOTHING;
    }
    return callFn(o.name, o.args, at, cur);
  };

  const callFn = (name: string, args: Operand[], at: PathNode, cur: PathNode): Val => {
    const arg = (i: number) => operandValue(args[i], at, cur);
    if (name === "count") {
      const a = args[0];
      if (a.t !== "query") return NOTHING;
      return runQuery(a.q, rootNode, at).length;
    }
    if (name === "value") {
      const a = args[0];
      if (a.t !== "query") return arg(0);
      const nodes = runQuery(a.q, rootNode, at);
      return nodes.length === 1 ? nodes[0].value : NOTHING;
    }
    if (name === "length") {
      const v = arg(0);
      if (typeof v === "string") return [...v].length;
      if (Array.isArray(v)) return v.length;
      if (v !== NOTHING && isObj(v)) return Object.keys(v).length;
      return NOTHING;
    }
    const s = arg(0);
    const p = arg(1);
    if (typeof s !== "string" || typeof p !== "string") return false;
    let re: RegExp;
    try {
      re = new RegExp(name === "match" ? `^(?:${p})$` : p, "u");
    } catch {
      return false;
    }
    return re.test(s);
  };

  const truthy = (e: Expr, at: PathNode, cur: PathNode): boolean => {
    switch (e.t) {
      case "or":
        return truthy(e.l, at, cur) || truthy(e.r, at, cur);
      case "and":
        return truthy(e.l, at, cur) && truthy(e.r, at, cur);
      case "not":
        return !truthy(e.e, at, cur);
      case "test":
        return runQuery(e.q, rootNode, at).length > 0;
      case "fn": {
        const r = callFn(e.name, e.args, at, cur);
        return r === true;
      }
      case "cmp": {
        const a = operandValue(e.l, at, cur);
        const b = operandValue(e.r, at, cur);
        switch (e.op) {
          case "==":
            return cmpEq(a, b);
          case "!=":
            return !cmpEq(a, b);
          case "<":
            return cmpLt(a, b);
          case ">":
            return cmpLt(b, a);
          case "<=":
            return cmpLt(a, b) || cmpEq(a, b);
          default:
            return cmpLt(b, a) || cmpEq(a, b);
        }
      }
    }
  };

  const rootNode: PathNode = { path: [], value: root };
  return runQuery(q, rootNode, rootNode);
}

export type JsonPathResult =
  | { ok: true; nodes: { path: string; segments: PathSeg[]; value: JValue }[] }
  | { ok: false; message: string; offset: number };

export function queryJsonPath(root: JValue, expr: string, opts: EvalOptions = {}): JsonPathResult {
  try {
    const q = parsePath(expr.trim());
    const nodes = evalPath(q, root, opts);
    return { ok: true, nodes: nodes.map((n) => ({ path: toJsonPath(n.path), segments: n.path, value: n.value })) };
  } catch (e) {
    if (e instanceof JsonPathError) return { ok: false, message: e.message, offset: e.offset };
    throw e;
  }
}
