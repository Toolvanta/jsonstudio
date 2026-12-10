"use client";

import { useMemo, useRef, useState } from "react";
import { Select, Toggle, useDebounced } from "#shared/ui";
import { escapeText, formatXml, minifyXml, parseXmlTree, unescapeEntities, wrapCdata, xmlToValue, type XElement, type XNode } from "../../lib/dc/xml";
import { stringifyJson } from "../../lib/dc/json";
import { parseNamespaceTable, runXPath, suggestNamespaces } from "../../lib/dc/xpath";
import type { WorkRequest, WorkResponse } from "../../lib/dc/work";
import { BusyBar, IssueBox, Notes, Pane, useCompute, usePersisted } from "../_components/kit";

type XmlReq = Extract<WorkRequest, { op: "xml" }>;
function runXmlLocal(r: XmlReq): Extract<WorkResponse, { op: "xml" }> {
  if (r.mode === "json") {
    const p = xmlToValue(r.text);
    return { op: "xml", result: p.ok ? { ok: true, text: stringifyJson(p.value, "2"), warnings: p.warnings } : p };
  }
  return { op: "xml", result: r.mode === "format" ? formatXml(r.text, r.options) : minifyXml(r.text, r.options) };
}

type State = { text: string; mode: "format" | "minify"; indent: "2" | "4" | "tab"; sortAttributes: boolean; keepComments: boolean; xpath: string; ns: string };

