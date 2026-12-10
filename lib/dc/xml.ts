import { hasKey, inferScalar, isObj, ParseError, setKey, toIssue, type Obj, type Parsed, type Value, type Written } from "./types.ts";

export type XElement = {
  type: "element";
  name: string;
  attrs: [string, string][];
  children: XNode[];
  selfClosing: boolean;
  line: number;
  column: number;
};
export type XNode =
  | XElement
  | { type: "text"; text: string }
  | { type: "cdata"; text: string }
  | { type: "comment"; text: string }
  | { type: "pi"; target: string; data: string }
  | { type: "doctype"; text: string };

export type XDoc = { declaration: string | null; children: XNode[]; root: XElement; namespaces: Record<string, string> };

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

const NAME_START = /[A-Za-z_:\u00c0-\u02ff\u0370-\u1fff\u2c00-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]/;
const NAME_CHAR = /[-A-Za-z0-9_:.\u00b7\u00c0-\u02ff\u0300-\u036f\u0370-\u1fff\u2c00-\ud7ff\uf900-\ufdcf\ufdf0-\ufffd]/;
const INVALID_CHAR = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\ufffe\uffff]/;

export function isValidXmlName(name: string): boolean {
  if (!name || !NAME_START.test(name[0])) return false;
  for (const ch of name) if (!NAME_CHAR.test(ch)) return false;
  return true;
}

class XReader {
  s: string;
  pos = 0;
  constructor(s: string) {
    this.s = s;
  }
  private cacheOffset = 0;
  private cacheLine = 1;
  private cacheLast = -1;
  where(offset = this.pos): { line: number; column: number } {
    if (offset < this.cacheOffset) {
      this.cacheOffset = 0;
      this.cacheLine = 1;
      this.cacheLast = -1;
    }
    const end = Math.min(offset, this.s.length);
    for (let i = this.cacheOffset; i < end; i++) {
      if (this.s.charCodeAt(i) === 10) {
        this.cacheLine++;
        this.cacheLast = i;
      }
    }
    this.cacheOffset = Math.max(this.cacheOffset, end);
    return { line: this.cacheLine, column: end - this.cacheLast };
  }
  fail(msg: string, hint?: string, offset = this.pos): never {
    const p = this.where(offset);
    throw new ParseError(msg, p.line, p.column, hint);
  }
}

function decodeEntities(r: XReader, raw: string, offset: number): string {
  if (!raw.includes("&")) return raw;
  return raw.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z_][\w.-]*)?;?/g, (m, body: string | undefined, at: number) => {
    if (!body) r.fail("Bare ampersand is not allowed", 'Write a literal ampersand as "&amp;".', offset + at);
    if (!m.endsWith(";")) r.fail("Entity reference is missing its semicolon", 'Write a literal ampersand as "&amp;".', offset + at);
    if (body[0] === "#") {
      const code = body[1] === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) r.fail(`Invalid character reference &${body};`, undefined, offset + at);
      return String.fromCodePoint(code);
    }
    if (body in ENTITIES) return ENTITIES[body];
    return r.fail(`Unknown entity &${body};`, "XML only defines &lt; &gt; &amp; &quot; &apos;. Custom entities from a DOCTYPE are never loaded.", offset + at);
  });
}

