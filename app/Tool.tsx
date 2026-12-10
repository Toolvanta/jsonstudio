"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CopyButton, EmptyState, Tabs, ToastProvider, useHotkeys, useLocalState } from "#shared/ui";
import { downloadText, formatBytes } from "#shared/core";
import { parseJson, SAMPLE_JSON, type JNode } from "../lib/json";
import { WORKER_CHARS } from "../lib/limits";
import { runFormat, type AnalyzeRes, type FormatReq, type FormatRes } from "../lib/ops-format";
import { Busy } from "./_components/Busy";
import { Editor, type EditorHandle, type EditorMarker } from "./_components/Editor";
import { ErrorLine } from "./_components/ErrorLine";
import { readTextFile } from "./_components/files";
import { TableView } from "./_components/TableView";
import { TreeView } from "./_components/TreeView";
import { UploadButton } from "./_components/UploadButton";
import { errMessage, isCancelled, useOp } from "./_components/useOp";
import { usePersistedText } from "./_components/usePersistedText";

const sizeOf = (r: FormatReq) => r.text.length;

function FormatterInner() {
  const [text, setText, loaded] = usePersistedText("jsonstudio:fmt:text");
  const [indent, setIndent] = useLocalState("jsonstudio:fmt:indent", "2");
  const [sortDir, setSortDir] = useLocalState<"asc" | "desc">("jsonstudio:fmt:sort", "asc");
  const [tab, setTab] = useState("text");
  const [analysis, setAnalysis] = useState<AnalyzeRes | null>(null);
  const [message, setMessage] = useState("");
  const [showWarnings, setShowWarnings] = useState(false);
  const editor = useRef<EditorHandle>(null);
  const reqId = useRef(0);
  const { exec, busy, cancel, label } = useOp<FormatReq, FormatRes>(
    runFormat,
    () => new Worker(new URL("../lib/format.worker.ts", import.meta.url)),
    sizeOf,
  );

  const big = text.length > WORKER_CHARS;
  const ind = indent === "tab" ? "\t" : Number(indent);

  const analyze = useCallback(
    async (t: string) => {
      const id = ++reqId.current;
      if (!t.trim()) {
        setAnalysis(null);
        return;
      }
      try {
        const r = await exec({ op: "analyze", text: t });
        if (id === reqId.current && r.op === "analyze") setAnalysis(r);
      } catch (e) {
        if (!isCancelled(e)) setMessage(errMessage(e));
      }
    },
    [exec],
  );

  // Live validation for documents up to 1 MB; larger ones are validated on demand.
  useEffect(() => {
    if (!loaded || big) return;
    const t = setTimeout(() => void analyze(text), 300);
    return () => clearTimeout(t);
  }, [text, loaded, big, analyze]);

  const run = async (req: FormatReq, success?: string) => {
    setMessage("");
    try {
      const r = await exec(req);
      if (r.op !== "text") return;
      if (!r.ok) {
        setMessage(r.message);
        if (r.error) editor.current?.goToOffset(r.error.offset);
        return;
      }
      setText(r.text);
      setMessage(r.note ?? success ?? "");
      if (big || r.text.length > WORKER_CHARS) void analyze(r.text);
    } catch (e) {
      if (!isCancelled(e)) setMessage(errMessage(e));
    }
  };

  const onFile = async (f: File) => {
    try {
      const t = await readTextFile(f);
      setText(t);
      setMessage(`Loaded ${f.name} (${formatBytes(f.size)}).`);
      if (t.length > WORKER_CHARS) void analyze(t);
    } catch (e) {
      setMessage(errMessage(e));
    }
  };

  useHotkeys([
    { key: "Enter", ctrlOrMeta: true, handler: () => void run({ op: "transform", text, mode: "format", indent: ind, sort: sortDir }, "Formatted.") },
    { key: "m", ctrlOrMeta: true, shift: true, handler: () => void run({ op: "transform", text, mode: "minify", indent: 0, sort: sortDir }, "Minified.") },
  ]);

  const parsed = useMemo<JNode | null>(() => {
    if ((tab !== "tree" && tab !== "table") || !analysis?.ok) return null;
    const r = parseJson(text);
    return r.ok ? r.node : null;
  }, [tab, analysis, text]);

  const markers: EditorMarker[] = [];
  if (analysis && !analysis.ok) markers.push({ line: analysis.error.line, kind: "error" });
  if (analysis?.ok) for (const w of analysis.warnings.slice(0, 50)) markers.push({ line: w.line, kind: "warn" });

  const empty = !text.trim();
  const transform = (mode: "format" | "minify" | "sort", ok: string) => () => void run({ op: "transform", text, mode, indent: mode === "minify" ? 0 : ind, sort: sortDir }, ok);

  const textPanel = (
    <div className="js-editor-wrap">
      <Editor
        ref={editor}
        label="JSON input"
        value={text}
        onChange={setText}
        markers={markers}
        placeholder="Paste JSON here, drop a .json file, or load the example"
        onFile={(f) => void onFile(f)}
        describedBy="fmt-status"
      />
    </div>
  );

  const stats = analysis?.ok ? analysis.stats : null;

  return (
    <div className="js-root">
      <div className="js-bar" role="toolbar" aria-label="JSON actions">
        <button type="button" className="tk-btn" onClick={transform("format", "Formatted.")} disabled={empty || busy}>
          Format
        </button>
        <label className="js-inline">
          Indent
          <select value={indent} onChange={(e) => setIndent(e.target.value)}>
            <option value="2">2 spaces</option>
            <option value="4">4 spaces</option>
            <option value="tab">Tab</option>
          </select>
        </label>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={transform("minify", "Minified.")} disabled={empty || busy}>
          Minify
        </button>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={transform("sort", "Keys sorted.")} disabled={empty || busy}>
          Sort keys
        </button>
        <label className="js-inline">
          <span className="tk-sr-only">Sort direction</span>
          <select value={sortDir} onChange={(e) => setSortDir(e.target.value === "desc" ? "desc" : "asc")}>
            <option value="asc">A to Z</option>
            <option value="desc">Z to A</option>
          </select>
        </label>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => void analyze(text)} disabled={empty || busy}>
          Validate
        </button>
      </div>
      <div className="js-bar">
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void run({ op: "unescape", text })} disabled={empty || busy}>
          Unescape string
        </button>
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void run({ op: "escape", text })} disabled={empty || busy}>
          Escape as string
        </button>
        <UploadButton onFile={(f) => void onFile(f)} />
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setText(SAMPLE_JSON)}>
          Load example
        </button>
        <span className="js-bar-end js-bar">
          <CopyButton text={text} />
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => downloadText(text, "data.json", "application/json")} disabled={empty}>
            Download .json
          </button>
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => { setText(""); setMessage(""); }} disabled={empty}>
            Clear
          </button>
        </span>
      </div>

      <Busy busy={busy} label={label} onCancel={cancel} />

      <div id="fmt-status" className="js-status" aria-live="polite">
        {empty ? (
          <span className="js-small">Paste JSON to format and validate it. Nothing leaves your browser. Shortcuts: Ctrl+Enter formats, Ctrl+Shift+M minifies.</span>
        ) : big && !analysis ? (
          <span className="js-small">Large document ({formatBytes(text.length)}): press Validate or Format to process it in the background.</span>
        ) : analysis?.ok ? (
          <span className="js-ok">Valid JSON</span>
        ) : analysis ? null : (
          <span className="js-small">Checking…</span>
        )}
        {message && <span>{message}</span>}
      </div>

      {analysis && !analysis.ok && (
        <>
          <ErrorLine error={analysis.error} onGo={() => editor.current?.goToOffset(analysis.error.offset)} />
          {analysis.repair && (
            <div className="js-notice">
              <p>
                <strong>Looks like JSON5 or a JavaScript object.</strong> {analysis.repair.total} fix{analysis.repair.total === 1 ? "" : "es"} would make it valid JSON. Nothing changes until you press Fix it.
              </p>
              <ul>
                {analysis.repair.fixes.slice(0, 8).map((f, i) => (
                  <li key={i}>
                    Line {f.line}, column {f.column}: {f.message} (<code className="js-code js-del">{f.before || "·"}</code> to <code className="js-code js-ins">{f.replacement || "removed"}</code>)
                  </li>
                ))}
                {analysis.repair.total > 8 && <li>…and {analysis.repair.total - 8} more.</li>}
              </ul>
              <div>
                <button type="button" className="tk-btn tk-btn-sm" onClick={() => void run({ op: "repair", text })}>
                  Fix it
                </button>
              </div>
            </div>
          )}
          {analysis.ndjson && (
            <div className="js-notice">
              <p>
                <strong>This looks like JSON Lines (NDJSON)</strong> with {analysis.ndjson.lines.toLocaleString()} records, one JSON value per line.
              </p>
              <div className="js-bar">
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void run({ op: "ndjson", text, mode: "pretty", indent: ind })}>
                  Format each line
                </button>
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void run({ op: "ndjson", text, mode: "array", indent: ind })}>
                  Convert to one array
                </button>
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void run({ op: "ndjson", text, mode: "lines", indent: 0 })}>
                  Minify each line
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {analysis?.ok && analysis.stringLayers > 0 && (
        <div className="js-notice">
          <p>
            <strong>This is a JSON string that contains JSON</strong> ({analysis.stringLayers === 1 ? "escaped once" : `stringified ${analysis.stringLayers} times`}).
          </p>
          <div>
            <button type="button" className="tk-btn tk-btn-sm" onClick={() => void run({ op: "unescape", text })}>
              Unescape it
            </button>
          </div>
        </div>
      )}

      {analysis?.ok && analysis.warningTotal > 0 && (
        <div className="js-notice">
          <p>
            <strong>
              {analysis.warningTotal} warning{analysis.warningTotal === 1 ? "" : "s"}
            </strong>{" "}
            <button type="button" className="js-linkbtn" aria-expanded={showWarnings} onClick={() => setShowWarnings(!showWarnings)}>
              {showWarnings ? "Hide" : "Show"}
            </button>
          </p>
          {showWarnings && (
            <ul>
              {analysis.warnings.slice(0, 50).map((w, i) => (
                <li key={i}>
                  <button type="button" className="js-linkbtn" onClick={() => editor.current?.goToOffset(w.offset)}>
                    Line {w.line}, column {w.column}
                  </button>
                  : {w.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {stats && (
        <ul className="js-stats" aria-label="Document statistics">
          <li>
            Size <b>{formatBytes(stats.bytes)}</b>
          </li>
          <li>
            Depth <b>{stats.depth}</b>
          </li>
          <li>
            Keys <b>{stats.keys.toLocaleString()}</b>
          </li>
          <li>
            Objects <b>{stats.objects.toLocaleString()}</b>
          </li>
          <li>
            Arrays <b>{stats.arrays.toLocaleString()}</b>
          </li>
          <li>
            Longest string <b>{stats.longestString.toLocaleString()}</b>
          </li>
        </ul>
      )}

      <Tabs
        label="Views"
        value={tab}
        onChange={setTab}
        items={[
          { id: "text", label: "Text", content: textPanel },
          {
            id: "tree",
            label: "Tree",
            content: parsed ? <TreeView root={parsed} /> : <EmptyState title="Tree view needs valid JSON" description="Fix the errors in the Text tab or load the example." />,
          },
          {
            id: "table",
            label: "Table",
            content: parsed ? <TableView root={parsed} /> : <EmptyState title="Table view needs valid JSON" description="Paste an array of objects to see it as a sortable table." />,
          },
        ]}
      />
    </div>
  );
}

export function Tool() {
  return (
    <ToastProvider>
      <FormatterInner />
    </ToastProvider>
  );
}
