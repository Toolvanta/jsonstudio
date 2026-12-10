"use client";

import { useMemo, useRef, useState } from "react";
import { safeStorage } from "#shared/core";
import { Select, Toggle } from "#shared/ui";
import { compareEnv, envToValue, exportEnv, flatEnvPairs, looksSecret, makeExample, maskValue, quoteEnvValue, type EnvTarget } from "../../lib/dc/dotenv";
import { parseJson, stringifyJson } from "../../lib/dc/json";
import { flatten, isObj, type Value } from "../../lib/dc/types";
import { IssueBox, Notes, Pane, usePersisted } from "../_components/kit";

type Direction = "env-to-json" | "json-to-env";
type Out = "json" | EnvTarget;
type State = { dir: Direction; text: string; out: Out; nest: "" | "__" | "_"; infer: boolean; keyCase: "keep" | "upper" | "lower"; sort: boolean; expand: boolean; mask: boolean; sep: string; exportPrefix: boolean };

const DEFAULT: State = { dir: "env-to-json", text: "", out: "json", nest: "", infer: false, keyCase: "keep", sort: false, expand: false, mask: true, sep: "__", exportPrefix: false };

const SAMPLE_ENV = `# Database
DB_HOST=localhost
DB_PORT=5432
DB_PASSWORD="s3cr3t pass#word"
export API_TOKEN=abc123 # inline comment
DATABASE_URL=postgres://\${DB_HOST}:\${DB_PORT}/app
DEBUG=true
`;
const SAMPLE_JSON = `{
  "db": { "host": "localhost", "port": 5432, "password": "s3cr3t" },
  "debug": true,
  "hosts": ["a.example.com", "b.example.com"]
}`;

const OUT_OPTIONS: { value: Out; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "env", label: ".env (normalised)" },
  { value: "docker", label: "Docker --env-file" },
  { value: "compose", label: "docker-compose environment:" },
  { value: "configmap", label: "Kubernetes ConfigMap" },
  { value: "secret", label: "Kubernetes Secret (base64)" },
  { value: "github", label: "GitHub Actions env:" },
  { value: "shell", label: "Shell export lines" },
];

function maskDeep(v: Value, key = ""): Value {
  if (Array.isArray(v)) return v.map((x) => maskDeep(x, key));
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, maskDeep(x, k)]));
  return looksSecret(key) && v !== null && v !== "" ? maskValue(String(v)) : v;
}