/** Well-formedness parser with line/column errors. DOCTYPE and external entities are skipped, never loaded. */
export function parseXmlTree(input: string, limit = 20_000_000): { ok: true; doc: XDoc; warnings: string[] } | { ok: false; error: ReturnType<typeof toIssue> } {
  try {
    if (input.length > limit) throw new ParseError(`Input is larger than the ${(limit / 1_000_000).toFixed(0)} MB limit`, 1, 1, "Split the file, or use a desktop tool for very large XML.");
    const s = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
    const r: XReader = new XReader(s);
    const warnings: string[] = [];
    const bad = INVALID_CHAR.exec(s);
    if (bad) r.fail(`Invalid character U+${bad[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`, "Control characters are not allowed in XML 1.0.", bad.index);
    const top: XNode[] = [];
    const stack: XElement[] = [];
    let declaration: string | null = null;
    let root: XElement | null = null;
    const namespaces: Record<string, string> = {};
    const container = (): XNode[] => (stack.length ? stack[stack.length - 1].children : top);
    const n = s.length;
    while (r.pos < n) {
      if (s[r.pos] !== "<") {
        let end = s.indexOf("<", r.pos);
        if (end < 0) end = n;
        const raw = s.slice(r.pos, end);
        if (!stack.length) {
          if (raw.trim() !== "") r.fail("Text is not allowed outside the root element", raw.trim().startsWith("<") ? undefined : "Wrap the content in a single root element.", r.pos + raw.search(/\S/));
        } else {
          if (raw.includes("]]>")) r.fail('The sequence "]]>" is not allowed in text', 'Write it as "]]&gt;".', r.pos + raw.indexOf("]]>"));
          container().push({ type: "text", text: decodeEntities(r, raw, r.pos) });
        }
        r.pos = end;
        continue;
      }
      if (s.startsWith("<!--", r.pos)) {
        const end = s.indexOf("-->", r.pos + 4);
        if (end < 0) r.fail("Unterminated comment", 'Close the comment with "-->".');
        const text = s.slice(r.pos + 4, end);
        if (text.includes("--")) r.fail('"--" is not allowed inside a comment', undefined, r.pos + 4 + text.indexOf("--"));
        container().push({ type: "comment", text });
        r.pos = end + 3;
      } else if (s.startsWith("<![CDATA[", r.pos)) {
        if (!stack.length) r.fail("CDATA is not allowed outside the root element");
        const end = s.indexOf("]]>", r.pos + 9);
        if (end < 0) r.fail("Unterminated CDATA section", 'Close it with "]]>".');
        container().push({ type: "cdata", text: s.slice(r.pos + 9, end) });
        r.pos = end + 3;
      } else if (s.startsWith("<?", r.pos)) {
        const end = s.indexOf("?>", r.pos + 2);
        if (end < 0) r.fail("Unterminated processing instruction", 'Close it with "?>".');
        const body = s.slice(r.pos + 2, end);
        const m = /^([^\s?]+)\s*([\s\S]*)$/.exec(body);
        if (!m) r.fail("Invalid processing instruction");
        if (m[1].toLowerCase() === "xml") {
          if (r.pos !== 0) r.fail("The XML declaration must be at the very start of the document", "Remove whitespace or content before <?xml ... ?>.");
          declaration = m[2].trim();
        } else container().push({ type: "pi", target: m[1], data: m[2] });
        r.pos = end + 2;
      } else if (s.startsWith("<!DOCTYPE", r.pos)) {
        if (stack.length || root) r.fail("DOCTYPE must come before the root element");
        let j = r.pos + 9;
        let depth = 0;
        let quote = "";
        for (; j < n; j++) {
          const ch = s[j];
          if (quote) {
            if (ch === quote) quote = "";
          } else if (ch === '"' || ch === "'") quote = ch;
          else if (ch === "[") depth++;
          else if (ch === "]") depth--;
          else if (ch === ">" && depth <= 0) break;
        }
        if (j >= n) r.fail("Unterminated DOCTYPE");
        top.push({ type: "doctype", text: s.slice(r.pos, j + 1) });
        warnings.push("A DOCTYPE was found and ignored: external entities and DTDs are never loaded.");
        r.pos = j + 1;
      } else if (s.startsWith("</", r.pos)) {
        const m = /^<\/([^\s>]*)\s*>/.exec(s.slice(r.pos, r.pos + 600));
        if (!m) r.fail("Malformed closing tag", 'A closing tag looks like "</name>".');
        const open = stack.pop();
        if (!open) r.fail(`Unexpected closing tag </${m[1]}>`, "There is no open element to close; remove this tag or add the matching opening tag.");
        if (open.name !== m[1]) r.fail(`Mismatched closing tag: expected </${open.name}> but found </${m[1]}>`, `The element <${open.name}> opened at line ${open.line}, column ${open.column} is still open.`);
        r.pos += m[0].length;
      } else {
        const tagStart = r.pos;
        const nameM = /^<([^\s/>]+)/.exec(s.slice(r.pos, r.pos + 600));
        if (!nameM) r.fail('A "<" must start a tag', 'Write a literal "<" as "&lt;".');
        const name = nameM[1];
        if (!isValidXmlName(name)) r.fail(`Invalid element name "${name}"`, "Names must start with a letter or underscore and contain no spaces or special characters.", r.pos + 1);
        let j = r.pos + 1 + name.length;
        const attrs: [string, string][] = [];
        let selfClosing = false;
        for (;;) {
          const before = j;
          while (j < n && /\s/.test(s[j])) j++;
          if (j >= n) r.fail(`Unclosed tag <${name}>`, 'Add ">" to finish the tag.', tagStart);
          if (s[j] === ">") {
            j++;
            break;
          }
          if (s[j] === "/") {
            if (s[j + 1] !== ">") r.fail('Expected "/>"', undefined, j);
            selfClosing = true;
            j += 2;
            break;
          }
          if (j === before) r.fail("Attributes must be separated by whitespace", undefined, j);
          const am = /^([^\s=/>]+)\s*=\s*/.exec(s.slice(j, j + 600));
          if (!am) r.fail("Attribute is missing a value", 'Attributes need a quoted value: name="value".', j);
          if (!isValidXmlName(am[1])) r.fail(`Invalid attribute name "${am[1]}"`, undefined, j);
          const q = s[j + am[0].length];
          if (q !== '"' && q !== "'") r.fail("Attribute values must be quoted", 'Use name="value".', j + am[0].length);
          const vs = j + am[0].length + 1;
          const ve = s.indexOf(q, vs);
          if (ve < 0) r.fail("Unterminated attribute value", `Add the closing ${q}.`, j + am[0].length);
          const rawVal = s.slice(vs, ve);
          const lt = rawVal.indexOf("<");
          if (lt >= 0) r.fail('"<" is not allowed in an attribute value', 'Write it as "&lt;".', vs + lt);
          if (attrs.some(([k]) => k === am[1])) r.fail(`Duplicate attribute "${am[1]}"`, "An element cannot repeat an attribute name.", j);
          attrs.push([am[1], decodeEntities(r, rawVal.replace(/[\t\r\n]/g, " "), vs)]);
          j = ve + 1;
        }
        const w = r.where(tagStart);
        const el: XElement = { type: "element", name, attrs, children: [], selfClosing, line: w.line, column: w.column };
        if (!stack.length) {
          if (root) r.fail("Only one root element is allowed", "A document has a single top-level element. Wrap the elements in a parent.", tagStart);
          root = el;
        }
        for (const [k, v] of attrs) {
          if (k === "xmlns") namespaces[""] = v;
          else if (k.startsWith("xmlns:")) namespaces[k.slice(6)] = v;
        }
        container().push(el);
        if (!selfClosing) stack.push(el);
        r.pos = j;
      }
    }
    if (stack.length) {
      const open = stack[stack.length - 1];
      throw new ParseError(`Unclosed element <${open.name}>`, open.line, open.column, `Add </${open.name}> before the end of the document.`);
    }
    if (!root) throw new ParseError("No root element found", 1, 1, "An XML document needs one root element, e.g. <root>...</root>.");
    return { ok: true, doc: { declaration, children: top, root, namespaces }, warnings };
  } catch (e) {
    return { ok: false, error: toIssue(e) };
  }
}

