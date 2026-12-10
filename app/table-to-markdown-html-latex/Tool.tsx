"use client";

import { useMemo, useState } from "react";
import { Select, Toggle } from "#shared/ui";
import { guessAligns, OUTPUT_DEFAULTS, parseTable, removeEmpty, renderTable, sortByColumn, transpose, trimCells, type Align, type OutputFormat, type OutputOptions, type Table, type TableInput } from "../../lib/dc/table";
import { Notes, Pane, TextInput, usePersisted } from "../_components/kit";

const MAX_GRID_ROWS = 100;
const SAMPLE = "Item\tQty\tPrice\nApples\t3\t1.20\nPears\t12\t0.85\nGrapes (red | seedless)\t1\t4.50\n";

const FORMATS: { value: OutputFormat; label: string; ext: string; mime: string }[] = [
  { value: "markdown", label: "Markdown (GFM)", ext: "md", mime: "text/markdown" },
  { value: "html", label: "HTML", ext: "html", mime: "text/html" },
  { value: "latex", label: "LaTeX", ext: "tex", mime: "application/x-tex" },
  { value: "csv", label: "CSV", ext: "csv", mime: "text/csv" },
  { value: "tsv", label: "TSV", ext: "tsv", mime: "text/tab-separated-values" },
  { value: "json", label: "JSON", ext: "json", mime: "application/json" },
  { value: "sql", label: "SQL INSERT", ext: "sql", mime: "application/sql" },
  { value: "mediawiki", label: "MediaWiki", ext: "wiki", mime: "text/plain" },
  { value: "rst", label: "reStructuredText", ext: "rst", mime: "text/plain" },
];

const EMPTY: Table = { rows: [["", ""], ["", ""]], header: true, aligns: ["left", "left"] };

