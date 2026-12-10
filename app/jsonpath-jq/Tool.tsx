"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CopyButton, ToastProvider, useClipboard, useHistory, useLocalState } from "#shared/ui";
import { lineCol, parseJson, type JNode, type PathSeg } from "../../lib/json";
import { WORKER_CHARS } from "../../lib/limits";
import { pathForms } from "../../lib/paths";
import { runQuery, type QueryLang, type QueryReq, type QueryRes } from "../../lib/ops-query";
import { nodeAtPath } from "../../lib/tree";
import { Busy } from "../_components/Busy";
import { Editor, type EditorHandle, type EditorMarker } from "../_components/Editor";
import { ErrorLine } from "../_components/ErrorLine";
import { readTextFile } from "../_components/files";
import { TreeView } from "../_components/TreeView";
import { UploadButton } from "../_components/UploadButton";
import { errMessage, isCancelled, useOp } from "../_components/useOp";
import { usePersistedText } from "../_components/usePersistedText";

const sizeOf = (r: QueryReq) => r.doc.length;

const QUERY_SAMPLE = `{
  "owner": { "name": "Ada", "email": "ada@example.com" },
  "items": [
    { "sku": "A-1", "qty": 2, "price": 9.5 },
    { "sku": "B-7", "qty": 1, "price": 24 },
    { "sku": "C-3", "qty": 5, "price": 12.25 }
  ]
}`;

const DEFAULT_EXPR: Record<QueryLang, string> = {
  jsonpath: "$.items[?(@.price > 10)].sku",
  jq: ".items[] | select(.price > 10) | .sku",
  jmespath: "items[?price > `10`].sku",
};

const CHEAT: Record<QueryLang, [string, string][]> = {
  jsonpath: [
    ["$.owner.name", "child by name"],
    ["$['owner']['name']", "bracket notation"],
    ["$.items[*].sku", "every array element"],
    ["$.items[0]", "first element"],
    ["$.items[-1]", "last element"],
    ["$.items[0:2]", "slice (start:end)"],
    ["$..price", "recursive descent: every price"],
    ["$.items[?(@.price > 10)]", "filter by value"],
    ["$.items[?(@.qty == 1 && @.price < 30)]", "filter with and / or"],
    ["$.items[?match(@.sku, 'A.*')]", "regular expression filter"],
    ["$.items.length()", "not supported: use jq or JMESPath for functions"],
  ],
  jq: [
    [".owner.name", "field"],
    [".items[]", "iterate array (multiple outputs)"],
    [".items[0], .items[-1]", "comma: several outputs"],
    [".items | map(.price)", "map over an array"],
    [".items[] | select(.price > 10)", "filter"],
    [".items | group_by(.qty) | map({qty: .[0].qty, n: length})", "group_by"],
    [".items | sort_by(.price) | reverse | .[0]", "sort and take"],
    ["[.items[].price] | add", "sum"],
    ["{sku: .items[0].sku, total: (.items | length)}", "build an object"],
    ['.items[] | "\\(.sku): \\(.price)"', "string interpolation"],
    [".items[] |= (.price += 1)", "update in place"],
    ["del(.items[0])", "delete"],
    ["to_entries | map(.key)", "keys of an object"],
    ["[.. | numbers]", "all numbers anywhere"],
  ],
  jmespath: [
    ["owner.name", "child"],
    ["items[*].sku", "project a field from every element"],
    ["items[0]", "index"],
    ["items[-1]", "last"],
    ["items[0:2]", "slice"],
    ["items[?price > `10`].sku", "filter (literals use backticks)"],
    ["items[?qty == `1`] | length(@)", "pipe into a function"],
    ["max(items[*].price)", "aggregate"],
    ["sort_by(items, &price)[*].sku", "sort by expression"],
    ["items[*].{id: sku, cost: price}", "multiselect hash"],
    ["keys(owner)", "object keys"],
  ],
};

const LANG_LABEL: Record<QueryLang, string> = { jsonpath: "JSONPath", jq: "jq", jmespath: "JMESPath" };