/* ---------- serialising ---------- */

export function escapeText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
export function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;");
}
export function unescapeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (_m, b: string) => {
    if (b[0] === "#") {
      const code = b[1] === "x" ? parseInt(b.slice(2), 16) : parseInt(b.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _m;
    }
    return ENTITIES[b];
  });
}
export function wrapCdata(s: string): string {
  return `<![CDATA[${s.replace(/\]\]>/g, "]]]]><![CDATA[>")}]]>`;
}

export type XmlFormatOptions = {
  indent: "2" | "4" | "tab";
  /** Drop whitespace-only text between elements (always on for pretty-print). */
  collapseWhitespace: boolean;
  sortAttributes: boolean;
  keepComments: boolean;
  keepDeclaration: boolean;
};

export const XML_FORMAT_DEFAULTS: XmlFormatOptions = { indent: "2", collapseWhitespace: true, sortAttributes: false, keepComments: true, keepDeclaration: true };

function openTag(el: XElement, o: Pick<XmlFormatOptions, "sortAttributes">, forceClose?: boolean): string {
  const attrs = o.sortAttributes ? [...el.attrs].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) : el.attrs;
  const a = attrs.map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join("");
  return `<${el.name}${a}${forceClose ? "/" : ""}>`;
}

function nodeText(n: XNode): string {
  if (n.type === "text") return escapeText(n.text);
  if (n.type === "cdata") return wrapCdata(n.text);
  return "";
}

