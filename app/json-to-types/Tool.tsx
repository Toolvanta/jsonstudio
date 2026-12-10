"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CopyButton, ToastProvider, useLocalState } from "#shared/ui";
import { downloadText } from "#shared/core";
import { highlight } from "../../lib/highlight";
import { WORKER_CHARS } from "../../lib/limits";
import { runTypes, type TypesReq, type TypesRes } from "../../lib/ops-types";
import type { Lang, Naming, TypeOptions } from "../../lib/types";
import { Busy } from "../_components/Busy";
import { Editor, type EditorHandle } from "../_components/Editor";
import { readTextFile } from "../_components/files";
import { UploadButton } from "../_components/UploadButton";
import { errMessage, isCancelled, useOp } from "../_components/useOp";
import { usePersistedText } from "../_components/usePersistedText";

const sizeOf = (r: TypesReq) => r.samples.reduce((n, s) => n + s.length, 0) + (r.op === "verify" ? r.check.length : 0);

const SAMPLE = `{
  "id": 12345678901234567890,
  "user-name": "ada",
  "email": "ada@example.com",
  "score": 98.6,
  "active": true,
  "created": "2024-03-05T10:15:00Z",
  "tags": ["math", "poetry"],
  "address": { "city": "London", "zip": null },
  "orders": [
    { "sku": "A-1", "qty": 2, "price": 9.5 },
    { "sku": "B-7", "qty": 1, "price": 24, "note": "gift" }
  ]
}`;

const LANGS: [Lang, string][] = [
  ["typescript", "TypeScript"],
  ["go", "Go"],
  ["csharp", "C#"],
  ["java", "Java"],
  ["python", "Python"],
  ["zod", "Zod"],
  ["rust", "Rust (serde)"],
];

