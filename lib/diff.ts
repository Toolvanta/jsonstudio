// Structural JSON diff (path based), RFC 6902 JSON Patch, RFC 7386 JSON Merge Patch and a text line diff.
import { fromPointer, JsonNum, stringifyValue, toJsonPath, toPointer, type JValue, type PathSeg } from "./json.ts";

export interface DiffOptions {
  /** Match array elements by this key (e.g. "id") instead of by index. */
  arrayKey?: string;
  /** Glob list: `users.*.updatedAt`, `**.meta`, `$.a.b[0]` (dots or brackets; `*` one segment, `**` any depth). */
  ignorePaths?: string[];
  caseInsensitive?: boolean;
  /** Treat 1 and 1.0 (and 1e0) as equal. Default true. Needs numbers as JsonNum to matter when false. */
  looseNumbers?: boolean;
  /** Report object key order differences as changes. Default false (key order ignored). */
  keyOrder?: boolean;
}

export type ChangeOp = "add" | "remove" | "replace";

export interface Change {
  op: ChangeOp;
  /** Display path, e.g. $.users[2].email or $.users[id=7].email */
  path: string;
  leftPath: PathSeg[] | null;
  rightPath: PathSeg[] | null;
  left?: JValue;
  right?: JValue;
  note?: string;
}

export interface DiffResult {
  changes: Change[];
  added: number;
  removed: number;
  changed: number;
  equal: boolean;
  hints: string[];
}

const isObj = (v: JValue): v is { [k: string]: JValue } =>
  typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof JsonNum);

