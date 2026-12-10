import { flatten, inferScalar, isObj, ParseError, setKey, toIssue, unflatten, type Obj, type Value } from "./types.ts";

export type Delimiter = "," | ";" | "\t" | "|";

export type CsvRows = { ok: true; rows: string[][]; delimiter: Delimiter; warnings: string[] } | { ok: false; error: ReturnType<typeof toIssue> };

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Picks the delimiter that appears the same (non-zero) number of times on most of the first lines, outside quotes. */
export function detectDelimiter(text: string): Delimiter {
  const lines: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < text.length && lines.length < 12; i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    if (!inQ && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (cur) lines.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) lines.push(cur);
  const cands: Delimiter[] = [",", "\t", ";", "|"];
  let best: Delimiter = ",";
  let bestScore = 0;
  for (const d of cands) {
    const counts = lines.map((l) => {
      let n = 0;
      let q = false;
      for (const ch of l) {
        if (ch === '"') q = !q;
        else if (ch === d && !q) n++;
      }
      return n;
    });
    if (!counts.length || counts[0] === 0) continue;
    const consistent = counts.filter((c) => c === counts[0]).length / counts.length;
    const score = consistent * 100 + counts[0];
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/** RFC 4180 parser: quoted fields, doubled quotes, embedded newlines. Ragged rows become warnings with row numbers. */
export function parseCsvRows(input: string, delimiter?: Delimiter | "auto"): CsvRows {
  try {
    const text = stripBom(input);
    const delim = !delimiter || delimiter === "auto" ? detectDelimiter(text) : delimiter;
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let i = 0;
    let line = 1;
    let lineStart = 0;
    let afterQuote = false;
    const n = text.length;
    const pushRow = () => {
      row.push(field);
      field = "";
      if (!(row.length === 1 && row[0] === "" && !afterQuote)) rows.push(row);
      row = [];
    };
    while (i < n) {
      const ch = text[i];
      if (ch === '"' && field === "" && !afterQuote) {
        const qLine = line;
        const qCol = i - lineStart + 1;
        i++;
        for (;;) {
          if (i >= n) throw new ParseError("Unterminated quoted field", qLine, qCol, "A field starting with a double quote must be closed with another double quote. Double any quote inside the field.");
          const c = text[i];
          if (c === '"') {
            if (text[i + 1] === '"') {
              field += '"';
              i += 2;
              continue;
            }
            i++;
            break;
          }
          if (c === "\n") {
            line++;
            lineStart = i + 1;
          }
          field += c;
          i++;
        }
        afterQuote = true;
        const nx = text[i];
        if (nx !== undefined && nx !== delim && nx !== "\n" && nx !== "\r") {
          throw new ParseError(`Unexpected character after closing quote`, line, i - lineStart + 1, "After a closing quote the field must end with a delimiter or line break.");
        }
        continue;
      }
      if (ch === delim) {
        row.push(field);
        field = "";
        afterQuote = false;
        i++;
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        i++;
        pushRow();
        afterQuote = false;
        line++;
        lineStart = i;
      } else {
        field += ch;
        i++;
      }
    }
    if (field !== "" || row.length > 0 || afterQuote) pushRow();
    const warnings: string[] = [];
    const width = rows[0]?.length ?? 0;
    let raggedCount = 0;
    rows.forEach((r, idx) => {
      if (r.length !== width) {
        raggedCount++;
        if (raggedCount <= 5) warnings.push(`Row ${idx + 1} has ${r.length} column${r.length === 1 ? "" : "s"} but the first row has ${width}; missing cells become empty.`);
      }
    });
    if (raggedCount > 5) warnings.push(`${raggedCount - 5} more rows have a different number of columns.`);
    return { ok: true, rows, delimiter: delim, warnings };
  } catch (e) {
    return { ok: false, error: toIssue(e) };
  }
}

/** Makes headers unique: a, a -> a, a_2. Empty headers become column_N. */
export function uniqueHeaders(headers: string[]): { headers: string[]; renamed: string[] } {
  const seen = new Map<string, number>();
  const taken = new Set(headers.filter((h) => h !== ""));
  const renamed: string[] = [];
  const out = headers.map((h, i) => {
    const base = h === "" ? `column_${i + 1}` : h;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    if (count === 1) {
      if (h === "") renamed.push(`Empty header in column ${i + 1} became "${base}".`);
      return base;
    }
    let name = `${base}_${count}`;
    let k = count;
    while (taken.has(name)) name = `${base}_${++k}`;
    taken.add(name);
    renamed.push(`Duplicate header "${base}" renamed to "${name}".`);
    return name;
  });
  return { headers: out, renamed };
}

export type CsvReadOptions = {
  delimiter: Delimiter | "auto";
  header: boolean;
  infer: boolean;
  /** Split headers like user.address.city into nested objects. Empty = off. */
  unflattenSep: string;
};

export function csvToValue(text: string, o: CsvReadOptions): { ok: true; value: Value; warnings: string[] } | { ok: false; error: ReturnType<typeof toIssue> } {
  const parsed = parseCsvRows(text, o.delimiter);
  if (!parsed.ok) return parsed;
  const warnings = [...parsed.warnings];
  const cell = (s: string | undefined): Value => (o.infer ? inferScalar(s ?? "") : (s ?? ""));
  const rows = parsed.rows;
  if (!o.header) return { ok: true, value: rows.map((r) => r.map(cell)), warnings };
  if (rows.length === 0) return { ok: true, value: [], warnings };
  const { headers, renamed } = uniqueHeaders(rows[0]);
  warnings.push(...renamed);
  const objects: Value[] = rows.slice(1).map((r) => {
    const flat: Obj = {};
    headers.forEach((h, i) => setKey(flat, h, cell(r[i])));
    if (r.length > headers.length) warnings.push(`A row has ${r.length - headers.length} extra cell(s) beyond the header; they were ignored.`);
    return o.unflattenSep ? unflatten(flat, o.unflattenSep) : flat;
  });
  return { ok: true, value: objects, warnings: [...new Set(warnings)] };
}

export type CsvWriteOptions = {
  delimiter: Delimiter;
  header: boolean;
  quoteAll: boolean;
  eol: "lf" | "crlf";
  /** "json" encodes nested cells as JSON text; otherwise the separator used to flatten keys. */
  nested: "json" | "flatten";
  flattenSep: string;
  bom: boolean;
  formulaGuard: boolean;
};

export const CSV_WRITE_DEFAULTS: CsvWriteOptions = {
  delimiter: ",",
  header: true,
  quoteAll: false,
  eol: "lf",
  nested: "flatten",
  flattenSep: ".",
  bom: false,
  formulaGuard: false,
};

function cellText(v: Value, o: CsvWriteOptions): string {
  let s: string;
  if (v === null || v === undefined) s = "";
  else if (typeof v === "string") s = v;
  else if (typeof v === "object") s = JSON.stringify(v);
  else s = String(v);
  if (o.formulaGuard && /^[=+\-@\t\r]/.test(s) && !(typeof v === "number")) s = "'" + s;
  return s;
}

export function escapeCsvField(s: string, o: Pick<CsvWriteOptions, "delimiter" | "quoteAll">): string {
  if (o.quoteAll || s.includes(o.delimiter) || /["\r\n]/.test(s) || /^\s|\s$/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Builds a table (header + rows of cells) from any value, with notes about what was changed. */
export function valueToTable(value: Value, o: CsvWriteOptions): { header: string[] | null; rows: Value[][]; warnings: string[] } {
  const warnings: string[] = [];
  let items: Value[];
  if (Array.isArray(value)) items = value;
  else {
    items = [value];
    warnings.push("The input is not an array, so it becomes a single CSV row.");
  }
  const nestedCount = { n: 0 };
  const rowsAsObjects = items.every((x) => isObj(x));
  const rowsAsArrays = items.length > 0 && items.every((x) => Array.isArray(x));
  if (rowsAsArrays) {
    const rows = items as Value[][];
    const width = Math.max(0, ...rows.map((r) => r.length));
    return { header: null, rows: rows.map((r) => Array.from({ length: width }, (_, i) => (i < r.length ? r[i] : ""))), warnings: warnings.concat(nestedWarn(nestedCount.n)) };
  }
  if (rowsAsObjects || items.length === 0) {
    const flats: Obj[] = items.map((x) => {
      if (o.nested === "flatten") {
        const f = flatten(x, o.flattenSep);
        for (const k of Object.keys(f)) if (typeof f[k] === "object" && f[k] !== null) nestedCount.n++;
        return f;
      }
      const out: Obj = {};
      for (const [k, v] of Object.entries(x as Obj)) {
        if (typeof v === "object" && v !== null) nestedCount.n++;
        setKey(out, k, v);
      }
      return out;
    });
    const keys: string[] = [];
    const seen = new Set<string>();
    for (const f of flats) for (const k of Object.keys(f)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
    if (o.nested === "flatten" && flats.some((f) => Object.keys(f).some((k) => k.includes(o.flattenSep)))) warnings.push("Nested objects were flattened into dotted column names; converting back needs the same separator.");
    if (o.nested === "json" && nestedCount.n) warnings.push("Nested objects and arrays were stored as JSON text inside cells.");
    return { header: keys, rows: flats.map((f) => keys.map((k) => (k in f ? f[k] : ""))), warnings };
  }
  warnings.push("Mixed items: each value is written to a single column called \"value\".");
  return { header: ["value"], rows: items.map((x) => [x]), warnings };
}


function nestedWarn(n: number): string[] {
  return n ? ["Nested values were stored as JSON text inside cells."] : [];
}

export function valueToCsv(value: Value, opts: Partial<CsvWriteOptions> = {}): { text: string; warnings: string[] } {
  const o = { ...CSV_WRITE_DEFAULTS, ...opts };
  const t = valueToTable(value, o);
  const eol = o.eol === "crlf" ? "\r\n" : "\n";
  const lines: string[] = [];
  if (t.header && o.header) lines.push(t.header.map((h) => escapeCsvField(cellText(h, o), o)).join(o.delimiter));
  for (const r of t.rows) lines.push(r.map((c) => escapeCsvField(cellText(c, o), o)).join(o.delimiter));
  const warnings = [...t.warnings];
  if (o.formulaGuard) warnings.push("Excel-safe mode: cells starting with = + - @ were prefixed with an apostrophe.");
  return { text: (o.bom ? "\ufeff" : "") + lines.join(eol) + (lines.length ? eol : ""), warnings };
}
