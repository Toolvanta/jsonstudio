import { convert, type ConvertRequest, type ConvertResult } from "./convert.ts";
import type { Written } from "./types.ts";
import { formatXml, minifyXml, xmlToValue, type XmlFormatOptions } from "./xml.ts";
import { formatYaml, type FormatOptions, type YamlVersion } from "./yaml.ts";
import { validateYaml, type LintRules, type YamlReport } from "./yamlTools.ts";
import { stringifyJson } from "./json.ts";

/** Inputs above this many characters are processed in a Web Worker. */
export const WORKER_THRESHOLD = 1_000_000;

export type WorkRequest =
  | { op: "convert"; req: ConvertRequest }
  | { op: "yaml-validate"; text: string; version: YamlVersion; rules: Partial<LintRules>; schema: string }
  | { op: "yaml-format"; text: string; options: FormatOptions }
  | { op: "xml"; text: string; mode: "format" | "minify" | "json"; options: Partial<XmlFormatOptions> };

export type WorkResponse = { op: "convert"; result: ConvertResult } | { op: "yaml-validate"; report: YamlReport } | { op: "yaml-format"; result: Written } | { op: "xml"; result: Written };

export function runWork(r: WorkRequest): WorkResponse {
  switch (r.op) {
    case "convert":
      return { op: "convert", result: convert(r.req) };
    case "yaml-validate":
      return { op: "yaml-validate", report: validateYaml(r.text, { version: r.version, rules: r.rules, schema: r.schema }) };
    case "yaml-format":
      return { op: "yaml-format", result: formatYaml(r.text, r.options) };
    case "xml": {
      if (r.mode === "json") {
        const p = xmlToValue(r.text);
        return { op: "xml", result: p.ok ? { ok: true, text: stringifyJson(p.value, "2"), warnings: p.warnings } : p };
      }
      return { op: "xml", result: r.mode === "format" ? formatXml(r.text, r.options) : minifyXml(r.text, r.options) };
    }
  }
}
