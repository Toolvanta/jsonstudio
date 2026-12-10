// Table view for arrays of objects: columns, cells, sorting and CSV export.
import { stringifyNode, type JKind, type JNode } from "./json.ts";

export interface Cell {
  text: string;
  kind: JKind | "missing";
}

export interface TableData {
  columns: string[];
  rows: Cell[][];
}

const MISSING: Cell = { text: "", kind: "missing" };

function cellOf(n: JNode): Cell {
  if (n.kind === "string") {
    try {
      return { text: JSON.parse(n.raw as string) as string, kind: "string" };
    } catch {
      return { text: n.raw as string, kind: "string" };
    }
  }
  if (n.kind === "object" || n.kind === "array") return { text: stringifyNode(n, { indent: 0 }), kind: n.kind };
  return { text: n.raw ?? "null", kind: n.kind };
}

/** An array whose elements are all objects becomes a table; anything else returns null. */
export function tableFromNode(root: JNode): TableData | null {
  if (root.kind !== "array" || !root.items || root.items.length === 0) return null;
  const columns: string[] = [];
  const index = new Map<string, number>();
  for (const item of root.items) {
    if (item.kind !== "object" || !item.entries) return null;
    for (const e of item.entries) {
      if (!index.has(e.key)) {
        index.set(e.key, columns.length);
        columns.push(e.key);
      }
    }
  }
  const rows = root.items.map((item) => {
    const row: Cell[] = new Array(columns.length).fill(MISSING);
    for (const e of item.entries ?? []) row[index.get(e.key) as number] = cellOf(e.value);
    return row;
  });
  return { columns, rows };
}

/** Stable sort by column: numbers numerically, everything else as text; missing cells last. */
export function sortRows(rows: Cell[][], col: number, dir: "asc" | "desc"): Cell[][] {
  const sign = dir === "asc" ? 1 : -1;
  const indexed = rows.map((r, i) => ({ r, i }));
  indexed.sort((a, b) => {
    const x = a.r[col];
    const y = b.r[col];
    if (x.kind === "missing" || y.kind === "missing") {
      if (x.kind === y.kind) return a.i - b.i;
      return x.kind === "missing" ? 1 : -1;
    }
    let c: number;
    if (x.kind === "number" && y.kind === "number") c = Number(x.text) - Number(y.text);
    else c = x.text.localeCompare(y.text, undefined, { numeric: true });
    return c === 0 ? a.i - b.i : c * sign;
  });
  return indexed.map((x) => x.r);
}

const csvCell = (c: Cell): string => {
  const s = c.kind === "missing" || c.kind === "null" ? "" : c.text;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function tableToCsv(t: TableData, rows: Cell[][] = t.rows): string {
  const head = t.columns.map((c) => csvCell({ text: c, kind: "string" }));
  return [head.join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n");
}
