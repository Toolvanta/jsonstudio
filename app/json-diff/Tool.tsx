"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CopyButton, EmptyState, Tabs, ToastProvider, useLocalState } from "#shared/ui";
import { downloadText } from "#shared/core";
import { formatJson } from "../../lib/json";
import { WORKER_CHARS } from "../../lib/limits";
import { runDiff, type ChangeView, type DiffReq, type DiffRes } from "../../lib/ops-diff";
import { Busy } from "../_components/Busy";
import { Editor, LINE_H, type EditorHandle } from "../_components/Editor";
import { ErrorLine } from "../_components/ErrorLine";
import { readTextFile } from "../_components/files";
import { UploadButton } from "../_components/UploadButton";
import { errMessage, isCancelled, useOp } from "../_components/useOp";
import { usePersistedText } from "../_components/usePersistedText";

const sizeOf = (r: DiffReq) => (r.op === "apply" ? r.doc.length + r.patch.length : r.left.length + r.right.length);
const MAX_LINES = 4000;

const SAMPLE_LEFT = `{
  "users": [
    { "id": 1, "name": "Ada", "email": "ada@example.com", "roles": ["admin"] },
    { "id": 2, "name": "Bob", "email": "bob@example.com", "roles": [] }
  ],
  "version": 1.0,
  "debug": true
}`;
const SAMPLE_RIGHT = `{
  "version": 1,
  "users": [
    { "id": 2, "name": "Bob", "email": "bob@corp.example", "roles": ["editor"] },
    { "id": 1, "name": "Ada", "email": "ada@example.com", "roles": ["admin"] }
  ],
  "region": "eu"
}`;

type DiffOk = Extract<DiffRes, { op: "diff" }>;

function Pane({
  lines,
  side,
  changes,
  active,
  refEl,
}: {
  lines: string[];
  side: "left" | "right";
  changes: ChangeView[];
  active: number;
  refEl: React.RefObject<HTMLPreElement | null>;
}) {
  const marks = useMemo(() => {
    const m = new Map<number, { op: string; active: boolean }>();
    changes.forEach((c, ci) => {
      const span = side === "left" ? c.leftLines : c.rightLines;
      if (!span) return;
      const op = c.op === "replace" ? "replace" : side === "left" ? "remove" : "add";
      for (let l = span[0]; l <= span[1]; l++) m.set(l, { op, active: ci === active });
    });
    return m;
  }, [changes, side, active]);
  const shown = lines.length > MAX_LINES ? lines.slice(0, MAX_LINES) : lines;
  return (
    <pre ref={refEl} className="js-pre" tabIndex={0} aria-label={side === "left" ? "Left document with changes highlighted" : "Right document with changes highlighted"}>
      {shown.map((t, i) => {
        const m = marks.get(i);
        return (
          <span key={i} data-n={i + 1} className={`js-pre-line${m ? ` is-${m.op}` : ""}${m?.active ? " is-active" : ""}${t ? "" : " is-blank"}`}>
            {t}
          </span>
        );
      })}
      {lines.length > MAX_LINES && <span className="js-pre-line">… {(lines.length - MAX_LINES).toLocaleString()} more lines (use the change list)</span>}
    </pre>
  );
}

