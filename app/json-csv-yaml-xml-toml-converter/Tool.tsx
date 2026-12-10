"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Select, Toggle } from "#shared/ui";
import { CONVERT_DEFAULTS, FORMATS, type ConvertOptions, type Format } from "../../lib/dc/convertMeta";
import type { WorkRequest, WorkResponse } from "../../lib/dc/work";
import { BusyBar, IssueBox, Notes, Pane, TextInput, useCompute, usePersisted } from "../_components/kit";

type ConvertReq = Extract<WorkRequest, { op: "convert" }>;
type ConvertMod = typeof import("../../lib/dc/convert");

type State = { from: Format | "auto"; to: Format; input: string; options: ConvertOptions; roundTrip: boolean; preview: boolean };

const SAMPLE = JSON.stringify(
  {
    name: "Widget",
    price: 9.5,
    active: true,
    tags: ["new", "sale"],
    dimensions: { width: 10, height: 4 },
    reviews: [
      { user: "ana", stars: 5 },
      { user: "bo", stars: 4 },
    ],
  },
  null,
  2,
);

const DEFAULT_STATE: State = { from: "auto", to: "yaml", input: "", options: CONVERT_DEFAULTS, roundTrip: false, preview: true };

const formatOptions = (withAuto: boolean) => [
  ...(withAuto ? [{ value: "auto", label: "Auto-detect" }] : []),
  ...FORMATS.map((f) => ({ value: f.value, label: f.label })),
];

function bool(v: string) {
  return v === "yes";
}

