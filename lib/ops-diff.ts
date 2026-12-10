// Operations for JSON Diff: parse both sides, structural diff, patches and per-change line ranges.
import { applyMergePatch, applyPatch, diffValues, findSuggestedKey, lineDiff, makeMergePatch, makePatch, textReport, type DiffOptions, type LineOp, type PatchOp } from "./diff.ts";
import { formatJson, parseJson, stringifyNode, stringifyValue, toPointer, toValue, type JNode, type JsonError, type JValue } from "./json.ts";

export type DiffReq =
  | { op: "diff"; left: string; right: string; options: DiffOptions }
  | { op: "apply"; doc: string; patch: string; kind: "json-patch" | "merge-patch" }
  | { op: "lines"; left: string; right: string; formatFirst: boolean };

export interface ChangeView {
  op: "add" | "remove" | "replace";
  path: string;
  left?: string;
  right?: string;
  note?: string;
  /** 0-based inclusive line ranges in the pretty-printed sides. */
  leftLines: [number, number] | null;
  rightLines: [number, number] | null;
}

export type DiffRes =
  | {
      op: "diff";
      leftError: JsonError | null;
      rightError: JsonError | null;
      result: null | {
        changes: ChangeView[];
        added: number;
        removed: number;
        changed: number;
        equal: boolean;
        hints: string[];
        suggestedKey: string | null;
        leftPretty: string;
        rightPretty: string;
        patch: string;
        mergePatch: string;
        report: string;
      };
    }
  | { op: "apply"; ok: true; text: string }
  | { op: "apply"; ok: false; message: string }
  | { op: "lines"; leftError: JsonError | null; rightError: JsonError | null; ops: LineOp[]; tooLarge: boolean };

function parseSide(text: string): { node: JNode } | { error: JsonError } {
  const r = parseJson(text);
  return r.ok ? { node: r.node } : { error: r.error };
}

const lineSpan = (start: number | undefined, value: JValue | undefined): [number, number] | null => {
  if (start === undefined) return null;
  const extra = value === undefined ? 0 : stringifyValue(value, 2).split("\n").length - 1;
  return [start, start + extra];
};

export function runDiff(req: DiffReq): DiffRes {
  if (req.op === "apply") {
    const d = parseJson(req.doc);
    if (!d.ok) return { op: "apply", ok: false, message: `Left document: ${d.error.message}` };
    const p = parseJson(req.patch);
    if (!p.ok) return { op: "apply", ok: false, message: `Patch: ${p.error.message}` };
    const doc = toValue(d.node, { numbers: "raw" });
    const patch = toValue(p.node, { numbers: "raw" });
    if (req.kind === "merge-patch") return { op: "apply", ok: true, text: stringifyValue(applyMergePatch(doc, patch), 2) };
    if (!Array.isArray(patch)) return { op: "apply", ok: false, message: "A JSON Patch must be an array of operations." };
    const r = applyPatch(doc, patch as unknown as PatchOp[]);
    return r.ok ? { op: "apply", ok: true, text: stringifyValue(r.value, 2) } : { op: "apply", ok: false, message: r.message };
  }
  if (req.op === "lines") {
    const l = req.formatFirst ? formatJson(req.left, 2) : null;
    const r = req.formatFirst ? formatJson(req.right, 2) : null;
    const le = l && !l.ok ? l.error : null;
    const re = r && !r.ok ? r.error : null;
    if (le || re) return { op: "lines", leftError: le, rightError: re, ops: [], tooLarge: false };
    const a = l && l.ok ? l.text : req.left;
    const b = r && r.ok ? r.text : req.right;
    const tooLarge = a.split("\n").length * b.split("\n").length > 60_000_000;
    return { op: "lines", leftError: null, rightError: null, ops: tooLarge ? [] : lineDiff(a, b), tooLarge };
  }

  const l = parseSide(req.left);
  const r = parseSide(req.right);
  if ("error" in l || "error" in r) {
    return { op: "diff", leftError: "error" in l ? l.error : null, rightError: "error" in r ? r.error : null, result: null };
  }
  const a = toValue(l.node, { numbers: "raw" });
  const b = toValue(r.node, { numbers: "raw" });
  const res = diffValues(a, b, req.options);
  const lp = new Map<string, number>();
  const rp = new Map<string, number>();
  const leftPretty = stringifyNode(l.node, { indent: 2, pointerLines: lp });
  const rightPretty = stringifyNode(r.node, { indent: 2, pointerLines: rp });
  const fmt = (v: JValue | undefined) => (v === undefined ? undefined : stringifyValue(v, 0));
  const changes: ChangeView[] = res.changes.map((c) => ({
    op: c.op,
    path: c.path,
    left: fmt(c.left),
    right: fmt(c.right),
    note: c.note,
    leftLines: c.leftPath ? lineSpan(lp.get(toPointer(c.leftPath)), c.left) : null,
    rightLines: c.rightPath ? lineSpan(rp.get(toPointer(c.rightPath)), c.right) : null,
  }));
  return {
    op: "diff",
    leftError: null,
    rightError: null,
    result: {
      changes,
      added: res.added,
      removed: res.removed,
      changed: res.changed,
      equal: res.equal,
      hints: res.hints,
      suggestedKey: findSuggestedKey(a, b),
      leftPretty,
      rightPretty,
      patch: stringifyValue(makePatch(a, b) as unknown as JValue, 2),
      mergePatch: stringifyValue(makeMergePatch(a, b), 2),
      report: textReport(res),
    },
  };
}
