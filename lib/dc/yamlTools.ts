import { parseJson } from "./json.ts";
import { validateSchema, type SchemaError } from "./schema.ts";
import type { ParseIssue, Value } from "./types.ts";
import { newTrace, parseYamlDocs, type ScalarType, type YamlTrace, type YamlVersion } from "./yaml.ts";

export type LintRules = {
  trailingSpaces: boolean;
  lineLength: boolean;
  lineLengthMax: number;
  truthy: boolean;
  keyOrdering: boolean;
  indentation: boolean;
};

export const LINT_DEFAULTS: LintRules = { trailingSpaces: true, lineLength: true, lineLengthMax: 120, truthy: true, keyOrdering: false, indentation: true };

export type LintIssue = { rule: string; line: number; column: number; message: string; level: "warning" | "info" };

export type TypeRow = { line: number; column: number; raw: string; type: ScalarType; value: string; note?: string };

export type DocReport = {
  index: number;
  startLine: number;
  empty: boolean;
  error?: ParseIssue;
  /** Parsed result as JSON text (what the data looks like once types are resolved). */
  json: string;
  types: TypeRow[];
  schemaErrors: (SchemaError & { line: number | null })[];
};

export type YamlReport = {
  ok: boolean;
  docs: DocReport[];
  lint: LintIssue[];
  anchors: YamlTrace["anchors"];
  warnings: string[];
  schemaError?: string;
};

function jsonOf(v: Value): string {
  try {
    return JSON.stringify(v, (_k, x: unknown) => (typeof x === "number" && !Number.isFinite(x) ? String(x) : x), 2) ?? "null";
  } catch {
    return "null";
  }
}

function lintText(text: string, trace: YamlTrace, rules: LintRules): LintIssue[] {
  const out: LintIssue[] = [];
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  lines.forEach((ln, i) => {
    if (rules.trailingSpaces && /[ \t]+$/.test(ln) && ln.trim() !== "") out.push({ rule: "trailing-spaces", line: i + 1, column: ln.replace(/[ \t]+$/, "").length + 1, message: "Trailing spaces at the end of the line", level: "info" });
    if (rules.lineLength && [...ln].length > rules.lineLengthMax) out.push({ rule: "line-length", line: i + 1, column: rules.lineLengthMax + 1, message: `Line is ${[...ln].length} characters (limit ${rules.lineLengthMax})`, level: "info" });
  });
  if (rules.truthy) {
    for (const s of trace.scalars) {
      if (/^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|on|On|ON|off|Off|OFF)$/.test(s.raw)) {
        out.push({ rule: "truthy", line: s.line, column: s.column, message: `"${s.raw}" is read as a boolean by YAML 1.1 parsers but as text by YAML 1.2. Use true/false, or quote it.`, level: "warning" });
      }
    }
  }
  if (rules.keyOrdering) {
    for (const m of trace.maps) {
      for (let i = 1; i < m.keys.length; i++) {
        if (m.keys[i].key < m.keys[i - 1].key) {
          out.push({ rule: "key-ordering", line: m.keys[i].line, column: m.keys[i].column, message: `Key "${m.keys[i].key}" should come before "${m.keys[i - 1].key}" (alphabetical order)`, level: "info" });
          break;
        }
      }
    }
  }
  if (rules.indentation) {
    const keyCols = trace.maps.flatMap((m) => m.keys.map((k) => ({ line: k.line, indent: k.column - 1 })));
    const unit = keyCols.map((k) => k.indent).filter((n) => n > 0).sort((a, b) => a - b)[0];
    if (unit) {
      for (const k of keyCols) {
        if (k.indent % unit !== 0 && (k.indent - 2) % unit !== 0) out.push({ rule: "indentation", line: k.line, column: k.indent + 1, message: `Indented ${k.indent} spaces, but the file indents in steps of ${unit}`, level: "warning" });
      }
    }
  }
  return out.sort((a, b) => a.line - b.line || a.column - b.column);
}

/** Validates a YAML stream: per-document results, type resolution, lint, optional JSON Schema. */
export function validateYaml(text: string, opts: { version?: YamlVersion; rules?: Partial<LintRules>; schema?: string | Value } = {}): YamlReport {
  const trace = newTrace();
  const parsed = parseYamlDocs(text, { version: opts.version ?? "1.2", trace });
  const docs = parsed.docs;
  let schema: Value | undefined;
  let schemaError: string | undefined;
  if (typeof opts.schema === "string") {
    if (opts.schema.trim()) {
      const s = parseJson(opts.schema);
      if (s.ok) schema = s.value;
      else schemaError = `Schema is not valid JSON (line ${s.error.line}, column ${s.error.column}): ${s.error.message}`;
    }
  } else schema = opts.schema;
  const reports: DocReport[] = docs.map((d, index) => {
    const nextStart = docs[index + 1]?.startLine ?? Number.MAX_SAFE_INTEGER;
    const types = trace.scalars
      .filter((s) => s.line >= d.startLine && s.line < nextStart)
      .map((s) => ({ line: s.line, column: s.column, raw: s.raw, type: s.type, value: Number.isNaN(s.value) ? "NaN" : JSON.stringify(s.value), note: s.note }));
    let schemaErrors: DocReport["schemaErrors"] = [];
    if (schema !== undefined && !d.error && !d.empty) {
      schemaErrors = validateSchema(d.value, schema).map((e) => {
        let p = e.path;
        let pos = trace.pos[p];
        while (!pos && p) {
          p = p.slice(0, p.lastIndexOf("/"));
          pos = trace.pos[p];
        }
        return { ...e, line: pos?.line ?? d.startLine };
      });
    }
    return { index, startLine: d.startLine, empty: d.empty, error: d.error, json: d.error ? "" : d.empty ? "null" : jsonOf(d.value), types, schemaErrors };
  });
  const warnings: string[] = [...(parsed.ok ? parsed.warnings : [])];
  if (reports.length > 1) warnings.push(`This file contains ${reports.length} YAML documents separated by ---.`);
  if (reports.some((r) => r.empty)) warnings.push("An empty document is valid YAML and means null.");
  return {
    ok: parsed.ok && reports.every((r) => r.schemaErrors.length === 0) && !schemaError,
    docs: reports,
    lint: lintText(text, trace, { ...LINT_DEFAULTS, ...opts.rules }),
    anchors: trace.anchors,
    warnings,
    schemaError,
  };
}
