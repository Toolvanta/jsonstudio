import { csvToValue, detectDelimiter, parseCsvRows, valueToCsv, type Delimiter } from "./csv.ts";
import { CONVERT_DEFAULTS, FORMATS, type ConvertOptions, type Format } from "./convertMeta.ts";
import { envToValue, valueToEnv } from "./dotenv.ts";
import { parseJson, stringifyJson } from "./json.ts";
import { parseToml, stringifyToml } from "./toml.ts";
import { deepEqual, diffValues, inferScalar, isObj, setKey, toIssue, typeOf, type Obj, type Parsed, type ParseIssue, type Value, type Written } from "./types.ts";
import { parseXmlTree, valueToXml, xmlToValue } from "./xml.ts";
import { parseYaml, parseYamlDocs, stringifyYaml } from "./yaml.ts";

export { CONVERT_DEFAULTS, FORMATS, type ConvertOptions, type Format };

/* ---------- query string ---------- */

function setPath(root: Obj, rawKey: string, val: Value) {
  const parts: string[] = [];
  const m = /^([^[\]]+)((?:\[[^[\]]*\])*)$/.exec(rawKey);
  if (!m) {
    setKey(root, rawKey, val);
    return;
  }
  parts.push(m[1]);
  for (const b of m[2].matchAll(/\[([^[\]]*)\]/g)) parts.push(b[1]);
  let cur: Obj | Value[] = root;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const last = i === parts.length - 1;
    const nextIsArray = !last && parts[i + 1] === "";
    if (Array.isArray(cur)) {
      if (last) cur.push(val);
      else {
        const child: Obj = {};
        cur.push(child);
        cur = child;
      }
      continue;
    }
    if (p === "" && last) return;
    if (last) {
      if (Object.prototype.hasOwnProperty.call(cur, p)) {
        const ex = cur[p];
        if (Array.isArray(ex)) ex.push(val);
        else setKey(cur, p, [ex, val]);
      } else setKey(cur, p, val);
      return;
    }
    const existing: Value | undefined = Object.prototype.hasOwnProperty.call(cur, p) ? cur[p] : undefined;
    if (nextIsArray) {
      const arr: Value[] = Array.isArray(existing) ? existing : [];
      setKey(cur, p, arr);
      cur = arr;
      i++; // skip the empty [] segment
      if (i === parts.length - 1) {
        arr.push(val);
        return;
      }
    } else if (existing !== undefined && isObj(existing)) cur = existing;
    else {
      const child: Obj = {};
      setKey(cur, p, child);
      cur = child;
    }
  }
}

