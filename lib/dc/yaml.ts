import { hasKey, isBigIntLiteral, isObj, ParseError, setKey, toIssue, type Obj, type Parsed, type Value, type Written } from "./types.ts";

export type YamlVersion = "1.1" | "1.2";
export type ScalarType = "null" | "bool" | "int" | "float" | "string";

export type YamlTrace = {
  /** Plain (unquoted) scalars and how they resolved. */
  scalars: { line: number; column: number; raw: string; type: ScalarType; value: Value; note?: string }[];
  /** Mapping key lists, in source order (for key-ordering lint). */
  maps: { line: number; keys: { key: string; line: number; column: number }[] }[];
  anchors: { name: string; line: number; column: number; aliases: { line: number; column: number }[] }[];
  /** Position of every block map value / sequence item by JSON-pointer-like path. */
  pos: Record<string, { line: number; column: number }>;
};

export type YamlOptions = {
  version?: YamlVersion;
  /** Maximum nodes produced by alias expansion (alias-bomb guard). */
  maxExpanded?: number;
  trace?: YamlTrace;
};

export type YamlDoc = { value: Value; empty: boolean; startLine: number; error?: ReturnType<typeof toIssue> };

export function newTrace(): YamlTrace {
  return { scalars: [], maps: [], anchors: [], pos: {} };
}

/* ---------- scalar resolution ---------- */

const BOOL_11 = /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/;
const TRUE_11 = /^(?:y|Y|yes|Yes|YES|true|True|TRUE|on|On|ON)$/;
const BOOL_12 = /^(?:true|True|TRUE|false|False|FALSE)$/;

export function resolvePlain(raw: string, version: YamlVersion = "1.2"): { value: Value; type: ScalarType; note?: string } {
  const s = raw;
  if (s === "" || s === "~" || s === "null" || s === "Null" || s === "NULL") return { value: null, type: "null" };
  if (version === "1.1" ? BOOL_11.test(s) : BOOL_12.test(s)) {
    const v = version === "1.1" ? TRUE_11.test(s) : /^(?:true|True|TRUE)$/.test(s);
    const note = /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF)$/.test(s) ? `"${s}" is a boolean in YAML 1.1; quote it to keep text` : undefined;
    return { value: v, type: "bool", note };
  }
  if (version === "1.2" && /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF)$/.test(s)) {
    return { value: s, type: "string", note: `"${s}" stays text in YAML 1.2 but is a boolean in YAML 1.1 parsers (the "Norway problem")` };
  }
  if (/^[-+]?\.(?:inf|Inf|INF)$/.test(s)) return { value: s[0] === "-" ? -Infinity : Infinity, type: "float" };
  if (/^\.(?:nan|NaN|NAN)$/.test(s)) return { value: NaN, type: "float" };
  const intLike = (digits: string, radix: number, sign: number): { value: Value; type: ScalarType } => {
    const n = parseInt(digits, radix) * sign;
    if (!Number.isSafeInteger(n)) return { value: (sign < 0 ? "-" : "") + (radix === 10 ? digits : s.replace(/^[-+]/, "")), type: "string" };
    return { value: n, type: "int" };
  };
  let m: RegExpExecArray | null;
  if ((m = /^([-+]?)(\d+)$/.exec(s))) {
    const sign = m[1] === "-" ? -1 : 1;
    if (version === "1.1" && m[2].length > 1 && m[2][0] === "0") {
      if (/^[0-7]+$/.test(m[2])) return { ...intLike(m[2], 8, sign), note: `"${s}" is octal (${parseInt(m[2], 8)}) in YAML 1.1 but ${parseInt(m[2], 10)} in YAML 1.2` } as ReturnType<typeof resolvePlain>;
      return { value: s, type: "string" };
    }
    if (isBigIntLiteral(m[2])) return { value: s, type: "string", note: "Integer beyond 2^53 is kept as text" };
    const out = intLike(m[2], 10, sign) as ReturnType<typeof resolvePlain>;
    if (m[2].length > 1 && m[2][0] === "0") out.note = `"${s}" has a leading zero: it is ${out.value} here but octal in YAML 1.1`;
    return out;
  }
  if ((m = /^([-+]?)0x([0-9a-fA-F]+)$/.exec(s))) return intLike(m[2], 16, m[1] === "-" ? -1 : 1);
  if (version === "1.2" && (m = /^([-+]?)0o([0-7]+)$/.exec(s))) return intLike(m[2], 8, m[1] === "-" ? -1 : 1);
  if (version === "1.1" && (m = /^([-+]?)0b([01_]+)$/.exec(s))) return intLike(m[2].replace(/_/g, ""), 2, m[1] === "-" ? -1 : 1);
  if (version === "1.1" && /^[-+]?\d[\d_]*$/.test(s) && /_/.test(s)) return intLike(s.replace(/[-+_]/g, ""), 10, s[0] === "-" ? -1 : 1);
  if (/^[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return { value: n, type: "float" };
  }
  if (/^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}.*)?$/.test(s)) return { value: s, type: "string", note: "Looks like a date; it stays text here but some YAML 1.1 parsers turn it into a timestamp" };
  return { value: s, type: "string" };
}

/* ---------- parser ---------- */

type Line = { indent: number; text: string; no: number };

const HINT_TAB = "YAML does not allow tab characters for indentation. Replace the tabs at the start of the line with spaces.";

function stripComment(s: string): string {
  for (let i = 0; i < s.length; i++) if (s[i] === "#" && (i === 0 || s[i - 1] === " " || s[i - 1] === "\t")) return s.slice(0, i).trimEnd();
  return s.trimEnd();
}

function isSeqStart(text: string): boolean {
  return text === "-" || text.startsWith("- ") || text.startsWith("-\t");
}

type KeyInfo = { key: string; quoted: boolean; valueStart: number };