export function Tool() {
  const [state, setState] = usePersisted<State>("data-convert:home", DEFAULT_STATE);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const o = { ...CONVERT_DEFAULTS, ...state.options };
  const set = (patch: Partial<State>) => setState({ ...state, ...patch });
  const setOpt = (patch: Partial<ConvertOptions>) => set({ options: { ...o, ...patch } });

  const [mod, setMod] = useState<ConvertMod | null>(null);
  useEffect(() => {
    let live = true;
    import("../../lib/dc/convert").then((m) => {
      if (live) setMod(m);
    });
    return () => {
      live = false;
    };
  }, []);

  const detected = useMemo(() => (state.from === "auto" ? (mod ? mod.detectFormat(state.input) : null) : state.from), [state.from, state.input, mod]);
  const from: Format = detected ?? "json";
  const big = state.input.length > 1_000_000;
  const runLocal = useCallback((r: ConvertReq): Extract<WorkResponse, { op: "convert" }> => ({ op: "convert", result: mod!.convert(r.req) }), [mod]);

  const req = useMemo<ConvertReq | null>(
    () => ((big || mod) && state.input.trim() ? { op: "convert", req: { from, to: state.to, text: state.input, options: o, roundTrip: state.roundTrip } } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [big, mod, from, state.to, state.input, state.options, state.roundTrip],
  );
  const job = useCompute(req, state.input.length, runLocal);
  const result = job.res && job.res.op === "convert" ? job.res.result : null;
  const toMeta = FORMATS.find((f) => f.value === state.to) ?? FORMATS[0];

  const swap = () => {
    const out = result && result.ok ? result.text : state.input;
    set({ from: state.to, to: from, input: out });
  };

  const showCsv = from === "csv" || from === "tsv" || state.to === "csv" || state.to === "tsv";

  return (
    <div className="dc-root">
      <div className="dc-bar">
        <Select label="From" value={state.from} options={formatOptions(true)} onChange={(v) => set({ from: v as State["from"] })} hint={state.from === "auto" ? `Detected: ${detected ? (FORMATS.find((f) => f.value === detected)?.label ?? detected) : "nothing yet"}` : undefined} />
        <button type="button" className="tk-btn tk-btn-ghost" onClick={swap} aria-label="Swap source and target formats">
          Swap
        </button>
        <Select label="To" value={state.to} options={formatOptions(false)} onChange={(v) => set({ to: v as Format })} />
        <div className="dc-bar-end">
          <Toggle label="Round-trip check" checked={state.roundTrip} onChange={(v) => set({ roundTrip: v })} />
        </div>
      </div>

      <details className="dc-options">
        <summary>Options for {FORMATS.find((f) => f.value === from)?.label} to {toMeta.label}</summary>
        <div className="dc-options-grid">
          {state.to === "json" && (
            <Select label="JSON indent" value={o.jsonIndent} options={[{ value: "2", label: "2 spaces" }, { value: "4", label: "4 spaces" }, { value: "8", label: "8 spaces" }, { value: "tab", label: "Tab" }, { value: "min", label: "Minified" }]} onChange={(v) => setOpt({ jsonIndent: v as ConvertOptions["jsonIndent"] })} />
          )}
          {(state.to === "yaml" || from === "yaml") && (
            <Select label="YAML version" value={o.yamlVersion} options={[{ value: "1.2", label: "1.2 (yes/no are text)" }, { value: "1.1", label: "1.1 (yes/no are booleans)" }]} onChange={(v) => setOpt({ yamlVersion: v as ConvertOptions["yamlVersion"] })} />
          )}
          {state.to === "yaml" && (
            <>
              <Select label="YAML indent" value={String(o.yamlIndent)} options={["2", "3", "4", "6", "8"].map((n) => ({ value: n, label: `${n} spaces` }))} onChange={(v) => setOpt({ yamlIndent: Number(v) })} />
              <Select label="Flow style" value={o.yamlFlow} options={[{ value: "block", label: "Block" }, { value: "leaves", label: "Short lists inline" }, { value: "flow", label: "All flow (JSON-like)" }]} onChange={(v) => setOpt({ yamlFlow: v as ConvertOptions["yamlFlow"] })} />
              <Select label="Quote style" value={o.yamlQuote} options={[{ value: "minimal", label: "Only when needed" }, { value: "single", label: "Single quotes" }, { value: "double", label: "Double quotes" }]} onChange={(v) => setOpt({ yamlQuote: v as ConvertOptions["yamlQuote"] })} />
            </>
          )}
          {state.to === "xml" && (
            <>
              <TextInput label="Root element name" value={o.xmlRoot} onChange={(v) => setOpt({ xmlRoot: v || "root" })} />
              <TextInput label="Array item name" value={o.xmlItemName} onChange={(v) => setOpt({ xmlItemName: v || "item" })} />
              <Select label="XML declaration" value={o.xmlDeclaration ? "yes" : "no"} options={[{ value: "yes", label: "Include" }, { value: "no", label: "Omit" }]} onChange={(v) => setOpt({ xmlDeclaration: bool(v) })} />
            </>
          )}
          {(state.to === "xml" || from === "xml") && (
            <>
              <TextInput label="Attribute prefix" value={o.xmlAttrPrefix} onChange={(v) => setOpt({ xmlAttrPrefix: v })} hint="Keys starting with this are attributes" />
              <TextInput label="Text node key" value={o.xmlTextKey} onChange={(v) => setOpt({ xmlTextKey: v || "#text" })} />
            </>
          )}
          {from === "xml" && <Select label="XML values" value={o.xmlInfer ? "yes" : "no"} options={[{ value: "no", label: "Everything is a string" }, { value: "yes", label: "Detect numbers and booleans" }]} onChange={(v) => setOpt({ xmlInfer: bool(v) })} />}
          {state.to === "toml" && (
            <>
              <Select label="Nested tables" value={o.tomlInline ? "yes" : "no"} options={[{ value: "no", label: "[sections]" }, { value: "yes", label: "Inline tables" }]} onChange={(v) => setOpt({ tomlInline: bool(v) })} />
              <Select label="null values" value={o.tomlNulls} options={[{ value: "drop", label: "Drop them" }, { value: "empty", label: "Empty string" }]} onChange={(v) => setOpt({ tomlNulls: v as ConvertOptions["tomlNulls"] })} />
            </>
          )}
          {showCsv && (
            <>
              {(from === "csv" || state.to === "csv") && (
                <Select label="Delimiter" value={o.csvDelimiter} options={[{ value: "auto", label: "Auto-detect" }, { value: ",", label: "Comma ," }, { value: ";", label: "Semicolon ;" }, { value: "\t", label: "Tab" }, { value: "|", label: "Pipe |" }]} onChange={(v) => setOpt({ csvDelimiter: v as ConvertOptions["csvDelimiter"] })} />
              )}
              <Select label="Header row" value={o.csvHeader ? "yes" : "no"} options={[{ value: "yes", label: "First row is the header" }, { value: "no", label: "No header (arrays of arrays)" }]} onChange={(v) => setOpt({ csvHeader: bool(v) })} />
            </>
          )}
          {(from === "csv" || from === "tsv") && (
            <>
              <Select label="Type inference" value={o.csvInfer ? "yes" : "no"} options={[{ value: "yes", label: "Numbers, booleans, null" }, { value: "no", label: "Everything is a string" }]} onChange={(v) => setOpt({ csvInfer: bool(v) })} />
              <Select label="Dotted headers" value={o.csvUnflatten ? "yes" : "no"} options={[{ value: "no", label: "Keep as they are" }, { value: "yes", label: "Rebuild nested objects" }]} onChange={(v) => setOpt({ csvUnflatten: bool(v) })} />
            </>
          )}
          {(state.to === "csv" || state.to === "tsv") && (
            <>
              <Select label="Nested values" value={o.csvNested} options={[{ value: "flatten", label: "Flatten to a.b.c columns" }, { value: "json", label: "JSON text in the cell" }]} onChange={(v) => setOpt({ csvNested: v as ConvertOptions["csvNested"] })} />
              <TextInput label="Flatten separator" value={o.csvSep} maxLength={3} onChange={(v) => setOpt({ csvSep: v || "." })} />
              <Select label="Line ending" value={o.csvEol} options={[{ value: "lf", label: "LF (Unix)" }, { value: "crlf", label: "CRLF (Windows)" }]} onChange={(v) => setOpt({ csvEol: v as ConvertOptions["csvEol"] })} />
              <Select label="Quote every field" value={o.csvQuoteAll ? "yes" : "no"} options={[{ value: "no", label: "Only when needed" }, { value: "yes", label: "Always" }]} onChange={(v) => setOpt({ csvQuoteAll: bool(v) })} />
              <Select label="Excel-safe export" value={o.csvBom ? "yes" : "no"} options={[{ value: "no", label: "Off" }, { value: "yes", label: "UTF-8 BOM + formula guard" }]} onChange={(v) => setOpt({ csvBom: bool(v), csvFormulaGuard: bool(v) })} hint="Prefixes cells starting with = + - @ with an apostrophe" />
            </>
          )}
          {from === "env" && (
            <>
              <Select label=".env nesting" value={o.envNest} options={[{ value: "", label: "Flat object" }, { value: "__", label: "Split on __" }, { value: "_", label: "Split on _" }]} onChange={(v) => setOpt({ envNest: v as ConvertOptions["envNest"] })} />
              <Select label=".env values" value={o.envInfer ? "yes" : "no"} options={[{ value: "no", label: "All strings" }, { value: "yes", label: "Numbers and booleans" }]} onChange={(v) => setOpt({ envInfer: bool(v) })} />
            </>
          )}
          {from === "query" && <Select label="Query values" value={o.queryInfer ? "yes" : "no"} options={[{ value: "no", label: "All strings" }, { value: "yes", label: "Numbers and booleans" }]} onChange={(v) => setOpt({ queryInfer: bool(v) })} />}
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => set({ options: CONVERT_DEFAULTS })}>
            Reset options
          </button>
        </div>
      </details>

      <BusyBar busy={job.busy} progress={job.progress} onCancel={job.cancel} />

      <div className="dc-split">
        <Pane
          title={`Input (${FORMATS.find((f) => f.value === from)?.label ?? "JSON"})`}
          value={state.input}
          onChange={(v) => set({ input: v })}
          taRef={inputRef}
          accept=".json,.yaml,.yml,.xml,.toml,.csv,.tsv,.env,.txt,text/*,application/json"
          placeholder="Paste data here, or drop a file onto this box"
          onSample={() => set({ input: SAMPLE, from: "json" })}
        />
        <Pane title={`Output (${toMeta.label})`} value={result && result.ok ? result.text : ""} readOnly fileName={`converted.${toMeta.ext}`} mime={toMeta.mime} placeholder="The converted result appears here" />
      </div>

      <div aria-live="polite" className="dc-root">
        {job.error && <div className="dc-msg is-error">{job.error}</div>}
        {result && !result.ok && <IssueBox title={result.stage === "input" ? "Input error" : "Cannot write this format"} issue={result.error} taRef={result.stage === "input" ? inputRef : undefined} />}
        {result && result.ok && (
          <>
            <Notes title="Lossy conversion" items={result.losses} />
            <Notes title="Notes" items={result.warnings} />
            {result.roundTrip && (
              <div className={result.roundTrip.identical ? "dc-msg is-ok" : "dc-msg"} role="status">
                <strong>Round-trip check</strong>:{" "}
                {result.roundTrip.error ?? (result.roundTrip.identical ? `Converting back to ${FORMATS.find((f) => f.value === from)?.label} gives identical data.` : "Converting back does not give identical data:")}
                {result.roundTrip.differences.length > 0 && (
                  <ul>
                    {result.roundTrip.differences.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
        {!state.input.trim() && <p className="dc-note">Paste, type or drop a file. Everything is converted in your browser and nothing is uploaded.</p>}
      </div>

      {result && result.ok && result.preview && (
        <details className="dc-options" open={state.preview} onToggle={(e) => set({ preview: e.currentTarget.open })}>
          <summary>Table preview ({result.preview.total.toLocaleString("en-US")} rows)</summary>
          <div className="dc-table-wrap" style={{ margin: "0 16px 16px" }}>
            <table className="dc-table">
              <thead>
                <tr>
                  {result.preview.columns.map((c) => (
                    <th key={c.name} scope="col">
                      {c.name}
                      <span className="dc-type">{c.type}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.preview.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