export function parseQuery(text: string, infer = false): Parsed {
  try {
    let s = text.trim();
    if (s.includes("?") && /^[a-z]+:\/\//i.test(s)) s = s.slice(s.indexOf("?"));
    s = s.replace(/^\?/, "").replace(/#.*$/, "");
    const root: Obj = {};
    const dec = (x: string) => {
      try {
        return decodeURIComponent(x.replace(/\+/g, " "));
      } catch {
        throw new Error(`Invalid percent-encoding in "${x.slice(0, 30)}"`);
      }
    };
    for (const pair of s.split("&")) {
      if (!pair) continue;
      const eq = pair.indexOf("=");
      const k = dec(eq < 0 ? pair : pair.slice(0, eq));
      const v = eq < 0 ? "" : dec(pair.slice(eq + 1));
      setPath(root, k, infer ? inferScalar(v, false) : v);
    }
    return { ok: true, value: root, warnings: [] };
  } catch (e) {
    return { ok: false, error: toIssue(e) };
  }
}

export function stringifyQuery(value: Value): Written {
  const parts: string[] = [];
  const enc = encodeURIComponent;
  const walk = (v: Value, key: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, typeof x === "object" && x !== null ? `${key}[${i}]` : `${key}[]`));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}[${k}]` : k);
    else parts.push(`${enc(key)}=${enc(v === null ? "" : String(v))}`);
  };
  if (!isObj(value)) return { ok: false, error: { message: "A query string needs an object at the top level", line: 1, column: 1, hint: "Wrap the data in an object such as {\"items\": [...]}." } };
  walk(value, "");
  return { ok: true, text: parts.join("&"), warnings: [] };
}

/* ---------- parse / write dispatch ---------- */

export function parseAs(format: Format, text: string, o: ConvertOptions = CONVERT_DEFAULTS): Parsed {
  if (text.trim() === "" && format !== "env") return { ok: false, error: { message: "Input is empty", line: 1, column: 1, hint: "Paste or drop some data to convert." } };
  switch (format) {
    case "json":
      return parseJson(text);
    case "yaml":
      return parseYaml(text, { version: o.yamlVersion });
    case "xml":
      return xmlToValue(text, { attrPrefix: o.xmlAttrPrefix, textKey: o.xmlTextKey, infer: o.xmlInfer });
    case "toml":
      return parseToml(text);
    case "csv":
    case "tsv":
      return csvToValue(text, { delimiter: format === "tsv" ? "\t" : o.csvDelimiter, header: o.csvHeader, infer: o.csvInfer, unflattenSep: o.csvUnflatten ? o.csvSep : "" });
    case "env": {
      const r = envToValue(text, { nest: o.envNest, infer: o.envInfer });
      return r.ok ? { ok: true, value: r.value, warnings: r.warnings } : r;
    }
    case "query":
      return parseQuery(text, o.queryInfer);
  }
}

export function writeAs(format: Format, value: Value, o: ConvertOptions = CONVERT_DEFAULTS): Written {
  switch (format) {
    case "json": {
      const warnings: string[] = [];
      const bad = findNonFinite(value);
      if (bad) warnings.push("NaN and Infinity cannot be written in JSON and became null.");
      return { ok: true, text: stringifyJson(value, o.jsonIndent), warnings };
    }
    case "yaml":
      return stringifyYaml(value, { indent: o.yamlIndent, flow: o.yamlFlow, quote: o.yamlQuote, version: o.yamlVersion });
    case "xml":
      return valueToXml(value, { rootName: o.xmlRoot, attrPrefix: o.xmlAttrPrefix, textKey: o.xmlTextKey, itemName: o.xmlItemName, declaration: o.xmlDeclaration });
    case "toml":
      return stringifyToml(value, { inline: o.tomlInline, nulls: o.tomlNulls });
    case "csv":
    case "tsv": {
      const delimiter: Delimiter = format === "tsv" ? "\t" : o.csvDelimiter === "auto" ? "," : o.csvDelimiter;
      const r = valueToCsv(value, { delimiter, header: o.csvHeader, quoteAll: o.csvQuoteAll, eol: o.csvEol, nested: o.csvNested, flattenSep: o.csvSep, bom: o.csvBom, formulaGuard: o.csvFormulaGuard });
      return { ok: true, text: r.text, warnings: r.warnings };
    }
    case "env": {
      const r = valueToEnv(value, { sep: o.envNest || "__" });
      return { ok: true, text: r.text, warnings: r.warnings };
    }
    case "query":
      return stringifyQuery(value);
  }
}

function findNonFinite(v: Value): boolean {
  if (typeof v === "number") return !Number.isFinite(v);
  if (Array.isArray(v)) return v.some(findNonFinite);
  if (isObj(v)) return Object.values(v).some(findNonFinite);
  return false;
}

/* ---------- auto-detect ---------- */

export function detectFormat(text: string): Format | null {
  const t = text.replace(/^\ufeff/, "").trim();
  if (!t) return null;
  if (t.startsWith("<") && parseXmlTree(t).ok) return "xml";
  if (t.startsWith("{") || t.startsWith("[")) {
    const tomlHeader = /^\[{1,2}[\w."' .-]+\]{1,2}\s*$/.test(t.split(/\r?\n/)[0]);
    if (parseJson(t).ok || !tomlHeader) return "json";
  }
  if (/^"?[\w-]/.test(t) && !t.includes("\n") && t.includes("=") && /^[^\s=]+=[^\s]*(&[^\s=]+=[^\s]*)*$/.test(t) && t.includes("&")) return "query";
  const lines = t.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#"));
  if (lines.length && lines.every((l) => /^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_.]*=/.test(l)) && !lines.some((l) => /^\s*[A-Za-z_][\w.-]*\s+=\s/.test(l))) return "env";
  if (/^\s*\[{1,2}[\w."' -]+\]{1,2}\s*$/m.test(t) || lines.some((l) => /^\s*[\w."-]+\s=\s/.test(l))) {
    const p = parseToml(t);
    if (p.ok && isObj(p.value) && Object.keys(p.value).length) return "toml";
  }
  const y = parseYamlDocs(t);
  if (y.ok && y.docs.length && lines.some((l) => /^\s*-\s|^\s*[^\s,"]+:(\s|$)/.test(l))) {
    const v = y.docs[0].value;
    if (typeof v === "object" && v !== null) return "yaml";
  }
  if (t.includes("\t") && lines.length >= 1 && lines[0].includes("\t")) return "tsv";
  const d = detectDelimiter(t);
  if (parseCsvRows(t, d).ok && lines[0]?.includes(d)) return "csv";
  if (y.ok) return "yaml";
  return null;
}

/* ---------- lossy-conversion warnings ---------- */

export function lossWarnings(from: Format, to: Format, sourceText: string, value: Value): string[] {
  const w: string[] = [];
  if (from === to) return w;
  if (from === "yaml") {
    if (/(^|\s)#\s?\S/m.test(sourceText.replace(/(['"]).*?\1/g, ""))) w.push("YAML comments are not carried over to " + FORMATS.find((f) => f.value === to)?.label + ".");
    if (/(^|[\s:-])&[A-Za-z0-9_-]+/.test(sourceText) || /\*[A-Za-z0-9_-]+/.test(sourceText)) w.push("YAML anchors and aliases were expanded into plain copies of the data.");
  }
  if (from === "xml" && /<[^<>]+\s[\w:.-]+\s*=/.test(sourceText) && to !== "xml") w.push("XML attributes become ordinary keys that start with the attribute prefix; the difference between attribute and element is lost.");
  if (from === "xml" && /<!--/.test(sourceText) && to !== "xml") w.push("XML comments are not carried over.");
  if ((from === "csv" || from === "tsv") && to !== "csv" && to !== "tsv") w.push("CSV has no types: use the type inference option to turn numbers, booleans and empty cells into JSON values.");
  if (to === "csv" || to === "tsv") {
    if (hasNesting(value)) w.push("CSV is flat: nested objects and lists were flattened or stored as JSON text inside cells.");
    w.push("CSV loses types: numbers, booleans and null all become plain text.");
  }
  if (to === "toml" && containsNull(value)) w.push("TOML has no null value (see the option below).");
  if (to === "toml" && Array.isArray(value)) w.push("TOML cannot have a list at the top level, so it is wrapped under a key.");
  if (to === "xml" && Array.isArray(value)) w.push("A top-level list becomes repeated item elements inside one root.");
  if (to === "env" && hasNesting(value)) w.push(".env is flat: nested keys were joined with a separator and lists use numbered keys.");
  if (to === "env" || to === "query") w.push("Every value becomes text; types are not preserved.");
  return w.filter(Boolean);
}

function hasNesting(v: Value): boolean {
  const items = Array.isArray(v) ? v : [v];
  return items.some((x) => (Array.isArray(x) ? x.some((y) => typeof y === "object" && y !== null) || isObj(x) : isObj(x) && Object.values(x).some((y) => typeof y === "object" && y !== null)));
}
function containsNull(v: Value): boolean {
  if (v === null) return true;
  if (Array.isArray(v)) return v.some(containsNull);
  if (isObj(v)) return Object.values(v).some(containsNull);
  return false;
}

/* ---------- one-shot convert (also used by the worker) ---------- */

export type ConvertRequest = { from: Format; to: Format; text: string; options: ConvertOptions; roundTrip?: boolean };

export type TablePreview = { columns: { name: string; type: string }[]; rows: string[][]; total: number };

export type RoundTrip = { checked: boolean; identical: boolean; differences: string[]; error?: string };

export type ConvertResult =
  | { ok: true; text: string; warnings: string[]; losses: string[]; preview: TablePreview | null; roundTrip: RoundTrip | null }
  | { ok: false; stage: "input" | "output"; error: ParseIssue };

export function previewTable(value: Value, maxRows = 50): TablePreview | null {
  const items = Array.isArray(value) ? value : null;
  if (!items || !items.length) return null;
  const cell = (v: Value | undefined): string => (v === undefined ? "" : v === null ? "null" : typeof v === "object" ? JSON.stringify(v) : String(v));
  let names: string[];
  let get: (row: Value, name: string, idx: number) => Value | undefined;
  if (items.every((x) => isObj(x))) {
    names = [];
    for (const x of items.slice(0, 500)) if (isObj(x)) for (const k of Object.keys(x)) if (!names.includes(k)) names.push(k);
    get = (row, name) => (isObj(row) ? row[name] : undefined);
  } else if (items.every((x) => Array.isArray(x))) {
    const w = Math.max(...items.map((x) => (x as Value[]).length));
    names = Array.from({ length: w }, (_, i) => `[${i}]`);
    get = (row, _name, idx) => (Array.isArray(row) ? row[idx] : undefined);
  } else return null;
  if (names.length > 60) names = names.slice(0, 60);
  const columns = names.map((name, idx) => {
    const types = new Set<string>();
    for (const row of items.slice(0, 500)) {
      const v = get(row, name, idx);
      if (v !== undefined) types.add(typeOf(v));
    }
    return { name, type: [...types].join(" | ") || "empty" };
  });
  return { columns, rows: items.slice(0, maxRows).map((row) => names.map((n, idx) => cell(get(row, n, idx)))), total: items.length };
}

export function convert(req: ConvertRequest): ConvertResult {
  const parsed = parseAs(req.from, req.text, req.options);
  if (!parsed.ok) return { ok: false, stage: "input", error: parsed.error };
  const written = writeAs(req.to, parsed.value, req.options);
  if (!written.ok) return { ok: false, stage: "output", error: written.error };
  const losses = lossWarnings(req.from, req.to, req.text, parsed.value);
  const warnings = [...new Set([...parsed.warnings, ...written.warnings])];
  let roundTrip: RoundTrip | null = null;
  if (req.roundTrip) {
    const back = parseAs(req.to, written.text, req.options);
    if (!back.ok) roundTrip = { checked: true, identical: false, differences: [], error: `Converting back failed at line ${back.error.line}: ${back.error.message}` };
    else {
      const same = deepEqual(parsed.value, back.value);
      roundTrip = { checked: true, identical: same, differences: same ? [] : diffValues(parsed.value, back.value, "$", [], 20) };
    }
  }
  return { ok: true, text: written.text, warnings, losses, preview: previewTable(parsed.value), roundTrip };
}