function hasMeaningfulText(el: XElement): boolean {
  return el.children.some((c) => (c.type === "text" && c.text.trim() !== "") || c.type === "cdata");
}

function inlineNode(n: XNode, o: XmlFormatOptions): string {
  switch (n.type) {
    case "text":
    case "cdata":
      return nodeText(n);
    case "comment":
      return o.keepComments ? `<!--${n.text}-->` : "";
    case "pi":
      return `<?${n.target}${n.data ? " " + n.data : ""}?>`;
    case "doctype":
      return n.text;
    case "element":
      if (!n.children.length) return openTag(n, o, true);
      return openTag(n, o) + n.children.map((c) => inlineNode(c, o)).join("") + `</${n.name}>`;
  }
}

function prettyNode(n: XNode, depth: number, o: XmlFormatOptions, unit: string, out: string[]) {
  const pad = unit.repeat(depth);
  if (n.type !== "element") {
    if (n.type === "text") {
      if (n.text.trim()) out.push(pad + escapeText(n.text.trim()));
      return;
    }
    const s = inlineNode(n, o);
    if (s) out.push(pad + s);
    return;
  }
  if (!n.children.length) {
    out.push(pad + openTag(n, o, true));
    return;
  }
  if (hasMeaningfulText(n)) {
    // Mixed content: keep children inline so no significant whitespace is introduced.
    const inner = n.children.map((c) => inlineNode(c, o)).join("");
    const textOnly = n.children.every((c) => c.type === "text" || c.type === "cdata");
    out.push(pad + openTag(n, o) + (o.collapseWhitespace && textOnly ? inner.trim() : inner) + `</${n.name}>`);
    return;
  }
  out.push(pad + openTag(n, o));
  for (const c of n.children) prettyNode(c, depth + 1, o, unit, out);
  out.push(pad + `</${n.name}>`);
}

export function formatXml(text: string, opts: Partial<XmlFormatOptions> = {}): Written {
  const o = { ...XML_FORMAT_DEFAULTS, ...opts };
  const parsed = parseXmlTree(text);
  if (!parsed.ok) return parsed;
  const unit = o.indent === "tab" ? "\t" : " ".repeat(Number(o.indent));
  const out: string[] = [];
  if (parsed.doc.declaration !== null && o.keepDeclaration) out.push(`<?xml ${parsed.doc.declaration || 'version="1.0"'}?>`);
  for (const c of parsed.doc.children) prettyNode(c, 0, o, unit, out);
  return { ok: true, text: out.join("\n") + "\n", warnings: parsed.warnings };
}