export function deepEqual(a: JValue, b: JValue): boolean {
  if (a === b) return true;
  if (a instanceof JsonNum || b instanceof JsonNum) {
    const x = a instanceof JsonNum ? a.raw : a;
    const y = b instanceof JsonNum ? b.raw : b;
    if (typeof x === "string" && typeof y === "string" && a instanceof JsonNum && b instanceof JsonNum) return x === y;
    return false;
  }
  if (typeof a === "bigint" || typeof b === "bigint") return typeof a === "bigint" && typeof b === "bigint" ? a === b : false;
  if (typeof a === "number" && typeof b === "number") return a === b;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

function globToRegex(glob: string): RegExp {
  let g = glob.trim();
  g = g.replace(/^\$\.?/, "");
  g = g.replace(/\[(\d+|\*)\]/g, ".$1").replace(/\[['"]([^'"]*)['"]\]/g, ".$1");
  g = g.replace(/^\./, "");
  const re = g
    .split(".")
    .map((seg) => (seg === "**" ? "\u0000" : seg.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^.]*")))
    .join("\\.")
    .replace(/\\\.?\u0000\\\.?/g, "(?:.*\\.)?")
    .replace(/\u0000/g, ".*");
  return new RegExp(`^${re}$`);
}

function lenientNumberEq(a: JValue, b: JValue): boolean | null {
  const na = a instanceof JsonNum ? numOf(a.raw) : typeof a === "number" || typeof a === "bigint" ? a : null;
  const nb = b instanceof JsonNum ? numOf(b.raw) : typeof b === "number" || typeof b === "bigint" ? b : null;
  if (na === null || nb === null) return null;
  if (typeof na === "bigint" || typeof nb === "bigint") {
    if (typeof na === "bigint" && typeof nb === "bigint") return na === nb;
    return Number(na) === Number(nb);
  }
  return na === nb;
}

function numOf(raw: string): number | bigint {
  if (/^-?\d+$/.test(raw)) {
    const n = Number(raw);
    return Number.isSafeInteger(n) ? n : BigInt(raw);
  }
  return Number(raw);
}

function pathLabel(path: PathSeg[], labels: Map<number, string>): string {
  // labels: depth index -> replacement text for array segments matched by key
  let s = "$";
  path.forEach((p, i) => {
    const l = labels.get(i);
    if (l !== undefined) s += `[${l}]`;
    else s += toJsonPath([p]).slice(1);
  });
  return s;
}

const MAX_DEPTH = 1500;

export function diffValues(a: JValue, b: JValue, options: DiffOptions = {}): DiffResult {
  const loose = options.looseNumbers !== false;
  const ci = !!options.caseInsensitive;
  const ignore = (options.ignorePaths ?? []).filter((s) => s.trim()).map(globToRegex);
  const changes: Change[] = [];
  const hints: string[] = [];

  const ignored = (path: PathSeg[]) => ignore.length > 0 && ignore.some((r) => r.test(path.join(".")));

  const scalarEq = (x: JValue, y: JValue): boolean => {
    if (ci && typeof x === "string" && typeof y === "string") return x.toLowerCase() === y.toLowerCase();
    if (loose) {
      const n = lenientNumberEq(x, y);
      if (n !== null) return n;
    }
    return deepEqual(x, y);
  };

  const push = (op: ChangeOp, lp: PathSeg[] | null, rp: PathSeg[] | null, labels: Map<number, string>, left?: JValue, right?: JValue, note?: string) => {
    const p = (rp ?? lp)!;
    const path = labels.size ? pathLabel(p, labels) : toJsonPath(p);
    changes.push({ op, path, leftPath: lp, rightPath: rp, left, right, note });
  };

  const walk = (x: JValue, y: JValue, lp: PathSeg[], rp: PathSeg[], labels: Map<number, string>, depth: number) => {
    if (ignored(rp)) return;
    if (depth > MAX_DEPTH) {
      if (!deepEqual(x, y)) push("replace", lp, rp, labels, x, y, "nested too deeply to compare in detail");
      return;
    }
    if (isObj(x) && isObj(y)) {
      const kx = Object.keys(x);
      const ky = Object.keys(y);
      for (const k of kx) {
        const lpp = [...lp, k];
        if (!Object.prototype.hasOwnProperty.call(y, k)) {
          if (!ignored(lpp)) push("remove", lpp, null, labels, x[k]);
        } else walk(x[k], y[k], lpp, [...rp, k], labels, depth + 1);
      }
      for (const k of ky) {
        if (!Object.prototype.hasOwnProperty.call(x, k)) {
          const rpp = [...rp, k];
          if (!ignored(rpp)) push("add", null, rpp, labels, undefined, y[k]);
        }
      }
      if (options.keyOrder && kx.length === ky.length) {
        const common = kx.filter((k) => Object.prototype.hasOwnProperty.call(y, k));
        const commonY = ky.filter((k) => Object.prototype.hasOwnProperty.call(x, k));
        if (common.join("\u0000") !== commonY.join("\u0000")) push("replace", lp, rp, labels, kx as JValue, ky as JValue, "key order differs");
      }
      return;
    }
    if (Array.isArray(x) && Array.isArray(y)) {
      const key = options.arrayKey?.trim();
      if (key) {
        const idKey = (v: JValue): string | null => (isObj(v) && Object.prototype.hasOwnProperty.call(v, key) ? stringifyValue(v[key], 0) : null);
        const rightByKey = new Map<string, number>();
        y.forEach((v, i) => {
          const k = idKey(v);
          if (k !== null && !rightByKey.has(k)) rightByKey.set(k, i);
        });
        const usedRight = new Set<number>();
        const unkeyedRight = y.map((_, i) => i).filter((i) => idKey(y[i]) === null);
        let unkeyedCursor = 0;
        x.forEach((v, i) => {
          const k = idKey(v);
          let j: number | undefined;
          let label: string;
          if (k !== null) {
            j = rightByKey.get(k);
            label = `${key}=${k.replace(/^"|"$/g, "")}`;
          } else {
            j = unkeyedRight[unkeyedCursor++];
            label = String(i);
          }
          if (j === undefined || usedRight.has(j)) {
            if (!ignored([...lp, i])) push("remove", [...lp, i], null, new Map(labels).set(lp.length, label), v);
            return;
          }
          usedRight.add(j);
          walk(v, y[j], [...lp, i], [...rp, j], new Map(labels).set(rp.length, label), depth + 1);
        });
        y.forEach((v, j) => {
          if (usedRight.has(j)) return;
          const k = idKey(v);
          const label = k !== null ? `${key}=${k.replace(/^"|"$/g, "")}` : String(j);
          if (!ignored([...rp, j])) push("add", null, [...rp, j], new Map(labels).set(rp.length, label), undefined, v);
        });
      } else {
        const n = Math.min(x.length, y.length);
        const before = changes.length;
        for (let i = 0; i < n; i++) walk(x[i], y[i], [...lp, i], [...rp, i], labels, depth + 1);
        for (let i = n; i < x.length; i++) if (!ignored([...lp, i])) push("remove", [...lp, i], null, labels, x[i]);
        for (let i = n; i < y.length; i++) if (!ignored([...rp, i])) push("add", null, [...rp, i], labels, undefined, y[i]);
        const arrChanges = changes.length - before;
        if (arrChanges >= 3 && x.length > 1 && x.every(isObj) && y.every(isObj)) {
          const cand = suggestArrayKey(x, y);
          if (cand && !hints.some((h) => h.includes(`"${cand}"`))) {
            hints.push(`The array at ${toJsonPath(lp)} changed in ${arrChanges} places by position. If items moved, match by "${cand}" to see the real differences.`);
          }
        }
      }
      return;
    }
    if (isObj(x) || isObj(y) || Array.isArray(x) || Array.isArray(y)) {
      push("replace", lp, rp, labels, x, y, "type changed");
      return;
    }
    if (!scalarEq(x, y)) push("replace", lp, rp, labels, x, y);
  };

  walk(a, b, [], [], new Map(), 0);
  const added = changes.filter((c) => c.op === "add").length;
  const removed = changes.filter((c) => c.op === "remove").length;
  const changed = changes.length - added - removed;
  return { changes, added, removed, changed, equal: changes.length === 0, hints };
}

/** A key present and unique in every object of both arrays (id, _id, key, uuid, name, ...). */
export function suggestArrayKey(a: JValue[], b: JValue[]): string | null {
  const all = [...a, ...b].filter(isObj);
  if (all.length < 2) return null;
  for (const cand of ["id", "_id", "uuid", "key", "sku", "name", "slug", "code"]) {
    if (!all.every((o) => Object.prototype.hasOwnProperty.call(o, cand))) continue;
    const uniq = (arr: JValue[]) => new Set(arr.filter(isObj).map((o) => stringifyValue(o[cand], 0))).size === arr.length;
    if (uniq(a) && uniq(b)) return cand;
  }
  return null;
}

/** Find the first array of objects anywhere in a document and suggest a matching key. */
export function findSuggestedKey(a: JValue, b: JValue): string | null {
  const walkK = (x: JValue, y: JValue, depth: number): string | null => {
    if (depth > 20) return null;
    if (Array.isArray(x) && Array.isArray(y)) return suggestArrayKey(x, y);
    if (isObj(x) && isObj(y)) {
      for (const k of Object.keys(x)) {
        if (Object.prototype.hasOwnProperty.call(y, k)) {
          const r = walkK(x[k], y[k], depth + 1);
          if (r) return r;
        }
      }
    }
    return null;
  };
  return walkK(a, b, 0);
}

export function textReport(result: DiffResult): string {
  if (result.equal) return "No differences.";
  const fmt = (v: JValue | undefined) => (v === undefined ? "" : stringifyValue(v, 0));
  const lines = [`${result.changes.length} difference(s): ${result.added} added, ${result.removed} removed, ${result.changed} changed`, ""];
  for (const c of result.changes) {
    if (c.op === "add") lines.push(`+ ${c.path}: ${fmt(c.right)}`);
    else if (c.op === "remove") lines.push(`- ${c.path}: ${fmt(c.left)}`);
    else lines.push(`~ ${c.path}: ${fmt(c.left)} -> ${fmt(c.right)}${c.note ? ` (${c.note})` : ""}`);
  }
  return lines.join("\n");
}

/* ---------- RFC 6902 JSON Patch ---------- */

export interface PatchOp {
  op: "add" | "remove" | "replace" | "move" | "copy" | "test";
  path: string;
  value?: JValue;
  from?: string;
}

export function makePatch(a: JValue, b: JValue): PatchOp[] {
  const ops: PatchOp[] = [];
  const rec = (x: JValue, y: JValue, path: PathSeg[]) => {
    if (deepEqual(x, y)) return;
    if (isObj(x) && isObj(y)) {
      for (const k of Object.keys(x)) if (!Object.prototype.hasOwnProperty.call(y, k)) ops.push({ op: "remove", path: toPointer([...path, k]) });
      for (const k of Object.keys(x)) if (Object.prototype.hasOwnProperty.call(y, k)) rec(x[k], y[k], [...path, k]);
      for (const k of Object.keys(y)) if (!Object.prototype.hasOwnProperty.call(x, k)) ops.push({ op: "add", path: toPointer([...path, k]), value: y[k] });
      return;
    }
    if (Array.isArray(x) && Array.isArray(y)) {
      const n = Math.min(x.length, y.length);
      for (let i = 0; i < n; i++) rec(x[i], y[i], [...path, i]);
      for (let i = x.length - 1; i >= n; i--) ops.push({ op: "remove", path: toPointer([...path, i]) });
      for (let i = n; i < y.length; i++) ops.push({ op: "add", path: toPointer([...path, i]), value: y[i] });
      return;
    }
    ops.push({ op: "replace", path: toPointer(path), value: y });
  };
  rec(a, b, []);
  return ops;
}

export function cloneValue(v: JValue): JValue {
  if (v === null || typeof v !== "object") return v;
  if (v instanceof JsonNum) return new JsonNum(v.raw);
  if (Array.isArray(v)) return v.map(cloneValue);
  const o: { [k: string]: JValue } = {};
  for (const k of Object.keys(v)) {
    if (k === "__proto__") Object.defineProperty(o, k, { value: cloneValue(v[k]), enumerable: true, writable: true, configurable: true });
    else o[k] = cloneValue(v[k]);
  }
  return o;
}

function resolveParent(doc: JValue, segs: string[]): { parent: JValue; key: string } {
  let cur = doc;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i];
    if (Array.isArray(cur)) {
      const idx = Number(s);
      if (!/^\d+$/.test(s) || idx >= cur.length) throw new Error(`path /${segs.slice(0, i + 1).join("/")} does not exist`);
      cur = cur[idx];
    } else if (isObj(cur) && Object.prototype.hasOwnProperty.call(cur, s)) cur = cur[s];
    else throw new Error(`path /${segs.slice(0, i + 1).join("/")} does not exist`);
  }
  return { parent: cur, key: segs[segs.length - 1] };
}

