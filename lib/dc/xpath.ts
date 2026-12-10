import { parseXmlTree } from "./xml.ts";

export type XPathItem = { kind: "element" | "attribute" | "text" | "comment" | "cdata" | "document" | "other"; text: string };

export type XPathOutcome =
  | { ok: true; resultType: "nodes" | "string" | "number" | "boolean"; items: XPathItem[]; count: number; hint?: string }
  | { ok: false; message: string };

export type Namespaces = Record<string, string>;

/** Parses a "prefix=uri" per line table into a map. Lines that do not look like a mapping are ignored. */
export function parseNamespaceTable(text: string): Namespaces {
  const out: Namespaces = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][\w.-]*)\s*=\s*(\S+)\s*$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** Suggests prefixes for the namespaces declared in the document (the default namespace gets "d"). */
export function suggestNamespaces(declared: Namespaces): Namespaces {
  const out: Namespaces = {};
  for (const [prefix, uri] of Object.entries(declared)) {
    if (prefix) out[prefix] = uri;
    else {
      let p = "d";
      while (p in out || p in declared) p += "d";
      out[p] = uri;
    }
  }
  return out;
}

const NODE_TYPES: Record<number, XPathItem["kind"]> = { 1: "element", 2: "attribute", 3: "text", 4: "cdata", 8: "comment", 9: "document" };

function describeNode(node: Node): XPathItem {
  const kind = NODE_TYPES[node.nodeType] ?? "other";
  switch (node.nodeType) {
    case 1:
      return { kind, text: new XMLSerializer().serializeToString(node) };
    case 2:
      return { kind, text: `${(node as Attr).name}="${(node as Attr).value}"` };
    case 8:
      return { kind, text: `<!--${node.nodeValue ?? ""}-->` };
    case 9:
      return { kind, text: new XMLSerializer().serializeToString(node) };
    default:
      return { kind, text: node.nodeValue ?? node.textContent ?? "" };
  }
}

/** Runs an XPath 1.0 expression with the browser's native engine. Browser only. */
export function runXPath(xml: string, expression: string, namespaces: Namespaces, limit = 1000): XPathOutcome {
  if (!expression.trim()) return { ok: false, message: "Enter an XPath expression, for example //item or count(//item)." };
  const tree = parseXmlTree(xml);
  if (!tree.ok) return { ok: false, message: `The XML is not well-formed (line ${tree.error.line}, column ${tree.error.column}): ${tree.error.message}` };
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return { ok: false, message: "The browser could not parse this XML." };
  const resolver = (prefix: string | null): string | null => (prefix && Object.prototype.hasOwnProperty.call(namespaces, prefix) ? namespaces[prefix] : null);
  try {
    const result = doc.evaluate(expression, doc, resolver, XPathResult.ANY_TYPE, null);
    switch (result.resultType) {
      case XPathResult.NUMBER_TYPE:
        return { ok: true, resultType: "number", items: [{ kind: "other", text: String(result.numberValue) }], count: 1 };
      case XPathResult.STRING_TYPE:
        return { ok: true, resultType: "string", items: [{ kind: "other", text: result.stringValue }], count: 1 };
      case XPathResult.BOOLEAN_TYPE:
        return { ok: true, resultType: "boolean", items: [{ kind: "other", text: String(result.booleanValue) }], count: 1 };
      default: {
        const items: XPathItem[] = [];
        let count = 0;
        for (let n = result.iterateNext(); n; n = result.iterateNext()) {
          count++;
          if (items.length < limit) items.push(describeNode(n));
        }
        let hint: string | undefined;
        if (count === 0 && tree.doc.namespaces[""] && !/[A-Za-z_][\w.-]*:[A-Za-z_*]/.test(expression)) {
          hint = `This document declares a default namespace (${tree.doc.namespaces[""]}). XPath 1.0 cannot match default-namespace elements by plain name: map a prefix to it in the namespace table and write //d:item.`;
        }
        if (count > limit) hint = `Showing the first ${limit} of ${count} results.`;
        return { ok: true, resultType: "nodes", items, count, hint };
      }
    }
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    if (/namespace|prefix|resolver/i.test(raw)) return { ok: false, message: `Unknown namespace prefix in the expression. Add it to the namespace table. (${raw})` };
    return { ok: false, message: `Invalid XPath expression: ${raw.replace(/^Failed to execute 'evaluate' on 'Document': /, "")}` };
  }
}