function keyInfo(text: string): KeyInfo | null {
  const c = text[0];
  if (c === '"' || c === "'") {
    let j = 1;
    let key = "";
    for (; j < text.length; j++) {
      if (c === '"' && text[j] === "\\") {
        key += text.slice(j, j + 2);
        j++;
        continue;
      }
      if (text[j] === c) {
        if (c === "'" && text[j + 1] === "'") {
          key += "'";
          j++;
          continue;
        }
        break;
      }
      key += text[j];
    }
    if (j >= text.length) return null;
    let k = j + 1;
    while (text[k] === " " || text[k] === "\t") k++;
    if (text[k] === ":" && (k + 1 >= text.length || text[k + 1] === " " || text[k + 1] === "\t")) {
      return { key: c === '"' ? unescapeDouble(key) : key, quoted: true, valueStart: k + 1 };
    }
    return null;
  }
  if (c === "[" || c === "{" || c === "|" || c === ">" || c === "*" || c === "&" || c === "!") return null;
  for (let j = 0; j < text.length; j++) {
    const ch = text[j];
    if (ch === "#" && j > 0 && (text[j - 1] === " " || text[j - 1] === "\t")) return null;
    if (ch === ":" && (j + 1 >= text.length || text[j + 1] === " " || text[j + 1] === "\t")) {
      const key = text.slice(0, j).trimEnd();
      if (key === "") return null;
      return { key, quoted: false, valueStart: j + 1 };
    }
  }
  return null;
}

const ESCAPES: Record<string, string> = { "0": "\0", a: "\x07", b: "\b", t: "\t", "\t": "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\x1b", " ": " ", '"': '"', "/": "/", "\\": "\\", N: "\u0085", _: "\u00a0", L: "\u2028", P: "\u2029" };

function unescapeDouble(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const e = s[++i];
    if (e === "x" || e === "u" || e === "U") {
      const len = e === "x" ? 2 : e === "u" ? 4 : 8;
      const hex = s.slice(i + 1, i + 1 + len);
      if (!new RegExp(`^[0-9a-fA-F]{${len}}$`).test(hex)) throw new Error(`Invalid \\${e} escape`);
      out += String.fromCodePoint(parseInt(hex, 16));
      i += len;
    } else if (e !== undefined && e in ESCAPES) out += ESCAPES[e];
    else throw new Error(`Unknown escape "\\${e ?? ""}"`);
  }
  return out;
}

/** Folds the raw inside of a multi-line quoted scalar. */
function foldQuoted(raw: string, double: boolean): string {
  if (!raw.includes("\n")) return raw;
  const parts = raw.split("\n");
  let out = parts[0].replace(/[ \t]+$/, "");
  let blanks = 0;
  for (let k = 1; k < parts.length; k++) {
    const isLast = k === parts.length - 1;
    const t = isLast ? parts[k].replace(/^[ \t]+/, "") : parts[k].trim();
    if (t === "" && !isLast) {
      blanks++;
      continue;
    }
    if (double && /(?:^|[^\\])(?:\\\\)*\\$/.test(out) && blanks === 0) out = out.slice(0, -1) + t;
    else out += (blanks ? "\n".repeat(blanks) : " ") + t;
    blanks = 0;
  }
  if (blanks) out += "\n".repeat(blanks);
  return out;
}

const hasContainerShape = (v: Value): v is Value[] | Obj => typeof v === "object" && v !== null;

class YParser {
  lines: Line[];
  i = 0;
  opts: Required<Pick<YamlOptions, "version" | "maxExpanded">> & { trace?: YamlTrace };
  anchors = new Map<string, Value>();
  anchorTrace = new Map<string, YamlTrace["anchors"][number]>();
  sizes = new WeakMap<object, number>();
  expanded = 0;
  warnings: string[];
  tagWarned = false;

  constructor(lines: Line[], opts: YamlOptions, warnings: string[]) {
    this.lines = lines;
    this.opts = { version: opts.version ?? "1.2", maxExpanded: opts.maxExpanded ?? 1_000_000, trace: opts.trace };
    this.warnings = warnings;
  }

  fail(msg: string, line: number, col: number, hint?: string): never {
    throw new ParseError(msg, line, col, hint);
  }

  structLine(): Line | null {
    while (this.i < this.lines.length) {
      const l = this.lines[this.i];
      const t = l.text.trim();
      if (t === "" || t.startsWith("#")) {
        this.i++;
        continue;
      }
      if (l.text[0] === "\t") this.fail("Tabs are not allowed for indentation", l.no, l.indent + 1, HINT_TAB);
      return l;
    }
    return null;
  }

  size(v: Value): number {
    if (!hasContainerShape(v)) return 1;
    const cached = this.sizes.get(v);
    if (cached !== undefined) return cached;
    let n = 1;
    for (const c of Array.isArray(v) ? v : Object.values(v)) n += this.size(c);
    this.sizes.set(v, n);
    return n;
  }

  parseDocument(): Value {
    const l = this.structLine();
    if (!l) return null;
    const v = this.parseBlockNode(l.indent, "", false);
    const rest = this.structLine();
    if (rest) {
      if (rest.indent < l.indent) this.fail("Bad indentation", rest.no, rest.indent + 1, "This line is indented less than the start of the document. Align it with the rest of its block.");
      this.fail("Unexpected content after the end of the value", rest.no, rest.indent + 1, "Check the indentation of this line; entries on the same level must start in the same column.");
    }
    return v;
  }

  /** Parses the block node starting at the next structural line, if it is indented at least minIndent. */
  parseBlockNode(minIndent: number, path: string, seqOk: boolean): Value {
    const l = this.structLine();
    if (!l) return null;
    if (l.indent < minIndent && !(seqOk && l.indent === minIndent - 1 && isSeqStart(l.text))) return null;
    if (isSeqStart(l.text)) return this.parseSeq(l.indent, path);
    const k = keyInfo(l.text);
    if (k) return this.parseMap(l.indent, path);
    return this.inline(l, 0, minIndent - 1, path, false);
  }

