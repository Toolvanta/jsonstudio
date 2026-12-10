import type { SiteConfig } from "#shared/seo";

// Project #11 · Developer & Data · local: http://localhost:4028
// Merged from jsonstudio + dataswitch.
// Set ready: true on a tool once it is built; only ready tools go in the menu and sitemap.
export const site: SiteConfig = {
  name: "JSON & Data Converter",
  tagline: "Format, diff, query and convert JSON, YAML, XML, TOML, CSV and .env",
  description:
    "JSON & Data Converter: JSON formatter, diff, schema, JSONPath / jq and type generator, plus JSON ↔ CSV/YAML/XML/TOML, YAML validator, XML formatter & XPath, .env ↔ JSON and table converters. Free, runs in your browser — your data never leaves your device.",
  url: "https://jsonbench.netlify.app",
  theme: { accent: "#69db7c" },
  tools: [
    {
      slug: "",
      name: "JSON Formatter & Validator",
      h1: "JSON Formatter & Validator with Tree Viewer",
      description:
        "Format, validate, minify and explore JSON in a tree view. Exact error line and column, big-number safe. Free JSON formatter that runs in your browser.",
      intro:
        "Paste or drop JSON to format, minify, sort keys and validate it with the exact line and column of any error. Browse it as a tree or table, repair single quotes and trailing commas, and handle large files without uploading anything.",
      keywords: ["json formatter", "json validator", "json viewer online", "json pretty print", "json minify", "json tree viewer"],
      related: ["json-diff", "jsonpath-jq", "json-schema-generator-and-validator", "json-to-types"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "json-diff",
      name: "JSON Diff",
      h1: "JSON Diff – Compare Two JSON Files Online",
      description:
        "Compare two JSON documents structurally, ignoring key order, and export a JSON Patch. Highlights added, removed and changed values. Runs in your browser.",
      intro:
        "Compare two JSON documents by structure, not by formatting. See added, removed and changed values at exact JSON paths, match arrays by id, ignore paths, and export a JSON Patch (RFC 6902) or Merge Patch (RFC 7386).",
      keywords: ["json diff", "compare json", "json compare online", "json patch generator", "json difference"],
      related: ["", "json-schema-generator-and-validator", "jsonpath-jq"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "json-schema-generator-and-validator",
      name: "JSON Schema Generator & Validator",
      h1: "JSON Schema Generator & Validator",
      description:
        "Generate a JSON Schema from sample JSON or validate a document against a schema, with exact error paths. Free JSON schema tool in your browser.",
      intro:
        "Infer a JSON Schema (draft 2020-12, 2019-09 or draft-07) from one or many samples, edit it, and validate documents against it with the exact JSON pointer, keyword and message for every error. Nothing is uploaded.",
      keywords: ["json schema generator", "json schema validator", "generate schema from json", "json schema online", "validate json against schema"],
      related: ["", "json-to-types", "json-diff"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "jsonpath-jq",
      name: "JSONPath & jq Tester",
      h1: "JSONPath Tester & jq Playground",
      description:
        "Test JSONPath, jq and JMESPath expressions against your JSON with live results and a cheat sheet. Free query tester that runs entirely in your browser.",
      intro:
        "Query JSON with JSONPath (RFC 9535), jq or JMESPath and see live results with matched paths. Click a node to insert its path, keep a history of queries, and use the built-in cheat sheets.",
      keywords: ["jsonpath tester", "jq playground", "jmespath tester", "jsonpath online", "jq online"],
      related: ["", "json-diff", "json-to-types"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "json-to-types",
      name: "JSON to Types",
      h1: "JSON to TypeScript, Go, C#, Java & Python",
      description:
        "Paste JSON and get TypeScript interfaces, Go structs, C# classes, Java classes or Python dataclasses instantly. Free generator that runs in your browser.",
      intro:
        "Generate typed models from sample JSON for TypeScript, Go, C#, Java, Python, Zod and Rust. Merge several samples to detect optional fields, rename invalid keys safely and copy or download the result.",
      keywords: ["json to typescript", "json to go struct", "json to c#", "json to java class", "json to python dataclass", "json to zod"],
      related: ["json-schema-generator-and-validator", "", "jsonpath-jq"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "json-csv-yaml-xml-toml-converter",
      name: "JSON ↔ CSV/YAML/XML/TOML",
      h1: "JSON to YAML, CSV, XML & TOML Converter",
      description:
        "Convert between JSON, YAML, XML, TOML, CSV and .env instantly with auto-detect and clear warnings for lossy conversions. Free, runs in your browser.",
      intro:
        "Paste or drop JSON, YAML, XML, TOML, CSV, TSV, .env or a query string and get any other format back, with warnings about what the target format cannot hold.",
      keywords: ["json to yaml", "yaml to json", "json to csv", "csv to json", "xml to json", "toml to json", "env to json"],
      related: ["yaml-validator", "xml-formatter-and-xpath", "env-json", "table-to-markdown-html-latex"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "yaml-validator",
      name: "YAML Validator",
      h1: "YAML Validator & Linter",
      description:
        "Validate YAML syntax, find the exact line of errors, see how values are typed and optionally check against a JSON Schema. Free, runs in your browser.",
      intro: "Check YAML for syntax errors with line and column, see how every value is typed, lint style problems and validate against a JSON Schema.",
      keywords: ["yaml validator", "yaml linter", "yaml syntax checker", "validate yaml online", "yaml json schema"],
      related: ["json-csv-yaml-xml-toml-converter", "xml-formatter-and-xpath", "env-json"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "xml-formatter-and-xpath",
      name: "XML Formatter & XPath",
      h1: "XML Formatter & XPath Tester",
      description:
        "Pretty-print, minify and validate XML, then test XPath expressions with live results and namespace support. Free XML tool that runs in your browser.",
      intro: "Format or minify XML, pinpoint well-formedness errors, browse a collapsible tree and test XPath 1.0 expressions with namespace prefixes.",
      keywords: ["xml formatter", "xpath tester", "xml pretty print", "xml minify", "xml validator"],
      related: ["json-csv-yaml-xml-toml-converter", "yaml-validator", "table-to-markdown-html-latex"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "env-json",
      name: ".env ↔ JSON",
      h1: ".env to JSON Converter (and Back)",
      description:
        "Convert .env files to JSON and JSON to .env, expand variables, nest keys and export for Docker, Kubernetes or GitHub Actions. Runs in your browser.",
      intro: "Turn .env files into JSON and back, expand ${VARS}, nest keys, export for Docker, Kubernetes or GitHub Actions, and compare two files without uploading secrets.",
      keywords: ["env to json", "json to env", "dotenv converter", "env file to kubernetes configmap", ".env.example generator"],
      related: ["json-csv-yaml-xml-toml-converter", "yaml-validator", "table-to-markdown-html-latex"],
      lastModified: "2026-12-04",
      ready: true,
    },
    {
      slug: "table-to-markdown-html-latex",
      name: "Table to Markdown/HTML/LaTeX",
      h1: "Table to Markdown, HTML & LaTeX Converter",
      description:
        "Paste a table from Excel, Sheets or CSV and get Markdown, HTML or LaTeX code with alignment and proper escaping. Free table converter in your browser.",
      intro: "Paste a table from a spreadsheet, CSV, HTML, Markdown or JSON, tweak it in a grid and copy Markdown, HTML, LaTeX, SQL and more.",
      keywords: ["table to markdown", "csv to markdown table", "excel to latex table", "html table to markdown", "markdown table generator"],
      related: ["json-csv-yaml-xml-toml-converter", "xml-formatter-and-xpath", "env-json"],
      lastModified: "2026-12-04",
      ready: true,
    },
  ],
  navGroups: [
    { label: "JSON", slugs: ["", "json-diff", "json-schema-generator-and-validator", "jsonpath-jq", "json-to-types"] },
    { label: "Convert & Validate", slugs: ["json-csv-yaml-xml-toml-converter", "yaml-validator", "xml-formatter-and-xpath", "env-json", "table-to-markdown-html-latex"] },
  ],
};
