// Operations for the Formatter & Tree Viewer. Pure functions returning structured-cloneable results so the
// same code runs on the main thread (small input) or inside a Web Worker (large input).
import {
  detectNdjson,
  formatJson,
  formatNdjson,
  parseJson,
  repairJson,
  statsOf,
  unescapeJsonString,
  escapeJsonString,
  type Indent,
  type JFix,
  type JsonError,
  type JsonStats,
  type JWarning,
} from "./json.ts";

export interface FixView {
  kind: string;
  message: string;
  line: number;
  column: number;
  before: string;
  replacement: string;
}

export interface RepairOffer {
  text: string;
  total: number;
  fixes: FixView[];
}

export type FormatReq =
  | { op: "analyze"; text: string }
  | { op: "transform"; text: string; mode: "format" | "minify" | "sort"; indent: Indent; sort: "asc" | "desc" }
  | { op: "repair"; text: string }
  | { op: "ndjson"; text: string; mode: "lines" | "array" | "pretty"; indent: Indent }
  | { op: "unescape"; text: string }
  | { op: "escape"; text: string };

export type AnalyzeRes =
  | {
      op: "analyze";
      ok: true;
      stats: JsonStats;
      warnings: JWarning[];
      warningTotal: number;
      /** Root is a string holding JSON (stringified): number of layers to unwrap. */
      stringLayers: number;
    }
  | { op: "analyze"; ok: false; error: JsonError; repair: RepairOffer | null; ndjson: { lines: number } | null };

export type FormatRes =
  | AnalyzeRes
  | { op: "text"; ok: true; text: string; note?: string; warnings: JWarning[] }
  | { op: "text"; ok: false; message: string; error?: JsonError };

const view = (f: JFix): FixView => ({ kind: f.kind, message: f.message, line: f.line, column: f.column, before: f.before, replacement: f.replacement });

export function runFormat(req: FormatReq): FormatRes {
  switch (req.op) {
    case "analyze": {
      const r = parseJson(req.text);
      if (r.ok) {
        let stringLayers = 0;
        if (r.node.kind === "string") {
          const u = unescapeJsonString(req.text);
          if (u.ok && u.layers >= 1) {
            const inner = parseJson(u.text);
            if (inner.ok && (inner.node.kind === "object" || inner.node.kind === "array")) stringLayers = u.layers;
          }
        }
        return { op: "analyze", ok: true, stats: statsOf(r.node, req.text), warnings: r.warnings, warningTotal: r.warningTotal, stringLayers };
      }
      const rep = repairJson(req.text);
      const nd = detectNdjson(req.text);
      return {
        op: "analyze",
        ok: false,
        error: r.error,
        repair: rep.ok && rep.fixes.length ? { text: rep.text, total: rep.fixes.length, fixes: rep.fixes.slice(0, 30).map(view) } : null,
        ndjson: nd.isNdjson ? { lines: nd.lines } : null,
      };
    }
    case "transform": {
      const indent: Indent = req.mode === "minify" ? 0 : req.indent;
      const r = formatJson(req.text, indent, req.mode === "sort" ? req.sort : null);
      return r.ok ? { op: "text", ok: true, text: r.text, warnings: r.warnings } : { op: "text", ok: false, message: r.error.message, error: r.error };
    }
    case "repair": {
      const r = repairJson(req.text);
      return r.ok ? { op: "text", ok: true, text: r.text, note: `Applied ${r.fixes.length} fix${r.fixes.length === 1 ? "" : "es"}.`, warnings: [] } : { op: "text", ok: false, message: r.error.message, error: r.error };
    }
    case "ndjson": {
      const r = formatNdjson(req.text, req.mode, req.indent);
      return r.ok ? { op: "text", ok: true, text: r.text, note: `${r.count} records.`, warnings: [] } : { op: "text", ok: false, message: r.error.message, error: r.error };
    }
    case "unescape": {
      const r = unescapeJsonString(req.text);
      if (!r.ok) return { op: "text", ok: false, message: r.message };
      return { op: "text", ok: true, text: r.text, note: r.layers > 1 ? `Unwrapped ${r.layers} layers of string escaping.` : "Unescaped the JSON string.", warnings: [] };
    }
    default:
      return { op: "text", ok: true, text: escapeJsonString(req.text), note: "Escaped as a JSON string.", warnings: [] };
  }
}
