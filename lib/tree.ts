// Tree view helpers: flatten an AST into the visible rows of a lazily expanded tree, expand to a level,
// and search by key / value / path. Everything is iterative so very deep or very wide documents are fine.
import { stringifyNode, toJsonPath, type JNode, type PathSeg } from "./json.ts";

export interface TreeRow {
  node: JNode;
  depth: number;
  /** Property name, array index, or null for the root. */
  label: string | number | null;
  path: PathSeg[];
  childCount: number;
  open: boolean;
}

export const childCount = (n: JNode): number => (n.entries ? n.entries.length : n.items ? n.items.length : 0);
export const isContainer = (n: JNode): boolean => n.kind === "object" || n.kind === "array";

export interface TreeFilter {
  /** Nodes to keep (matches and their ancestors); null keeps every node. */
  shown: Set<JNode> | null;
  /** Ancestors of matches: shown open so the match is visible. */
  forced: Set<JNode>;
}

/** Visible rows. A row is open when the user expanded it or a filter forces it open. */
export function flattenTree(root: JNode, expanded: Set<JNode>, filter?: TreeFilter | null, maxRows = 1_000_000): TreeRow[] {
  const rows: TreeRow[] = [];
  const stack: { node: JNode; depth: number; label: string | number | null; path: PathSeg[] }[] = [{ node: root, depth: 0, label: null, path: [] }];
  while (stack.length && rows.length < maxRows) {
    const { node, depth, label, path } = stack.pop() as (typeof stack)[number];
    if (filter?.shown && !filter.shown.has(node)) continue;
    const container = isContainer(node);
    const open = container && (expanded.has(node) || (!!filter && filter.forced.has(node)));
    rows.push({ node, depth, label, path, childCount: childCount(node), open });
    if (!open) continue;
    if (node.items) {
      for (let i = node.items.length - 1; i >= 0; i--) stack.push({ node: node.items[i], depth: depth + 1, label: i, path: [...path, i] });
    } else if (node.entries) {
      for (let i = node.entries.length - 1; i >= 0; i--) {
        const e = node.entries[i];
        stack.push({ node: e.value, depth: depth + 1, label: e.key, path: [...path, e.key] });
      }
    }
  }
  return rows;
}

/** Containers shallower than `level` (root = depth 0). Stops at `cap` containers and reports it. */
export function expandToLevel(root: JNode, level: number, cap = 200_000): { set: Set<JNode>; capped: boolean } {
  const set = new Set<JNode>();
  const stack: { n: JNode; d: number }[] = [{ n: root, d: 0 }];
  while (stack.length) {
    const { n, d } = stack.pop() as { n: JNode; d: number };
    if (!isContainer(n) || d >= level) continue;
    if (set.size >= cap) return { set, capped: true };
    set.add(n);
    if (n.items) for (const c of n.items) stack.push({ n: c, d: d + 1 });
    else if (n.entries) for (const e of n.entries) stack.push({ n: e.value, d: d + 1 });
  }
  return { set, capped: false };
}

export interface SearchOptions {
  keys?: boolean;
  values?: boolean;
  paths?: boolean;
  maxMatches?: number;
}

export interface SearchResult {
  matches: Set<JNode>;
  filter: TreeFilter;
  count: number;
  truncated: boolean;
}

const scalarText = (n: JNode): string => {
  if (n.kind === "string") {
    try {
      return JSON.parse(n.raw as string) as string;
    } catch {
      return n.raw as string;
    }
  }
  return n.raw ?? "null";
};

export function searchTree(root: JNode, query: string, opts: SearchOptions = {}): SearchResult {
  const q = query.toLowerCase();
  const wantKeys = opts.keys !== false;
  const wantValues = opts.values !== false;
  const wantPaths = !!opts.paths;
  const max = opts.maxMatches ?? 10_000;
  const matches = new Set<JNode>();
  const shown = new Set<JNode>();
  const forced = new Set<JNode>();
  let truncated = false;
  if (!q) return { matches, filter: { shown, forced }, count: 0, truncated };

  const chain: JNode[] = [];
  const path: PathSeg[] = [];
  const stack: { n: JNode; d: number; label: PathSeg | null }[] = [{ n: root, d: 0, label: null }];
  while (stack.length) {
    const { n, d, label } = stack.pop() as { n: JNode; d: number; label: PathSeg | null };
    chain.length = d;
    path.length = d;
    chain.push(n);
    if (label !== null) path[d - 1] = label;
    let hit = false;
    if (wantKeys && typeof label === "string" && label.toLowerCase().includes(q)) hit = true;
    if (!hit && wantValues && !isContainer(n) && scalarText(n).toLowerCase().includes(q)) hit = true;
    if (!hit && wantPaths && label !== null && toJsonPath(path.slice(0, d)).toLowerCase().includes(q)) hit = true;
    if (hit) {
      if (matches.size >= max) {
        truncated = true;
        break;
      }
      matches.add(n);
      for (let i = 0; i < chain.length; i++) {
        shown.add(chain[i]);
        if (i < chain.length - 1) forced.add(chain[i]);
      }
    }
    if (n.items) for (let i = n.items.length - 1; i >= 0; i--) stack.push({ n: n.items[i], d: d + 1, label: i });
    else if (n.entries) for (let i = n.entries.length - 1; i >= 0; i--) stack.push({ n: n.entries[i].value, d: d + 1, label: n.entries[i].key });
  }
  return { matches, filter: { shown, forced }, count: matches.size, truncated };
}

/** Pretty JSON text of a node (exact number spelling kept). */
export function nodeText(n: JNode, indent = 2): string {
  return stringifyNode(n, { indent });
}

/** Short one-line preview for a collapsed row. */
export function preview(n: JNode, max = 120): string {
  if (n.kind === "object") return `{${childCount(n)}}`;
  if (n.kind === "array") return `[${childCount(n)}]`;
  const t = n.raw ?? "null";
  return t.length > max ? t.slice(0, max) + "…" : t;
}

/** Finds the node at a path (property names / array indexes); null when the path does not exist. */
export function nodeAtPath(root: JNode, path: PathSeg[]): JNode | null {
  let cur: JNode = root;
  for (const seg of path) {
    if (cur.items && /^\d+$/.test(String(seg))) {
      const n = cur.items[Number(seg)];
      if (!n) return null;
      cur = n;
    } else if (cur.entries) {
      let found: JNode | null = null;
      for (const e of cur.entries) if (e.key === String(seg)) found = e.value; // last duplicate wins, like JSON.parse
      if (!found) return null;
      cur = found;
    } else return null;
  }
  return cur;
}