function getAt(doc: JValue, ptr: string): JValue {
  let cur = doc;
  for (const s of fromPointer(ptr)) {
    if (Array.isArray(cur) && /^\d+$/.test(s) && Number(s) < cur.length) cur = cur[Number(s)];
    else if (isObj(cur) && Object.prototype.hasOwnProperty.call(cur, s)) cur = cur[s];
    else throw new Error(`path ${ptr} does not exist`);
  }
  return cur;
}

export function applyPatch(doc: JValue, patch: PatchOp[]): { ok: true; value: JValue } | { ok: false; message: string } {
  let root = cloneValue(doc);
  try {
    patch.forEach((op, index) => {
      const fail = (m: string): never => {
        throw new Error(`Operation ${index + 1} (${op.op} ${op.path}): ${m}`);
      };
      const setOrAdd = (path: string, value: JValue, mode: "add" | "replace") => {
        const segs = fromPointer(path);
        if (!segs.length) {
          root = cloneValue(value);
          return;
        }
        const { parent, key } = resolveParent(root, segs);
        if (Array.isArray(parent)) {
          if (mode === "add") {
            if (key === "-") parent.push(cloneValue(value));
            else {
              const i = Number(key);
              if (!/^\d+$/.test(key) || i > parent.length) fail(`index ${key} is out of range`);
              parent.splice(i, 0, cloneValue(value));
            }
          } else {
            const i = Number(key);
            if (!/^\d+$/.test(key) || i >= parent.length) fail(`index ${key} is out of range`);
            parent[i] = cloneValue(value);
          }
        } else if (isObj(parent)) {
          if (mode === "replace" && !Object.prototype.hasOwnProperty.call(parent, key)) fail("target does not exist");
          Object.defineProperty(parent, key, { value: cloneValue(value), enumerable: true, writable: true, configurable: true });
        } else fail("parent is not an object or array");
      };
      const remove = (path: string): JValue => {
        const segs = fromPointer(path);
        if (!segs.length) fail("cannot remove the document root");
        const { parent, key } = resolveParent(root, segs);
        if (Array.isArray(parent)) {
          const i = Number(key);
          if (!/^\d+$/.test(key) || i >= parent.length) fail(`index ${key} is out of range`);
          return parent.splice(i, 1)[0];
        }
        if (isObj(parent) && Object.prototype.hasOwnProperty.call(parent, key)) {
          const v = parent[key];
          // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
          delete parent[key];
          return v;
        }
        return fail("target does not exist");
      };
      switch (op.op) {
        case "add":
          if (!("value" in op)) fail("missing value");
          setOrAdd(op.path, op.value as JValue, "add");
          break;
        case "replace":
          if (!("value" in op)) fail("missing value");
          setOrAdd(op.path, op.value as JValue, "replace");
          break;
        case "remove":
          remove(op.path);
          break;
        case "move": {
          if (op.from === undefined) fail("missing from");
          const v = remove(op.from as string);
          setOrAdd(op.path, v, "add");
          break;
        }
        case "copy": {
          if (op.from === undefined) fail("missing from");
          setOrAdd(op.path, cloneValue(getAt(root, op.from as string)), "add");
          break;
        }
        case "test":
          if (!deepEqual(getAt(root, op.path), op.value as JValue)) fail("test failed: value differs");
          break;
        default:
          fail(`unknown operation "${String((op as PatchOp).op)}"`);
      }
    });
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true, value: root };
}