function DiffInner() {
  const [left, setLeft, l1] = usePersistedText("jsonstudio:diff:left");
  const [right, setRight, l2] = usePersistedText("jsonstudio:diff:right");
  const [arrayKey, setArrayKey] = useLocalState("jsonstudio:diff:key", "");
  const [ignore, setIgnore] = useLocalState("jsonstudio:diff:ignore", "");
  const [ci, setCi] = useLocalState("jsonstudio:diff:ci", false);
  const [loose, setLoose] = useLocalState("jsonstudio:diff:loose", true);
  const [keyOrder, setKeyOrder] = useLocalState("jsonstudio:diff:keyorder", false);
  const [mode, setMode] = useState("structural");
  const [res, setRes] = useState<DiffOk | null>(null);
  const [lineRes, setLineRes] = useState<Extract<DiffRes, { op: "lines" }> | null>(null);
  const [message, setMessage] = useState("");
  const [active, setActive] = useState(-1);
  const [patchText, setPatchText] = useState("");
  const [patchKind, setPatchKind] = useState<"json-patch" | "merge-patch">("json-patch");
  const [patchOut, setPatchOut] = useState("");
  const [patchErr, setPatchErr] = useState("");
  const leftEd = useRef<EditorHandle>(null);
  const rightEd = useRef<EditorHandle>(null);
  const leftPre = useRef<HTMLPreElement>(null);
  const rightPre = useRef<HTMLPreElement>(null);
  const reqId = useRef(0);
  const { exec, busy, cancel, label } = useOp<DiffReq, DiffRes>(runDiff, () => new Worker(new URL("../../lib/diff.worker.ts", import.meta.url)), sizeOf);

  const big = left.length + right.length > WORKER_CHARS;
  const options = useMemo(
    () => ({
      arrayKey: arrayKey.trim() || undefined,
      ignorePaths: ignore.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean),
      caseInsensitive: ci,
      looseNumbers: loose,
      keyOrder,
    }),
    [arrayKey, ignore, ci, loose, keyOrder],
  );

  const compare = useCallback(async () => {
    const id = ++reqId.current;
    setMessage("");
    if (!left.trim() || !right.trim()) {
      setRes(null);
      setLineRes(null);
      return;
    }
    try {
      if (mode === "structural") {
        const r = await exec({ op: "diff", left, right, options });
        if (id === reqId.current && r.op === "diff") {
          setRes(r);
          setActive(-1);
        }
      } else {
        const r = await exec({ op: "lines", left, right, formatFirst: true });
        if (id === reqId.current && r.op === "lines") setLineRes(r);
      }
    } catch (e) {
      if (!isCancelled(e)) setMessage(errMessage(e));
    }
  }, [exec, left, right, options, mode]);

  useEffect(() => {
    if (!l1 || !l2 || big) return;
    const t = setTimeout(() => void compare(), 400);
    return () => clearTimeout(t);
  }, [compare, l1, l2, big]);

  const onFile = (set: (v: string) => void) => async (f: File) => {
    try {
      set(await readTextFile(f));
    } catch (e) {
      setMessage(errMessage(e));
    }
  };

  const formatBoth = () => {
    const a = formatJson(left, 2);
    const b = formatJson(right, 2);
    if (a.ok) setLeft(a.text);
    if (b.ok) setRight(b.text);
  };

  const result = res?.result ?? null;
  const focusChange = (n: number) => {
    if (!result) return;
    setActive(n);
    const c = result.changes[n];
    if (c.leftLines && leftPre.current) leftPre.current.scrollTop = Math.max(0, c.leftLines[0] * LINE_H - 80);
    if (c.rightLines && rightPre.current) rightPre.current.scrollTop = Math.max(0, c.rightLines[0] * LINE_H - 80);
  };
  const jump = (dir: 1 | -1) => {
    if (!result?.changes.length) return;
    focusChange(active < 0 ? (dir === 1 ? 0 : result.changes.length - 1) : (active + dir + result.changes.length) % result.changes.length);
  };

  const applyPatch = async () => {
    setPatchErr("");
    setPatchOut("");
    try {
      const r = await exec({ op: "apply", doc: left, patch: patchText, kind: patchKind });
      if (r.op !== "apply") return;
      if (r.ok) setPatchOut(r.text);
      else setPatchErr(r.message);
    } catch (e) {
      if (!isCancelled(e)) setPatchErr(errMessage(e));
    }
  };

  const hasBothSides = left.trim() && right.trim();
  const sideErrors = res && (res.leftError || res.rightError);

  const structural = (
    <div className="js-editor-wrap">
      {sideErrors && <p className="js-small">Fix the highlighted side to compare.</p>}
      {!hasBothSides && <EmptyState title="Add JSON on both sides" description="Paste two documents, or load the example to see how a structural diff reads." action={<button type="button" className="tk-btn tk-btn-sm" onClick={() => { setLeft(SAMPLE_LEFT); setRight(SAMPLE_RIGHT); }}>Load example</button>} />}
      {hasBothSides && result && (
        <>
          <div className="js-status" aria-live="polite">
            {result.equal ? (
              <span className="js-ok">No differences. The documents are structurally identical.</span>
            ) : (
              <span>
                <b>{result.changes.length}</b> difference{result.changes.length === 1 ? "" : "s"}: <span className="js-chip is-add">{result.added}</span> added,{" "}
                <span className="js-chip is-remove">{result.removed}</span> removed, <span className="js-chip is-replace">{result.changed}</span> changed
              </span>
            )}
          </div>
          {result.hints.map((h) => (
            <p key={h} className="js-notice">{h}</p>
          ))}
          {result.suggestedKey && !arrayKey && !result.equal && (
            <div className="js-notice">
              <p>Arrays of objects are compared by position. Objects here share a unique <code className="js-code">{result.suggestedKey}</code> key, which usually gives a cleaner diff.</p>
              <div><button type="button" className="tk-btn tk-btn-sm" onClick={() => setArrayKey(result.suggestedKey ?? "")}>Match arrays by {result.suggestedKey}</button></div>
            </div>
          )}
          {!result.equal && (
            <>
              <div className="js-bar">
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => jump(-1)}>Previous difference</button>
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => jump(1)}>Next difference</button>
                {active >= 0 && <span className="js-small">{active + 1} of {result.changes.length}</span>}
              </div>
              <div className="js-sbs">
                <Pane lines={result.leftPretty.split("\n")} side="left" changes={result.changes} active={active} refEl={leftPre} />
                <Pane lines={result.rightPretty.split("\n")} side="right" changes={result.changes} active={active} refEl={rightPre} />
              </div>
              <h3>All changes</h3>
              <ul className="js-list" aria-label="List of changes">
                {result.changes.map((c, i) => (
                  <li key={i} className={i === active ? "is-active" : undefined}>
                    <span className={`js-chip is-${c.op}`} aria-label={c.op}>{c.op === "add" ? "+" : c.op === "remove" ? "−" : "~"}</span>
                    <button type="button" className="js-linkbtn js-path" onClick={() => focusChange(i)}>{c.path}</button>
                    <span className="js-code">
                      {c.op === "add" && <span className="js-ins">{c.right}</span>}
                      {c.op === "remove" && <span className="js-del">{c.left}</span>}
                      {c.op === "replace" && (<><span className="js-del">{c.left}</span> → <span className="js-ins">{c.right}</span></>)}
                    </span>
                    {c.note && <span className="js-small">{c.note}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3>Export</h3>
          <div className="js-two">
            <div className="js-panel">
              <h3>JSON Patch (RFC 6902)</h3>
              <pre className="js-out">{result.patch}</pre>
              <div className="js-bar">
                <CopyButton text={result.patch} />
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => downloadText(result.patch, "patch.json", "application/json")}>Download</button>
              </div>
            </div>
            <div className="js-panel">
              <h3>Merge Patch (RFC 7386)</h3>
              <pre className="js-out">{result.mergePatch}</pre>
              <div className="js-bar">
                <CopyButton text={result.mergePatch} />
                <CopyButton text={result.report} label="Copy text report" />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );

  const textDiff = (
    <div className="js-editor-wrap">
      {lineRes?.tooLarge && <p className="js-notice">These documents are too large for a line diff. Use the structural view.</p>}
      {lineRes && !lineRes.tooLarge && !lineRes.leftError && !lineRes.rightError && (
        <>
          <p className="js-small">Both sides are formatted with 2-space indentation first, then compared line by line.</p>
          <pre className="js-pre" tabIndex={0} aria-label="Line diff">
            {lineRes.ops.slice(0, MAX_LINES).map((o, i) => (
              <span key={i} data-n={(o.right >= 0 ? o.right : o.left) + 1} className={`js-pre-line${o.type === "add" ? " is-add" : o.type === "del" ? " is-remove" : ""}${o.text ? "" : " is-blank"}`}>
                {o.type === "add" ? "+ " : o.type === "del" ? "- " : "  "}
                {o.text}
              </span>
            ))}
          </pre>
          {lineRes.ops.length > MAX_LINES && <p className="js-small">Showing the first {MAX_LINES.toLocaleString()} lines.</p>}
          {lineRes.ops.every((o) => o.type === "eq") && <p className="js-ok">No line differences after formatting.</p>}
        </>
      )}
      {!lineRes && <EmptyState title="Add JSON on both sides" description="The text diff shows formatted line changes." />}
    </div>
  );

  return (
    <div className="js-root">
      <div className="js-two">
        <div className="js-editor-wrap">
          <div className="js-editor-head">
            <span className="js-editor-label">Left (original)</span>
            <span className="js-bar">
              <UploadButton onFile={(f) => void onFile(setLeft)(f)} label="Upload" />
              <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setLeft("")} disabled={!left}>Clear</button>
            </span>
          </div>
          <Editor ref={leftEd} label="Left JSON" value={left} onChange={setLeft} height="300px" placeholder="Paste the original JSON" onFile={(f) => void onFile(setLeft)(f)} markers={res?.leftError ? [{ line: res.leftError.line, kind: "error" }] : undefined} />
          {res?.leftError && <ErrorLine prefix="Left" error={res.leftError} onGo={() => leftEd.current?.goToOffset(res.leftError?.offset ?? 0)} />}
        </div>
        <div className="js-editor-wrap">
          <div className="js-editor-head">
            <span className="js-editor-label">Right (changed)</span>
            <span className="js-bar">
              <UploadButton onFile={(f) => void onFile(setRight)(f)} label="Upload" />
              <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setRight("")} disabled={!right}>Clear</button>
            </span>
          </div>
          <Editor ref={rightEd} label="Right JSON" value={right} onChange={setRight} height="300px" placeholder="Paste the changed JSON" onFile={(f) => void onFile(setRight)(f)} markers={res?.rightError ? [{ line: res.rightError.line, kind: "error" }] : undefined} />
          {res?.rightError && <ErrorLine prefix="Right" error={res.rightError} onGo={() => rightEd.current?.goToOffset(res.rightError?.offset ?? 0)} />}
        </div>
      </div>

      <div className="js-bar">
        <button type="button" className="tk-btn" onClick={() => void compare()} disabled={busy || !hasBothSides}>Compare</button>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { setLeft(right); setRight(left); }}>Swap sides</button>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={formatBoth} disabled={!hasBothSides}>Format both first</button>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={() => { setLeft(SAMPLE_LEFT); setRight(SAMPLE_RIGHT); }}>Load example</button>
      </div>

      <details className="js-details js-panel" open>
        <summary>Comparison options</summary>
        <div className="js-bar">
          <label className="js-check"><input type="checkbox" checked={!keyOrder} onChange={(e) => setKeyOrder(!e.target.checked)} />Ignore key order</label>
          <label className="js-check"><input type="checkbox" checked={ci} onChange={(e) => setCi(e.target.checked)} />Case-insensitive strings</label>
          <label className="js-check"><input type="checkbox" checked={loose} onChange={(e) => setLoose(e.target.checked)} />Treat 1 and 1.0 as equal</label>
        </div>
        <div className="js-two">
          <label className="js-inline">Match array objects by key
            <input type="text" value={arrayKey} placeholder="e.g. id (empty = by position)" onChange={(e) => setArrayKey(e.target.value)} />
          </label>
          <label className="js-inline">Ignore paths
            <input type="text" value={ignore} placeholder="users.*.updatedAt, **.meta" onChange={(e) => setIgnore(e.target.value)} />
          </label>
        </div>
        <p className="js-small">Ignore paths take globs separated by commas: * matches one level, ** any depth.</p>
      </details>

      <Busy busy={busy} label={label} onCancel={cancel} />
      {big && !busy && <p className="js-small">Large documents are compared in the background when you press Compare.</p>}
      {message && <p className="js-bad" role="alert">{message}</p>}

      <Tabs label="Diff views" value={mode} onChange={setMode} items={[{ id: "structural", label: "Structural diff", content: structural }, { id: "text", label: "Text diff", content: textDiff }]} />

      <details className="js-details js-panel">
        <summary>Apply a patch to the left document</summary>
        <label className="js-inline">Patch type
          <select value={patchKind} onChange={(e) => setPatchKind(e.target.value === "merge-patch" ? "merge-patch" : "json-patch")}>
            <option value="json-patch">JSON Patch (RFC 6902)</option>
            <option value="merge-patch">Merge Patch (RFC 7386)</option>
          </select>
        </label>
        <Editor label="Patch JSON" value={patchText} onChange={setPatchText} height="160px" placeholder='[{"op":"replace","path":"/version","value":2}]' />
        <div className="js-bar">
          <button type="button" className="tk-btn tk-btn-sm" onClick={() => void applyPatch()} disabled={!patchText.trim() || !left.trim()}>Apply patch</button>
          {result && <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setPatchText(patchKind === "json-patch" ? result.patch : result.mergePatch)}>Use the generated patch</button>}
        </div>
        {patchErr && <p className="js-bad" role="alert">{patchErr}</p>}
        {patchOut && (
          <>
            <pre className="js-out">{patchOut}</pre>
            <div className="js-bar">
              <CopyButton text={patchOut} />
              <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setLeft(patchOut)}>Replace left document</button>
            </div>
          </>
        )}
      </details>
    </div>
  );
}

export function Tool() {
  return (
    <ToastProvider>
      <DiffInner />
    </ToastProvider>
  );
}
