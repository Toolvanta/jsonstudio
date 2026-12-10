import { isBigIntLiteral, ParseError, setKey, toIssue, type Obj, type Parsed, type Value } from "./types.ts";

const MAX_DEPTH = 1000;

class Reader {
  text: string;
  pos = 0;
  line = 1;
  col = 1;
  warnings: string[] = [];
  constructor(text: string) {
    this.text = text;
  }
  err(msg: string, hint?: string): never {
    throw new ParseError(msg, this.line, this.col, hint);
  }
  next(): string {
    const ch = this.text[this.pos++];
    if (ch === "\n") {
      this.line++;
      this.col = 1;
    } else this.col++;
    return ch;
  }
  peek(): string | undefined {
    return this.text[this.pos];
  }
  ws() {
    for (;;) {
      const ch = this.peek();
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") this.next();
      else break;
    }
  }
  describe(): string {
    const ch = this.peek();
    return ch === undefined ? "end of input" : `"${ch}"`;
  }
}

function parseValue(r: Reader, depth: number): Value {
  if (depth > MAX_DEPTH) r.err("Nesting is too deep");
  r.ws();
  const ch = r.peek();
  if (ch === undefined) r.err("Unexpected end of input", "The document ends before the value is complete. Check for a missing closing bracket or quote.");
  if (ch === "{") return parseObject(r, depth);
  if (ch === "[") return parseArray(r, depth);
  if (ch === '"') return parseString(r);
  if (ch === "-" || (ch >= "0" && ch <= "9")) return parseNumber(r);
  for (const [word, val] of [
    ["true", true],
    ["false", false],
    ["null", null],
  ] as const) {
    if (r.text.startsWith(word, r.pos)) {
      for (let i = 0; i < word.length; i++) r.next();
      return val;
    }
  }
  if (ch === "'") r.err("Strings must use double quotes", "JSON does not allow single-quoted strings. Replace ' with \".");
  if (/[A-Za-z_]/.test(ch)) r.err(`Unexpected token ${r.describe()}`, "Property names and strings need double quotes; only true, false and null may appear bare.");
  r.err(`Unexpected token ${r.describe()}`);
}

function parseString(r: Reader): string {
  r.next(); // opening quote
  let out = "";
  for (;;) {
    const ch = r.peek();
    if (ch === undefined) r.err("Unterminated string", "Add the closing double quote.");
    if (ch === '"') {
      r.next();
      return out;
    }
    if (ch === "\n" || ch === "\r") r.err("Unterminated string", "JSON strings cannot span lines; use \\n for a line break.");
    if (ch < " ") r.err("Control character in string", "Escape control characters such as tab as \\t.");
    if (ch === "\\") {
      r.next();
      const e = r.next();
      switch (e) {
        case '"':
          out += '"';
          break;
        case "\\":
          out += "\\";
          break;
        case "/":
          out += "/";
          break;
        case "b":
          out += "\b";
          break;
        case "f":
          out += "\f";
          break;
        case "n":
          out += "\n";
          break;
        case "r":
          out += "\r";
          break;
        case "t":
          out += "\t";
          break;
        case "u": {
          const hex = r.text.slice(r.pos, r.pos + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) r.err("Invalid \\u escape", "A \\u escape needs exactly four hex digits.");
          for (let i = 0; i < 4; i++) r.next();
          out += String.fromCharCode(parseInt(hex, 16));
          break;
        }
        default:
          r.err(`Invalid escape "\\${e ?? ""}"`);
      }
    } else out += r.next();
  }
}

function parseNumber(r: Reader): Value {
  const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(r.text.slice(r.pos, r.pos + 400));
  if (!m) r.err("Invalid number", "Numbers cannot have leading zeros, a trailing dot or a bare minus sign.");
  const lit = m[0];
  const after = r.text[r.pos + lit.length];
  if (after !== undefined && /[0-9A-Za-z.]/.test(after)) {
    for (let i = 0; i < lit.length; i++) r.next();
    r.err("Invalid number", "Numbers cannot have leading zeros, a trailing dot or letters.");
  }
  for (let i = 0; i < lit.length; i++) r.next();
  if (/^-?\d+$/.test(lit) && isBigIntLiteral(lit)) {
    r.warnings.push(`${lit} is beyond 2^53, so it is kept as a string to avoid losing digits.`);
    return lit;
  }
  const n = Number(lit);
  if (!Number.isFinite(n)) {
    r.warnings.push(`${lit} is too large for a number, so it is kept as a string.`);
    return lit;
  }
  return n;
}

function parseArray(r: Reader, depth: number): Value {
  r.next();
  const out: Value[] = [];
  r.ws();
  if (r.peek() === "]") {
    r.next();
    return out;
  }
  for (;;) {
    out.push(parseValue(r, depth + 1));
    r.ws();
    const ch = r.peek();
    if (ch === ",") {
      r.next();
      r.ws();
      if (r.peek() === "]") r.err("Trailing comma", "JSON does not allow a comma after the last item.");
    } else if (ch === "]") {
      r.next();
      return out;
    } else r.err(`Expected "," or "]" but found ${r.describe()}`, "Items in an array are separated by commas.");
  }
}

function parseObject(r: Reader, depth: number): Value {
  r.next();
  const out: Obj = {};
  r.ws();
  if (r.peek() === "}") {
    r.next();
    return out;
  }
  for (;;) {
    r.ws();
    if (r.peek() !== '"') {
      if (r.peek() === "}") r.err("Trailing comma", "JSON does not allow a comma after the last property.");
      r.err(`Expected a property name in double quotes but found ${r.describe()}`, "Property names must be wrapped in double quotes.");
    }
    const key = parseString(r);
    r.ws();
    if (r.peek() !== ":") r.err(`Expected ":" after property name but found ${r.describe()}`);
    r.next();
    setKey(out, key, parseValue(r, depth + 1));
    r.ws();
    const ch = r.peek();
    if (ch === ",") r.next();
    else if (ch === "}") {
      r.next();
      return out;
    } else r.err(`Expected "," or "}" but found ${r.describe()}`, "Properties are separated by commas; a comma may be missing on the previous line.");
  }
}

/** Strict JSON parser with line/column errors; integers beyond 2^53 are kept as strings. */
export function parseJson(input: string): Parsed {
  try {
    const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
    const r = new Reader(text);
    r.ws();
    if (r.peek() === undefined) throw new ParseError("Input is empty", 1, 1, "Paste some JSON to convert.");
    const value = parseValue(r, 0);
    r.ws();
    if (r.peek() !== undefined) r.err(`Unexpected ${r.describe()} after the end of the JSON value`, "Only one top-level value is allowed. Wrap several values in an array.");
    return { ok: true, value, warnings: r.warnings };
  } catch (e) {
    return { ok: false, error: toIssue(e) };
  }
}

export type JsonIndent = "min" | "tab" | "2" | "4" | "8";

export function stringifyJson(value: Value, indent: JsonIndent = "2"): string {
  const space = indent === "min" ? undefined : indent === "tab" ? "\t" : Number(indent);
  return JSON.stringify(value, null, space);
}