  parseSeq(indent: number, path: string): Value {
    const out: Value[] = [];
    for (;;) {
      const l = this.structLine();
      if (!l || l.indent < indent) break;
      if (l.indent > indent) this.fail("Bad indentation of a sequence entry", l.no, l.indent + 1, "All items of a list must start in the same column as the first dash.");
      if (!isSeqStart(l.text)) break;
      const idx = out.length;
      const childPath = `${path}/${idx}`;
      if (this.opts.trace) this.opts.trace.pos[childPath] = { line: l.no, column: l.indent + 1 };
      let off = 1;
      while (l.text[off] === " " || l.text[off] === "\t") off++;
      const rest = l.text.slice(off);
      if (rest === "" || rest.startsWith("#")) {
        this.i++;
        out.push(this.parseBlockNode(indent + 1, childPath, false));
      } else {
        // The item content sits on the dash line: treat it as a virtual line at the content column.
        this.lines[this.i] = { indent: indent + off, text: rest, no: l.no };
        const v = this.parseBlockNode(indent + 1, childPath, false);
        out.push(v);
      }
    }
    return out;
  }

  parseMap(indent: number, path: string): Value {
    const out: Obj = {};
    const traceMap = this.opts.trace ? { line: this.lines[this.i].no, keys: [] as { key: string; line: number; column: number }[] } : null;
    if (traceMap) this.opts.trace?.maps.push(traceMap);
    for (;;) {
      const l = this.structLine();
      if (!l || l.indent < indent) break;
      if (l.indent > indent) this.fail("Bad indentation of a mapping entry", l.no, l.indent + 1, "Keys on the same level must start in the same column. Check that this line is indented consistently with its siblings.");
      const k = keyInfo(l.text);
      if (!k) {
        if (isSeqStart(l.text)) this.fail("Unexpected list item inside a mapping", l.no, l.indent + 1, "A list item cannot follow key: value pairs at the same level. Indent the list under its key.");
        this.fail("Could not find expected ':' after a key", l.no, l.indent + 1, "Each line in a mapping needs 'key: value'. Add a colon after the key, or indent this line if it continues the previous value.");
      }
      const isMerge = k.key === "<<" && !k.quoted;
      if (!isMerge && hasKey(out, k.key)) this.fail(`Duplicate key "${k.key}"`, l.no, l.indent + 1, "A mapping cannot have the same key twice. Rename or remove one of them.");
      const childPath = `${path}/${k.key}`;
      if (this.opts.trace) {
        this.opts.trace.pos[childPath] = { line: l.no, column: l.indent + 1 };
        traceMap?.keys.push({ key: k.key, line: l.no, column: l.indent + 1 });
      }
      const v = this.inline(l, k.valueStart, indent, childPath, true);
      if (isMerge) {
        const sources = Array.isArray(v) ? v : [v];
        for (const src of sources) {
          if (!isObj(src)) this.fail("Merge key '<<' needs a mapping or a list of mappings", l.no, l.indent + 1, "Use <<: *anchor where the anchor is a mapping.");
          for (const [mk, mv] of Object.entries(src)) if (!hasKey(out, mk)) setKey(out, mk, mv);
        }
      } else setKey(out, k.key, v);
    }
    return out;
  }

  /** Parses a value that starts at column `from` of line l (the current line); advances past it. */
  inline(l: Line, from: number, parentIndent: number, path: string, mapValue: boolean): Value {
    const t = l.text;
    let col = from;
    while (t[col] === " " || t[col] === "\t") col++;
    let rest = t.slice(col);
    let anchor: string | undefined;
    let tag: string | undefined;
    for (;;) {
      const m = /^([&!])(\S*)/.exec(rest);
      if (!m) break;
      if (m[1] === "&") {
        if (!m[2]) this.fail("Empty anchor name", l.no, l.indent + col + 1, "An anchor looks like &name.");
        anchor = m[2];
      } else tag = "!" + m[2];
      col += m[0].length;
      while (t[col] === " " || t[col] === "\t") col++;
      rest = t.slice(col);
    }
    const column = l.indent + col + 1;
    let v: Value;
    if (rest === "" || rest.startsWith("#")) {
      this.i++;
      v = this.parseBlockNode(parentIndent + 1, path, mapValue);
      if (tag === "!!str" && v === null) v = "";
    } else if (rest[0] === "|" || rest[0] === ">") {
      v = this.blockScalar(l, rest, parentIndent, column);
    } else if (rest[0] === "*") {
      v = this.alias(l, rest, column);
    } else if (rest[0] === "[" || rest[0] === "{") {
      v = this.flowValue(l, col);
    } else if (rest[0] === '"' || rest[0] === "'") {
      v = this.quoted(l, col, parentIndent);
    } else {
      v = this.plain(l, rest, parentIndent, column, tag);
      tag = undefined;
    }
    if (tag) v = this.applyTag(v, tag);
    if (anchor) this.defineAnchor(anchor, v, l.no, column);
    return v;
  }

  applyTag(v: Value, tag: string): Value {
    if (tag === "!!str") return v === null ? "" : typeof v === "string" ? v : typeof v === "object" ? v : String(v);
    if (tag === "!!int" || tag === "!!float") {
      const n = typeof v === "string" ? Number(v) : v;
      if (typeof n === "number" && !Number.isNaN(n)) return n;
    }
    if (!this.tagWarned && tag !== "!!map" && tag !== "!!seq" && tag !== "!!int" && tag !== "!!float" && tag !== "!!bool" && tag !== "!!null") {
      this.tagWarned = true;
      this.warnings.push(`Tag ${tag} was ignored; the value is kept as plain data.`);
    }
    return v;
  }

