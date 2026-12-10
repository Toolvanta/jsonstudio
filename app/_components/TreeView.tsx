"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from "react";
import { useClipboard, useDebounced, useToast } from "#shared/ui";
import { toJsonPath, toPointer, type JNode, type PathSeg } from "../../lib/json";
import { pathForms } from "../../lib/paths";
import { expandToLevel, flattenTree, isContainer, nodeText, preview, searchTree, type TreeRow } from "../../lib/tree";

const ROW_H = 28;
const VIEW_H = 440;
const COMPACT_H = 300;
const EXPAND_ALL_NODE_LIMIT = 200_000;

export function TreeView({
  root,
  onPick,
  copyOnClick = true,
  compact = false,
}: {
  root: JNode;
  /** Called when a row is clicked or activated with Enter. */
  onPick?: (path: PathSeg[], node: JNode) => void;
  /** Copy the JSONPath of the clicked node (formatter). Off when a parent uses the pick to fill a query. */
  copyOnClick?: boolean;
  compact?: boolean;
}) {
  const [state, setState] = useState(() => ({ root, expanded: expandToLevel(root, 2).set }));
  let expanded = state.expanded;
  if (state.root !== root) {
    expanded = expandToLevel(root, 2).set;
    setState({ root, expanded });
  }
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"all" | "keys" | "values" | "paths">("all");
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [selected, setSelected] = useState<JNode | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [notice, setNotice] = useState("");
  const [level, setLevel] = useState("2");
  const [matchPos, setMatchPos] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const dq = useDebounced(query, 250);
  const { copy } = useClipboard();
  const { notify } = useToast();
  const viewH = compact ? COMPACT_H : VIEW_H;

  const search = useMemo(() => {
    if (!dq.trim()) return null;
    return searchTree(root, dq.trim(), { keys: scope === "all" || scope === "keys", values: scope === "all" || scope === "values", paths: scope === "paths" });
  }, [root, dq, scope]);
  const filter = useMemo(() => (search ? { shown: onlyMatches ? search.filter.shown : null, forced: search.filter.forced } : null), [search, onlyMatches]);
  const rows = useMemo(() => flattenTree(root, expanded, filter), [root, expanded, filter]);
  const matchRows = useMemo(() => (search ? rows.flatMap((r, i) => (search.matches.has(r.node) ? [i] : [])) : []), [rows, search]);
  const selectedIndex = selected ? rows.findIndex((r) => r.node === selected) : -1;
  const selectedRow = selectedIndex >= 0 ? rows[selectedIndex] : null;

  useEffect(() => setMatchPos(0), [search]);

  const setExpanded = (set: Set<JNode>) => setState({ root, expanded: set });
  const toggle = (n: JNode) => {
    const next = new Set(expanded);
    if (next.has(n)) next.delete(n);
    else next.add(n);
    setExpanded(next);
  };

  const scrollToIndex = useCallback((i: number) => {
    const el = scroller.current;
    if (!el) return;
    const top = i * ROW_H;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  }, []);

  const expandAll = () => {
    const r = expandToLevel(root, 1_000_000, EXPAND_ALL_NODE_LIMIT);
    setExpanded(r.set);
    setNotice(r.capped ? `Document is very large: expanded the first ${EXPAND_ALL_NODE_LIMIT.toLocaleString()} containers only.` : "");
  };

  const pick = (row: TreeRow) => {
    setSelected(row.node);
    onPick?.(row.path, row.node);
    if (copyOnClick) {
      const p = toJsonPath(row.path);
      void copy(p);
      notify(`Copied ${p}`, "success");
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (!rows.length) return;
    const i = selectedIndex < 0 ? 0 : selectedIndex;
    const go = (n: number) => {
      const j = Math.max(0, Math.min(rows.length - 1, n));
      setSelected(rows[j].node);
      scrollToIndex(j);
    };
    const r = rows[i];
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        go(selectedIndex < 0 ? 0 : i + 1);
        break;
      case "ArrowUp":
        e.preventDefault();
        go(i - 1);
        break;
      case "Home":
        e.preventDefault();
        go(0);
        break;
      case "End":
        e.preventDefault();
        go(rows.length - 1);
        break;
      case "ArrowRight":
        if (r && isContainer(r.node) && !r.open) {
          e.preventDefault();
          toggle(r.node);
        } else if (r?.open) {
          e.preventDefault();
          go(i + 1);
        }
        break;
      case "ArrowLeft":
        if (r?.open) {
          e.preventDefault();
          toggle(r.node);
        } else if (r) {
          for (let j = i - 1; j >= 0; j--) {
            if (rows[j].depth < r.depth) {
              e.preventDefault();
              go(j);
              break;
            }
          }
        }
        break;
      case "Enter":
      case " ":
        if (r) {
          e.preventDefault();
          pick(r);
        }
        break;
    }
  };

  const jumpMatch = (dir: 1 | -1) => {
    if (!matchRows.length) return;
    const n = (matchPos + dir + matchRows.length) % matchRows.length;
    setMatchPos(n);
    setSelected(rows[matchRows[n]].node);
    scrollToIndex(matchRows[n]);
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - 8);
  const last = Math.min(rows.length, first + Math.ceil(viewH / ROW_H) + 16);
  const visible: ReactElement[] = [];
  for (let i = first; i < last; i++) {
    const r = rows[i];
    const container = isContainer(r.node);
    const isMatch = !!search && search.matches.has(r.node);
    visible.push(
      <div
        key={i}
        id={`tv-${i}`}
        role="treeitem"
        aria-level={r.depth + 1}
        aria-expanded={container ? r.open : undefined}
        aria-selected={r.node === selected}
        className={`js-row${r.node === selected ? " is-selected" : ""}${isMatch ? " is-match" : ""}`}
        style={{ top: i * ROW_H, paddingLeft: 8 + r.depth * 18 }}
        onClick={() => pick(r)}
      >
        {container ? (
          <button
            type="button"
            tabIndex={-1}
            className="js-twisty"
            aria-label={r.open ? "Collapse" : "Expand"}
            onClick={(e) => {
              e.stopPropagation();
              toggle(r.node);
            }}
          >
            {r.open ? "▾" : "▸"}
          </button>
        ) : (
          <span className="js-twisty-gap" />
        )}
        {r.label !== null && (
          <>
            <span className={typeof r.label === "number" ? "js-index" : "js-key"}>{typeof r.label === "number" ? `[${r.label}]` : r.label}</span>
            <span aria-hidden="true">:</span>
          </>
        )}
        <span className="js-badge">{r.node.kind}</span>
        {container ? (
          <span className="js-count">
            {r.childCount} {r.node.kind === "array" ? (r.childCount === 1 ? "item" : "items") : r.childCount === 1 ? "key" : "keys"}
          </span>
        ) : (
          <span className={`js-v-${r.node.kind}`}>{preview(r.node)}</span>
        )}
      </div>,
    );
  }

  const forms = selectedRow ? pathForms(selectedRow.path) : null;
  const matchLabel = !search
    ? ""
    : search.count === 0
      ? "No matches"
      : `${matchRows.length ? `${matchPos + 1} of ` : ""}${search.count.toLocaleString()}${search.truncated ? "+" : ""} ${search.count === 1 ? "match" : "matches"}`;

  return (
    <div className="js-editor-wrap">
      <div className="js-tree-tools">
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={expandAll}>
          Expand all
        </button>
        <button
          type="button"
          className="tk-btn tk-btn-ghost tk-btn-sm"
          onClick={() => {
            setExpanded(new Set());
            setNotice("");
          }}
        >
          Collapse all
        </button>
        <label className="js-inline">
          To level
          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value);
              const r = expandToLevel(root, Number(e.target.value), EXPAND_ALL_NODE_LIMIT);
              setExpanded(r.set);
              setNotice(r.capped ? `Expanded the first ${EXPAND_ALL_NODE_LIMIT.toLocaleString()} containers only.` : "");
            }}
          >
            {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {!compact && (
          <>
            <label className="js-inline">
              <span className="tk-sr-only">Search tree</span>
              <input type="text" value={query} placeholder="Search key, value or path" onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label className="js-inline">
              In
              <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
                <option value="all">keys and values</option>
                <option value="keys">keys</option>
                <option value="values">values</option>
                <option value="paths">paths</option>
              </select>
            </label>
            <label className="js-check">
              <input type="checkbox" checked={onlyMatches} onChange={(e) => setOnlyMatches(e.target.checked)} />
              Show only matches
            </label>
            <span aria-live="polite" className="js-small">
              {matchLabel}
            </span>
            {search && search.count > 0 && (
              <>
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => jumpMatch(-1)}>
                  Prev match
                </button>
                <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => jumpMatch(1)}>
                  Next match
                </button>
              </>
            )}
          </>
        )}
      </div>
      {notice && <p className="js-small">{notice}</p>}
      <div
        ref={scroller}
        className="js-tree"
        role="tree"
        aria-label="JSON tree"
        tabIndex={0}
        aria-activedescendant={selectedIndex >= first && selectedIndex < last ? `tv-${selectedIndex}` : undefined}
        style={{ "--js-tree-h": `${viewH}px` } as CSSProperties}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        onKeyDown={onKey}
      >
        <div className="js-tree-inner" style={{ height: rows.length * ROW_H }}>
          {visible}
        </div>
      </div>
      {selectedRow && forms ? (
        <div className="js-selected" aria-live="polite">
          <span>
            Selected <code className="js-code">{forms.jsonpath}</code>
          </span>
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void copy(forms.jsonpath).then(() => notify("Copied JSONPath", "success"))}>
            Copy path
          </button>
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void copy(nodeText(selectedRow.node)).then(() => notify("Copied value", "success"))}>
            Copy value
          </button>
          {!compact && (
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => void copy(toPointer(selectedRow.path)).then(() => notify("Copied JSON Pointer", "success"))}>
              Copy pointer
            </button>
          )}
        </div>
      ) : (
        <p className="js-small">{compact ? "Click a node to insert its path." : "Click a node to copy its JSONPath. Arrow keys move, Right and Left expand and collapse, Enter copies."}</p>
      )}
    </div>
  );
}