function QueryInner() {
  const [doc, setDoc, docLoaded] = usePersistedText("jsonstudio:query:doc");
  const [lang, setLang] = useLocalState<QueryLang>("jsonstudio:query:lang", "jsonpath");
  const [expr, setExpr] = useLocalState("jsonstudio:query:expr", DEFAULT_EXPR.jsonpath);
  const [raw, setRaw] = useLocalState("jsonstudio:query:raw", false);
  const [compact, setCompact] = useLocalState("jsonstudio:query:compact", false);
  const [slurp, setSlurp] = useLocalState("jsonstudio:query:slurp", false);
  const [argsText, setArgsText] = useLocalState("jsonstudio:query:args", "");
  const [res, setRes] = useState<QueryRes | null>(null);
  const [message, setMessage] = useState("");
  const history = useHistory<{ lang: QueryLang; expr: string }>("jsonstudio:query:history", 12);
  const { copy, copied } = useClipboard();
  const editor = useRef<EditorHandle>(null);
  const reqId = useRef(0);
  const { exec, busy, cancel, label } = useOp<QueryReq, QueryRes>(runQuery, () => new Worker(new URL("../../lib/query.worker.ts", import.meta.url)), sizeOf);

  // Shareable link: restore document and query from the URL hash when present.
  useEffect(() => {
    try {
      const h = window.location.hash.slice(1);
      if (!h) return;
      const p = JSON.parse(decodeURIComponent(h)) as { d?: string; q?: string; l?: QueryLang };
      if (typeof p.d === "string") setDoc(p.d);
      if (typeof p.q === "string") setExpr(p.q);
      if (p.l === "jq" || p.l === "jsonpath" || p.l === "jmespath") setLang(p.l);
    } catch {
      /* ignore a malformed hash */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const args = useMemo(() => {
    const out: Record<string, string> = {};
    for (const line of argsText.split("\n")) {
      const m = /^\s*\$?([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(line);
      if (m) out[m[1]] = m[2];
    }
    return out;
  }, [argsText]);

  const big = doc.length > WORKER_CHARS;

  const run = async () => {
    const id = ++reqId.current;
    setMessage("");
    if (!doc.trim() || !expr.trim()) {
      setRes(null);
      return;
    }
    try {
      const r = await exec({ doc, lang, expr, jq: { raw, compact, slurp, nullInput: false, args } });
      if (id === reqId.current) setRes(r);
    } catch (e) {
      if (!isCancelled(e)) setMessage(errMessage(e));
    }
  };

  useEffect(() => {
    if (!docLoaded || big) return;
    const t = setTimeout(() => void run(), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, expr, lang, raw, compact, slurp, args, docLoaded, big]);

  const root = useMemo<JNode | null>(() => {
    if (big || !doc.trim()) return null;
    const r = parseJson(doc);
    return r.ok ? r.node : null;
  }, [doc, big]);

  const markers = useMemo<EditorMarker[]>(() => {
    if (!root || !res?.ok || lang !== "jsonpath") return [];
    const out: EditorMarker[] = [];
    for (const it of res.items.slice(0, 300)) {
      const n = it.segments ? nodeAtPath(root, it.segments) : null;
      if (n) out.push({ line: lineCol(doc, n.start).line, kind: "hit" });
    }
    return out;
  }, [root, res, lang, doc]);

  const pick = (path: PathSeg[]) => {
    const f = pathForms(path);
    setExpr(lang === "jsonpath" ? f.jsonpath : lang === "jq" ? f.jq : f.jmespath);
  };

  const switchLang = (l: QueryLang) => {
    // Replace the expression only when it is still the untouched default of the previous language.
    if (expr === DEFAULT_EXPR[lang] || !expr.trim()) setExpr(DEFAULT_EXPR[l]);
    setLang(l);
  };

  const share = () => {
    const payload = encodeURIComponent(JSON.stringify({ d: doc.length < 2000 ? doc : undefined, q: expr, l: lang }));
    void copy(`${window.location.origin}${window.location.pathname}#${payload}`);
  };

  const saveHistory = () => {
    if (expr.trim() && res?.ok) history.add({ lang, expr });
  };

  const items = res?.ok ? res.items : [];
  const allText = items.map((i) => i.text).join("\n");

  return (
    <div className="js-root">
      <div className="js-two is-wide-left">
        <div className="js-editor-wrap">
          <div className="js-editor-head">
            <span className="js-editor-label">JSON document</span>
            <span className="js-bar">
              <UploadButton onFile={(f) => void readTextFile(f).then(setDoc, (e) => setMessage(errMessage(e)))} label="Upload" />
              <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setDoc(QUERY_SAMPLE)}>
                Load example
              </button>
            </span>
          </div>
          <Editor
            ref={editor}
            label="JSON document"
            value={doc}
            onChange={setDoc}
            height="380px"
            placeholder="Paste JSON (or JSON Lines) to query"
            onFile={(f) => void readTextFile(f).then(setDoc, (e) => setMessage(errMessage(e)))}
            markers={markers}
          />
          {res && !res.ok && res.kind === "doc" && <ErrorLine prefix="Document" error={res.error} onGo={() => editor.current?.goToOffset(res.error.offset)} />}
        </div>

        <div className="js-editor-wrap">
          <div className="js-seg" role="group" aria-label="Query language">
            {(["jsonpath", "jq", "jmespath"] as QueryLang[]).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => switchLang(l)}>
                {LANG_LABEL[l]}
              </button>
            ))}
          </div>
          <label className="js-editor-wrap">
            <span className="js-editor-label">{LANG_LABEL[lang]} expression</span>
            <input
              className="js-input"
              type="text"
              value={expr}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => setExpr(e.target.value)}
              onBlur={saveHistory}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void run();
                  saveHistory();
                }
              }}
              aria-describedby="q-status"
            />
          </label>
          {lang === "jq" && (
            <div className="js-bar">
              <label className="js-check"><input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} />-r raw strings</label>
              <label className="js-check"><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} />-c compact</label>
              <label className="js-check"><input type="checkbox" checked={slurp} onChange={(e) => setSlurp(e.target.checked)} />-s slurp</label>
            </div>
          )}
          {lang === "jq" && (
            <label className="js-editor-wrap">
              <span className="js-small">Variables, one per line as name=value, used as $name (like --arg)</span>
              <textarea className="js-input" rows={2} value={argsText} onChange={(e) => setArgsText(e.target.value)} placeholder="min=10" />
            </label>
          )}
          <div className="js-bar">
            <button type="button" className="tk-btn" onClick={() => { void run(); saveHistory(); }} disabled={busy}>Run</button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={share}>{copied ? "Link copied!" : "Copy share link"}</button>
            <CopyButton text={allText} label="Copy results" />
          </div>
          <Busy busy={busy} label={label} onCancel={cancel} />
          <div id="q-status" className="js-status" aria-live="polite">
            {message && <span className="js-bad">{message}</span>}
            {big && !res && <span className="js-small">Large document: press Run to query it in the background.</span>}
            {res?.ok && (
              <span className={res.matched ? "js-ok" : "js-small"}>
                {res.matched ? `${items.length.toLocaleString()}${res.truncated ? "+" : ""} result${items.length === 1 ? "" : "s"}` : lang === "jmespath" ? "No match (null)" : "No match: the query ran fine but found nothing."}
                {res.docs > 1 ? ` · ${res.docs} JSON Lines records` : ""}
              </span>
            )}
          </div>
          {res && !res.ok && res.kind === "query" && (
            <div className="js-notice is-error" role="alert">
              <p><strong>Query error:</strong> {res.message}</p>
              {res.offset !== null && (
                <pre className="js-caret">{expr}{"\n"}{" ".repeat(Math.min(res.offset, expr.length))}^</pre>
              )}
            </div>
          )}
          {res?.ok && res.truncated && <p className="js-small">Output limited to the first results.</p>}
          {res?.ok && items.length > 0 && (
            <ul className="js-list" aria-label="Results">
              {items.slice(0, 500).map((it, i) => (
                <li key={i}>
                  {it.path && <span className="js-path">{it.path}</span>}
                  <pre className="js-code" style={{ margin: 0, whiteSpace: "pre-wrap", flexBasis: "100%" }}>{it.text}</pre>
                </li>
              ))}
            </ul>
          )}
          {history.items.length > 0 && (
            <div className="js-editor-wrap">
              <span className="js-editor-label">Recent queries</span>
              <div className="js-hist">
                {history.items.map((h) => (
                  <button key={h.id} type="button" title={`${LANG_LABEL[h.data.lang]}: ${h.data.expr}`} onClick={() => { setLang(h.data.lang); setExpr(h.data.expr); }}>
                    {LANG_LABEL[h.data.lang]}: {h.data.expr}
                  </button>
                ))}
                <button type="button" onClick={history.clear}>Clear history</button>
              </div>
            </div>
          )}
        </div>
      </div>

      {root && (
        <details className="js-details js-panel">
          <summary>Pick a path from the document tree</summary>
          <TreeView root={root} compact copyOnClick={false} onPick={(p) => pick(p)} />
        </details>
      )}

      <details className="js-details js-panel">
        <summary>{LANG_LABEL[lang]} cheat sheet</summary>
        <ul className="js-cheat">
          {CHEAT[lang].map(([code, note]) => (
            <li key={code}>
              <button type="button" onClick={() => setExpr(code)} title="Use this expression">
                <code>{code}</code>
              </button>
              <span>{note}</span>
            </li>
          ))}
        </ul>
        {lang === "jq" && <p className="js-small">This jq runs in your browser with no download. It covers common filters and builtins; def, foreach, label and date functions are not supported.</p>}
        {lang === "jsonpath" && <p className="js-small">JSONPath follows RFC 9535. Script expressions such as [(@.length-1)] are rejected, never executed.</p>}
      </details>
    </div>
  );
}

export function Tool() {
  return (
    <ToastProvider>
      <QueryInner />
    </ToastProvider>
  );
}