  defineAnchor(name: string, v: Value, line: number, column: number) {
    this.anchors.set(name, v);
    const entry = { name, line, column, aliases: [] };
    this.anchorTrace.set(name, entry);
    this.opts.trace?.anchors.push(entry);
    this.size(v);
  }

  alias(l: Line, rest: string, column: number): Value {
    const m = /^\*([^\s,\]}]+)\s*(#.*)?$/.exec(rest);
    if (!m) this.fail("Unexpected characters after alias", l.no, column, "An alias is just *name on its own.");
    return this.useAlias(m[1], l.no, column, true);
  }

  useAlias(name: string, line: number, column: number, advance: boolean): Value {
    if (!this.anchors.has(name)) this.fail(`Unknown anchor "${name}"`, line, column, `Define it earlier with &${name} before using *${name}.`);
    const v = this.anchors.get(name) as Value;
    this.expanded += this.size(v);
    if (this.expanded > this.opts.maxExpanded) {
      this.fail(`Alias expansion exceeds ${this.opts.maxExpanded.toLocaleString("en-US")} nodes`, line, column, "This looks like an alias bomb (billion laughs): nested aliases multiply the data exponentially. Reduce the nesting of aliases.");
    }
    this.anchorTrace.get(name)?.aliases.push({ line, column });
    if (advance) this.i++;
    return v;
  }

  plain(l: Line, rest: string, parentIndent: number, column: number, tag: string | undefined): Value {
    const first = stripComment(rest);
    if (/^[@`]/.test(first)) this.fail(`Plain values cannot start with "${first[0]}"`, l.no, column, 'Wrap the value in quotes, e.g. "' + first + '".');
    if (/(?::\s|:$)/.test(first)) this.fail("Mapping values are not allowed in this context", l.no, column + first.search(/:(?:\s|$)/), 'A plain value cannot contain ": ". Wrap the whole value in quotes, e.g. key: "a: b".');
    const hadComment = first.length !== rest.trimEnd().length;
    let text = first;
    this.i++;
    if (!hadComment) {
      let blanks = 0;
      while (this.i < this.lines.length) {
        const n = this.lines[this.i];
        const nt = n.text.trim();
        if (nt === "") {
          blanks++;
          this.i++;
          continue;
        }
        if (nt.startsWith("#") || n.indent <= parentIndent) break;
        if (n.text[0] === "\t") this.fail("Tabs are not allowed for indentation", n.no, n.indent + 1, HINT_TAB);
        const cont = stripComment(nt);
        if (/(?::\s|:$)/.test(cont)) this.fail("Mapping values are not allowed in this context", n.no, n.indent + 1 + cont.search(/:(?:\s|$)/), "This line is indented deeper than its key but looks like another 'key: value'. Fix the indentation, or quote the previous value if it should continue.");
        text += (blanks ? "\n".repeat(blanks) : " ") + cont;
        blanks = 0;
        this.i++;
        if (cont.length !== nt.length) break;
      }
    }
    if (tag === "!!str") return text;
    const r = resolvePlain(text, this.opts.version);
    if (this.opts.trace) this.opts.trace.scalars.push({ line: l.no, column, raw: text, type: r.type, value: r.value, note: r.note });
    if (r.type === "string" && /^[-+]?\d+$/.test(text) && isBigIntLiteral(text)) this.warnings.push(`${text} is beyond 2^53, so it is kept as a string to avoid losing digits.`);
    return r.value;
  }

  quoted(l: Line, col: number, parentIndent: number): Value {
    const q = l.text[col];
    const startLine = l.no;
    const startCol = l.indent + col + 1;
    let raw = "";
    let ln = this.i;
    let pos = col + 1;
    let text = this.lines[ln].text;
    for (;;) {
      if (pos >= text.length) {
        ln++;
        if (ln >= this.lines.length) this.fail("Unterminated quoted string", startLine, startCol, `Add the closing ${q} quote.`);
        const nl = this.lines[ln];
        if (nl.text.trim() !== "" && nl.indent <= parentIndent && parentIndent >= 0) this.fail("Unterminated quoted string", startLine, startCol, `Add the closing ${q} quote, or indent the continuation line.`);
        raw += "\n";
        text = " ".repeat(nl.indent) + nl.text;
        pos = 0;
        continue;
      }
      const ch = text[pos];
      if (q === '"' && ch === "\\") {
        raw += text.slice(pos, pos + 2);
        pos += 2;
        continue;
      }
      if (ch === q) {
        if (q === "'" && text[pos + 1] === "'") {
          raw += "''";
          pos += 2;
          continue;
        }
        break;
      }
      raw += ch;
      pos++;
    }
    const after = text.slice(pos + 1).trim();
    const endLine = this.lines[ln];
    if (after !== "" && !after.startsWith("#")) this.fail("Unexpected characters after the closing quote", endLine.no, pos + 2, "Nothing may follow a quoted value except a comment.");
    this.i = ln + 1;
    const folded = foldQuoted(raw, q === '"');
    try {
      return q === '"' ? unescapeDouble(folded) : folded.replace(/''/g, "'");
    } catch (e) {
      this.fail(e instanceof Error ? e.message : "Invalid escape", startLine, startCol, "Valid escapes include \\n, \\t, \\\\, \\\" and \\uXXXX.");
    }
  }

  blockScalar(l: Line, header: string, parentIndent: number, column: number): Value {
    const m = /^([|>])([+-]?)([1-9]?)([+-]?)\s*(#.*)?$/.exec(header);
    if (!m) this.fail("Invalid block scalar header", l.no, column, "After | or > only a chomping indicator (+ or -), an indentation digit, or a comment may follow.");
    const literal = m[1] === "|";
    const chomp = m[2] || m[4];
    const explicit = m[3] ? parseInt(m[3], 10) : 0;
    this.i++;
    let contentIndent = explicit ? (parentIndent < 0 ? 0 : parentIndent) + explicit : -1;
    const body: string[] = [];
    while (this.i < this.lines.length) {
      const n = this.lines[this.i];
      const isBlank = n.text.trim() === "";
      if (!isBlank) {
        if (contentIndent < 0) {
          if (n.indent <= parentIndent) break;
          contentIndent = n.indent;
        }
        if (n.indent < contentIndent) break;
      }
      const full = " ".repeat(n.indent) + n.text;
      body.push(isBlank ? full.slice(Math.min(contentIndent < 0 ? 0 : contentIndent, full.length)) : full.slice(contentIndent));
      this.i++;
    }
    let trailing = 0;
    while (body.length && body[body.length - 1] === "") {
      body.pop();
      trailing++;
    }
    let text: string;
    if (literal) text = body.join("\n");
    else {
      text = "";
      for (let k = 0; k < body.length; k++) {
        const cur = body[k];
        if (k === 0) {
          text = cur;
          continue;
        }
        const prev = body[k - 1];
        if (cur === "") text += "\n";
        else if (prev === "") text += cur[0] === " " || cur[0] === "\t" ? "\n" + cur : cur;
        else if (cur[0] === " " || cur[0] === "\t" || prev[0] === " " || prev[0] === "\t") text += "\n" + cur;
        else text += " " + cur;
      }
    }
    if (body.length === 0) return chomp === "+" ? "\n".repeat(trailing) : "";
    if (chomp === "-") return text;
    if (chomp === "+") return text + "\n".repeat(trailing + 1);
    return text + "\n";
  }

  /* ---- flow collections ---- */

  flowValue(l: Line, col: number): Value {
    // Gather text up to the matching close bracket, across lines.
    let depth = 0;
    let buf = "";
    let ln = this.i;
    let pos = col;
    let text = this.lines[ln].text;
    let prevSig = "";
    const startLine = l.no;
    const startCol = l.indent + col + 1;
    for (;;) {
      if (pos >= text.length) {
        ln++;
        if (ln >= this.lines.length) this.fail("Unterminated flow collection", startLine, startCol, "Add the matching closing bracket.");
        buf += "\n";
        text = " ".repeat(this.lines[ln].indent) + this.lines[ln].text;
        pos = 0;
        continue;
      }
      const ch = text[pos];
      if ((ch === '"' || ch === "'") && (prevSig === "" || "[{,:".includes(prevSig))) {
        let j = pos + 1;
        for (; j < text.length; j++) {
          if (ch === '"' && text[j] === "\\") j++;
          else if (text[j] === ch) {
            if (ch === "'" && text[j + 1] === "'") j++;
            else break;
          }
        }
        if (j >= text.length) {
          buf += text.slice(pos);
          pos = text.length;
          continue;
        }
        buf += text.slice(pos, j + 1);
        pos = j + 1;
        prevSig = ch;
        continue;
      }
      if (ch === "#" && (pos === 0 || text[pos - 1] === " " || text[pos - 1] === "\t")) {
        pos = text.length;
        continue;
      }
      buf += ch;
      pos++;
      if (ch === "[" || ch === "{") depth++;
      else if (ch === "]" || ch === "}") {
        depth--;
        if (depth === 0) break;
      }
      if (ch !== " " && ch !== "\t") prevSig = ch;
    }
    const after = text.slice(pos).trim();
    if (after !== "" && !after.startsWith("#")) this.fail("Unexpected characters after the closing bracket", this.lines[ln].no, pos + 1, "Nothing may follow a flow collection except a comment.");
    const fp = new FlowParser(buf, startLine, startCol, this);
    const v = fp.parseTop();
    this.i = ln + 1;
    return v;
  }
}

class FlowParser {
  s: string;
  pos = 0;
  baseLine: number;
  baseCol: number;
  y: YParser;
  constructor(s: string, baseLine: number, baseCol: number, y: YParser) {
    this.s = s;
    this.baseLine = baseLine;
    this.baseCol = baseCol;
    this.y = y;
  }
  where(offset = this.pos): { line: number; column: number } {
    const before = this.s.slice(0, offset);
    const nl = before.lastIndexOf("\n");
    if (nl < 0) return { line: this.baseLine, column: this.baseCol + offset };
    return { line: this.baseLine + (before.match(/\n/g)?.length ?? 0), column: offset - nl };
  }
  fail(msg: string, hint?: string, offset = this.pos): never {
    const p = this.where(offset);
    throw new ParseError(msg, p.line, p.column, hint);
  }
  ws() {
    while (this.pos < this.s.length) {
      const ch = this.s[this.pos];
      if (ch === " " || ch === "\t" || ch === "\n") this.pos++;
      else if (ch === "#" && (this.pos === 0 || /\s/.test(this.s[this.pos - 1]))) {
        while (this.pos < this.s.length && this.s[this.pos] !== "\n") this.pos++;
      } else break;
    }
  }
  parseTop(): Value {
    const v = this.value();
    this.ws();
    return v;
  }
  value(keyMode = false): Value {
    this.ws();
    const ch = this.s[this.pos];
    if (ch === undefined) this.fail("Unexpected end of flow collection", "Add the missing closing bracket.");
    let anchor: string | undefined;
    if (ch === "&") {
      const m = /^&([^\s,\]}]+)/.exec(this.s.slice(this.pos));
      if (!m) this.fail("Empty anchor name");
      anchor = m[1];
      this.pos += m[0].length;
      this.ws();
    }
    const c = this.s[this.pos];
    let v: Value;
    if (c === "[") v = this.seq();
    else if (c === "{") v = this.map();
    else if (c === '"' || c === "'") v = this.quoted(c);
    else if (c === "*") {
      const m = /^\*([^\s,\]}]+)/.exec(this.s.slice(this.pos));
      if (!m) this.fail("Empty alias name");
      const w = this.where();
      v = this.y.useAlias(m[1], w.line, w.column, false);
      this.pos += m[0].length;
    } else v = this.plain(keyMode);
    if (anchor) {
      const w = this.where();
      this.y.defineAnchor(anchor, v, w.line, w.column);
    }
    return v;
  }
  quoted(q: string): string {
    const start = this.pos;
    let j = this.pos + 1;
    for (; j < this.s.length; j++) {
      if (q === '"' && this.s[j] === "\\") j++;
      else if (this.s[j] === q) {
        if (q === "'" && this.s[j + 1] === "'") j++;
        else break;
      }
    }
    if (j >= this.s.length) this.fail("Unterminated quoted string", `Add the closing ${q} quote.`, start);
    const raw = this.s.slice(start + 1, j);
    this.pos = j + 1;
    const folded = foldQuoted(raw, q === '"');
    try {
      return q === '"' ? unescapeDouble(folded) : folded.replace(/''/g, "'");
    } catch (e) {
      this.fail(e instanceof Error ? e.message : "Invalid escape", undefined, start);
    }
  }
  plain(keyMode: boolean): Value {
    const start = this.pos;
    let j = this.pos;
    while (j < this.s.length) {
      const ch = this.s[j];
      if (ch === "," || ch === "]" || ch === "}" || ch === "[" || ch === "{") break;
      if (ch === ":" && (j + 1 >= this.s.length || /[\s,\]}]/.test(this.s[j + 1]))) break;
      if (ch === "#" && /\s/.test(this.s[j - 1] ?? " ")) break;
      j++;
    }
    const raw = this.s.slice(start, j).replace(/\s*\n\s*/g, " ").trim();
    this.pos = j;
    if (raw === "" && !keyMode && this.s[j] !== ":") this.fail(`Unexpected "${this.s[j] ?? ""}" in flow collection`, "Check for a missing value or an extra comma.");
    const r = resolvePlain(raw, this.y.opts.version);
    if (this.y.opts.trace && raw !== "") {
      const w = this.where(start);
      this.y.opts.trace.scalars.push({ line: w.line, column: w.column, raw, type: r.type, value: r.value, note: r.note });
    }
    return keyMode && r.type !== "string" ? raw : r.value;
  }
  seq(): Value {
    this.pos++;
    const out: Value[] = [];
    for (;;) {
      this.ws();
      if (this.s[this.pos] === "]") {
        this.pos++;
        return out;
      }
      const item = this.value();
      this.ws();
      if (this.s[this.pos] === ":") {
        this.pos++;
        const val = this.value();
        const pair: Obj = {};
        setKey(pair, String(item), val);
        out.push(pair);
      } else out.push(item);
      this.ws();
      const ch = this.s[this.pos];
      if (ch === ",") this.pos++;
      else if (ch === "]") {
        this.pos++;
        return out;
      } else this.fail(`Expected "," or "]" but found ${ch === undefined ? "end of input" : `"${ch}"`}`, "Items in a flow list are separated by commas.");
    }
  }
  map(): Value {
    this.pos++;
    const out: Obj = {};
    for (;;) {
      this.ws();
      if (this.s[this.pos] === "}") {
        this.pos++;
        return out;
      }
      const keyPos = this.pos;
      const key = String(this.value(true));
      if (hasKey(out, key)) this.fail(`Duplicate key "${key}"`, "A mapping cannot have the same key twice.", keyPos);
      this.ws();
      let val: Value = null;
      if (this.s[this.pos] === ":") {
        this.pos++;
        this.ws();
        const c = this.s[this.pos];
        val = c === "," || c === "}" ? null : this.value();
      }
      setKey(out, key, val);
      this.ws();
      const ch = this.s[this.pos];
      if (ch === ",") this.pos++;
      else if (ch === "}") {
        this.pos++;
        return out;
      } else this.fail(`Expected "," or "}" but found ${ch === undefined ? "end of input" : `"${ch}"`}`, "Entries in a flow mapping are separated by commas.");
    }
  }
}

/* ---------- documents ---------- */

function splitLines(text: string): Line[] {
  const raw = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  return raw.map((r, k) => {
    let indent = 0;
    while (r[indent] === " ") indent++;
    return { indent, text: r.slice(indent), no: k + 1 };
  });
}

/** Parses every document of a YAML stream. Never throws: failures come back as { error }. */
export function parseYamlDocs(text: string, opts: YamlOptions = {}): { ok: true; docs: YamlDoc[]; warnings: string[] } | { ok: false; error: ReturnType<typeof toIssue>; docs: YamlDoc[] } {
  const all = splitLines(text);
  const warnings: string[] = [];
  const docs: YamlDoc[] = [];
  const marker = (l: Line) => l.indent === 0 && /^---(?:\s|$)/.test(l.text);
  const endMarker = (l: Line) => l.indent === 0 && /^\.\.\.(?:\s|$)/.test(l.text);
  let cur: Line[] = [];
  let startLine = 1;
  let sawMarker = false;
  const flush = () => {
    const hasContent = cur.some((l) => {
      const t = l.text.trim();
      return t !== "" && !t.startsWith("#") && !(l.indent === 0 && t.startsWith("%"));
    });
    if (!hasContent) {
      if (sawMarker) docs.push({ value: null, empty: true, startLine });
      cur = [];
      return;
    }
    try {
      const body = cur.filter((l) => !(l.indent === 0 && l.text.startsWith("%")));
      const parser = new YParser(body, opts, warnings);
      const value = parser.parseDocument();
      docs.push({ value, empty: false, startLine });
    } catch (e) {
      docs.push({ value: null, empty: false, startLine, error: toIssue(e) });
    }
    cur = [];
  };
  for (const l of all) {
    if (marker(l)) {
      if (cur.length || sawMarker) flush();
      sawMarker = true;
      startLine = l.no;
      const rest = l.text.slice(3).trim();
      if (rest && !rest.startsWith("#")) cur.push({ indent: 0, text: rest, no: l.no });
    } else if (endMarker(l)) {
      flush();
      sawMarker = false;
    } else cur.push(l);
  }
  if (cur.length || sawMarker) flush();
  if (!docs.length) docs.push({ value: null, empty: true, startLine: 1 });
  const firstError = docs.find((d) => d.error);
  if (firstError?.error) return { ok: false, error: firstError.error, docs };
  return { ok: true, docs, warnings: [...new Set(warnings)] };
}

/** Single-value parse for the converter: multiple documents become an array (with a warning). */
export function parseYaml(text: string, opts: YamlOptions = {}): Parsed {
  const r = parseYamlDocs(text, opts);
  if (!r.ok) return { ok: false, error: r.error };
  if (r.docs.length === 1) return { ok: true, value: r.docs[0].value, warnings: r.warnings };
  return { ok: true, value: r.docs.map((d) => d.value), warnings: [...r.warnings, `The stream has ${r.docs.length} YAML documents, so they are returned as an array.`] };
}

/* ---------- writer ---------- */

export type YamlWriteOptions = {
  indent: number;
  flow: "block" | "leaves" | "flow";
  quote: "minimal" | "single" | "double";
  /** Also quote values that YAML 1.1 parsers read as booleans (always on in practice). */
  version: YamlVersion;
};

export const YAML_WRITE_DEFAULTS: YamlWriteOptions = { indent: 2, flow: "block", quote: "minimal", version: "1.2" };

function needsQuotes(s: string): boolean {
  if (s === "") return true;
  if (/^\s|\s$/.test(s)) return true;
  if (/^[-?:](?:\s|$)/.test(s) || /^[,[\]{}#&*!|>'"%@`]/.test(s)) return true;
  if (/:\s|\s#|:$|\t/.test(s)) return true;
  if (/^(?:---|\.\.\.)/.test(s)) return true;
  if (resolvePlain(s, "1.2").type !== "string" || resolvePlain(s, "1.1").type !== "string") return true;
  if (/^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF|~)$/.test(s)) return true;
  if (/^\d{4}-\d{2}-\d{2}/.test(s) || /^\d+(?::\d+)+$/.test(s) || s === "<<" || s === "=") return true;
  return false;
}