function TypesInner() {
  const [sample1, setSample1, loaded] = usePersistedText("jsonstudio:types:sample");
  const [extra, setExtra] = useState<string[]>([]);
  const [lang, setLang] = useLocalState<Lang>("jsonstudio:types:lang", "typescript");
  const [rootName, setRootName] = useLocalState("jsonstudio:types:root", "Root");
  const [optional, setOptional] = useLocalState<"inferred" | "all" | "none">("jsonstudio:types:optional", "inferred");
  const [nullStyle, setNullStyle] = useLocalState<"null" | "optional">("jsonstudio:types:null", "null");
  const [naming, setNaming] = useLocalState<Naming>("jsonstudio:types:naming", "auto");
  const [dates, setDates] = useLocalState("jsonstudio:types:dates", true);
  const [maps, setMaps] = useLocalState("jsonstudio:types:maps", true);
  const [readonly, setReadonly] = useLocalState("jsonstudio:types:readonly", false);
  const [exportKw, setExportKw] = useLocalState("jsonstudio:types:export", true);
  const [tsStyle, setTsStyle] = useLocalState<"interface" | "type">("jsonstudio:types:ts", "interface");
  const [csStyle, setCsStyle] = useLocalState<"class" | "record">("jsonstudio:types:cs", "class");
  const [javaStyle, setJavaStyle] = useLocalState<"pojo" | "record">("jsonstudio:types:java", "pojo");
  const [pyStyle, setPyStyle] = useLocalState<"dataclass" | "typeddict" | "pydantic">("jsonstudio:types:py", "dataclass");
  const [res, setRes] = useState<Extract<TypesRes, { op: "generate" }> | null>(null);
  const [message, setMessage] = useState("");
  const [check, setCheck] = useState("");
  const [problems, setProblems] = useState<string[] | null>(null);
  const [checkErr, setCheckErr] = useState("");
  const sampleEd = useRef<EditorHandle>(null);
  const reqId = useRef(0);
  const { exec, busy, cancel, label } = useOp<TypesReq, TypesRes>(runTypes, () => new Worker(new URL("../../lib/types.worker.ts", import.meta.url)), sizeOf);

  const samples = useMemo(() => [sample1, ...extra], [sample1, extra]);
  const big = samples.reduce((n, s) => n + s.length, 0) > WORKER_CHARS;

  const options = useMemo<TypeOptions>(
    () => ({ lang, rootName, optional, nullStyle, naming, detectDates: dates, detectMaps: maps, readonly, exportKeyword: exportKw, tsStyle, csStyle, javaStyle, pyStyle }),
    [lang, rootName, optional, nullStyle, naming, dates, maps, readonly, exportKw, tsStyle, csStyle, javaStyle, pyStyle],
  );

  const generate = useCallback(async () => {
    const id = ++reqId.current;
    setMessage("");
    if (!samples.some((s) => s.trim())) {
      setRes(null);
      return;
    }
    try {
      const r = await exec({ op: "generate", samples, options });
      if (id === reqId.current && r.op === "generate") setRes(r);
    } catch (e) {
      if (!isCancelled(e)) setMessage(errMessage(e));
    }
  }, [exec, samples, options]);

  useEffect(() => {
    if (!loaded || big) return;
    const t = setTimeout(() => void generate(), 300);
    return () => clearTimeout(t);
  }, [generate, loaded, big]);

  const verify = async () => {
    setCheckErr("");
    setProblems(null);
    try {
      const r = await exec({ op: "verify", samples, check, options });
      if (r.op !== "verify") return;
      if (r.ok) setProblems(r.problems);
      else setCheckErr(r.error.message);
    } catch (e) {
      if (!isCancelled(e)) setCheckErr(errMessage(e));
    }
  };

  const load = (set: (v: string) => void) => async (f: File) => {
    try {
      set(await readTextFile(f));
    } catch (e) {
      setMessage(errMessage(e));
    }
  };
  const setExtraAt = (i: number, v: string) => setExtra(extra.map((x, j) => (j === i ? v : x)));

  const sel = <V extends string>(lbl: string, v: V, set: (x: V) => void, opts: [V, string][]) => (
    <label className="js-inline">
      {lbl}
      <select value={v} onChange={(e) => set(e.target.value as V)}>
        {opts.map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );

  const code = res?.ok ? res.code : "";
  const tokens = useMemo(() => (code && code.length < 200_000 ? highlight(code, lang) : null), [code, lang]);
  const errSample = res && !res.ok ? res : null;

  return (
    <div className="js-root">
      <div className="js-two">
        <div className="js-samples">
          {samples.map((s, i) => (
            <div key={i} className="js-editor-wrap">
              <div className="js-editor-head">
                <span className="js-editor-label">Sample {i + 1}</span>
                <span className="js-bar">
                  <UploadButton onFile={(f) => void load(i === 0 ? setSample1 : (v) => setExtraAt(i - 1, v))(f)} label="Upload" />
                  {i > 0 && (
                    <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setExtra(extra.filter((_, j) => j !== i - 1))}>
                      Remove
                    </button>
                  )}
                </span>
              </div>
              <Editor
                ref={i === 0 ? sampleEd : undefined}
                label={`Sample ${i + 1} JSON`}
                value={s}
                height={i === 0 ? "340px" : "200px"}
                placeholder="Paste a sample JSON document"
                onChange={(v) => (i === 0 ? setSample1(v) : setExtraAt(i - 1, v))}
                onFile={(f) => void load(i === 0 ? setSample1 : (v) => setExtraAt(i - 1, v))(f)}
                markers={errSample?.sample === i ? [{ line: errSample.error.line, kind: "error" }] : undefined}
              />
              {errSample?.sample === i && (
                <div className="js-status" role="alert">
                  <span className="js-bad">Sample {i + 1}: {errSample.error.message}</span>
                  {i === 0 && (
                    <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => sampleEd.current?.goToOffset(errSample.error.offset)}>
                      Go to error
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          <div className="js-bar">
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setExtra([...extra, ""])} disabled={extra.length >= 9}>
              Add another sample
            </button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setSample1(SAMPLE)}>
              Load example
            </button>
          </div>
          <p className="js-small">Several samples are merged: keys missing from some are optional, and differing types become unions.</p>
        </div>

        <div className="js-editor-wrap">
          <div className="js-seg" role="group" aria-label="Target language">
            {LANGS.map(([l, n]) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>
                {n}
              </button>
            ))}
          </div>
          <div className="js-editor-head">
            <span className="js-editor-label">{res?.ok ? res.fileName : "Output"}</span>
            <span className="js-bar">
              <CopyButton text={code} />
              <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" disabled={!code} onClick={() => res?.ok && downloadText(res.code, res.fileName)}>
                Download file
              </button>
            </span>
          </div>
          <Busy busy={busy} label={label} onCancel={cancel} />
          {big && !res && <p className="js-small">Large samples are processed in the background: press Generate.</p>}
          <pre className="js-out" tabIndex={0} aria-label="Generated code" aria-live="polite">
            {code ? (tokens ? tokens.map((t, i) => (t.kind ? <span key={i} className={`js-hl-${t.kind}`}>{t.text}</span> : t.text)) : code) : "Generated types appear here."}
          </pre>
          {message && <p className="js-bad" role="alert">{message}</p>}
          {res?.ok && res.notes.length > 0 && (
            <div className="js-notice">
              <p><strong>Notes</strong></p>
              <ul>{res.notes.map((n, i) => (<li key={i}>{n}</li>))}</ul>
            </div>
          )}
        </div>
      </div>

      <div className="js-bar">
        <button type="button" className="tk-btn" onClick={() => void generate()} disabled={busy || !sample1.trim()}>
          Generate
        </button>
      </div>

      <details className="js-details js-panel" open>
        <summary>Options</summary>
        <div className="js-bar">
          <label className="js-inline">Root name
            <input type="text" value={rootName} onChange={(e) => setRootName(e.target.value)} />
          </label>
          {sel("Optional fields", optional, setOptional, [["inferred", "Inferred from samples"], ["all", "All optional"], ["none", "None optional"]])}
          {sel("Null values", nullStyle, setNullStyle, [["null", "Nullable type"], ["optional", "Optional field"]])}
          {sel("Naming", naming, setNaming, [["auto", "Language default"], ["camel", "camelCase"], ["pascal", "PascalCase"], ["snake", "snake_case"], ["keep", "Keep JSON keys"]])}
        </div>
        <div className="js-bar">
          {lang === "typescript" && sel("Style", tsStyle, setTsStyle, [["interface", "interface"], ["type", "type alias"]])}
          {lang === "csharp" && sel("Style", csStyle, setCsStyle, [["class", "class"], ["record", "record"]])}
          {lang === "java" && sel("Style", javaStyle, setJavaStyle, [["pojo", "POJO"], ["record", "record"]])}
          {lang === "python" && sel("Style", pyStyle, setPyStyle, [["dataclass", "dataclass"], ["typeddict", "TypedDict"], ["pydantic", "Pydantic v2"]])}
          <label className="js-check"><input type="checkbox" checked={dates} onChange={(e) => setDates(e.target.checked)} />Detect dates</label>
          <label className="js-check"><input type="checkbox" checked={maps} onChange={(e) => setMaps(e.target.checked)} />Detect map-like objects</label>
          {lang === "typescript" && <label className="js-check"><input type="checkbox" checked={readonly} onChange={(e) => setReadonly(e.target.checked)} />readonly</label>}
          {(lang === "typescript" || lang === "zod") && <label className="js-check"><input type="checkbox" checked={exportKw} onChange={(e) => setExportKw(e.target.checked)} />export</label>}
        </div>
      </details>

      <details className="js-details js-panel">
        <summary>Check another JSON document against these types</summary>
        <p className="js-small">A quick structural round trip: does this document fit the shape inferred from your samples?</p>
        <Editor label="Document to check" value={check} onChange={setCheck} height="160px" placeholder="Paste a JSON document" />
        <div className="js-bar">
          <button type="button" className="tk-btn tk-btn-sm" onClick={() => void verify()} disabled={!check.trim() || !sample1.trim()}>Check</button>
        </div>
        {checkErr && <p className="js-bad" role="alert">{checkErr}</p>}
        {problems && (problems.length === 0 ? <p className="js-ok">The document fits the inferred types.</p> : <ul className="js-list">{problems.map((p, i) => <li key={i} className="js-code">{p}</li>)}</ul>)}
      </details>
    </div>
  );
}

export function Tool() {
  return (
    <ToastProvider>
      <TypesInner />
    </ToastProvider>
  );
}