export function minifyXml(text: string, opts: Partial<XmlFormatOptions> = {}): Written {
  const o = { ...XML_FORMAT_DEFAULTS, ...opts };
  const parsed = parseXmlTree(text);
  if (!parsed.ok) return parsed;
  const strip = (n: XNode): XNode => {
    if (n.type !== "element") return n;
    const mixed = hasMeaningfulText(n);
    return { ...n, children: n.children.filter((c) => mixed || c.type !== "text" || c.text.trim() !== "").map(strip) };
  };
  let out = "";
  if (parsed.doc.declaration !== null && o.keepDeclaration) out += `<?xml ${parsed.doc.declaration}?>`;
  for (const c of parsed.doc.children) out += inlineNode(strip(c), o);
  return { ok: true, text: out, warnings: parsed.warnings };
}

/* ---------- XML <-> value ---------- */

export type XmlValueOptions = {
  attrPrefix: string;
  textKey: string;
  /** Element name for array items that have no key (top-level arrays, arrays inside arrays). */
  itemName: string;
  rootName: string;
  declaration: boolean;
  indent: "2" | "4" | "tab" | "min";
  infer: boolean;
};

export const XML_VALUE_DEFAULTS: XmlValueOptions = { attrPrefix: "@_", textKey: "#text", itemName: "item", rootName: "root", declaration: true, indent: "2", infer: false };

// Arrays created by repeated element names (so a child that is itself an array is never extended).
const repeated = new WeakSet<object>();

function elementToValue(el: XElement, o: XmlValueOptions, notes: Set<string>): Value {
  const out: Obj = {};
  for (const [k, v] of el.attrs) setKey(out, o.attrPrefix + k, o.infer ? inferScalar(v, false) : v);
  const kids = el.children.filter((c): c is XElement => c.type === "element");
  let text = "";
  let sawText = false;
  for (const c of el.children) {
    if (c.type === "text" || c.type === "cdata") {
      text += c.text;
      sawText = true;
    } else if (c.type === "comment" || c.type === "pi") notes.add("Comments and processing instructions are dropped.");
  }
  const trimmed = kids.length ? text.trim() : text;
  if (kids.length && trimmed !== "") notes.add("Mixed content (text next to child elements) is gathered under the text key and the position of the text is lost.");
  for (const kid of kids) {
    const v = elementToValue(kid, o, notes);
    if (hasKey(out, kid.name)) {
      const cur = out[kid.name];
      if (Array.isArray(cur) && repeated.has(cur)) cur.push(v);
      else {
        const arr: Value[] = [cur, v];
        repeated.add(arr);
        setKey(out, kid.name, arr);
      }
    } else setKey(out, kid.name, v);
  }
  const attrKeys = el.attrs.length;
  if (!kids.length && !attrKeys) {
    const t = sawText ? text : "";
    return o.infer ? inferScalar(t, false) : t;
  }
  if (trimmed !== "" || (!kids.length && sawText && text !== "")) setKey(out, o.textKey, o.infer ? inferScalar(trimmed, false) : trimmed);
  return out;
}

export function xmlToValue(text: string, opts: Partial<XmlValueOptions> = {}): Parsed {
  const o = { ...XML_VALUE_DEFAULTS, ...opts };
  const parsed = parseXmlTree(text);
  if (!parsed.ok) return parsed;
  const notes = new Set<string>(parsed.warnings);
  const root = parsed.doc.root;
  const v = elementToValue(root, o, notes);
  if (root.attrs.length) notes.add("Attributes became keys starting with the attribute prefix (" + o.attrPrefix + ").");
  const wrapper: Obj = {};
  setKey(wrapper, root.name, v);
  return { ok: true, value: wrapper, warnings: [...notes] };
}

