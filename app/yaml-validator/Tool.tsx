"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Select, Toggle } from "#shared/ui";
import type { WorkRequest, WorkResponse } from "../../lib/dc/work";
import type { LintRules } from "../../lib/dc/yamlTools";
import { BusyBar, focusPosition, IssueBox, Notes, Pane, useCompute, usePersisted, useRunWork } from "../_components/kit";

type YamlReq = Extract<WorkRequest, { op: "yaml-validate" }>;
type YamlMod = typeof import("../../lib/dc/yamlTools");
type SchemaEntry = (typeof import("../../lib/dc/schema"))["STARTER_SCHEMAS"][number];
const STARTER_OPTIONS = [
  { value: "github-actions", label: "GitHub Actions workflow" },
  { value: "docker-compose", label: "docker-compose file" },
  { value: "openapi-root", label: "OpenAPI 3.0 root" },
];

type State = { text: string; version: "1.1" | "1.2"; schemaId: string; schemaText: string; indent: string; rules: LintRules };

const DEFAULT_RULES: LintRules = { trailingSpaces: true, lineLength: true, lineLengthMax: 120, truthy: true, keyOrdering: false, indentation: true };
const DEFAULT: State = { text: "", version: "1.2", schemaId: "none", schemaText: "", indent: "2", rules: DEFAULT_RULES };

const SAMPLE = `# Sample workflow
name: CI
on: [push, pull_request]
env:
  NODE_ENV: production
  DEBUG: yes
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Test
        run: npm test
`;

