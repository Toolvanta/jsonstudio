import type { Delimiter } from "./csv.ts";
import type { JsonIndent } from "./json.ts";
import type { YamlVersion } from "./yaml.ts";

export type Format = "json" | "yaml" | "xml" | "toml" | "csv" | "tsv" | "env" | "query";

export const FORMATS: { value: Format; label: string; ext: string; mime: string }[] = [
  { value: "json", label: "JSON", ext: "json", mime: "application/json" },
  { value: "yaml", label: "YAML", ext: "yaml", mime: "application/yaml" },
  { value: "xml", label: "XML", ext: "xml", mime: "application/xml" },
  { value: "toml", label: "TOML", ext: "toml", mime: "application/toml" },
  { value: "csv", label: "CSV", ext: "csv", mime: "text/csv" },
  { value: "tsv", label: "TSV", ext: "tsv", mime: "text/tab-separated-values" },
  { value: "env", label: ".env", ext: "env", mime: "text/plain" },
  { value: "query", label: "Query string", ext: "txt", mime: "text/plain" },
];

export type ConvertOptions = {
  jsonIndent: JsonIndent;
  yamlIndent: number;
  yamlFlow: "block" | "leaves" | "flow";
  yamlQuote: "minimal" | "single" | "double";
  yamlVersion: YamlVersion;
  xmlRoot: string;
  xmlAttrPrefix: string;
  xmlTextKey: string;
  xmlItemName: string;
  xmlDeclaration: boolean;
  xmlInfer: boolean;
  tomlInline: boolean;
  tomlNulls: "drop" | "empty";
  csvDelimiter: Delimiter | "auto";
  csvHeader: boolean;
  csvInfer: boolean;
  csvQuoteAll: boolean;
  csvEol: "lf" | "crlf";
  csvNested: "flatten" | "json";
  csvSep: string;
  csvUnflatten: boolean;
  csvBom: boolean;
  csvFormulaGuard: boolean;
  envNest: "" | "__" | "_";
  envInfer: boolean;
  queryInfer: boolean;
};

export const CONVERT_DEFAULTS: ConvertOptions = {
  jsonIndent: "2",
  yamlIndent: 2,
  yamlFlow: "block",
  yamlQuote: "minimal",
  yamlVersion: "1.2",
  xmlRoot: "root",
  xmlAttrPrefix: "@_",
  xmlTextKey: "#text",
  xmlItemName: "item",
  xmlDeclaration: true,
  xmlInfer: false,
  tomlInline: false,
  tomlNulls: "drop",
  csvDelimiter: "auto",
  csvHeader: true,
  csvInfer: true,
  csvQuoteAll: false,
  csvEol: "lf",
  csvNested: "flatten",
  csvSep: ".",
  csvUnflatten: false,
  csvBom: false,
  csvFormulaGuard: false,
  envNest: "",
  envInfer: false,
  queryInfer: false,
};