/* ---------- RFC 7386 JSON Merge Patch ---------- */

export function makeMergePatch(a: JValue, b: JValue): JValue {
  if (!isObj(a) || !isObj(b)) return cloneValue(b);
  const out: { [k: string]: JValue } = {};
  for (const k of Object.keys(a)) if (!Object.prototype.hasOwnProperty.call(b, k)) out[k] = null;
  for (const k of Object.keys(b)) {
    if (!Object.prototype.hasOwnProperty.call(a, k)) out[k] = cloneValue(b[k]);
    else if (!deepEqual(a[k], b[k])) out[k] = isObj(a[k]) && isObj(b[k]) ? makeMergePatch(a[k], b[k]) : cloneValue(b[k]);
  }
  return out;
}

export function applyMergePatch(target: JValue, patch: JValue): JValue {
  if (!isObj(patch)) return cloneValue(patch);
  const out: { [k: string]: JValue } = isObj(target) ? (cloneValue(target) as { [k: string]: JValue }) : {};
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    if (v === null) delete out[k];
    else out[k] = applyMergePatch(Object.prototype.hasOwnProperty.call(out, k) ? out[k] : null, v);
  }
  return out;
}

/* ---------- text line diff ---------- */

export interface LineOp {
  type: "eq" | "add" | "del";
  text: string;
  /** 0-based line index in the left / right text (-1 when not present there). */
  left: number;
  right: number;
}