const NEEDS_ESCAPE = /[\x00-\x08\x0b-\x1f\x7f\u0085\u2028\u2029\ufeff]/;

function doubleQuote(s: string): string {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0) as number;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === "\r") out += "\\r";
    else if (code < 0x20 || code === 0x7f || code === 0x85 || code === 0x2028 || code === 0x2029 || code === 0xfeff) out += code <= 0xff ? `\\x${code.toString(16).padStart(2, "0")}` : `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return out + '"';
}

function scalarText(s: string, o: YamlWriteOptions, isKey = false): string {
  if (!isKey && o.quote === "double") return doubleQuote(s);
  if (NEEDS_ESCAPE.test(s) || s.includes("\n")) return doubleQuote(s);
  if (!isKey && o.quote === "single") return `'${s.replace(/'/g, "''")}'`;
  if (!needsQuotes(s)) return s;
  return s.includes("'") ? doubleQuote(s) : `'${s}'`;
}

function numberText(n: number): string {
  if (Number.isNaN(n)) return ".nan";
  if (n === Infinity) return ".inf";
  if (n === -Infinity) return "-.inf";
  return String(n);
}

function flowText(v: Value, o: YamlWriteOptions): string {
  if (Array.isArray(v)) return v.length ? `[${v.map((x) => flowText(x, o)).join(", ")}]` : "[]";
  if (isObj(v)) {
    const e = Object.entries(v);
    return e.length ? `{${e.map(([k, x]) => `${scalarText(k, o, true)}: ${flowText(x, o)}`).join(", ")}}` : "{}";
  }
  if (typeof v === "string") return scalarText(v, o);
  if (typeof v === "number") return numberText(v);
  return String(v);
}

