import { parseCsvRows } from "./csv.ts";
import { parseJson } from "./json.ts";
import { isObj, type Value } from "./types.ts";

export type Align = "left" | "center" | "right";

export type Table = {
  rows: string[][];
  /** First row is a header. */
  header: boolean;
  aligns: Align[];
};

export type TableInput = "auto" | "tsv" | "csv" | "html" | "markdown" | "json";

const HTML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

function decodeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, b: string) => {
    if (b[0] === "#") {
      const code = b[1] === "x" ? parseInt(b.slice(2), 16) : parseInt(b.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return b in HTML_ENTITIES ? HTML_ENTITIES[b] : m;
  });
}

/** Strips tags from a cell, turning <br> into a line break and decoding entities. */
function cellText(html: string): string {
  return decodeHtml(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li)>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/[ \t\r\f]+/g, " "),
  )
    .replace(/ ?\n ?/g, "\n")
    .trim();
}

export function detectInput(text: string): Exclude<TableInput, "auto"> {
  const t = text.trim();
  if (/^<(table|thead|tbody|tr)\b/i.test(t) || /<table[\s>]/i.test(t)) return "html";
  if (t.startsWith("[") || t.startsWith("{")) return "json";
  const lines = t.split(/\r?\n/);
  if (lines.length >= 2 && lines.filter((l) => l.trim().startsWith("|")).length >= 2 && lines.some((l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l))) return "markdown";
  if (t.includes("\t")) return "tsv";
  return "csv";
}

