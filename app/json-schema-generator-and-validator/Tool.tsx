"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CopyButton, DataTable, Tabs, ToastProvider, useLocalState } from "#shared/ui";
import { downloadText } from "#shared/core";
import { WORKER_CHARS } from "../../lib/limits";
import { runSchema, type SchemaReq, type SchemaRes } from "../../lib/ops-schema";
import type { PropertyRow } from "../../lib/schema";
import { Busy } from "../_components/Busy";
import { Editor, type EditorHandle } from "../_components/Editor";
import { ErrorLine } from "../_components/ErrorLine";
import { readTextFile } from "../_components/files";
import { UploadButton } from "../_components/UploadButton";
import { errMessage, isCancelled, useOp } from "../_components/useOp";
import { usePersistedText } from "../_components/usePersistedText";

const sizeOf = (r: SchemaReq) => {
  switch (r.op) {
    case "infer":
      return r.samples.reduce((n, s) => n + s.length, 0);
    case "validate":
      return r.schema.length + r.doc.length + r.definitions.length;
    default:
      return r.schema.length + r.definitions.length;
  }
};

const SAMPLE = `{
  "id": "3f2b8a52-6c1d-4a6e-9a55-0d6f0f6c1a11",
  "name": "Ada Lovelace",
  "email": "ada@example.com",
  "age": 36,
  "active": true,
  "created": "2024-03-05T10:15:00Z",
  "tags": ["math", "poetry"],
  "address": { "city": "London", "zip": null }
}`;

type ValidateRes = Extract<SchemaRes, { op: "validate" }>;
type InferDraft = "2020-12" | "2019-09" | "07";