function isLeaf(v: Value): boolean {
  return typeof v !== "object" || v === null || (Array.isArray(v) ? v.length === 0 : Object.keys(v).length === 0);
}

function blockString(s: string, pad: string, o: YamlWriteOptions): string[] | null {
  if (!s.includes("\n") || o.quote === "double" || NEEDS_ESCAPE.test(s)) return null;
  const trailing = /\n*$/.exec(s)?.[0].length ?? 0;
  const body = s.slice(0, s.length - trailing);
  if (body === "") return null;
  const chomp = trailing === 0 ? "-" : trailing === 1 ? "" : "+";
  const lines = body.split("\n");
  const ind = /^[ \t]/.test(lines[0]) ? String(o.indent) : "";
  const out = [`|${ind}${chomp}`];
  for (const ln of lines) out.push(ln === "" ? "" : pad + ln);
  for (let k = 1; k < trailing; k++) out.push("");
  return out;
}

function emitBlock(v: Value, indent: number, o: YamlWriteOptions): string[] {
  const pad = " ".repeat(indent);
  if (Array.isArray(v)) {
    const out: string[] = [];
    for (const item of v) {
      if (isLeaf(item) || (o.flow === "leaves" && scalarList(item))) out.push(...inlineItem(pad + "- ", item, indent + o.indent, o));
      else {
        const sub = emitBlock(item, indent + 2, o);
        sub[0] = pad + "- " + sub[0].slice(indent + 2);
        out.push(...sub);
      }
    }
    return out;
  }
  if (isObj(v)) {
    const out: string[] = [];
    for (const [k, x] of Object.entries(v)) {
      const key = scalarText(k, o, true);
      if (isLeaf(x) || (o.flow === "leaves" && scalarList(x))) out.push(...inlineItem(`${pad}${key}: `, x, indent + o.indent, o));
      else {
        out.push(`${pad}${key}:`);
        out.push(...emitBlock(x, indent + o.indent, o));
      }
    }
    return out;
  }
  return inlineItem(pad, v, indent, o);
}