export function Tool() {
  const [remember, setRemember] = usePersisted<boolean>("data-convert:env-remember", false);
  const [saved, setSaved] = usePersisted<State>("data-convert:env", DEFAULT, remember);
  const [s, setLocal] = useState<State | null>(null);
  const state = s ?? saved;
  const set = (p: Partial<State>) => {
    const next = { ...state, ...p };
    setLocal(next);
    if (remember) setSaved(next);
  };
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [showCmp, setShowCmp] = useState(false);
  const [reveal, setReveal] = useState(false);

  const toggleRemember = (on: boolean) => {
    setRemember(on);
    if (!on) safeStorage.set("data-convert:env", "");
    else setSaved(state);
  };

  const view = useMemo(() => {
    if (!state.text.trim()) return null;
    if (state.text.length > 2_000_000) return { error: { message: "This is larger than a normal .env file (2 MB). Use the format converter for big data.", line: 1, column: 1 } };
    const pairsFor = (value: Value) => flatEnvPairs(value, { sep: state.sep || "__", keyCase: state.keyCase, sort: state.sort });
    if (state.dir === "env-to-json") {
      const r = envToValue(state.text, { nest: state.nest, infer: state.infer, keyCase: state.keyCase, sort: state.sort, expand: state.expand });
      if (!r.ok) return { error: r.error };
      const render = (mask: boolean): { text: string; warnings: string[] } => {
        const v = mask ? maskDeep(r.value) : r.value;
        if (state.out === "json") return { text: stringifyJson(v, "2"), warnings: [] };
        const flat = flatten(v, "__");
        const pairs: [string, string][] = Object.entries(flat).map(([k, x]) => [k, x === null ? "" : String(x)]);
        return exportEnv(pairs, state.out as EnvTarget);
      };
      return { real: render(false), masked: render(state.mask ? true : false), warnings: r.warnings, unresolved: r.unresolved, secrets: Object.keys(flatten(r.value, "__")).filter(looksSecret) };
    }
    const p = parseJson(state.text);
    if (!p.ok) return { error: p.error };
    const render = (mask: boolean) => {
      const v = mask ? maskDeep(p.value) : p.value;
      const { pairs, warnings } = pairsFor(v);
      const out = state.out === "json" ? "env" : state.out;
      const exported = out === "env" ? { text: pairs.map(([k, x]) => `${state.exportPrefix ? "export " : ""}${k}=${quoteEnvValue(x)}`).join("\n") + (pairs.length ? "\n" : ""), warnings: [] as string[] } : exportEnv(pairs, out as EnvTarget);
      return { text: exported.text, warnings: [...warnings, ...exported.warnings] };
    };
    return { real: render(false), masked: render(state.mask), warnings: p.warnings, unresolved: [], secrets: Object.keys(flatten(p.value, state.sep || "__")).filter(looksSecret) };
  }, [state]);

  const cmp = useMemo(() => (showCmp && a.trim() && b.trim() ? compareEnv(a, b) : null), [showCmp, a, b]);
  const example = useMemo(() => (state.dir === "env-to-json" && state.text.trim() ? makeExample(state.text) : null), [state.dir, state.text]);
  const val = (v: string | undefined, key: string) => (v === undefined ? "" : reveal || !looksSecret(key) ? v : maskValue(v));

  const toEnv = state.dir === "json-to-env";
  const shown = view && "real" in view && view.real ? (state.mask ? view.masked : view.real) : null;
  const outOptions = toEnv ? OUT_OPTIONS.filter((o) => o.value !== "json") : OUT_OPTIONS;
  const outValue: Out = toEnv && state.out === "json" ? "env" : state.out;

  return (
    <div className="dc-root">
      <div className="dc-msg" role="note">
        <strong>Handle secrets with care.</strong> Nothing is uploaded and no values are logged. {remember ? "Your input is being saved in this browser." : "Your input is not saved: it disappears when you close the tab."}
        <Toggle label="Remember my input on this device (off by default)" checked={remember} onChange={toggleRemember} />
      </div>
      <div className="dc-bar">
        <Select label="Direction" value={state.dir} options={[{ value: "env-to-json", label: ".env to JSON / other" }, { value: "json-to-env", label: "JSON to .env / other" }]} onChange={(v) => set({ dir: v as Direction, out: v === "json-to-env" && state.out === "json" ? "env" : state.out })} />
        <Select label="Output" value={outValue} options={outOptions} onChange={(v) => set({ out: v as Out })} />
        <Select label="Key case" value={state.keyCase} options={[{ value: "keep", label: "As written" }, { value: "upper", label: "UPPER_CASE" }, { value: "lower", label: "lower_case" }]} onChange={(v) => set({ keyCase: v as State["keyCase"] })} />
        {!toEnv ? (
          <Select label="Nest keys by" value={state.nest} options={[{ value: "", label: "Do not nest" }, { value: "__", label: "Double underscore __" }, { value: "_", label: "Underscore _" }]} onChange={(v) => set({ nest: v as State["nest"] })} />
        ) : (
          <Select label="Join nested keys with" value={state.sep} options={[{ value: "__", label: "__" }, { value: "_", label: "_" }, { value: ".", label: "." }]} onChange={(v) => set({ sep: v })} />
        )}
      </div>
      <div className="dc-options-grid" style={{ padding: 0 }}>
        {!toEnv && <Toggle label="Detect numbers and booleans" checked={state.infer} onChange={(v) => set({ infer: v })} />}
        {!toEnv && <Toggle label="Expand ${VARIABLES}" checked={state.expand} onChange={(v) => set({ expand: v })} />}
        {toEnv && <Toggle label="Add export prefix" checked={state.exportPrefix} onChange={(v) => set({ exportPrefix: v })} />}
        <Toggle label="Sort keys" checked={state.sort} onChange={(v) => set({ sort: v })} />
        <Toggle label="Mask secret values in the preview" checked={state.mask} onChange={(v) => set({ mask: v })} hint="Keys containing KEY, TOKEN, PASSWORD... are masked. Copy and Download still use the real values." />
      </div>

      <div className="dc-split">
        <Pane title={toEnv ? "JSON input" : ".env input"} value={state.text} onChange={(v) => set({ text: v })} taRef={taRef} accept=".env,.txt,.json,text/*" placeholder={toEnv ? "Paste a JSON object" : "Paste .env contents, or drop a file"} onSample={() => set({ text: toEnv ? SAMPLE_JSON : SAMPLE_ENV })} />
        <Pane
          title="Output"
          value={shown ? shown.text : ""}
          copyText={view && "real" in view && view.real ? view.real.text : ""}
          readOnly
          fileName={outValue === "json" ? "env.json" : outValue === "env" || outValue === "docker" ? ".env" : outValue === "shell" ? "env.sh" : "env.yaml"}
          mime="text/plain"
          placeholder="The converted result appears here"
        />
      </div>

      <div className="dc-root" aria-live="polite">
        {view && "error" in view && view.error && <IssueBox title={toEnv ? "JSON error" : ".env error"} issue={view.error} taRef={taRef} />}
        {view && "real" in view && view.real && (
          <>
            <Notes title="Notes" items={[...view.warnings, ...view.real.warnings]} />
            {view.unresolved && view.unresolved.length > 0 && (
              <div className="dc-msg is-error" role="alert">
                <strong>Unresolved references</strong>
                <ul>
                  {view.unresolved.map((u, i) => (
                    <li key={i}>
                      <code>{u.key}</code> refers to <code>{u.ref}</code> ({u.reason === "circular" ? "circular reference" : "not defined"})
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {view.secrets && view.secrets.length > 0 && <div className="dc-msg">Looks like secrets: {view.secrets.slice(0, 12).join(", ")}{view.secrets.length > 12 ? "..." : ""}. Avoid committing them.</div>}
          </>
        )}
        {!state.text.trim() && <p className="dc-note">Paste a .env file or JSON. Quotes, export, inline comments and multi-line values follow dotenv rules.</p>}
      </div>

      <details className="dc-options" onToggle={(e) => setShowCmp(e.currentTarget.open)}>
        <summary>Compare two .env files and make .env.example</summary>
        <div style={{ padding: "0 16px 16px", display: "grid", gap: 12 }}>
          <div className="dc-split">
            <Pane title="File A" value={a} onChange={setA} small accept=".env,.txt,text/*" />
            <Pane title="File B" value={b} onChange={setB} small accept=".env,.txt,text/*" />
          </div>
          <Toggle label="Reveal secret values in the comparison" checked={reveal} onChange={setReveal} />
          {cmp && !cmp.ok && <IssueBox title={`File ${cmp.which} error`} issue={cmp.error} />}
          {cmp && cmp.ok && (
            <div className="dc-table-wrap">
              <table className="dc-table">
                <thead>
                  <tr>
                    <th scope="col">Key</th>
                    <th scope="col">Status</th>
                    <th scope="col">A</th>
                    <th scope="col">B</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...cmp.diff.onlyA.map((k) => [k, "Only in A"]),
                    ...cmp.diff.onlyB.map((k) => [k, "Only in B"]),
                    ...cmp.diff.different.map((k) => [k, "Different"]),
                    ...cmp.diff.same.map((k) => [k, "Same"]),
                  ].map(([k, st]) => (
                    <tr key={k + st}>
                      <td className="dc-code">{k}</td>
                      <td>{st}</td>
                      <td className="dc-code">{val(cmp.valuesA[k], k)}</td>
                      <td className="dc-code">{val(cmp.valuesB[k], k)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {example && example.ok ? <Pane title=".env.example from the .env input (values blanked, comments kept)" value={example.text} readOnly small fileName=".env.example" /> : <p className="dc-note">Enter a .env file above (direction: .env to JSON) to generate a .env.example here.</p>}
        </div>
      </details>
    </div>
  );
}
