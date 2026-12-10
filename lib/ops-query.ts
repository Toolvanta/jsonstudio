// Operations for the JSONPath / jq / JMESPath tester.
import { runJq, type JqOptions } from "./jq.ts";
import { queryJmes } from "./jmespath.ts";
import { queryJsonPath } from "./jsonpath.ts";
import { detectNdjson, parseJson, stringifyValue, toValue, type JsonError, type JValue, type PathSeg } from "./json.ts";

export type QueryLang = "jsonpath" | "jq" | "jmespath";

export interface QueryReq {
  doc: string;
  lang: QueryLang;
  expr: string;
  jq: Pick<JqOptions, "raw" | "compact" | "slurp" | "nullInput"> & { args: Record<string, string> };
}

export interface QueryItem {
  /** JSONPath of the match (JSONPath only). */
  path?: string;
  segments?: PathSeg[];
  text: string;
}

export type QueryRes =
  | { ok: true; items: QueryItem[]; matched: boolean; truncated: boolean; docs: number }
  | { ok: false; kind: "doc"; error: JsonError }
  | { ok: false; kind: "query"; message: string; offset: number | null };

export function runQuery(req: QueryReq): QueryRes {
  let docs: JValue[] = [];
  const parsed = parseJson(req.doc);
  if (parsed.ok) docs = [toValue(parsed.node)];
  else {
    const nd = detectNdjson(req.doc);
    if (!nd.isNdjson) return { ok: false, kind: "doc", error: parsed.error };
    docs = req.doc
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => {
        const r = parseJson(l);
        return r.ok ? toValue(r.node) : null;
      });
  }
  const expr = req.expr;
  if (req.lang === "jq") {
    const args: Record<string, JValue> = {};
    for (const [k, v] of Object.entries(req.jq.args)) args[k] = v;
    const r = runJq(docs, expr, { raw: req.jq.raw, compact: req.jq.compact, slurp: req.jq.slurp, nullInput: req.jq.nullInput, args });
    if (!r.ok) return { ok: false, kind: "query", message: r.message, offset: r.offset };
    return { ok: true, items: r.lines.map((text) => ({ text })), matched: r.outputs.length > 0, truncated: r.truncated, docs: docs.length };
  }
  const doc = docs[0];
  if (req.lang === "jsonpath") {
    const r = queryJsonPath(doc, expr);
    if (!r.ok) return { ok: false, kind: "query", message: r.message, offset: r.offset };
    return {
      ok: true,
      items: r.nodes.slice(0, 5000).map((n) => ({ path: n.path, segments: n.segments, text: stringifyValue(n.value, 2) })),
      matched: r.nodes.length > 0,
      truncated: r.nodes.length > 5000,
      docs: docs.length,
    };
  }
  const r = queryJmes(doc, expr);
  if (!r.ok) return { ok: false, kind: "query", message: r.message, offset: r.offset };
  return { ok: true, items: [{ text: stringifyValue(r.value, 2) }], matched: r.matched, truncated: false, docs: docs.length };
}