function parseHtmlTable(text: string): { rows: string[][]; header: boolean; aligns: Align[]; warnings: string[] } {
  const warnings: string[] = [];
  const table = /<table[\s\S]*?<\/table>/i.exec(text)?.[0] ?? text;
  const rows: string[][] = [];
  let header = false;
  const rowRe = /<tr[\s\S]*?(?:<\/tr>|(?=<tr[\s>])|$)/gi;
  const spanCarry: { left: number; value: string }[] = [];
  let spanned = false;
  for (const rm of table.matchAll(rowRe)) {
    const rowHtml = rm[0];
    const cells: string[] = [];
    let col = 0;
    const fillCarry = () => {
      while (spanCarry[col] && spanCarry[col].left > 0) {
        cells.push("");
        spanCarry[col].left--;
        col++;
        spanned = true;
      }
    };
    fillCarry();
    for (const cm of rowHtml.matchAll(/<(th|td)([^>]*)>([\s\S]*?)(?:<\/\1>|(?=<(?:td|th)[\s>])|(?=<\/tr>)|$)/gi)) {
      if (rows.length === 0 && cm[1].toLowerCase() === "th") header = true;
      const colspan = Math.min(50, parseInt(/colspan\s*=\s*["']?(\d+)/i.exec(cm[2])?.[1] ?? "1", 10) || 1);
      const rowspan = Math.min(50, parseInt(/rowspan\s*=\s*["']?(\d+)/i.exec(cm[2])?.[1] ?? "1", 10) || 1);
      cells.push(cellText(cm[3]));
      for (let k = 1; k < colspan; k++) cells.push("");
      if (colspan > 1 || rowspan > 1) spanned = true;
      for (let k = 0; k < colspan; k++) spanCarry[col + k] = { left: rowspan - 1, value: "" };
      col += colspan;
      fillCarry();
    }
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) warnings.push("No <tr> rows were found in the HTML.");
  if (/<thead/i.test(table)) header = true;
  if (spanned) warnings.push("Merged cells (colspan/rowspan) were expanded into empty cells.");
  const aligns: Align[] = [];
  return { rows, header, aligns, warnings };
}

function splitMdRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\" && s[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (s[i] === "|") {
      cells.push(cur.trim());
      cur = "";
    } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells.map((c) => c.replace(/<br\s*\/?>/gi, "\n"));
}

function parseMarkdownTable(text: string): { rows: string[][]; header: boolean; aligns: Align[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "" && l.includes("|"));
  const rows: string[][] = [];
  let aligns: Align[] = [];
  let header = false;
  lines.forEach((l, i) => {
    const cells = splitMdRow(l);
    if (i === 1 && cells.every((c) => /^:?-+:?$/.test(c))) {
      header = true;
      aligns = cells.map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left"));
      return;
    }
    rows.push(cells);
  });
  return { rows, header, aligns };
}

function jsonToRows(v: Value): { rows: string[][]; header: boolean } | string {
  if (!Array.isArray(v)) return "The JSON must be an array of objects or an array of arrays.";
  const str = (x: Value): string => (x === null ? "" : typeof x === "object" ? JSON.stringify(x) : String(x));
  if (v.length && v.every((x) => isObj(x))) {
    const keys: string[] = [];
    for (const x of v) if (isObj(x)) for (const k of Object.keys(x)) if (!keys.includes(k)) keys.push(k);
    return { rows: [keys, ...v.map((x) => keys.map((k) => (isObj(x) && k in x ? str(x[k]) : "")))], header: true };
  }
  if (v.every((x) => Array.isArray(x))) return { rows: v.map((r) => (r as Value[]).map(str)), header: false };
  return "The JSON array must contain only objects or only arrays.";
}

export function padRows(rows: string[][]): { rows: string[][]; padded: number } {
  const width = Math.max(0, ...rows.map((r) => r.length));
  let padded = 0;
  const out = rows.map((r) => {
    if (r.length < width) padded++;
    return r.length < width ? [...r, ...Array<string>(width - r.length).fill("")] : r;
  });
  return { rows: out, padded };
}

export function parseTable(text: string, kind: TableInput = "auto", header?: boolean): { ok: true; table: Table; warnings: string[]; detected: Exclude<TableInput, "auto"> } | { ok: false; message: string } {
  if (text.trim() === "") return { ok: false, message: "Paste a table to get started." };
  const detected = kind === "auto" ? detectInput(text) : kind;
  const warnings: string[] = [];
  let rows: string[][] = [];
  let aligns: Align[] = [];
  let hdr = false;
  if (detected === "html") {
    const p = parseHtmlTable(text);
    rows = p.rows;
    hdr = p.header;
    warnings.push(...p.warnings);
  } else if (detected === "markdown") {
    const p = parseMarkdownTable(text);
    rows = p.rows;
    aligns = p.aligns;
    hdr = p.header;
  } else if (detected === "json") {
    const p = parseJson(text);
    if (!p.ok) return { ok: false, message: `JSON error at line ${p.error.line}, column ${p.error.column}: ${p.error.message}` };
    const r = jsonToRows(p.value);
    if (typeof r === "string") return { ok: false, message: r };
    rows = r.rows;
    hdr = r.header;
  } else {
    const p = parseCsvRows(text.replace(/\r?\n+$/, ""), detected === "tsv" ? "\t" : "auto");
    if (!p.ok) return { ok: false, message: `CSV error at line ${p.error.line}, column ${p.error.column}: ${p.error.message}` };
    rows = p.rows;
    hdr = true;
  }
  if (!rows.length) return { ok: false, message: "No rows were found in the input." };
  const padded = padRows(rows);
  if (padded.padded) warnings.push(`${padded.padded} row${padded.padded === 1 ? " was" : "s were"} shorter than the widest row and padded with empty cells.`);
  const width = padded.rows[0].length;
  const al = Array.from({ length: width }, (_, i) => aligns[i] ?? "left");
  return { ok: true, table: { rows: padded.rows, header: header ?? hdr, aligns: al }, warnings, detected };
}

/* ---------- transforms ---------- */

export function transpose(t: Table): Table {
  const w = t.rows[0]?.length ?? 0;
  const rows = Array.from({ length: w }, (_, c) => t.rows.map((r) => r[c] ?? ""));
  return { rows, header: t.header, aligns: Array.from({ length: rows[0]?.length ?? 0 }, () => "left") };
}

export function trimCells(t: Table): Table {
  return { ...t, rows: t.rows.map((r) => r.map((c) => c.trim())) };
}

export function removeEmpty(t: Table): Table {
  let rows = t.rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (!rows.length) return { ...t, rows: [[""]] };
  const keep = rows[0].map((_, c) => rows.some((r) => (r[c] ?? "").trim() !== ""));
  rows = rows.map((r) => r.filter((_, c) => keep[c]));
  return { ...t, rows, aligns: t.aligns.filter((_, c) => keep[c]) };
}

const NUMERIC = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

export function sortByColumn(t: Table, col: number, desc = false): Table {
  const start = t.header ? 1 : 0;
  const body = t.rows.slice(start);
  const numeric = body.every((r) => (r[col] ?? "") === "" || NUMERIC.test((r[col] ?? "").replace(/,/g, "")));
  const sorted = [...body].sort((a, b) => {
    const x = a[col] ?? "";
    const y = b[col] ?? "";
    const c = numeric ? Number(x.replace(/,/g, "") || 0) - Number(y.replace(/,/g, "") || 0) : x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
    return desc ? -c : c;
  });
  return { ...t, rows: [...t.rows.slice(0, start), ...sorted] };
}

export function guessAligns(t: Table): Align[] {
  const start = t.header ? 1 : 0;
  return (t.rows[0] ?? []).map((_, c) => {
    const col = t.rows.slice(start).map((r) => r[c] ?? "").filter((x) => x !== "");
    return col.length > 0 && col.every((x) => NUMERIC.test(x.replace(/,/g, ""))) ? "right" : "left";
  });
}

/* ---------- writers ---------- */

export type OutputFormat = "markdown" | "html" | "latex" | "csv" | "tsv" | "json" | "sql" | "mediawiki" | "rst";

export type OutputOptions = {
  mdPadded: boolean;
  htmlClass: string;
  htmlInlineStyles: boolean;
  htmlSections: boolean;
  latexBooktabs: boolean;
  latexCaption: string;
  latexLabel: string;
  sqlTable: string;
  jsonAsObjects: boolean;
};

export const OUTPUT_DEFAULTS: OutputOptions = {
  mdPadded: true,
  htmlClass: "",
  htmlInlineStyles: false,
  htmlSections: true,
  latexBooktabs: true,
  latexCaption: "",
  latexLabel: "",
  sqlTable: "my_table",
  jsonAsObjects: true,
};

export function escapeMarkdownCell(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
}
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
export function escapeLatex(s: string): string {
  const map: Record<string, string> = { "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" };
  return s.replace(/[\\~^&%$#_{}]|\r?\n/g, (c) => (c in map ? map[c] : c.includes("\n") ? " \\newline " : "\\" + c));
}

function displayWidth(s: string): number {
  return [...s].length;
}

function toMarkdown(t: Table, o: OutputOptions): string {
  const rows = t.rows.map((r) => r.map(escapeMarkdownCell));
  const w = rows[0].length;
  const header = t.header ? rows[0] : Array.from({ length: w }, () => "");
  const body = t.header ? rows.slice(1) : rows;
  const widths = Array.from({ length: w }, (_, c) => Math.max(3, displayWidth(header[c]), ...body.map((r) => displayWidth(r[c]))));
  const fit = (s: string, c: number): string => {
    if (!o.mdPadded) return s;
    const gap = widths[c] - displayWidth(s);
    if (t.aligns[c] === "right") return " ".repeat(gap) + s;
    if (t.aligns[c] === "center") return " ".repeat(Math.floor(gap / 2)) + s + " ".repeat(Math.ceil(gap / 2));
    return s + " ".repeat(gap);
  };
  const sep = (c: number): string => {
    const n = o.mdPadded ? widths[c] : 3;
    const a = t.aligns[c];
    return a === "center" ? ":" + "-".repeat(Math.max(1, n - 2)) + ":" : a === "right" ? "-".repeat(Math.max(2, n - 1)) + ":" : "-".repeat(n);
  };
  const line = (cells: string[]) => "| " + cells.map((x, c) => fit(x, c)).join(" | ") + " |";
  return [line(header), "| " + header.map((_, c) => sep(c)).join(" | ") + " |", ...body.map(line)].join("\n");
}

function toHtml(t: Table, o: OutputOptions): string {
  const cls = o.htmlClass.trim() ? ` class="${escapeHtml(o.htmlClass.trim())}"` : "";
  const tableStyle = o.htmlInlineStyles ? ' style="border-collapse: collapse;"' : "";
  const cellStyle = (c: number, th: boolean): string => {
    const parts: string[] = [];
    if (o.htmlInlineStyles) parts.push("border: 1px solid #ccc", "padding: 4px 8px");
    if (t.aligns[c] !== "left") parts.push(`text-align: ${t.aligns[c]}`);
    if (th && o.htmlInlineStyles) parts.push("background: #f0f0f0");
    return parts.length ? ` style="${parts.join("; ")}"` : "";
  };
  const cell = (s: string, c: number, tag: "td" | "th") => `<${tag}${cellStyle(c, tag === "th")}${tag === "th" ? ' scope="col"' : ""}>${escapeHtml(s).replace(/\n/g, "<br>")}</${tag}>`;
  const out: string[] = [`<table${cls}${tableStyle}>`];
  const rows = t.rows;
  const head = t.header ? rows[0] : null;
  const body = t.header ? rows.slice(1) : rows;
  if (head) {
    if (o.htmlSections) out.push("  <thead>");
    out.push(`  ${o.htmlSections ? "  " : ""}<tr>${head.map((x, c) => cell(x, c, "th")).join("")}</tr>`);
    if (o.htmlSections) out.push("  </thead>");
  }
  if (o.htmlSections) out.push("  <tbody>");
  for (const r of body) out.push(`  ${o.htmlSections ? "  " : ""}<tr>${r.map((x, c) => cell(x, c, "td")).join("")}</tr>`);
  if (o.htmlSections) out.push("  </tbody>");
  out.push("</table>");
  return out.join("\n");
}

function toLatex(t: Table, o: OutputOptions): string {
  const spec = t.aligns.map((a) => (a === "right" ? "r" : a === "center" ? "c" : "l")).join(o.latexBooktabs ? "" : "|");
  const colSpec = o.latexBooktabs ? spec : `|${spec}|`;
  const rule = (kind: "top" | "mid" | "bottom") => (o.latexBooktabs ? `\\${kind}rule` : "\\hline");
  const row = (r: string[]) => r.map(escapeLatex).join(" & ") + " \\\\";
  const lines: string[] = [];
  const wrap = o.latexCaption.trim() || o.latexLabel.trim();
  if (wrap) lines.push("\\begin{table}[htbp]", "  \\centering");
  lines.push(`\\begin{tabular}{${colSpec}}`, rule("top"));
  if (t.header) lines.push(row(t.rows[0]), rule("mid"), ...t.rows.slice(1).map(row));
  else lines.push(...t.rows.map(row));
  lines.push(rule("bottom"), "\\end{tabular}");
  if (wrap) {
    if (o.latexCaption.trim()) lines.push(`  \\caption{${escapeLatex(o.latexCaption.trim())}}`);
    if (o.latexLabel.trim()) lines.push(`  \\label{${o.latexLabel.trim().replace(/[^A-Za-z0-9:_-]/g, "-")}}`);
    lines.push("\\end{table}");
  }
  return lines.join("\n");
}

function sqlIdent(s: string): string {
  const id = s.trim().replace(/[^A-Za-z0-9_]/g, "_").replace(/^(\d)/, "_$1");
  return id || "col";
}

function toSql(t: Table, o: OutputOptions): string {
  const table = sqlIdent(o.sqlTable);
  const cols = t.header ? t.rows[0].map(sqlIdent) : t.rows[0].map((_, i) => `col${i + 1}`);
  const body = t.header ? t.rows.slice(1) : t.rows;
  if (!body.length) return `-- no data rows\n`;
  const lit = (s: string): string => (s === "" ? "NULL" : NUMERIC.test(s) && !/^[-+]?0\d/.test(s) ? s : `'${s.replace(/'/g, "''")}'`);
  return body.map((r) => `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${r.map(lit).join(", ")});`).join("\n");
}

function toMediaWiki(t: Table): string {
  const out = ['{| class="wikitable"'];
  t.rows.forEach((r, i) => {
    if (i > 0) out.push("|-");
    const head = t.header && i === 0;
    out.push(head ? "! " + r.map((c) => c.replace(/\n/g, "<br>")).join(" !! ") : "| " + r.map((c) => c.replace(/\n/g, "<br>")).join(" || "));
  });
  out.push("|}");
  return out.join("\n");
}

function toRst(t: Table): string {
  const rows = t.rows.map((r) => r.map((c) => c.replace(/\n/g, " ")));
  const widths = rows[0].map((_, c) => Math.max(3, ...rows.map((r) => displayWidth(r[c]))));
  const border = (ch: string) => "+" + widths.map((w) => ch.repeat(w + 2)).join("+") + "+";
  const line = (r: string[]) => "| " + r.map((x, c) => x + " ".repeat(widths[c] - displayWidth(x))).join(" | ") + " |";
  const out = [border("-")];
  rows.forEach((r, i) => {
    out.push(line(r));
    out.push(border(t.header && i === 0 ? "=" : "-"));
  });
  return out.join("\n");
}

export function renderTable(t: Table, format: OutputFormat, opts: Partial<OutputOptions> = {}): { text: string; notes: string[] } {
  const o = { ...OUTPUT_DEFAULTS, ...opts };
  const notes: string[] = [];
  const w = t.rows[0]?.length ?? 0;
  switch (format) {
    case "markdown":
      if (!t.header) notes.push("Markdown tables always need a header row, so an empty one was added.");
      if (t.rows.some((r) => r.some((c) => c.includes("\n")))) notes.push("Line breaks inside cells were written as <br>.");
      return { text: toMarkdown(t, o), notes };
    case "html":
      return { text: toHtml(t, o), notes };
    case "latex": {
      if (w > 8) notes.push("Wide table: consider the adjustbox or tabularx packages, or rotate the page with landscape.");
      if (t.rows.length > 40) notes.push("Long table: use the longtable package so it can break across pages.");
      notes.push(o.latexBooktabs ? "Add \\usepackage{booktabs} to your preamble." : "No extra packages are needed for the plain tabular.");
      if (t.rows.some((r) => r.some((c) => /[^\x00-\x7f]/.test(c)))) notes.push("Non-ASCII characters need \\usepackage[utf8]{inputenc} (pdfLaTeX) or XeLaTeX/LuaLaTeX.");
      return { text: toLatex(t, o), notes };
    }
    case "csv":
    case "tsv": {
      const d = format === "csv" ? "," : "\t";
      const esc = (s: string) => (s.includes(d) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
      return { text: t.rows.map((r) => r.map(esc).join(d)).join("\n"), notes };
    }
    case "json": {
      if (o.jsonAsObjects && t.header) {
        const keys = t.rows[0].map((k, i) => k || `column_${i + 1}`);
        const objs = t.rows.slice(1).map((r) => Object.fromEntries(keys.map((k, c) => [k, r[c] ?? ""])));
        if (new Set(keys).size !== keys.length) notes.push("Duplicate column names overwrite each other in JSON objects.");
        return { text: JSON.stringify(objs, null, 2), notes };
      }
      return { text: JSON.stringify(t.rows, null, 2), notes };
    }
    case "sql":
      notes.push("Values are quoted as text unless they look like numbers; empty cells become NULL.");
      return { text: toSql(t, o), notes };
    case "mediawiki":
      return { text: toMediaWiki(t), notes };
    case "rst":
      return { text: toRst(t), notes };
  }
}