function scalarList(v: Value): boolean {
  return Array.isArray(v) && v.every((x) => typeof x !== "object" || x === null);
}

function inlineItem(prefix: string, v: Value, childIndent: number, o: YamlWriteOptions): string[] {
  if (typeof v === "string") {
    const block = blockString(v, " ".repeat(childIndent), o);
    if (block) return [prefix + block[0], ...block.slice(1)];
    return [prefix + scalarText(v, o)];
  }
  if (typeof v === "object" && v !== null) return [prefix + flowText(v, o)];
  if (typeof v === "number") return [prefix + numberText(v)];
  return [prefix + String(v)];
}

export function stringifyYaml(value: Value, opts: Partial<YamlWriteOptions> = {}): Written {
  const o = { ...YAML_WRITE_DEFAULTS, ...opts };
  const indent = Math.min(8, Math.max(1, Math.floor(o.indent)));
  const oo = { ...o, indent };
  let lines: string[];
  if (o.flow === "flow" && typeof value === "object" && value !== null) lines = [flowText(value, oo)];
  else if (isLeaf(value) || typeof value !== "object") lines = inlineItem("", value, indent, oo);
  else lines = emitBlock(value, 0, oo);
  const warnings: string[] = [];
  return { ok: true, text: lines.join("\n") + "\n", warnings };
}