const DEFAULT: State = { text: "", mode: "format", indent: "2", sortAttributes: false, keepComments: true, xpath: "", ns: "" };

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns="http://example.com/books" xmlns:meta="http://example.com/meta">
<book id="b1" lang="en"><title>Dune</title><price currency="USD">9.99</price><meta:tag>scifi</meta:tag></book>
<book id="b2" lang="fr"><title>Le Petit Prince</title><price currency="EUR">7.50</price></book>
<!-- more books later -->
</catalog>`;

const MAX_TREE_NODES = 1500;

function TreeNode({ node, depth, budget }: { node: XNode; depth: number; budget: { left: number } }) {
  if (budget.left <= 0) return null;
  budget.left--;
  if (node.type === "text") return node.text.trim() ? <li>{node.text.trim().slice(0, 200)}</li> : null;
  if (node.type === "cdata") return <li>{`<![CDATA[${node.text.slice(0, 120)}]]>`}</li>;
  if (node.type === "comment") return <li className="dc-tree-attr">{`<!--${node.text.slice(0, 120)}-->`}</li>;
  if (node.type !== "element") return null;
  const el: XElement = node;
  const attrs = el.attrs.map(([k, v]) => `${k}="${v}"`).join(" ");
  const label = (
    <>
      {`<${el.name}`}
      {attrs && <span className="dc-tree-attr"> {attrs}</span>}
      {el.children.length ? ">" : "/>"}
    </>
  );
  if (!el.children.length) return <li>{label}</li>;
  return (
    <li>
      <details open={depth < 2}>
        <summary>{label}</summary>
        <ul>
          {el.children.map((c, i) => (
            <TreeNode key={i} node={c} depth={depth + 1} budget={budget} />
          ))}
        </ul>
      </details>
    </li>
  );
}

export function Tool() {
  const [s, setS] = usePersisted<State>("data-convert:xml", DEFAULT);
  const [helper, setHelper] = useState("");
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const set = (p: Partial<State>) => setS({ ...s, ...p });

  const fmtReq = useMemo<XmlReq | null>(
    () => (s.text.trim() ? { op: "xml", text: s.text, mode: s.mode, options: { indent: s.indent, sortAttributes: s.sortAttributes, keepComments: s.keepComments } } : null),
    [s.text, s.mode, s.indent, s.sortAttributes, s.keepComments],
  );
  const jsonReq = useMemo<XmlReq | null>(() => (s.text.trim() ? { op: "xml", text: s.text, mode: "json", options: {} } : null), [s.text]);
  const fmt = useCompute(fmtReq, s.text.length, runXmlLocal);
  const json = useCompute(jsonReq, s.text.length, runXmlLocal);
  const result = fmt.res && fmt.res.op === "xml" ? fmt.res.result : null;
  const jsonResult = json.res && json.res.op === "xml" ? json.res.result : null;

  const small = s.text.length <= 1_000_000;
  const tree = useMemo(() => (small && s.text.trim() ? parseXmlTree(s.text) : null), [small, s.text]);
  const declared = tree && tree.ok ? tree.doc.namespaces : null;

  const xpathExpr = useDebounced(s.xpath, 250);
  const xpath = useMemo(() => {
    if (!xpathExpr.trim() || !s.text.trim() || typeof DOMParser === "undefined" || !small) return null;
    return runXPath(s.text, xpathExpr, parseNamespaceTable(s.ns));
  }, [xpathExpr, s.text, s.ns, small]);

  const outExt = s.mode === "minify" ? "min.xml" : "xml";
  const budget = { left: MAX_TREE_NODES };

  return (
    <div className="dc-root">
      <div className="dc-bar">
        <Select label="Action" value={s.mode} options={[{ value: "format", label: "Pretty-print" }, { value: "minify", label: "Minify" }]} onChange={(v) => set({ mode: v as State["mode"] })} />
        {s.mode === "format" && <Select label="Indent" value={s.indent} options={[{ value: "2", label: "2 spaces" }, { value: "4", label: "4 spaces" }, { value: "tab", label: "Tab" }]} onChange={(v) => set({ indent: v as State["indent"] })} />}
        <Toggle label="Sort attributes" checked={s.sortAttributes} onChange={(v) => set({ sortAttributes: v })} />
        <Toggle label="Keep comments" checked={s.keepComments} onChange={(v) => set({ keepComments: v })} />
      </div>
      <BusyBar busy={fmt.busy || json.busy} progress={fmt.progress ?? json.progress} onCancel={() => (fmt.busy ? fmt.cancel() : json.cancel())} />

      <div className="dc-split">
        <Pane title="XML input" value={s.text} onChange={(v) => set({ text: v })} taRef={taRef} accept=".xml,.xsd,.svg,.rss,.atom,.txt,text/*,application/xml" placeholder="Paste XML, or drop a file" onSample={() => set({ text: SAMPLE })} />
        <Pane title={s.mode === "minify" ? "Minified XML" : "Formatted XML"} value={result && result.ok ? result.text : ""} readOnly fileName={`output.${outExt}`} mime="application/xml" placeholder="The result appears here" />
      </div>

      <div className="dc-root" aria-live="polite">
        {fmt.error && <div className="dc-msg is-error">{fmt.error}</div>}
        {result && !result.ok && <IssueBox title="XML is not well-formed" issue={result.error} taRef={taRef} />}
        {result && result.ok && (
          <div className="dc-msg is-ok" role="status">
            <strong>Well-formed XML.</strong> Only well-formedness is checked: validating against an XSD or DTD needs a schema engine that is too large to ship in a browser tool, and DOCTYPEs or external entities are never loaded.
          </div>
        )}
        {result && result.ok && <Notes title="Notes" items={result.warnings} />}
        {!s.text.trim() && <p className="dc-note">Paste XML to format it, check it and run XPath queries. Nothing leaves your browser.</p>}
      </div>

      <details className="dc-options" open>
        <summary>XPath tester (XPath 1.0, your browser&apos;s native engine)</summary>
        <div className="dc-options-grid" style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
          <label className="tk-field">
            <span className="tk-field-label">XPath expression</span>
            <span className="tk-field-control">
              <input type="text" value={s.xpath} onChange={(e) => set({ xpath: e.target.value })} placeholder="//book[@lang='en']/title/text()" spellCheck={false} autoComplete="off" />
            </span>
          </label>
          <label className="tk-field">
            <span className="tk-field-label">Namespace prefixes (one prefix=uri per line)</span>
            <textarea className="dc-area dc-small-area" value={s.ns} onChange={(e) => set({ ns: e.target.value })} spellCheck={false} placeholder={"d=http://example.com/books"} aria-label="Namespace prefixes" />
            <span className="tk-field-hint">XPath 1.0 cannot match a default namespace by plain name: map a prefix and write //d:book.</span>
          </label>
          {declared && Object.keys(declared).length > 0 && (
            <div className="dc-actions">
              <button
                type="button"
                className="tk-btn tk-btn-ghost tk-btn-sm"
                onClick={() =>
                  set({
                    ns: Object.entries(suggestNamespaces(declared))
                      .map(([p, u]) => `${p}=${u}`)
                      .join("\n"),
                  })
                }
              >
                Fill from the document ({Object.keys(declared).length} found)
              </button>
            </div>
          )}
          {!small && <div className="dc-msg">XPath and the tree are available for inputs up to 1 MB.</div>}
          {xpath && !xpath.ok && (
            <div className="dc-msg is-error" role="alert">
              {xpath.message}
            </div>
          )}
          {xpath && xpath.ok && (
            <div role="status">
              <p>
                <strong>
                  {xpath.resultType === "nodes" ? `${xpath.count} node${xpath.count === 1 ? "" : "s"}` : `${xpath.resultType} result`}
                </strong>
                {xpath.hint && <span className="dc-msg-hint dc-note">{xpath.hint}</span>}
              </p>
              {xpath.items.length > 0 && (
                <div className="dc-table-wrap">
                  <table className="dc-table">
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        <th scope="col">Type</th>
                        <th scope="col">Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {xpath.items.map((it, i) => (
                        <tr key={i}>
                          <td>{i + 1}</td>
                          <td>{it.kind}</td>
                          <td className="dc-code">{it.text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </details>

      {tree && tree.ok && (
        <details className="dc-options">
          <summary>Tree view</summary>
          <div style={{ padding: "0 16px 16px" }}>
            <ul className="dc-tree" aria-label="XML tree">
              <TreeNode node={tree.doc.root} depth={0} budget={budget} />
            </ul>
            {budget.left <= 0 && <p className="dc-note">The tree shows the first {MAX_TREE_NODES.toLocaleString("en-US")} nodes only.</p>}
          </div>
        </details>
      )}

      <details className="dc-options">
        <summary>XML to JSON preview</summary>
        <div style={{ padding: "0 16px 16px" }}>
          {jsonResult && jsonResult.ok ? <Pane title="JSON (attributes use @_, text uses #text)" value={jsonResult.text} readOnly fileName="data.json" mime="application/json" small /> : <p className="dc-note">Enter well-formed XML to see the JSON form. Use the home page converter for more options.</p>}
        </div>
      </details>

      <details className="dc-options">
        <summary>Escape, unescape and CDATA helper</summary>
        <div style={{ padding: "0 16px 16px", display: "grid", gap: 8 }}>
          <Pane title="Text" value={helper} onChange={setHelper} small />
          <div className="dc-actions">
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setHelper(escapeText(helper))}>
              Escape &amp; &lt; &gt;
            </button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setHelper(unescapeEntities(helper))}>
              Unescape entities
            </button>
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => setHelper(wrapCdata(helper))}>
              Wrap in CDATA
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