export function Tool() {
  const [text, setText] = usePersisted<string>("data-convert:table", "");
  const [kind, setKind] = useState<TableInput>("auto");
  const [format, setFormat] = useState<OutputFormat>("markdown");
  const [opts, setOpts] = useState<OutputOptions>(OUTPUT_DEFAULTS);
  const [table, setTable] = useState<Table>(EMPTY);
  const [parseNotes, setParseNotes] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [detected, setDetected] = useState("");
  const [sortCol, setSortCol] = useState("0");

  const ingest = (value: string, k: TableInput = kind) => {
    setText(value);
    if (!value.trim()) {
      setError("");
      setParseNotes([]);
      setDetected("");
      return;
    }
    const r = parseTable(value, k);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError("");
    setTable(r.table);
    setParseNotes(r.warnings);
    setDetected(r.detected);
  };

  // A restored draft is parsed once so the grid matches the saved text.
  const [restored, setRestored] = useState(false);
  if (!restored && text) {
    setRestored(true);
    const r = parseTable(text, "auto");
    if (r.ok) {
      setTable(r.table);
      setDetected(r.detected);
      setParseNotes(r.warnings);
    }
  }

  const edit = (next: Table) => setTable(next);
  const width = table.rows[0]?.length ?? 0;
  const setCell = (r: number, c: number, v: string) => edit({ ...table, rows: table.rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)) });
  const addRow = () => edit({ ...table, rows: [...table.rows, Array<string>(width).fill("")] });
  const addCol = () => edit({ rows: table.rows.map((r) => [...r, ""]), header: table.header, aligns: [...table.aligns, "left"] });
  const delRow = (r: number) => table.rows.length > 1 && edit({ ...table, rows: table.rows.filter((_, i) => i !== r) });
  const delCol = (c: number) => width > 1 && edit({ ...table, rows: table.rows.map((r) => r.filter((_, j) => j !== c)), aligns: table.aligns.filter((_, j) => j !== c) });
  const moveCol = (c: number, d: number) => {
    const t = c + d;
    if (t < 0 || t >= width) return;
    const swap = <T,>(arr: T[]): T[] => {
      const copy = [...arr];
      [copy[c], copy[t]] = [copy[t], copy[c]];
      return copy;
    };
    edit({ ...table, rows: table.rows.map(swap), aligns: swap(table.aligns) });
  };
  const setAlign = (c: number, a: Align) => edit({ ...table, aligns: table.aligns.map((x, j) => (j === c ? a : x)) });

  const output = useMemo(() => renderTable(table, format, opts), [table, format, opts]);
  const meta = FORMATS.find((f) => f.value === format) ?? FORMATS[0];
  const cells = table.rows.length * width;
  const shown = table.rows.slice(0, MAX_GRID_ROWS);
  const setOpt = (p: Partial<OutputOptions>) => setOpts({ ...opts, ...p });

  return (
    <div className="dc-root">
      <div className="dc-bar">
        <Select label="Input type" value={kind} options={[{ value: "auto", label: "Auto-detect" }, { value: "tsv", label: "Excel / Sheets (tab)" }, { value: "csv", label: "CSV" }, { value: "html", label: "HTML table" }, { value: "markdown", label: "Markdown table" }, { value: "json", label: "JSON array" }]} onChange={(v) => { setKind(v as TableInput); ingest(text, v as TableInput); }} hint={detected ? `Detected: ${detected}` : undefined} />
        <Select label="Output" value={format} options={FORMATS.map((f) => ({ value: f.value, label: f.label }))} onChange={(v) => setFormat(v as OutputFormat)} />
      </div>

      <Pane title="Paste a table" value={text} onChange={(v) => ingest(v)} accept=".csv,.tsv,.txt,.html,.htm,.md,.json,text/*" placeholder="Paste cells copied from Excel or Google Sheets, CSV, an HTML table, a Markdown table or a JSON array" onSample={() => ingest(SAMPLE, "auto")} small />
      <div aria-live="polite" className="dc-root">
        {error && <div className="dc-msg is-error" role="alert">{error}</div>}
        <Notes title="Notes" items={parseNotes} />
      </div>

      <details className="dc-options" open>
        <summary>
          Edit the table ({table.rows.length} rows x {width} columns)
        </summary>
        <div style={{ padding: "0 16px 16px", display: "grid", gap: 12 }}>
          <div className="dc-actions">
            <Toggle label="First row is a header" checked={table.header} onChange={(v) => edit({ ...table, header: v })} />
          </div>
          <div className="dc-actions">
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={addRow}>Add row</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={addCol}>Add column</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => edit(trimCells(table))}>Trim spaces</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => edit(removeEmpty(table))}>Remove empty rows/columns</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => edit(transpose(table))}>Transpose</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => edit({ ...table, aligns: guessAligns(table) })}>Right-align numbers</button>
          </div>
          <div className="dc-actions" style={{ alignItems: "flex-end" }}>
            <Select label="Sort by column" value={sortCol} options={Array.from({ length: width }, (_, i) => ({ value: String(i), label: table.header ? table.rows[0][i] || `Column ${i + 1}` : `Column ${i + 1}` }))} onChange={setSortCol} />
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => edit(sortByColumn(table, Number(sortCol)))}>Sort A-Z</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => edit(sortByColumn(table, Number(sortCol), true))}>Sort Z-A</button>
          </div>
          <div className="dc-table-wrap">
            <table className="dc-table">
              <caption className="dc-note" style={{ textAlign: "left", padding: 6 }}>
                Edit cells directly. Use the column buttons to align and reorder.
              </caption>
              <thead>
                <tr>
                  <th scope="col" aria-label="Row actions" />
                  {Array.from({ length: width }, (_, c) => (
                    <th key={c} scope="col">
                      <div className="dc-actions" style={{ flexWrap: "nowrap" }}>
                        <button type="button" className="dc-mini" aria-label={`Move column ${c + 1} left`} onClick={() => moveCol(c, -1)} disabled={c === 0}>←</button>
                        <button type="button" className="dc-mini" aria-label={`Move column ${c + 1} right`} onClick={() => moveCol(c, 1)} disabled={c === width - 1}>→</button>
                        <button type="button" className="dc-mini" aria-label={`Delete column ${c + 1}`} onClick={() => delCol(c)} disabled={width <= 1}>×</button>
                      </div>
                      <select className="dc-grid-input" aria-label={`Alignment of column ${c + 1}`} value={table.aligns[c] ?? "left"} onChange={(e) => setAlign(c, e.target.value as Align)}>
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((row, r) => (
                  <tr key={r} className={table.header && r === 0 ? "dc-grid-head" : undefined}>
                    <td>
                      <button type="button" className="dc-mini" aria-label={`Delete row ${r + 1}`} onClick={() => delRow(r)} disabled={table.rows.length <= 1}>×</button>
                    </td>
                    {row.map((cell, c) => (
                      <td key={c}>
                        <input className="dc-grid-input" value={cell} aria-label={`Row ${r + 1}, column ${c + 1}`} onChange={(e) => setCell(r, c, e.target.value)} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {table.rows.length > MAX_GRID_ROWS && <p className="dc-note">The grid shows the first {MAX_GRID_ROWS} of {table.rows.length.toLocaleString("en-US")} rows ({cells.toLocaleString("en-US")} cells) to stay fast; the output includes every row. Edit the pasted text for the rest.</p>}
        </div>
      </details>

      <details className="dc-options">
        <summary>Output options</summary>
        <div className="dc-options-grid">
          {format === "markdown" && <Toggle label="Pad columns to equal width" checked={opts.mdPadded} onChange={(v) => setOpt({ mdPadded: v })} />}
          {format === "html" && (
            <>
              <TextInput label="CSS class" value={opts.htmlClass} onChange={(v) => setOpt({ htmlClass: v })} maxLength={80} />
              <Toggle label="Use thead / tbody" checked={opts.htmlSections} onChange={(v) => setOpt({ htmlSections: v })} />
              <Toggle label="Inline styles (borders)" checked={opts.htmlInlineStyles} onChange={(v) => setOpt({ htmlInlineStyles: v })} />
            </>
          )}
          {format === "latex" && (
            <>
              <Toggle label="Use booktabs rules" checked={opts.latexBooktabs} onChange={(v) => setOpt({ latexBooktabs: v })} />
              <TextInput label="Caption" value={opts.latexCaption} onChange={(v) => setOpt({ latexCaption: v })} maxLength={200} />
              <TextInput label="Label" value={opts.latexLabel} onChange={(v) => setOpt({ latexLabel: v })} maxLength={60} />
            </>
          )}
          {format === "sql" && <TextInput label="Table name" value={opts.sqlTable} onChange={(v) => setOpt({ sqlTable: v })} maxLength={60} />}
          {format === "json" && <Toggle label="Objects keyed by header" checked={opts.jsonAsObjects} onChange={(v) => setOpt({ jsonAsObjects: v })} />}
          {!["markdown", "html", "latex", "sql", "json"].includes(format) && <p className="dc-note">No extra options for this format.</p>}
        </div>
      </details>

      <Pane title={`${meta.label} output`} value={output.text} readOnly fileName={`table.${meta.ext}`} mime={meta.mime} />
      <Notes title="Notes for this format" items={output.notes} />

      <details className="dc-options" open>
        <summary>Preview</summary>
        <div className="dc-preview" style={{ margin: "0 16px 16px" }}>
          <table>
            {table.header && (
              <thead>
                <tr>
                  {table.rows[0].map((h, c) => (
                    <th key={c} scope="col" style={{ textAlign: table.aligns[c] }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {(table.header ? table.rows.slice(1, MAX_GRID_ROWS) : table.rows.slice(0, MAX_GRID_ROWS)).map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} style={{ textAlign: table.aligns[j], whiteSpace: "pre-wrap" }}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