export function stringifyYamlDocs(values: Value[], opts: Partial<YamlWriteOptions> = {}): string {
  return values.map((v) => (stringifyYaml(v, opts) as { text: string }).text).join("---\n");
}

/* ---------- comment-preserving normaliser ---------- */

export type FormatOptions = { indent: number; trimTrailing: boolean; collapseBlank: boolean };

const BLOCK_HEADER = /(?:^|[\s:-])[|>][+-]?[1-9]?[+-]?\s*(?:#.*)?$/;

/**
 * Re-indents a YAML document to a uniform indent width, keeping comments, quoting and key order.
 * Returns an error when the YAML does not parse, so a broken file is never "fixed" silently.
 */
export function formatYaml(text: string, o: FormatOptions = { indent: 2, trimTrailing: true, collapseBlank: true }): Written {
  const parsed = parseYamlDocs(text);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const lines = text.replace(/^\ufeff/, "").split(/\r\n|\n|\r/);
  const out: string[] = [];
  let stack: { old: number; new: number }[] = [{ old: -1, new: -o.indent }];
  let blankRun = 0;
  let k = 0;
  let pendingComments: string[] = [];
  const flushComments = (newIndent: number | null) => {
    for (const c of pendingComments) out.push(newIndent === null ? c : " ".repeat(newIndent) + c.trimStart());
    pendingComments = [];
  };
  const lineIndent = (s: string) => s.length - s.trimStart().length;
  while (k < lines.length) {
    const raw = o.trimTrailing ? lines[k].replace(/\s+$/, "") : lines[k];
    const trimmed = raw.trim();
    if (trimmed === "") {
      blankRun++;
      if (!o.collapseBlank || blankRun <= 1) out.push("");
      k++;
      continue;
    }
    blankRun = 0;
    if (trimmed.startsWith("#")) {
      pendingComments.push(raw);
      k++;
      continue;
    }
    if (/^(?:---|\.\.\.)(?:\s|$)/.test(raw) || raw.startsWith("%")) {
      flushComments(null);
      out.push(raw);
      stack = [{ old: -1, new: -o.indent }];
      k++;
      continue;
    }
    let old = lineIndent(raw);
    let body = raw.trimStart();
    while (stack.length > 1 && stack[stack.length - 1].old > old) stack.pop();
    let top = stack[stack.length - 1];
    if (top.old < old) {
      const next = { old, new: top.new + o.indent };
      stack.push(next);
      top = next;
    }
    let newIndent = top.new;
    flushComments(newIndent);
    // Dash prefixes: each "- " opens a nested level aligned with its content.
    let prefix = "";
    for (;;) {
      const m = /^-(\s+)(?=\S)/.exec(body);
      if (!m) break;
      prefix += "- ";
      old += m[0].length;
      body = body.slice(m[0].length);
      newIndent += 2;
      stack.push({ old, new: newIndent });
    }
    const baseNew = newIndent - prefix.length;
    out.push(" ".repeat(baseNew) + prefix + body);
    k++;
    if (BLOCK_HEADER.test(body) || /^[|>][+-]?[1-9]?[+-]?\s*(?:#.*)?$/.test(body)) {
      // Block scalar: shift its body by the same delta as its header line.
      const headerOld = lineIndent(raw);
      const shift = baseNew - headerOld;
      let blanks: string[] = [];
      while (k < lines.length) {
        const bl = lines[k];
        if (bl.trim() === "") {
          blanks.push("");
          k++;
          continue;
        }
        if (lineIndent(bl) <= headerOld) break;
        out.push(...blanks);
        blanks = [];
        out.push(shift >= 0 ? " ".repeat(shift) + bl : bl.slice(Math.min(-shift, lineIndent(bl))));
        k++;
      }
      out.push(...(o.collapseBlank && !/[|>][1-9]?\+/.test(body) ? blanks.slice(0, 1) : blanks));
    }
  }
  flushComments(null);
  while (out.length && out[out.length - 1] === "") out.pop();
  return { ok: true, text: out.join("\n") + "\n", warnings: [] };
}