function SchemaInner() {
  const [tab, setTab] = useState("generate");
  const [sample1, setSample1] = usePersistedText("jsonstudio:schema:sample");
  const [extra, setExtra] = useState<string[]>([]);
  const [schemaText, setSchemaText, schemaLoaded] = usePersistedText("jsonstudio:schema:schema");
  const [docText, setDocText, docLoaded] = usePersistedText("jsonstudio:schema:doc");
  const [defsText, setDefsText] = useState("");
  const [draft, setDraft] = useLocalState<InferDraft>("jsonstudio:schema:draft", "2020-12");
  const [required, setRequired] = useLocalState<"all" | "none">("jsonstudio:schema:required", "all");
  const [addl, setAddl] = useLocalState("jsonstudio:schema:addl", "unset");
  const [formats, setFormats] = useLocalState("jsonstudio:schema:formats", true);
  const [enums, setEnums] = useLocalState("jsonstudio:schema:enums", false);
  const [nullable, setNullable] = useLocalState<"type-array" | "anyOf">("jsonstudio:schema:nullable", "type-array");
  const [defs, setDefs] = useLocalState("jsonstudio:schema:defs", false);
  const [assertFormats, setAssertFormats] = useLocalState("jsonstudio:schema:assert", false);
  const [title, setTitle] = useLocalState("jsonstudio:schema:title", "");
  const [message, setMessage] = useState("");
  const [genError, setGenError] = useState<{ sample: number; message: string; offset: number } | null>(null);
  const [val, setVal] = useState<ValidateRes | null>(null);
  const [rows, setRows] = useState<PropertyRow[] | null>(null);
  const [showTable, setShowTable] = useState(false);
  const [tableErr, setTableErr] = useState("");
  const sampleEd = useRef<EditorHandle>(null);
  const docEd = useRef<EditorHandle>(null);
  const schemaEd = useRef<EditorHandle>(null);
  const reqId = useRef(0);
  const { exec, busy, cancel, label } = useOp<SchemaReq, SchemaRes>(runSchema, () => new Worker(new URL("../../lib/schema.worker.ts", import.meta.url)), sizeOf);

  const samples = [sample1, ...extra];
  const checkDoc = tab === "validate" ? docText : sample1;

  const generate = async () => {
    setMessage("");
    setGenError(null);
    try {
      const r = await exec({
        op: "infer",
        samples,
        options: {
          draft,
          required,
          detectFormats: formats,
          detectEnums: enums,
          nullable,
          extractDefs: defs,
          additionalProperties: addl === "unset" ? undefined : addl === "true",
          title: title.trim() || undefined,
        },
      });
      if (r.op !== "infer") return;
      if (r.ok) {
        setSchemaText(r.schema);
        setMessage(samples.filter((s) => s.trim()).length > 1 ? "Schema generated from all samples; keys missing in some samples are optional." : "Schema generated.");
      } else {
        setGenError({ sample: r.sample, message: r.error.message, offset: r.error.offset });
        if (r.sample === 0) sampleEd.current?.goToOffset(r.error.offset);
      }
    } catch (e) {
      if (!isCancelled(e)) setMessage(errMessage(e));
    }
  };

  const runValidate = useCallback(async () => {
    const id = ++reqId.current;
    if (!schemaText.trim() || !checkDoc.trim()) {
      setVal(null);
      return;
    }
    try {
      const r = await exec({ op: "validate", schema: schemaText, doc: checkDoc, definitions: defsText, assertFormats });
      if (id === reqId.current && r.op === "validate") setVal(r);
    } catch (e) {
      if (!isCancelled(e)) setMessage(errMessage(e));
    }
  }, [exec, schemaText, checkDoc, defsText, assertFormats]);

  useEffect(() => {
    if (!schemaLoaded || !docLoaded) return;
    if (schemaText.length + checkDoc.length > WORKER_CHARS) return;
    const t = setTimeout(() => void runValidate(), 350);
    return () => clearTimeout(t);
  }, [runValidate, schemaLoaded, docLoaded, schemaText, checkDoc]);

  useEffect(() => {
    if (!showTable || !schemaText.trim()) return;
    let live = true;
    const t = setTimeout(() => {
      exec({ op: "table", schema: schemaText, definitions: defsText })
        .then((r) => {
          if (!live || r.op !== "table") return;
          if (r.ok) {
            setRows(r.rows);
            setTableErr("");
          } else setTableErr(r.message);
        })
        .catch(() => undefined);
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [showTable, schemaText, defsText, exec]);

  const makeExample = async () => {
    try {
      const r = await exec({ op: "example", schema: schemaText, definitions: defsText, seed: Math.floor(Math.random() * 1e6) + 1 });
      if (r.op !== "text") return;
      if (r.ok) {
        setDocText(r.text);
        setTab("validate");
        setMessage("Example document generated from the schema.");
      } else setMessage(r.message);
    } catch (e) {
      if (!isCancelled(e)) setMessage(errMessage(e));
    }
  };

  const load = (set: (v: string) => void) => async (f: File) => {
    try {
      set(await readTextFile(f));
    } catch (e) {
      setMessage(errMessage(e));
    }
  };

  const jumpTo = (offset: number | null) => {
    if (offset === null) return;
    (tab === "validate" ? docEd : sampleEd).current?.goToOffset(offset);
  };

  const sel = (v: string, set: (x: string) => void, opts: [string, string][], lbl: string) => (
    <label className="js-inline">
      {lbl}
      <select value={v} onChange={(e) => set(e.target.value)}>
        {opts.map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );

  const generateTab = (
    <div className="js-editor-wrap">
      <div className="js-samples">
        {samples.map((s, i) => (
          <div key={i} className="js-editor-wrap">
            <div className="js-editor-head">
              <span className="js-editor-label">Sample {i + 1}</span>
              <span className="js-bar">
                <UploadButton onFile={(f) => void load(i === 0 ? setSample1 : (v) => setExtra(extra.map((x, j) => (j === i - 1 ? v : x))))(f)} label="Upload" />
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
              height="220px"
              placeholder="Paste a sample JSON document"
              onChange={(v) => (i === 0 ? setSample1(v) : setExtra(extra.map((x, j) => (j === i - 1 ? v : x))))}
              onFile={(f) => void load(i === 0 ? setSample1 : (v) => setExtra(extra.map((x, j) => (j === i - 1 ? v : x))))(f)}
              markers={genError?.sample === i ? [{ line: 1, kind: "error" }] : undefined}
            />
            {genError?.sample === i && <p className="js-bad" role="alert">Sample {i + 1}: {genError.message}</p>}
          </div>
        ))}
      </div>
      <div className="js-bar">
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setExtra([...extra, ""])} disabled={extra.length >= 9}>
          Add another sample
        </button>
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setSample1(SAMPLE)}>
          Load example
        </button>
      </div>
      <details className="js-details js-panel" open>
        <summary>Schema options</summary>
        <div className="js-bar">
          {sel(draft, (v) => setDraft(v as InferDraft), [["2020-12", "Draft 2020-12"], ["2019-09", "Draft 2019-09"], ["07", "Draft-07"]], "Draft")}
          {sel(required, (v) => setRequired(v === "none" ? "none" : "all"), [["all", "All keys required"], ["none", "Nothing required"]], "Required")}
          {sel(addl, setAddl, [["unset", "additionalProperties: not set"], ["true", "additionalProperties: true"], ["false", "additionalProperties: false"]], "Extra keys")}
          {sel(nullable, (v) => setNullable(v === "anyOf" ? "anyOf" : "type-array"), [["type-array", 'type: ["string","null"]'], ["anyOf", "anyOf with null"]], "Nullable")}
        </div>
        <div className="js-bar">
          <label className="js-check"><input type="checkbox" checked={formats} onChange={(e) => setFormats(e.target.checked)} />Detect formats (date-time, email, uuid, uri, ipv4)</label>
          <label className="js-check"><input type="checkbox" checked={enums} onChange={(e) => setEnums(e.target.checked)} />Detect enums</label>
          <label className="js-check"><input type="checkbox" checked={defs} onChange={(e) => setDefs(e.target.checked)} />Extract repeated shapes to $defs</label>
        </div>
        <label className="js-inline">Title
          <input type="text" value={title} placeholder="optional" onChange={(e) => setTitle(e.target.value)} />
        </label>
      </details>
      <div className="js-bar">
        <button type="button" className="tk-btn" onClick={() => void generate()} disabled={busy || !samples.some((s) => s.trim())}>
          Generate schema
        </button>
      </div>
    </div>
  );

  const validateTab = (
    <div className="js-editor-wrap">
      <div className="js-editor-head">
        <span className="js-editor-label">Document to validate</span>
        <span className="js-bar">
          <UploadButton onFile={(f) => void load(setDocText)(f)} label="Upload" />
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setDocText(SAMPLE)}>Load example</button>
        </span>
      </div>
      <Editor
        ref={docEd}
        label="Document JSON"
        value={docText}
        onChange={setDocText}
        height="260px"
        placeholder="Paste the JSON document to check"
        onFile={(f) => void load(setDocText)(f)}
        markers={val?.docError ? [{ line: val.docError.line, kind: "error" }] : val?.errors.flatMap((e) => (e.line ? [{ line: e.line, kind: "error" as const }] : []))}
      />
      <details className="js-details">
        <summary>Definitions for remote $ref (optional)</summary>
        <p className="js-small">Remote references are never fetched. Paste the referenced schema, or an array or map of schemas, here.</p>
        <Editor label="Definitions JSON" value={defsText} onChange={setDefsText} height="160px" placeholder='{"$id": "https://example.com/address.json", "type": "object"}' />
      </details>
      <label className="js-check"><input type="checkbox" checked={assertFormats} onChange={(e) => setAssertFormats(e.target.checked)} />Assert formats (email, date-time, uuid…)</label>
    </div>
  );

  const hasSchema = schemaText.trim().length > 0;

  return (
    <div className="js-root">
      <Tabs label="Schema modes" value={tab} onChange={setTab} items={[{ id: "generate", label: "Generate schema", content: generateTab }, { id: "validate", label: "Validate document", content: validateTab }]} />
      <Busy busy={busy} label={label} onCancel={cancel} />
      {message && <p className="js-status" aria-live="polite">{message}</p>}

      <div className="js-editor-wrap">
        <div className="js-editor-head">
          <span className="js-editor-label">JSON Schema (editable)</span>
          <span className="js-bar">
            <UploadButton onFile={(f) => void load(setSchemaText)(f)} label="Upload schema" />
            <CopyButton text={schemaText} />
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" disabled={!hasSchema} onClick={() => downloadText(schemaText, "schema.json", "application/schema+json")}>Download</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" disabled={!hasSchema} onClick={() => void makeExample()}>Generate example document</button>
          </span>
        </div>
        <Editor ref={schemaEd} label="JSON Schema" value={schemaText} onChange={setSchemaText} height="320px" placeholder="Generate a schema from samples, or paste one here" onFile={(f) => void load(setSchemaText)(f)} markers={val?.schemaError ? [{ line: val.schemaError.line, kind: "error" }] : undefined} />
        {val?.schemaError && <ErrorLine prefix="Schema" error={val.schemaError} onGo={() => schemaEd.current?.goToOffset(val.schemaError?.offset ?? 0)} />}
        {val?.definitionsError && <ErrorLine prefix="Definitions" error={val.definitionsError} />}
      </div>

      <div className="js-panel" aria-live="polite">
        <h3>Validation of {tab === "validate" ? "the document" : "sample 1"}</h3>
        {!hasSchema || !checkDoc.trim() ? (
          <p className="js-small">Add a schema and a {tab === "validate" ? "document" : "sample"} to validate. Results update as you type; edit the schema above to experiment.</p>
        ) : !val ? (
          <p className="js-small">Checking…</p>
        ) : val.docError ? (
          <ErrorLine prefix="Document" error={val.docError} onGo={() => jumpTo(val.docError?.offset ?? 0)} />
        ) : val.schemaError ? (
          <p className="js-bad">Fix the schema syntax first.</p>
        ) : (
          <>
            {val.valid ? (
              <p className="js-ok">Valid. The document matches the schema.</p>
            ) : (
              <p className="js-bad">{val.total + val.metaIssues.length} problem{val.total + val.metaIssues.length === 1 ? "" : "s"} found.</p>
            )}
            {val.metaIssues.length > 0 && (
              <div className="js-notice is-error">
                <p><strong>The schema itself has problems</strong></p>
                <ul>{val.metaIssues.map((m, i) => (<li key={i}><code className="js-code">{m.pointer || "/"}</code> {m.message}</li>))}</ul>
              </div>
            )}
            {val.unresolved.length > 0 && (
              <div className="js-notice">
                <p>Unresolved reference: {val.unresolved.join(", ")}. Remote references are not fetched; paste the referenced schema into the Definitions box.</p>
              </div>
            )}
            {val.schemaIssues.length > 0 && <div className="js-notice"><ul>{val.schemaIssues.map((m, i) => <li key={i}>{m}</li>)}</ul></div>}
            {val.unsupported.length > 0 && <p className="js-small">Not evaluated: {val.unsupported.join(", ")}.</p>}
            {val.errors.length > 0 && (
              <ul className="js-list" aria-label="Validation errors">
                {val.errors.map((e, i) => (
                  <li key={i}>
                    <span className="js-chip is-remove">{e.keyword}</span>
                    {e.offset !== null ? (
                      <button type="button" className="js-linkbtn js-path" onClick={() => jumpTo(e.offset)}>{e.instancePath || "(root)"}</button>
                    ) : (
                      <span className="js-path">{e.instancePath || "(root)"}</span>
                    )}
                    <span>{e.message}</span>
                    {e.line && <span className="js-small">line {e.line}</span>}
                  </li>
                ))}
              </ul>
            )}
            {val.total > val.errors.length && <p className="js-small">Showing the first {val.errors.length} errors.</p>}
          </>
        )}
      </div>

      <div className="js-panel">
        <label className="js-check"><input type="checkbox" checked={showTable} onChange={(e) => setShowTable(e.target.checked)} />Show property table</label>
        {showTable && tableErr && <p className="js-bad">{tableErr}</p>}
        {showTable && rows && !tableErr && (
          <DataTable
            caption="Schema properties"
            columns={["Property", "Type", "Required", "Description", "Constraints"]}
            rows={rows.map((r) => [r.path, r.type, r.required ? "yes" : "no", r.description || "—", r.details || "—"])}
          />
        )}
      </div>
    </div>
  );
}

export function Tool() {
  return (
    <ToastProvider>
      <SchemaInner />
    </ToastProvider>
  );
}