export function Tool() {
  const [s, setS] = usePersisted<State>("data-convert:yaml", DEFAULT);
  const [doc, setDoc] = useState(0);
  const [msg, setMsg] = useState("");
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const set = (p: Partial<State>) => setS({ ...s, ...p });
  const rules = { ...DEFAULT_RULES, ...s.rules };
  const setRule = (p: Partial<LintRules>) => set({ rules: { ...rules, ...p } });

  const [mods, setMods] = useState<{ yaml: YamlMod; schemas: SchemaEntry[] } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([import("../../lib/dc/yamlTools"), import("../../lib/dc/schema")]).then(([yaml, schemaMod]) => {
      if (live) setMods({ yaml, schemas: schemaMod.STARTER_SCHEMAS });
    });
    return () => {
      live = false;
    };
  }, []);

  const schema = useMemo(() => {
    if (s.schemaId === "none") return "";
    if (s.schemaId === "custom") return s.schemaText;
    const found = mods?.schemas.find((x) => x.id === s.schemaId);
    return found ? JSON.stringify(found.schema) : "";
  }, [s.schemaId, s.schemaText, mods]);

  const big = s.text.length > 1_000_000;
  const runLocal = useCallback(
    (r: YamlReq): Extract<WorkResponse, { op: "yaml-validate" }> => ({
      op: "yaml-validate",
      report: mods!.yaml.validateYaml(r.text, { version: r.version, rules: r.rules, schema: r.schema }),
    }),
    [mods],
  );

  const req = useMemo<YamlReq | null>(() => ((big || mods) && s.text.trim() ? { op: "yaml-validate", text: s.text, version: s.version, rules, schema } : null), [big, mods, s.text, s.version, schema, s.rules]); // eslint-disable-line react-hooks/exhaustive-deps
  const job = useCompute(req, s.text.length, runLocal);
  const report = job.res && job.res.op === "yaml-validate" ? job.res.report : null;
  const fmt = useRunWork();
  const current = report ? report.docs[Math.min(doc, report.docs.length - 1)] : null;
  const jump = (line: number, column = 1) => focusPosition(taRef.current, line, column);

  const format = async () => {
    const res = await fmt.runJob({ op: "yaml-format", text: s.text, options: { indent: Number(s.indent), trimTrailing: true, collapseBlank: true } }, s.text.length);
    if (res.op !== "yaml-format") return;
    if (res.result.ok) {
      set({ text: res.result.text });
      setMsg("Formatted. Comments and quoting were kept.");
    } else setMsg(`Cannot format until the YAML is valid (line ${res.result.error.line}): ${res.result.error.message}`);
  };

  const firstError = report?.docs.find((d) => d.error)?.error;

  return (
    <div className="dc-root">
      <div className="dc-bar">
        <Select label="YAML version" value={s.version} options={[{ value: "1.2", label: "1.2 (yes/no are text)" }, { value: "1.1", label: "1.1 (yes/no are booleans)" }]} onChange={(v) => set({ version: v as State["version"] })} />
        <Select label="Validate against schema" value={s.schemaId} options={[{ value: "none", label: "No schema" }, ...STARTER_OPTIONS, { value: "custom", label: "My own JSON Schema" }]} onChange={(v) => set({ schemaId: v })} />
        <Select label="Format indent" value={s.indent} options={["2", "4", "6"].map((n) => ({ value: n, label: `${n} spaces` }))} onChange={(v) => set({ indent: v })} />
        <div className="dc-bar-end">
          <button type="button" className="tk-btn" onClick={() => void format()} disabled={!s.text.trim() || fmt.busy}>
            Format (keep comments)
          </button>
        </div>
      </div>
      <BusyBar busy={job.busy || fmt.busy} progress={job.progress ?? fmt.progress} onCancel={() => (job.busy ? job.cancel() : fmt.cancel())} />
      {s.schemaId === "custom" && <Pane title="JSON Schema (paste JSON)" value={s.schemaText} onChange={(v) => set({ schemaText: v })} small placeholder='{"type":"object","required":["name"]}' />}

      <Pane title="YAML" value={s.text} onChange={(v) => set({ text: v })} taRef={taRef} accept=".yaml,.yml,.txt,text/*" placeholder="Paste YAML, or drop a .yaml file" onSample={() => set({ text: SAMPLE })} fileName="document.yaml" mime="application/yaml" />

      <div className="dc-root" aria-live="polite">
        {msg && <div className="dc-msg" role="status">{msg}</div>}
        {job.error && <div className="dc-msg is-error">{job.error}</div>}
        {report && (
          <>
            {report.docs.every((d) => !d.error) ? (
              <div className="dc-msg is-ok" role="status">
                <strong>Valid YAML</strong> — {report.docs.length} document{report.docs.length === 1 ? "" : "s"}
                {report.docs.some((d) => d.schemaErrors.length) ? ", but the schema reports problems below." : report.schemaError ? "." : s.schemaId !== "none" ? ", and it matches the schema." : "."}
              </div>
            ) : (
              firstError && <IssueBox title="YAML error" issue={firstError} taRef={taRef} />
            )}
            {report.schemaError && <div className="dc-msg is-error">{report.schemaError}</div>}
            <Notes title="Notes" items={report.warnings} />
          </>
        )}
        {!s.text.trim() && <p className="dc-note">Paste YAML to validate it. Nothing leaves your browser.</p>}
      </div>

      {report && report.docs.length > 1 && (
        <div className="dc-root">
          <strong>Documents</strong>
          <div className="dc-actions" role="group" aria-label="Documents in this file">
            {report.docs.map((d, i) => (
              <button key={d.index} type="button" className={i === doc ? "tk-btn tk-btn-sm" : "tk-btn tk-btn-ghost tk-btn-sm"} aria-pressed={i === doc} onClick={() => setDoc(i)}>
                Document {i + 1} (line {d.startLine}) {d.error ? "- error" : d.empty ? "- empty" : "- ok"}
              </button>
            ))}
          </div>
        </div>
      )}

      {current && !current.error && (
        <>
          <Pane title="Parsed result as JSON (how values were typed)" value={current.json} readOnly fileName="parsed.json" mime="application/json" small />
          {current.schemaErrors.length > 0 && (
            <div className="dc-msg is-error" role="alert">
              <strong>Schema problems ({current.schemaErrors.length})</strong>
              <ul>
                {current.schemaErrors.map((e, i) => (
                  <li key={i}>
                    <button type="button" className="dc-link" onClick={() => jump(e.line ?? 1)}>
                      Line {e.line}
                    </button>{" "}
                    <code>{e.path || "(root)"}</code>: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className="dc-options" open>
            <summary>Type resolution ({current.types.length} plain values)</summary>
            <div className="dc-table-wrap" style={{ margin: "0 16px 16px" }}>
              <table className="dc-table">
                <thead>
                  <tr>
                    <th scope="col">Line</th>
                    <th scope="col">Written as</th>
                    <th scope="col">Type</th>
                    <th scope="col">Value</th>
                    <th scope="col">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {current.types.slice(0, 300).map((t, i) => (
                    <tr key={i}>
                      <td>
                        <button type="button" className="dc-link" onClick={() => jump(t.line, t.column)}>
                          {t.line}
                        </button>
                      </td>
                      <td className="dc-code">{t.raw || "(empty)"}</td>
                      <td>{t.type}</td>
                      <td className="dc-code">{t.value}</td>
                      <td>{t.note ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}

      {report && (
        <details className="dc-options" open={report.lint.length > 0}>
          <summary>Lint ({report.lint.length})</summary>
          <div className="dc-options-grid">
            <Toggle label="Trailing spaces" checked={rules.trailingSpaces} onChange={(v) => setRule({ trailingSpaces: v })} />
            <Toggle label={`Line length (${rules.lineLengthMax})`} checked={rules.lineLength} onChange={(v) => setRule({ lineLength: v })} />
            <Toggle label="Truthy values (yes/no/on/off)" checked={rules.truthy} onChange={(v) => setRule({ truthy: v })} />
            <Toggle label="Alphabetical key order" checked={rules.keyOrdering} onChange={(v) => setRule({ keyOrdering: v })} />
            <Toggle label="Consistent indentation" checked={rules.indentation} onChange={(v) => setRule({ indentation: v })} />
          </div>
          {report.lint.length > 0 && (
            <ul style={{ margin: "0 16px 16px", paddingLeft: 20 }}>
              {report.lint.slice(0, 200).map((l, i) => (
                <li key={i}>
                  <button type="button" className="dc-link" onClick={() => jump(l.line, l.column)}>
                    {l.line}:{l.column}
                  </button>{" "}
                  <span className="dc-chip">{l.rule}</span> {l.message}
                </li>
              ))}
            </ul>
          )}
        </details>
      )}

      {report && report.anchors.length > 0 && (
        <details className="dc-options">
          <summary>Anchors and aliases ({report.anchors.length})</summary>
          <ul style={{ margin: "0 16px 16px", paddingLeft: 20 }}>
            {report.anchors.map((a, i) => (
              <li key={i}>
                <code>&amp;{a.name}</code> defined on{" "}
                <button type="button" className="dc-link" onClick={() => jump(a.line, a.column)}>
                  line {a.line}
                </button>
                , used {a.aliases.length} time{a.aliases.length === 1 ? "" : "s"}
                {a.aliases.slice(0, 8).map((al, k) => (
                  <span key={k}>
                    {k === 0 ? ": " : ", "}
                    <button type="button" className="dc-link" onClick={() => jump(al.line, al.column)}>
                      {al.line}
                    </button>
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