function safeName(name: string, notes: Set<string>): string {
  if (isValidXmlName(name)) return name;
  let fixed = name.replace(/[^-A-Za-z0-9_.:\u00c0-\ufffd]/g, "_");
  if (!fixed || !NAME_START.test(fixed[0])) fixed = "_" + fixed;
  notes.add(`"${name}" is not a valid XML element name, so it was written as "${fixed}".`);
  return fixed;
}

function scalarString(v: Value): string {
  if (v === null) return "";
  return String(v);
}

function writeElement(name: string, v: Value, depth: number, o: XmlValueOptions, notes: Set<string>, unit: string, nl: string, out: string[]) {
  const pad = unit.repeat(depth);
  const tag = safeName(name, notes);
  if (Array.isArray(v)) {
    if (!v.length) {
      out.push(`${pad}<${tag}/>`);
      return;
    }
    for (const item of v) writeElement(tag, item, depth, o, notes, unit, nl, out);
    return;
  }
  if (isObj(v)) {
    const attrs: string[] = [];
    const children: [string, Value][] = [];
    let text: string | null = null;
    for (const [k, x] of Object.entries(v)) {
      if (o.attrPrefix && k.startsWith(o.attrPrefix) && k.length > o.attrPrefix.length && !Array.isArray(x) && !isObj(x)) {
        attrs.push(` ${safeName(k.slice(o.attrPrefix.length), notes)}="${escapeAttr(scalarString(x))}"`);
      } else if (k === o.textKey && !Array.isArray(x) && !isObj(x)) text = scalarString(x);
      else children.push([k, x]);
    }
    const open = `<${tag}${attrs.join("")}`;
    if (!children.length) {
      out.push(text === null || text === "" ? `${pad}${open}/>` : `${pad}${open}>${escapeText(text)}</${tag}>`);
      return;
    }
    out.push(`${pad}${open}>`);
    if (text) out.push(`${pad}${unit}${escapeText(text)}`);
    for (const [k, x] of children) writeElement(k, x, depth + 1, o, notes, unit, nl, out);
    out.push(`${pad}</${tag}>`);
    return;
  }
  out.push(v === null || v === "" ? `${pad}<${tag}/>` : `${pad}<${tag}>${escapeText(scalarString(v))}</${tag}>`);
}

export function valueToXml(value: Value, opts: Partial<XmlValueOptions> = {}): Written {
  const o = { ...XML_VALUE_DEFAULTS, ...opts };
  const notes = new Set<string>();
  const unit = o.indent === "tab" ? "\t" : o.indent === "min" ? "" : " ".repeat(Number(o.indent));
  const nl = o.indent === "min" ? "" : "\n";
  let rootName = o.rootName;
  let body: Value = value;
  if (isObj(value) && Object.keys(value).length === 1 && !Array.isArray(Object.values(value)[0]) && !(o.attrPrefix && Object.keys(value)[0].startsWith(o.attrPrefix))) {
    rootName = Object.keys(value)[0];
    body = value[rootName];
  } else if (isObj(value) || Array.isArray(value)) notes.add(`The data has no single top-level key, so it is wrapped in <${rootName}>.`);
  if (Array.isArray(body)) {
    const wrapped: Obj = {};
    setKey(wrapped, o.itemName, body);
    body = wrapped;
    notes.add(`A list at the top level is written as repeated <${o.itemName}> elements.`);
  }
  const lines: string[] = [];
  if (o.declaration) lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  const fix = (v: Value): Value => (Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? ({ [o.itemName]: fix(x) } as Value) : fix(x))) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)])) : v);
  writeElement(rootName, fix(body), 0, o, notes, unit, nl, lines);
  return { ok: true, text: lines.join(nl) + nl, warnings: [...notes] };
}

/** All namespace prefixes declared in the document (for the XPath prefix table). */
export function namespacesOf(text: string): Record<string, string> {
  const p = parseXmlTree(text);
  return p.ok ? p.doc.namespaces : {};
}