export function lineDiff(a: string, b: string): LineOp[] {
  const x = a.split("\n");
  const y = b.split("\n");
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let ex = x.length;
  let ey = y.length;
  while (ex > start && ey > start && x[ex - 1] === y[ey - 1]) {
    ex--;
    ey--;
  }
  const out: LineOp[] = [];
  for (let i = 0; i < start; i++) out.push({ type: "eq", text: x[i], left: i, right: i });
  const A = x.slice(start, ex);
  const B = y.slice(start, ey);
  const n = A.length;
  const m = B.length;
  const max = Math.min(n + m, 2000);
  const offset = max;
  let v = new Int32Array(2 * max + 2);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let xx: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) xx = v[offset + k + 1];
      else xx = v[offset + k - 1] + 1;
      let yy = xx - k;
      while (xx < n && yy < m && A[xx] === B[yy]) {
        xx++;
        yy++;
      }
      v[offset + k] = xx;
      if (xx >= n && yy >= m) {
        found = d;
        break;
      }
    }
  }
  const mid: LineOp[] = [];
  if (found < 0) {
    // Too different: report a block replacement.
    for (let i = 0; i < n; i++) mid.push({ type: "del", text: A[i], left: start + i, right: -1 });
    for (let j = 0; j < m; j++) mid.push({ type: "add", text: B[j], left: -1, right: start + j });
  } else {
    let xx = n;
    let yy = m;
    const rev: LineOp[] = [];
    for (let d = found; d > 0; d--) {
      const vv = trace[d];
      const k = xx - yy;
      let prevK: number;
      if (k === -d || (k !== d && vv[offset + k - 1] < vv[offset + k + 1])) prevK = k + 1;
      else prevK = k - 1;
      const prevX = vv[offset + prevK];
      const prevY = prevX - prevK;
      while (xx > prevX && yy > prevY) {
        xx--;
        yy--;
        rev.push({ type: "eq", text: A[xx], left: start + xx, right: start + yy });
      }
      if (xx === prevX) {
        yy--;
        rev.push({ type: "add", text: B[yy], left: -1, right: start + yy });
      } else {
        xx--;
        rev.push({ type: "del", text: A[xx], left: start + xx, right: -1 });
      }
    }
    while (xx > 0 && yy > 0) {
      xx--;
      yy--;
      rev.push({ type: "eq", text: A[xx], left: start + xx, right: start + yy });
    }
    rev.reverse();
    mid.push(...rev);
  }
  v = new Int32Array(0);
  out.push(...mid);
  for (let i = ex; i < x.length; i++) out.push({ type: "eq", text: x[i], left: i, right: i - ex + ey });
  return out;
}
