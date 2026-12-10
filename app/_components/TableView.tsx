"use client";

import { useMemo, useState } from "react";
import { CopyButton, EmptyState } from "#shared/ui";
import { downloadText } from "#shared/core";
import type { JNode } from "../../lib/json";
import { sortRows, tableFromNode, tableToCsv } from "../../lib/table";

const PAGE = 500;

export function TableView({ root }: { root: JNode }) {
  const table = useMemo(() => tableFromNode(root), [root]);
  const [sort, setSort] = useState<{ col: number; dir: "asc" | "desc" } | null>(null);
  const [shown, setShown] = useState(PAGE);

  const rows = useMemo(() => (table && sort ? sortRows(table.rows, sort.col, sort.dir) : (table?.rows ?? [])), [table, sort]);

  if (!table) {
    return (
      <EmptyState
        title="Table view needs an array of objects"
        description='Paste JSON like [{"id": 1, "name": "Ada"}, {"id": 2, "name": "Bob"}]. Other shapes are available in the Tree view.'
      />
    );
  }
  const csv = () => tableToCsv(table, rows);

  return (
    <div className="js-editor-wrap">
      <div className="js-bar">
        <span className="js-small" aria-live="polite">
          {rows.length.toLocaleString()} rows, {table.columns.length} columns{sort ? `, sorted by ${table.columns[sort.col]} (${sort.dir})` : ""}
        </span>
        <span className="js-bar-end js-bar">
          <CopyButton text={csv()} label="Copy CSV" />
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => downloadText(csv(), "table.csv", "text/csv")}>
            Download CSV
          </button>
          <a className="tk-btn tk-btn-ghost tk-btn-sm" href="https://data-convert.netlify.app/" target="_blank" rel="noopener">
            More formats: Data Converter
          </a>
        </span>
      </div>
      <div className="js-table-wrap" tabIndex={0} role="region" aria-label="JSON table">
        <table className="js-table">
          <thead>
            <tr>
              {table.columns.map((c, i) => (
                <th key={c} scope="col" aria-sort={sort?.col === i ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
                  <button
                    type="button"
                    className="js-th-btn"
                    onClick={() => setSort(sort?.col === i ? (sort.dir === "asc" ? { col: i, dir: "desc" } : null) : { col: i, dir: "asc" })}
                  >
                    {c}
                    <span aria-hidden="true">{sort?.col === i ? (sort.dir === "asc" ? "▲" : "▼") : ""}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => (
                  <td key={ci} className={c.kind === "missing" ? "is-missing" : c.kind === "number" ? "is-number" : c.kind === "null" ? "is-null" : undefined}>
                    {c.kind === "missing" ? "—" : c.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown < rows.length && (
        <div>
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setShown(shown + PAGE)}>
            Show {Math.min(PAGE, rows.length - shown).toLocaleString()} more rows
          </button>
        </div>
      )}
    </div>
  );
}
