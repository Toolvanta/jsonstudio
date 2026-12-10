// Operations for JSON to Types.
import { parseJson, toValue, type JsonError, type JValue } from "./json.ts";
import { checkSample, generateTypes, inferModel, type TypeOptions } from "./types.ts";

export type TypesReq = { op: "generate"; samples: string[]; options: TypeOptions } | { op: "verify"; samples: string[]; check: string; options: TypeOptions };

export type TypesRes =
  | { op: "generate"; ok: true; code: string; notes: string[]; fileName: string }
  | { op: "generate"; ok: false; sample: number; error: JsonError }
  | { op: "verify"; ok: true; problems: string[] }
  | { op: "verify"; ok: false; sample: -1; error: JsonError }
  | { op: "verify"; ok: false; sample: number; error: JsonError };

export function runTypes(req: TypesReq): TypesRes {
  const values: JValue[] = [];
  for (let i = 0; i < req.samples.length; i++) {
    if (!req.samples[i].trim()) continue;
    const r = parseJson(req.samples[i]);
    if (!r.ok) return { op: req.op, ok: false, sample: i, error: r.error };
    values.push(toValue(r.node, { numbers: "raw" }));
  }
  if (!values.length) return { op: req.op, ok: false, sample: 0, error: { message: "Paste at least one sample JSON document.", offset: 0, line: 1, column: 1 } };
  if (req.op === "generate") {
    const r = generateTypes(values, req.options);
    return { op: "generate", ok: true, code: r.code, notes: r.notes, fileName: r.fileName };
  }
  const c = parseJson(req.check);
  if (!c.ok) return { op: "verify", ok: false, sample: -1, error: c.error };
  const model = inferModel(values, { detectDates: req.options.detectDates, detectMaps: req.options.detectMaps }).model;
  return { op: "verify", ok: true, problems: checkSample(model, toValue(c.node, { numbers: "raw" }), 20) };
}
