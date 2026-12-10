// Operations for the JSON Schema generator and validator.
import { fromPointer, lineCol, parseJson, stringifyValue, toValue, type JNode, type JsonError, type JValue } from "./json.ts";
import { checkSchema, formatError, generateExample, inferSchema, propertyTable, validate, type InferOptions, type PropertyRow } from "./schema.ts";
import { nodeAtPath } from "./tree.ts";

export type SchemaReq =
  | { op: "infer"; samples: string[]; options: InferOptions }
  | { op: "validate"; schema: string; doc: string; definitions: string; assertFormats: boolean }
  | { op: "example"; schema: string; definitions: string; seed: number }
  | { op: "table"; schema: string; definitions: string };

export interface ErrorView {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  message: string;
  text: string;
  offset: number | null;
  line: number | null;
  column: number | null;
}

export type SchemaRes =
  | { op: "infer"; ok: true; schema: string }
  | { op: "infer"; ok: false; sample: number; error: JsonError }
  | {
      op: "validate";
      schemaError: JsonError | null;
      docError: JsonError | null;
      definitionsError: JsonError | null;
      metaIssues: { pointer: string; message: string }[];
      valid: boolean;
      total: number;
      errors: ErrorView[];
      unresolved: string[];
      schemaIssues: string[];
      unsupported: string[];
    }
  | { op: "text"; ok: true; text: string }
  | { op: "text"; ok: false; message: string }
  | { op: "table"; ok: true; rows: PropertyRow[] }
  | { op: "table"; ok: false; message: string };

type Parsed = { ok: true; node: JNode; value: JValue } | { ok: false; error: JsonError };
function parse(text: string, raw = false): Parsed {
  const r = parseJson(text);
  return r.ok ? { ok: true, node: r.node, value: toValue(r.node, raw ? { numbers: "raw" } : {}) } : { ok: false, error: r.error };
}

const MAX_ERRORS = 200;

export function runSchema(req: SchemaReq): SchemaRes {
  switch (req.op) {
    case "infer": {
      const samples: JValue[] = [];
      for (let i = 0; i < req.samples.length; i++) {
        if (!req.samples[i].trim()) continue;
        const p = parse(req.samples[i], true);
        if (!p.ok) return { op: "infer", ok: false, sample: i, error: p.error };
        samples.push(p.value);
      }
      if (!samples.length) return { op: "infer", ok: false, sample: 0, error: { message: "Paste at least one sample JSON document.", offset: 0, line: 1, column: 1 } };
      return { op: "infer", ok: true, schema: stringifyValue(inferSchema(samples, req.options), 2) };
    }
    case "validate": {
      const s = parse(req.schema);
      const d = parse(req.doc);
      const defs = req.definitions.trim() ? parse(req.definitions) : null;
      const base = {
        op: "validate" as const,
        schemaError: s.ok ? null : s.error,
        docError: d.ok ? null : d.error,
        definitionsError: defs && !defs.ok ? defs.error : null,
        metaIssues: [] as { pointer: string; message: string }[],
        valid: false,
        total: 0,
        errors: [] as ErrorView[],
        unresolved: [] as string[],
        schemaIssues: [] as string[],
        unsupported: [] as string[],
      };
      if (!s.ok || !d.ok || (defs && !defs.ok)) return base;
      base.metaIssues = checkSchema(s.value);
      const r = validate(s.value, d.value, { definitions: defs?.ok ? defs.value : undefined, assertFormats: req.assertFormats, maxErrors: MAX_ERRORS });
      const text = req.doc;
      const errors = r.errors.map((e): ErrorView => {
        let node: JNode | null = null;
        try {
          node = nodeAtPath((d as { node: JNode }).node, fromPointer(e.instancePath));
        } catch {
          node = null;
        }
        const lc = node ? lineCol(text, node.start) : null;
        return { instancePath: e.instancePath, schemaPath: e.schemaPath, keyword: e.keyword, message: e.message, text: formatError(e), offset: node ? node.start : null, line: lc ? lc.line : null, column: lc ? lc.column : null };
      });
      return { ...base, valid: r.valid && base.metaIssues.length === 0, total: r.errors.length, errors, unresolved: r.unresolved, schemaIssues: r.schemaIssues, unsupported: r.unsupported };
    }
    case "example": {
      const s = parse(req.schema);
      if (!s.ok) return { op: "text", ok: false, message: `Schema: ${s.error.message}` };
      const defs = req.definitions.trim() ? parse(req.definitions) : null;
      if (defs && !defs.ok) return { op: "text", ok: false, message: `Definitions: ${defs.error.message}` };
      return { op: "text", ok: true, text: stringifyValue(generateExample(s.value, req.seed, defs?.ok ? defs.value : undefined), 2) };
    }
    default: {
      const s = parse(req.schema);
      if (!s.ok) return { op: "table", ok: false, message: s.error.message };
      const defs = req.definitions.trim() ? parse(req.definitions) : null;
      return { op: "table", ok: true, rows: propertyTable(s.value, defs?.ok ? defs.value : undefined) };
    }
  }
}
