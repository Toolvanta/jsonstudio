"use client";

import { useState, type ChangeEvent } from "react";
import { downloadText, toCsv } from "#shared/core";

/**
 * Number input state. `value` is NaN while the box is empty or invalid.
 * <input {...amount.props} />  then use amount.value
 */
export function useNumber(initial: number | "") {
  const [text, setText] = useState(String(initial));
  const value = text.trim() === "" ? NaN : Number(text);
  return {
    value,
    set: (n: number) => setText(String(n)),
    props: {
      type: "number",
      inputMode: "decimal" as const,
      step: "any",
      value: text,
      onChange: (e: ChangeEvent<HTMLInputElement>) => setText(e.target.value),
    },
  };
}

export type ResultItem = { label: string; value: string; hint?: string; main?: boolean };

/** Result cards under a calculator. */
export function Results({ items }: { items: ResultItem[] }) {
  return (
    <dl className="tk-results" aria-live="polite">
      {items.map((r) => (
        <div key={r.label} className={r.main ? "tk-result is-main" : "tk-result"}>
          <dt>{r.label}</dt>
          <dd>{r.value}</dd>
          {r.hint && <small>{r.hint}</small>}
        </div>
      ))}
    </dl>
  );
}

/** Simple scrollable table with an optional "Download CSV" button. */
export function DataTable({
  columns,
  rows,
  csvName,
  caption,
}: {
  columns: string[];
  rows: (string | number)[][];
  csvName?: string;
  caption?: string;
}) {
  if (!rows.length) return null;
  return (
    <div className="tk-table-block">
      {csvName && (
        <button
          className="tk-btn tk-btn-ghost tk-btn-sm"
          type="button"
          onClick={() => downloadText(toCsv([columns, ...rows]), csvName, "text/csv")}
        >
          Download CSV
        </button>
      )}
      <div className="tk-table-wrap">
        <table className="tk-table">
          {caption && <caption>{caption}</caption>}
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
