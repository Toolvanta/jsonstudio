# JSON & Data Converter (jsonbench.netlify.app)

JSON & Data Converter is a set of ten browser tools for developers who work with JSON, YAML, XML, TOML, CSV and .env files: format and validate, diff, generate schemas and types, query with JSONPath, jq and JMESPath, convert between formats and turn tables into Markdown, HTML or LaTeX. It is for backend and frontend developers, DevOps engineers, QA testers and data people who paste API responses and config files that often contain tokens and customer data, so nothing is uploaded. All ten tools are finished; this README is the build prompt to bring the site to best in class, apply its own identity and ship it in 11 languages.

## 1. Project at a glance

| Item | Value |
|---|---|
| Folder | `.` (repo root) (merged from jsonstudio and dataswitch; the live domain is jsonbench) |
| Live URL | https://jsonbench.netlify.app |
| Category | C. Developer & Data |
| Sister projects | CSV Toolkit (csvbench, folder `csvtoolkit`), Developer Code Converters (codeconvert), Developer and Text Utilities (devutils), SEO Toolkit (seokit) |
| Local dev port | 4028 (`npm run dev`, then http://localhost:4028) |
| Tools ready | 10 of 10 (all `ready: true` in `site.config.ts`) |
| Audience 1: backend and API developers | People debugging an API response, comparing two payloads from staging and production, or writing a JSON Schema for a contract test |
| Audience 2: frontend and mobile developers | People turning a sample response into TypeScript interfaces or Zod schemas, and querying deep JSON to find one field |
| Audience 3: DevOps and platform engineers | People converting YAML to JSON for a pipeline, linting a GitHub Actions workflow or docker-compose file, and turning a .env file into a Kubernetes ConfigMap or Secret without pasting secrets into a website that uploads them |
| Audience 4: QA, data and documentation people | Testers diffing fixtures, analysts converting JSON to CSV, and writers turning spreadsheet tables into Markdown or LaTeX for docs and papers |
| One-line promise | Paste it, see exactly what is wrong or different, and copy the fixed or converted result, with your data never leaving the browser |

## 2. Prompt for the AI agent

You are improving JSON & Data Converter at jsonbench.netlify.app, a static site of ten finished developer tools: JSON Formatter & Validator, JSON Diff, JSON Schema Generator & Validator, JSONPath & jq Tester, JSON to Types, a JSON, YAML, XML, TOML, CSV and .env converter, YAML Validator, XML Formatter & XPath, .env to JSON, and Table to Markdown, HTML and LaTeX. The tools already work well and are covered by unit tests in `lib/`. Your job is to make them the best in their niche, give the site its own identity, translate it into 10 more languages and tighten SEO.

Your users are developers, DevOps engineers, QA testers and data people. They paste API responses, config files and environment files that often contain access tokens, customer records and internal hostnames. They want precise errors (line, column, path), speed on large inputs, keyboard control, and certainty that nothing is uploaded.

The standard to beat is the long-running ad-heavy JSON formatter sites that send input to a server, the IDE plugins that need installing, and command-line tools like jq that are powerful but unforgiving. Beat them with exact diagnostics, workers for large input, honest notes when a conversion loses information, shareable links that do not leak data, and a calm console interface without ads in the work area.

Hard constraints:

- Browser only. No server, no uploads, no database, no paid API. Query engines and parsers stay in plain TypeScript without `eval`.
- Next.js static export (`output: "export"`). Page shells, intros, steps, FAQs and explainers render at build time; tools stay client components.
- English plus 10 languages (es, pt, fr, de, ru, ar, ur, hi, id, zh), as in section 6.
- The identity in section 5: Martian Mono and Golos Text, brand colour #84CC16, the console layout and the status line detail. The site currently uses the shared Inter and Poppins look with accent #69db7c; replace it.
- Technical SEO from section 7 and on-page SEO from section 8. Current custom titles are too long; use the ones in section 8.
- The quality bar in section 9, including removing the em and en dashes still present in `site.config.ts` and a few components.

Order of work: first apply the identity (fonts, tokens, console layout, status line) without changing tool behaviour, and fix the dash and title issues. Then add the upgrades in section 3, highest value first: the formatter, diff and converter upgrades, then the rest. Then add the locale routing and translate in the rollout order in section 6. Keep all existing tests passing, add tests for every new function, and check the bundle budget after each tool.

## 3. Tools and features

| Tool | Route | Status | Priority |
|---|---|---|---|
| JSON Formatter & Validator | `/` | Finished | P1 |
| JSON ↔ CSV/YAML/XML/TOML | `/json-csv-yaml-xml-toml-converter/` | Finished | P1 |
| JSON Diff | `/json-diff/` | Finished | P1 |
| JSON to Types | `/json-to-types/` | Finished | P2 |
| JSONPath & jq Tester | `/jsonpath-jq/` | Finished | P2 |
| YAML Validator | `/yaml-validator/` | Finished | P2 |
| JSON Schema Generator & Validator | `/json-schema-generator-and-validator/` | Finished | P2 |
| XML Formatter & XPath | `/xml-formatter-and-xpath/` | Finished | P3 |
| .env ↔ JSON | `/env-json/` | Finished | P3 |
| Table to Markdown/HTML/LaTeX | `/table-to-markdown-html-latex/` | Finished | P3 |

Shared facts for every tool, from the code: files over 50 MB are refused (`MAX_BYTES` in `lib/limits.ts`); input over 1,000,000 characters is processed in a Web Worker with a Cancel button (`WORKER_CHARS`); everything runs in the browser. The pure logic lives in `lib/` (`json.ts`, `diff.ts`, `schema.ts`, `jsonpath.ts`, `jq.ts`, `jmespath.ts`, `types.ts`, `tree.ts`, and `lib/dc/` for the converters) with tests beside them.

### JSON Formatter & Validator

Route `/`. Paste or drop JSON to format, minify, sort keys and validate it with the exact line and column of any error.

Existing features:

- Input: type or paste, drop a file on the editor, or Upload file (.json, .jsonl, .ndjson, .txt, .json5, .jsonc); files over 50 MB refused with a message.
- Plain text editor with a line-number gutter, error and warning line markers, and Load example.
- Live validation 300 ms after typing stops for documents up to 1,000,000 characters; larger ones validated or formatted on demand in a worker with Cancel.
- Format with 2 spaces, 4 spaces or Tab (Ctrl+Enter), Minify (Ctrl+Shift+M), Sort keys A to Z or Z to A, and a separate Validate button. Number and string spelling is kept exactly, so big integers and values like 1.0 are not rewritten.
- Unescape string (including several layers of stringified JSON) and Escape as string; a banner offers Unescape it when the document is a string containing JSON.
- Repair for JSON5 or JavaScript object input: lists every fix (single quotes, unquoted keys, trailing commas, comments, NaN, undefined, Infinity, Python literals, odd number formats) with line and column, applies them only on Fix it, then re-checks as strict JSON.
- JSON Lines detection offers Format each line, Convert to one array, or Minify each line.
- Errors with exact line and column and a Go to error link.
- Up to 50 clickable warnings: duplicate keys, invisible characters, lone surrogates, numbers that lose precision in JavaScript, negative zero.
- Statistics: size in bytes, depth, key count, object count, array count, longest string.
- Text, Tree and Table tabs. The Tree is virtualized, with Expand all, Collapse all, To level 1 to 10, keyboard navigation (arrows, Home, End, Enter), search over keys, values or paths with Prev and Next and Show only matches, and Copy path, Copy value and Copy pointer (JSONPath and JSON Pointer). Clicking a node copies its JSONPath.
- Table view for arrays of objects: sortable columns, 500 rows at a time with Show more, Copy, and Download as table.csv.
- Copy, Download .json (data.json), Clear.
- Input remembered in `localStorage` (`jsonstudio:fmt:text`, only when 200,000 characters or less), plus indent and sort direction.

Upgrades:

1. A real code editor surface (CodeMirror 6 loaded on demand, under the bundle budget) with bracket matching, folding and search, keeping the current error markers.
2. Status line (section 5) showing validity, size, depth and cursor line and column at all times.
3. "Copy as" menu: JavaScript object literal, Python dict, PHP array, cURL `--data` body, and a JSON string literal for embedding.
4. Format options: indent size 1 to 8, keep short arrays on one line (up to N characters), and escape non-ASCII as `\u` sequences.
5. Large file mode: for inputs above 10 MB, show the Tree from a streaming tokenizer without building the full text editor model.
6. A "compare with clipboard" button that opens JSON Diff with this document on the left.
7. A share link that stores the document compressed in the URL hash for documents under 8 KB, with an explicit warning before including data.

### JSON Diff

Route `/json-diff/`. Compare two JSON documents by structure, not by formatting.

Existing features:

- Two editors, Left (original) and Right (changed), each with Upload, drag and drop, Clear, and per-side error lines with Go to error. Load example, Swap sides, and Format both first (2-space indent).
- Files over 50 MB refused. Both sides and options remembered in `localStorage` (`jsonstudio:diff:*`).
- Options: Ignore key order (on by default), Case-insensitive strings, Treat 1 and 1.0 as equal (on by default).
- Match array objects by a key such as id instead of by position; when both arrays share a unique key, a banner suggests it in one click.
- Ignore paths: comma or newline separated globs such as `users.*.updatedAt` or `**.meta` (`*` is one level, `**` any depth).
- Live comparison with a 400 ms debounce; above 1,000,000 characters combined it runs in a worker on Compare, with Cancel.
- Counts of added, removed and changed values, or a message that the documents are structurally identical.
- Side-by-side pretty-printed panes with highlighted changed lines, Previous and Next difference buttons with an "n of total" counter, and an All changes list with path, old value and new value; clicking a path scrolls both panes. Panes show the first 4,000 lines.
- Hints when an array changed in many places by position and matching by key would be cleaner.
- Text diff tab: both sides formatted with 2 spaces and compared line by line; documents too large for a line diff get a message to use the structural view.
- Generated JSON Patch (RFC 6902) with Copy and Download (patch.json); JSON Merge Patch (RFC 7386) with Copy; Copy text report (one line per change).
- Apply a patch to the left document: JSON Patch or Merge Patch, pasted or generated; see, copy or replace the left document with the result; invalid patches show an error.

Upgrades:

1. Inline (unified) view as an alternative to side by side, better on narrow screens.
2. Word-level highlighting inside changed string values.
3. Ignore by value pattern (for example any ISO timestamp or UUID) in addition to ignore paths.
4. Three-way compare (base, left, right) for merge conflicts in config files.
5. Export the diff report as Markdown for a pull request comment, and as HTML.
6. Remember several named comparisons on the device, with a clear delete.

### JSON Schema Generator & Validator

Route `/json-schema-generator-and-validator/`. Infer a schema from samples and validate documents against a schema.

Existing features:

- Up to 10 sample documents (Add another sample, Remove, Upload each), merged so keys missing from some samples become optional and differing types are combined.
- Drafts 2020-12, 2019-09 or draft-07 (sets `$schema`).
- Options: all keys required or nothing required; additionalProperties not set, true or false; nullable as `type: ["string","null"]` or `anyOf` with null; optional title.
- Detect formats (date-time, date, time, uuid, email, uri, ipv4), Detect enums, and Extract repeated shapes to `$defs`.
- Large integers read from their raw spelling so they stay integers; syntax errors reported with sample number and position.
- Validate a pasted or uploaded document (or sample 1) against the editable schema, updating 350 ms after typing.
- Eval-free validator covering type, const, enum, minimum, maximum and exclusive limits, multipleOf, string length, pattern, format, items and prefixItems, contains, minItems, maxItems, uniqueItems, properties, patternProperties, additionalProperties, propertyNames, required, dependentRequired or dependencies, allOf, anyOf, oneOf, not, if/then/else and `$ref`.
- Each error shows keyword, instance path (JSON Pointer), message and line number; clicking jumps to the spot. Up to 200 errors with a note when more exist.
- Format assertion checkbox (off by default) for date-time, date, time, email, uuid, uri, ipv4, ipv6, hostname, regex.
- The schema itself is checked with problems listed by pointer. Remote `$ref` is never fetched: referenced schemas go in a Definitions box (a schema with `$id`, or an array or map of schemas); unresolved references are listed. Keywords not evaluated (unevaluatedProperties, unevaluatedItems, `$dynamicRef`, `$recursiveRef`, contentSchema) are named, not silently ignored.
- Editable schema with Upload schema, Copy and Download (schema.json); Generate example document; Show property table (type, required, description, constraints).
- Large input in a worker with Cancel. Samples, schema, document and options remembered (`jsonstudio:schema:*`).

Upgrades:

1. Evaluate `unevaluatedProperties` and `unevaluatedItems`, which many 2020-12 schemas rely on, with tests from the official JSON Schema test suite (vendored fixtures, run in CI).
2. Validate many documents at once (JSON Lines or several files) with a pass and fail summary.
3. OpenAPI 3.1 component extraction: paste an OpenAPI document and pick a schema by name.
4. Schema to documentation: a Markdown table of properties, ready for a README.
5. Infer min and max lengths and numeric ranges from samples as an option, clearly marked as guesses.

### JSONPath & jq Tester

Route `/jsonpath-jq/`. Query JSON with JSONPath (RFC 9535), jq or JMESPath with live results.

Existing features:

- Document editor (paste, drop or Upload, Load example). JSON Lines accepted: jq runs over each record and the status notes the record count. Files over 50 MB refused.
- Switch between JSONPath, jq and JMESPath; changing language swaps the expression only while it is still the untouched default.
- JSONPath per RFC 9535: names, brackets, wildcards, indexes including negative, slices, recursive descent and filters. Script expressions like `[(@.length-1)]` are rejected, never executed. Each result shows its path; matched lines are marked in the editor (first 300 hits).
- jq: filters, pipes, comma, slices, iteration, object and array construction, string interpolation, arithmetic and comparison, if/elif/else, try/catch, reduce, `as $x` bindings, assignment operators (=, |=, +=), del, paths, getpath, about 100 builtins and the @csv, @tsv, @json, @base64, @uri, @html and @sh formats. Not supported and reported as errors: def, foreach, label/break, import, destructuring patterns, date builtins and SQL-style builtins. A step budget and time limit stop runaway queries.
- jq options: -r raw strings, -c compact, -s slurp, and variables as name=value lines used as `$name` (like `--arg`).
- JMESPath: projections, filters, slices, pipes, multiselect lists and hashes, backtick literals and the common functions.
- Live results 300 ms after typing, or Run or Enter; result count (up to 500 listed; JSONPath capped at 5,000), a No match message, Copy results.
- Query errors with a caret under the position; document errors with line and column and a jump link.
- Documents over 1,000,000 characters run in a worker with Cancel.
- Pick a path from the document tree: clicking a node inserts its path in the active language's syntax.
- Cheat sheet per language with 11 to 14 clickable examples.
- Recent queries: the last 12 successful queries with Clear history.
- Copy share link with expression, language and the document (only under 2,000 characters) in the URL hash.
- Document, language, expression and jq options remembered (`jsonstudio:query:*`).

Upgrades:

1. jq `def` (user functions) and `foreach`, the two most requested missing features, with tests from jq's manual examples.
2. Side-by-side "explain" mode for jq that shows the intermediate output after each pipe stage.
3. Convert between query languages where possible (a simple JSONPath to the equivalent jq and JMESPath), with a note when there is no equivalent.
4. Save named queries per document shape, and export the query history as a text file.
5. Output as CSV when the result is an array of objects, linked to CSV Toolkit for larger work.

### JSON to Types

Route `/json-to-types/`. Generate typed models from sample JSON.

Existing features:

- Up to 10 samples (Add, Remove, Upload, drop) merged into one model: keys missing from some samples become optional, differing types become unions. Load example.
- Per-sample errors with line, column and Go to error; files over 50 MB refused.
- Targets: TypeScript (interface or type alias, optional readonly and export), Go (structs with json tags and omitempty, `time.Time` for dates), C# (class or record, JsonPropertyName, DateTimeOffset), Java (POJO or record, Jackson @JsonProperty, Instant and LocalDate), Python (dataclass, TypedDict or Pydantic v2), Zod schemas and Rust (serde Serialize and Deserialize derives).
- Options: root type name (default Root); optional fields inferred, all or none; null as a nullable type or an optional field.
- Naming: language default, camelCase, PascalCase, snake_case or keep JSON keys. Reserved words and clashing type names are renamed safely (suffix Model or a number), with the original key kept in an annotation.
- Detect dates (date-time and date strings become date types) and Detect map-like objects (3 or more ID-like keys such as numbers or UUIDs become a map type).
- Identical shapes reused under one name; singular names derived from array keys (orders becomes Order).
- Syntax-highlighted output, Copy, and Download file (types.ts, schema.ts, models.go and so on).
- Notes for lossy cases: integers beyond 2^53-1, always-null or empty-array fields of unknown type, mixed types with no direct equivalent, nesting deeper than 40 levels, a non-object root.
- Live generation 300 ms after typing; above 1,000,000 characters a Generate button runs a worker with Cancel.
- Check another document: a structural round trip listing up to 20 places where a second document does not fit.
- Sample 1 and all options remembered (`jsonstudio:types:*`).

Upgrades:

1. More targets: Kotlin data classes (kotlinx.serialization), Swift Codable structs, Dart classes for Flutter, PHP typed classes. Each with fixture tests.
2. Update the meta description and H1, which mention only five languages, to include Zod and Rust.
3. Generate from a JSON Schema as well as from samples (linked from the schema tool).
4. Per-field overrides: click a field to set its type or mark it required before copying.
5. A "both directions" view for TypeScript: types plus a Zod schema and an inferred type in one file.

### JSON ↔ CSV/YAML/XML/TOML

Route `/json-csv-yaml-xml-toml-converter/`. Convert between JSON, YAML, XML, TOML, CSV, TSV, .env and query strings.

Existing features:

- Paste, type, drop or Upload; files over 50 MB refused. Sources: JSON, YAML, XML, TOML, CSV, TSV, .env and URL query string (a full URL also works; the part after `?` is used).
- From: Auto-detect (shows what was detected) or manual. Load example. Swap exchanges formats and moves output back to input.
- Targets: JSON (indent 2, 4, 8, tab or minified), YAML, XML, TOML, CSV, TSV, .env or query string. Options appear only for the formats involved, with Reset options.
- YAML: version 1.2 (yes and no are text) or 1.1 (booleans), indent 2 to 8, block, short lists inline or all-flow, quoting only when needed or single or double quotes; multi-document input with `---` is read.
- XML: root element name, array item name, declaration on or off, attribute prefix (default `@_`), text node key (default `#text`), detect numbers and booleans when reading.
- TOML: nested tables as sections or inline tables; null values dropped or written as empty strings.
- CSV and TSV: delimiter auto, comma, semicolon, tab or pipe; header row on or off; type inference for numbers, booleans and null; rebuild nested objects from dotted headers; flatten nested values to a.b.c columns (custom separator) or keep them as JSON text; LF or CRLF; quote every field; Excel-safe export (UTF-8 BOM plus a guard that prefixes cells starting with = + - @).
- .env: flat or nested by `__` or `_`, optional number and boolean detection. Query string: optional number and boolean detection, bracket syntax for nesting and arrays.
- Lossy conversion warnings: YAML comments, anchors and aliases lost; XML attributes and comments; CSV with no types or nesting; TOML with no null or top-level list; XML list wrapping; .env and query strings turning every value into text.
- Optional Round-trip check converts back and reports identical data or up to 20 differences.
- Errors with stage (input or output), line, column and a jump link.
- Table preview for array data: column names with inferred types and the first 50 rows (up to 60 columns).
- Copy and Download (converted.json, .yaml, .xml, .toml, .csv, .tsv, .env or .txt).
- Inputs over 1,000,000 characters converted in a worker with a progress bar and Cancel.
- Input, formats and options remembered (`data-convert:home`, only when under 800,000 characters).

Upgrades:

1. Dedicated landing routes for the top pairs (JSON to YAML, YAML to JSON, JSON to CSV, CSV to JSON, XML to JSON) that preset the converter and carry their own H1, intro and FAQ, added to `site.config.ts` as real tools only when each has unique content.
2. JSON5 and JSONC as sources, reusing the formatter's repair.
3. Properties files (Java `.properties`) and INI as sources and targets, with lossy warnings.
4. Batch convert several files into a ZIP using `shared/core/zip.ts`.
5. A hand-off to CSV Toolkit for CSV outputs over 50 MB.

### YAML Validator

Route `/yaml-validator/`. Check YAML syntax, typing, lint rules and schema.

Existing features:

- Paste, drop a .yaml or .yml file, or Upload (files over 50 MB refused); Load example fills a sample GitHub Actions workflow.
- YAML 1.2 (yes and no are text) or 1.1 (booleans).
- Multi-document files validated per document, with a button per document showing start line and status (ok, empty or error).
- Syntax errors with line, column and a jump link; alias expansion capped at 1,000,000 nodes against alias bombs.
- Parsed result as JSON (Copy, Download parsed.json).
- Type resolution table for plain values: line, written form, resolved type (null, bool, int, float, string), value and note; first 300 rows with line links.
- Anchors and aliases list: where each anchor is defined and every line where it is used.
- Optional JSON Schema check with built-in starter schemas (GitHub Actions workflow, docker-compose file, OpenAPI 3.0 root) or a pasted schema; each problem with line, path and message.
- Lint rules: trailing spaces, line length (120), truthy values (yes, no, on, off flagged because 1.1 and 1.2 disagree), alphabetical key order (off by default), consistent indentation; up to 200 findings with line and column links.
- Format (keep comments): re-indent to 2, 4 or 6 spaces, trim trailing spaces, collapse blank lines, keep comments, quoting and key order; refuses to run until the YAML is valid.
- Inputs over 1,000,000 characters in a worker with Cancel; input and settings remembered (`data-convert:yaml`).

Upgrades:

1. More starter schemas: Kubernetes core objects (Deployment, Service, ConfigMap), GitLab CI, Azure Pipelines, with the schema version shown and a dated source note.
2. Configurable lint rules saved as a profile, and export of findings as a yamllint-style text report.
3. Show merge key (`<<`) results inline.
4. Duplicate key detection highlighted as an error, matching YAML 1.2 rules.

### XML Formatter & XPath

Route `/xml-formatter-and-xpath/`. Format, check and query XML.

Existing features:

- Paste, drop or Upload (.xml, .xsd, .svg, .rss, .atom, .txt; files over 50 MB refused); Load example fills a sample catalog with namespaces.
- Pretty-print with 2 spaces, 4 spaces or Tab, or Minify; Sort attributes and Keep comments options.
- Well-formedness checks with line and column and a jump link; invalid control characters, unknown entities and unclosed tags reported. Only well-formedness is checked; XSD and DTD validation is not offered.
- A DOCTYPE is skipped with a notice; external entities and DTDs are never loaded.
- Copy and Download (output.xml or output.min.xml); inputs over 1,000,000 characters in a worker; parsing limit 20 MB.
- XPath 1.0 by the browser's native engine; live results 250 ms after typing.
- Result types node list (with count), string, number or boolean; nodes in a table with kind (element, attribute, text, comment, CDATA) and serialized text; first 1,000 shown.
- Namespace prefix table (prefix=uri per line) and Fill from the document, which suggests prefixes (the default namespace gets `d`); a hint explains mapped prefixes when a query finds nothing in a default-namespace document.
- Clear messages for invalid expressions and unknown prefixes; XPath and the tree for inputs up to 1 MB.
- Collapsible tree of elements, attributes and text (first 1,500 nodes).
- XML to JSON preview with `@_` attribute prefix and `#text` key (Copy, Download data.json).
- Escape, unescape and CDATA helper.
- Input and settings remembered (`data-convert:xml`).

Upgrades:

1. Click a tree node to insert its XPath, matching the JSONPath tester.
2. Canonical XML (C14N) output for signing and diffing.
3. Structural XML diff, reusing the JSON diff engine on the XML to JSON mapping, with a note about attribute and order semantics.
4. XSD validation is a common request; add it only if a small, audited validator fits the budget, otherwise keep the current clear statement that it is not offered.

### .env ↔ JSON

Route `/env-json/`. Convert .env files to JSON and other formats and back, safely.

Existing features:

- Two directions: .env to JSON or other formats, and JSON to .env or other formats. Paste, drop or Upload (.env, .txt, .json; files over 50 MB refused); input over 2 MB rejected with a message. Load example.
- dotenv rules: optional `export` prefix, single, double and backtick quotes, escapes in double quotes, inline comments, multi-line quoted values, blank lines and comments kept out of the data.
- Key case as written, UPPER_CASE or lower_case; Sort keys.
- .env to JSON: nest keys by `__` or `_` (DB__HOST becomes db.host), detect numbers and booleans, Expand `${VARIABLES}` (undefined and circular references listed as unresolved).
- JSON to .env: join nested keys with `__`, `_` or a dot; lists become indexed keys; null becomes an empty value; optional export prefix.
- Outputs: JSON, normalized .env, Docker `--env-file`, docker-compose `environment:` block, Kubernetes ConfigMap, Kubernetes Secret (base64), GitHub Actions `env:` block, shell export lines.
- Format-specific warnings (Docker cannot hold line breaks, base64 is not encryption, real secrets belong in GitHub Actions secrets).
- Copy and Download (env.json, .env, env.sh or env.yaml).
- Warnings: invalid names, duplicate keys (last wins), text after a closing quote, unterminated quotes with line number, keys that could not be nested.
- Secret detection by key name (SECRET, TOKEN, PASSWORD, API_KEY, PRIVATE, AUTH, DSN and similar): values masked in the preview by default, likely secret keys listed, Copy and Download still use real values.
- Compare two .env files: only in A, only in B, different, same; secret values masked unless Reveal.
- Generate `.env.example`: values blanked, comments and export prefixes kept.
- No values logged; input not saved by default; a Remember my input on this device toggle (off by default) stores it (`data-convert:env`), and turning it off clears the copy.

Upgrades:

1. Secret detection by value shape as well as key name (high-entropy strings, known token prefixes), with the rule list documented on the page.
2. More outputs: systemd `Environment=` lines, Helm `values.yaml` block, Azure App Service and AWS ECS task definition environment arrays.
3. Merge several .env files with precedence (`.env`, `.env.local`, `.env.production`) and show which file each final value came from.
4. Validate against a `.env.example`: list missing and extra keys.

### Table to Markdown/HTML/LaTeX

Route `/table-to-markdown-html-latex/`. Turn pasted tables into code for docs and papers.

Existing features:

- Paste cells from Excel or Google Sheets (tab separated), CSV, an HTML table, a Markdown table or a JSON array (of objects or arrays); drop or Upload (.csv, .tsv, .txt, .html, .md, .json); input type auto-detected or chosen; Load example.
- Merged cells (colspan and rowspan) expanded into empty cells; short rows padded to the widest row.
- Grid editor (first 100 rows shown; output includes every row) with cell editing, Add row, Add column, delete row or column, move columns, per-column alignment.
- First row is a header toggle; Trim spaces; Remove empty rows and columns; Transpose; Right-align numbers; Sort by column A to Z or Z to A with numeric-aware sorting.
- Outputs: Markdown (GFM) with optional padding and alignment markers, HTML, LaTeX, CSV, TSV, JSON, SQL INSERT, MediaWiki and reStructuredText.
- Markdown escapes pipes and backslashes, writes line breaks as `<br>` and adds a header row when missing.
- HTML: CSS class, thead and tbody on or off, inline border styles, escaped characters.
- LaTeX: booktabs or plain tabular, caption and label, special characters escaped, with notes about booktabs, longtable, adjustbox and inputenc for wide, long or non-ASCII tables.
- JSON as objects keyed by header or arrays; SQL with table name, values quoted unless numeric, empty cells as NULL.
- Live preview that respects alignment; Copy and Download (table.md, .html, .tex, .csv, .tsv, .json, .sql, .wiki or .rst).
- Pasted text remembered (`data-convert:table`).

Upgrades:

1. More outputs: AsciiDoc, Jira and Confluence wiki markup, Textile, and Typst tables.
2. Number formatting per column (decimal places, thousands separator) for LaTeX and HTML output.
3. Keep merged cells as real colspan and rowspan in HTML and `\multicolumn` in LaTeX when the source has them, as an option.
4. Paste an image of a table is out of scope (no OCR); say so in the FAQ.

### Cross-tool upgrades

- Unify `localStorage` keys under one prefix (`jsonbench:`) with a one-time migration from `jsonstudio:*` and `data-convert:*`, and a "Clear everything this site stored" button.
- A command palette (Ctrl+K) to switch tools carrying the current input along ("Open this in JSON Diff", "Query this").
- Consistent keyboard shortcuts across tools, listed in a `?` overlay.

### Build order for the upgrades

1. Identity, status line, dash and title fixes (all tools at once).
2. Formatter, converter and diff upgrades: highest search demand.
3. JSON to Types targets (Kotlin, Swift, Dart) and the jq `def` and `foreach` support.
4. YAML, schema, .env, XML and table upgrades.
5. Cross-tool command palette and storage migration.

## 4. UI and UX

**Home page.** The home page is the JSON Formatter & Validator, with the H1 and a one-line intro above the editor. Below it, the ten tools in the two named groups already defined in `site.config.ts` `navGroups`:

- JSON: Formatter & Validator, Diff, Schema Generator & Validator, JSONPath & jq Tester, JSON to Types.
- Convert & Validate: JSON ↔ CSV/YAML/XML/TOML, YAML Validator, XML Formatter & XPath, .env ↔ JSON, Table to Markdown/HTML/LaTeX.

Each tool is a terminal-style row (a `$` prompt glyph, the tool name, a one-line description) rather than a card. Then the explainer about JSON errors and number precision (already written in `app/page.tsx`), the latest posts and the FAQ.

**Tool page anatomy (console).** Desktop:

- A tab strip under the header like terminal tabs: the tools of the current group, the active tab in lime.
- The workspace: input pane and output pane, side by side above 1100 px and stacked below; option toolbars sit above each pane as compact rows of controls.
- The status line at the bottom of the workspace (signature detail).
- Below the workspace: explainer, How to use, FAQ, related tools; the sponsor list sits in a one-line panel under the status line, styled like a muted log line with the sponsor name and link, never inside the panes.

**States.**

- Empty: every tool has Load example, and the editor shows a placeholder with a one-line hint and the shortcut ("Paste JSON or drop a file. Ctrl+Enter formats.").
- Loading: worker jobs show the existing Busy component with a progress bar where available and Cancel; the status line shows "worker: running".
- Errors: plain sentences with position, as now ("Unexpected character } at line 14, column 3. A comma is probably missing on line 13."), always with Go to error.
- Success: the status line turns to "VALID" and offers the next action (Copy, Download, Open in Diff).

**Mobile at 360 px.** Panes stack; toolbars collapse into a single Options sheet; the status line stays fixed at the bottom with the two most useful facts; editors use a 14 px font and keep horizontal scroll rather than wrapping JSON.

**Accessibility (WCAG 2.2 AA).** Editors are labelled textareas (or CodeMirror with its accessible configuration); error markers have text equivalents in the error list; the Tree view keeps its keyboard model; live regions announce validity changes politely; all shortcuts have visible buttons; focus outlines are lime on dark and violet on light, 2 px.

**Autosave and reset.** Inputs and options autosave as today, with the size limits kept; secrets in .env stay off by default. Each tool gets a "Reset tool" button, and a site-wide clear button lives on the privacy page and in the command palette.

**Undo.** Format, Minify, Sort keys, Fix it, Swap and Apply patch push the previous text to an undo stack, so Ctrl+Z restores the input after a one-click transform; an "Undo format" link appears in the status line for 8 seconds.

**Share links.** The query tester already shares via the URL hash; extend the same pattern to the formatter, diff, converter and table tool for small inputs, always showing exactly what goes into the link and warning when it contains values that look like secrets.

**Print styles.** Schema property tables, diff reports and lint findings print as clean monospace reports without the console chrome.

**Performance budget.** Under 150 KB gzip JS per tool route (CodeMirror, if added, loads on demand after first interaction), LCP under 2.5 s on 4G, CLS under 0.1, INP under 200 ms (keep the existing 250 to 400 ms debounces and workers).

## 5. Visual identity

**Theme name: Lime Terminal.** From the registry tone "Terminal lime on near-black": a quiet terminal at night, green-yellow phosphor text on a near-black screen, with one violet accent for keys and links. Exact, focused and calm. Dark is the designed-first theme; light mode is a "paper terminal" with the same structure.

**Fonts.** Exactly two families.

- **Martian Mono** (headings and code): H1 to H3, tool names, tab labels, editor panes and the status line. Weights 400 (code) and 700 (headings).
- **Golos Text** (body): explanations, FAQ, labels and buttons. Weights 400 and 600.

```ts
// app/layout.tsx (replaces the current Inter and Poppins imports)
import { Martian_Mono, Golos_Text } from "next/font/google";

const heading = Martian_Mono({ subsets: ["latin", "latin-ext", "cyrillic"], weight: ["400", "700"], variable: "--font-display", display: "swap", preload: true });
const body = Golos_Text({ subsets: ["latin", "latin-ext", "cyrillic"], weight: ["400", "600"], variable: "--font-body", display: "swap", preload: false });
```

Both families have Cyrillic, so `ru` keeps Martian Mono for headings. The existing `--js-mono` variable in `app/jsonstudio.css` should point to `var(--font-display)`.

**Colour tokens.** The shared stylesheet in `shared/ui/styles.css` names body text `--tk-text` and uses `--tk-ink` for the dark header; when applying these values in this app's CSS, map `--tk-ink` below to the body text role.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--tk-brand` | #84CC16 | #84CC16 | Terminal lime: active tab, status line VALID, primary button fill |
| `--tk-brand-ink` | #0B1200 | #0B1200 | Text on lime fills |
| `--tk-accent-2` | #6D28D9 | #C4B5FD | Violet: JSON keys in highlighting, links, focus in light mode |
| `--tk-bg` | #F7F9F2 | #0C0F0A | Page |
| `--tk-surface` | #FFFFFF | #141A11 | Panes and panels |
| `--tk-ink` | #151A10 | #E6F0DA | Body and code text |
| `--tk-muted` | #586150 | #98A58A | Line numbers, hints |
| `--tk-border` | #DDE3D0 | #26301F | Pane borders |
| `--tk-success` | #3F6212 | #86EFAC | Valid, identical |
| `--tk-warning` | #8A5A00 | #F5B942 | Warnings, lossy conversion |
| `--tk-danger` | #B42318 | #F49A92 | Errors |

Measured with `node scripts/contrast.mjs`:

| Pair | Light | Dark |
|---|---|---|
| ink on bg | 16.67:1 | 16.39:1 |
| muted on bg | 6.11:1 | 7.43:1 |
| accent-2 on bg | 6.69:1 | 10.45:1 |
| accent-2 on surface | 7.10:1 | 9.59:1 |
| brand-ink on brand | 9.66:1 | 9.66:1 |
| brand on bg | not used as text | 9.77:1 |
| success, warning, danger on surface | 7.08, 5.93, 6.57:1 | 12.61, 10.04, 8.34:1 |

In dark mode lime may be used as text (9.77:1). In light mode lime is only a fill or a line; where green text is needed in light mode (for example "VALID"), use `--tk-success` #3F6212. Syntax colours keep the existing derived variables in `app/jsonstudio.css` (`--js-str`, `--js-num`, `--js-key`) but take keys from `--tk-accent-2`.

**Layout: console.**

- Header: 48 px near-black bar in both themes. Logo mark and "JSON & Data Converter" in Martian Mono 700 on the left; a `Ctrl+K` command field in the centre that searches tools and actions; language switcher on the right as a monospace locale code (`en`, `ur`) opening a list of native names, then the theme toggle.
- Home: formatter first, then the two groups as prompt-style lists, then the text sections in a 72-character column.
- Tool page grid: tab strip, two panes with a 1 px divider, toolbars above panes, status line below; content sections in a single column below the workspace.
- Panels: 2 px radius, 1 px borders, no shadows; buttons are flat with a 1 px border and a lime fill for the primary action.
- Icons: 1.5 px stroke, square caps, drawn on a 16 px grid to sit with monospace text; brackets and pipes used as glyphs where they read better than icons.
- **Signature detail: the status line.** Every tool has a full-width bar at the bottom of the workspace, like a terminal multiplexer status line: a lime segment with the state (`VALID`, `3 CHANGES`, `12 MATCHES`, `ERROR 14:3`), then size, depth or counts, then cursor line and column, then the worker state. Clicking the state segment jumps to the first error or change. No other project in the network uses a status line.
- Motion: the state segment changes colour with a 150 ms fade; worker progress fills the segment from left to right; the tab indicator slides 120 ms. With `prefers-reduced-motion: reduce` there is no slide and colour changes are instant.

**How this differs from its sisters.** CSV Toolkit (csvbench) is a light chalk-and-green dashboard with KPI tiles and a spreadsheet grid; Developer Code Converters (codeconvert) is deep cyan in a split layout with a live seam between languages; Developer and Text Utilities (devutils) is slate graphite with an electric yellow cursor in a sidebar; SEO Toolkit (seokit) is search magenta in a reference layout. JSON & Data Converter is the only near-black console in the category, the only one set in Martian Mono, and the only one whose key surface is a status line.

**Logo prompt.**

> A flat vector logo mark: a pair of curly braces facing each other, and between them a small tree of nodes: one root dot at the top connected by straight lines to two child dots, one of which has two more child dots. Braces in terminal lime #84CC16, node dots and lines in violet #C4B5FD, on a near-black #0C0F0A rounded square. Geometric, monoline, 2.5 px stroke at 64 px, square line caps, no gradients, no glow, no shadows, no text. Readable at 16 px, where the braces and three dots remain.

Negative prompt: text, letters, code snippets, matrix rain, glow, neon bloom, 3D, gradient, glossy, laptop or screen illustration, more than five nodes, thin hairlines.

Variants:

- Favicon: braces with a single dot between them, lime on #0C0F0A, 16, 32 and 48 px.
- Horizontal lockup: mark, then "JSON & Data Converter" in Martian Mono 700 in #E6F0DA on dark, #151A10 on light.
- Light version: braces #4D7C0F (the lime darkened for contrast on light), nodes #6D28D9, on #F7F9F2.

Deliverables in `public/brand/`: `logo.svg`, `logo-light.svg`, `lockup.svg`, `favicon.ico`, `apple-touch-icon.png` (180 x 180), `og-default.png` (1200 x 630: near-black background, the lockup, and a status line strip reading `VALID  12.4 KB  depth 5`).

## 6. Languages

English lives at the root. Ten more locales use prefixes: `es` Spanish, `pt` Portuguese, `fr` French, `de` German, `ru` Russian, `ar` Arabic, `ur` Urdu, `hi` Hindi, `id` Indonesian, `zh` Chinese (Simplified).

**What is translated.** Interface text, error and warning messages, explainers, steps and FAQs. Code, keywords, query syntax, file names, format names and JSON content are never translated. Error messages from the parsers in `lib/` must become message keys with parameters (line, column, token), so the worker returns structured errors and the page renders them in the locale.

**Routing.** `app/[locale]/...` with `generateStaticParams`, English slugs everywhere (`/zh/json-diff/`), no automatic redirects, a dismissible banner suggesting the browser's language.

**Messages.** Typed JSON message files per locale using `MessageDict` from `shared/core/i18n.ts`; fallback to English at runtime; a CI test fails on any missing key.

**Formatting.** `Intl.NumberFormat` for sizes, counts and statistics ("12,4 KB" in `de`), `Intl.DateTimeFormat` for dates in the interface. Numbers inside documents are shown exactly as written.

- `ar`: interface digits Arabic-Indic or Latin as a setting; line and column numbers in error messages follow it; editor gutters stay Latin.
- `ur`: lakh grouping option for large counts in the interface only.
- `hi`: lakh grouping option (`en-IN` style) in the interface only.

**RTL for `ar` and `ur`.** The page chrome is `dir="rtl"` with logical properties; the tab strip and toolbars mirror. Editors, the tree, query fields and output panes are always `dir="ltr"`, because code is left to right. The status line mirrors its segment order but keeps code positions LTR.

**Fonts per script.**

- Arabic: Noto Naskh Arabic for interface text; Martian Mono stays for code.
- Urdu: Noto Nastaliq Urdu with taller line height for prose; toolbars use the system Urdu font where Nastaliq height would break the compact controls.
- Hindi: Noto Sans Devanagari.
- Chinese: system font stack, no web font.
- Russian: Martian Mono and Golos Text both cover Cyrillic, so no fallback is needed.

**Localised content beyond words.**

| Tool | What changes per locale |
|---|---|
| Formatter | Explainer examples (decimal comma confusion in `de`, `fr`, `es`, `pt`, `ru`, `id`) |
| Converter | CSV defaults: semicolon delimiter and decimal comma hints for European locales; Excel-safe export emphasised |
| Table tool | Decimal separators in number alignment; LaTeX `babel` and `inputenc` notes for non-Latin scripts |
| .env, YAML, XML, Diff, Schema, Types, Query | Only words and examples |

**Rollout order.**

| Order | Locale | Reason |
|---|---|---|
| 1 | `zh` | Large developer audience searching for JSON tools in Chinese |
| 2 | `es` | Large developer community across Spain and Latin America |
| 3 | `pt` | Brazil's developer community is large and searches in Portuguese |
| 4 | `ru` | Strong developer audience; fonts already cover Cyrillic |
| 5 | `de` | Developers who search in German for "JSON formatieren" style queries |
| 6 | `fr` | French-speaking developers |
| 7 | `id` | Growing developer community in Indonesia |
| 8 | `hi` | Many Indian developers search in English, so Hindi comes later |
| 9 | `ar` | Needs RTL chrome with LTR code panes, more work |
| 10 | `ur` | Pakistani developers mostly search in English |

**SEO per locale.** Native titles, descriptions, H1, intro and FAQ, written for real queries (for example `de` "JSON formatieren und validieren", `es` "formatear JSON en línea"), hreflang for all 11 plus `x-default`, and a sitemap per locale.

## 7. Technical SEO

- **Rendering:** static export; the H1, intro, steps, FAQ and the long explainers (as in `app/page.tsx`) render at build time; tools are client islands. Keep explainers outside the client component as now.
- **URLs:** trailing slashes, lowercase, English slugs in every locale, one canonical per page on https://jsonbench.netlify.app (not the folder name).
- **Robots and sitemap:** `robots.txt` allows all and lists the sitemap; `sitemap.xml` lists all ten tools with hreflang alternates and the `lastModified` values from `site.config.ts`; any future coming-soon tool is `noindex` and left out.
- **Metadata:** Open Graph and Twitter large cards; a generated OG image per tool in the console style (tool name in Martian Mono, a two-line code fragment and the status line). Replace the long custom titles in `app/*/page.tsx` that go through `toolMetadata` with the section 8 titles.
- **JSON-LD:** `WebSite` and `Organization` on home; `WebApplication` per tool (`applicationCategory: "DeveloperApplication"`, `operatingSystem: "Any"`, free `offers`, `featureList`, `inLanguage`); `BreadcrumbList`; `FAQPage` only where the FAQ is visible (all ten tools show one today); `HowTo` from the existing steps.
- **Error pages:** a custom 404 in console style with a search over tools and tasks ("pretty print json", "yaml to json", "env to configmap").
- **Performance:** `display: "swap"`; preload only Martian Mono 700; screenshots in AVIF and WebP with dimensions; workers, the jq engine and CodeMirror (if added) load on demand.
- **Headers:** `netlify.toml` already sets immutable caching for `/_next/static/*`; add revalidated HTML caching and security headers: a CSP suitable for a static site with GA4 and blob workers (`default-src 'self'`; `script-src 'self' https://www.googletagmanager.com`; `worker-src 'self' blob:`; `connect-src 'self' https://www.google-analytics.com https://*.analytics.google.com`; `img-src 'self' data: blob:`; `frame-ancestors 'none'`), `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, and a `Permissions-Policy` that turns off camera, microphone and geolocation.
- **Internal links:** the `related` arrays in `site.config.ts` drive related tools; add the group hub links and sister links from the catalog (CSV Toolkit for large CSV, Developer Code Converters, Developer and Text Utilities).
- **Monitoring:** Search Console and Bing verification files, Lighthouse CI at 95 or more in all categories for home and three tools, and a link checker in CI.

## 8. On-page SEO

Lengths count characters including spaces. H1s and intros below replace or confirm those in `site.config.ts`.

### JSON Formatter & Validator (`/`)

- Intent: format, validate or view JSON quickly.
- Keywords: json formatter, json validator, json viewer online, json pretty print, json minify, json tree viewer.
- Title (49): JSON Formatter and Validator with Tree View, Free
- Description (150): Format, validate, minify and explore JSON in a tree view. Exact error line and column, big-number safe. Free JSON formatter that runs in your browser.
- H1: JSON Formatter and Validator with Tree Viewer
- Intro: Paste or drop JSON to format, minify, sort keys and validate it with the exact line and column of any error. Browse it as a tree or table and repair common mistakes, without uploading anything.
- How to use: as in `app/page.tsx` (paste, check the message, format or minify, explore and copy).
- FAQ: as in `app/page.tsx` (formatting, "Unexpected token", JSON versus JavaScript objects, safety of pasting tokens, fixing trailing commas, large numbers).
- Related: JSON Diff, JSONPath & jq, JSON Schema, JSON to Types.

### JSON Diff (`/json-diff/`)

- Intent: compare two JSON documents.
- Keywords: json diff, compare json, json compare online, json patch generator, json difference.
- Title (46): JSON Diff: Compare Two JSON Files Structurally
- Description (153): Compare two JSON documents structurally, ignoring key order, and export a JSON Patch. Highlights added, removed and changed values. Runs in your browser.
- H1: JSON Diff: Compare Two JSON Files Online (replaces the current H1 that contains an en dash)
- Intro: Compare two JSON documents by structure, not formatting. See added, removed and changed values at exact paths, match arrays by id, ignore paths, and export a JSON Patch or Merge Patch.
- How to use: 1. Paste left and right. 2. Set key order, array matching and ignored paths. 3. Step through changes. 4. Copy the patch or report.
- FAQ: How do I compare two JSON files? Does key order matter? How do I compare arrays of objects by id? What is a JSON Patch? How do I ignore timestamps? Is my data uploaded?
- Related: JSON Formatter, JSON Schema, JSONPath & jq.

### JSON Schema Generator & Validator (`/json-schema-generator-and-validator/`)

- Intent: create a schema from JSON or validate JSON against a schema.
- Keywords: json schema generator, json schema validator, generate schema from json, validate json against schema.
- Title (44): JSON Schema Generator and Validator, 2020-12
- Description (143): Generate a JSON Schema from sample JSON or validate a document against a schema, with exact error paths. Free JSON schema tool in your browser.
- H1: JSON Schema Generator and Validator
- Intro: Infer a schema (draft 2020-12, 2019-09 or draft-07) from one or many samples, edit it, and validate documents with the exact pointer, keyword and message for every error.
- How to use: 1. Paste samples. 2. Choose draft and options. 3. Edit the schema. 4. Validate a document.
- FAQ: How do I generate a JSON Schema from JSON? Which draft should I use? Why is a field optional? Are remote `$ref` URLs fetched? Which keywords are not evaluated? Can I check formats like email?
- Related: JSON to Types, JSON Formatter, JSON Diff.

### JSONPath & jq Tester (`/jsonpath-jq/`)

- Intent: test a JSONPath, jq or JMESPath expression.
- Keywords: jsonpath tester, jq playground, jmespath tester, jsonpath online, jq online.
- Title (48): JSONPath Tester and jq Playground, with JMESPath
- Description (151): Test JSONPath, jq and JMESPath expressions against your JSON with live results and a cheat sheet. Free query tester that runs entirely in your browser.
- H1: JSONPath Tester and jq Playground
- Intro: Query JSON with JSONPath (RFC 9535), jq or JMESPath and see live results with matched paths. Click a node to insert its path and use the built-in cheat sheets.
- How to use: 1. Paste JSON. 2. Pick the language. 3. Type or pick an expression. 4. Copy results or share the link.
- FAQ: What is the difference between JSONPath and jq? Which jq features are supported? Why does my filter return nothing? Can I use jq with JSON Lines? Is RFC 9535 JSONPath different from older JSONPath?
- Related: JSON Formatter, JSON Diff, JSON to Types.

### JSON to Types (`/json-to-types/`)

- Intent: generate types or classes from JSON.
- Keywords: json to typescript, json to go struct, json to c#, json to java class, json to python dataclass, json to zod.
- Title (48): JSON to TypeScript, Go, C#, Java, Python and Zod
- Description (159): Paste JSON and get TypeScript interfaces, Zod schemas, Go structs, C#, Java, Python or Rust types. Merge samples to find optional fields. Runs in your browser.
- H1: JSON to TypeScript, Go, C#, Java, Python, Zod and Rust
- Intro: Generate typed models from sample JSON for seven targets. Merge several samples to detect optional fields, rename invalid keys safely, and copy or download the result.
- How to use: 1. Paste one or more samples. 2. Pick the language. 3. Set naming and optional rules. 4. Copy or download.
- FAQ: How do I convert JSON to a TypeScript interface? How are optional fields detected? What happens to null values? How are dates typed? Why is a big integer flagged?
- Related: JSON Schema, JSON Formatter, JSONPath & jq.

### JSON ↔ CSV/YAML/XML/TOML (`/json-csv-yaml-xml-toml-converter/`)

- Intent: convert between data formats.
- Keywords: json to yaml, yaml to json, json to csv, csv to json, xml to json, toml to json, env to json.
- Title (41): JSON to YAML, CSV, XML and TOML Converter
- Description (148): Convert between JSON, YAML, XML, TOML, CSV and .env instantly with auto-detect and clear warnings for lossy conversions. Free, runs in your browser.
- H1: JSON to YAML, CSV, XML and TOML Converter
- Intro: Paste or drop JSON, YAML, XML, TOML, CSV, TSV, .env or a query string and get any other format back, with warnings about what the target format cannot hold.
- How to use: 1. Paste or drop input. 2. Check the detected format. 3. Pick the output and options. 4. Copy or download.
- FAQ: How do I convert JSON to YAML? Why are my YAML comments gone? How are nested objects written to CSV? Why does TOML drop null? What does the round-trip check do?
- Related: YAML Validator, XML Formatter & XPath, .env ↔ JSON, Table converter.

### YAML Validator (`/yaml-validator/`)

- Intent: check YAML syntax and structure.
- Keywords: yaml validator, yaml linter, yaml syntax checker, validate yaml online, yaml json schema.
- Title (44): YAML Validator and Linter, Check Syntax Free
- Description (149): Validate YAML syntax, find the exact line of errors, see how values are typed and optionally check against a JSON Schema. Free, runs in your browser.
- H1: YAML Validator and Linter
- Intro: Check YAML for syntax errors with line and column, see how every value is typed, lint style problems and validate against a JSON Schema such as a GitHub Actions workflow.
- How to use: 1. Paste or drop YAML. 2. Pick YAML 1.2 or 1.1. 3. Read errors, types and lint findings. 4. Format with comments kept.
- FAQ: Why is "no" turned into false? What is the difference between YAML 1.1 and 1.2? How do anchors and aliases work? Can I validate a docker-compose file? Will formatting remove comments?
- Related: JSON ↔ YAML converter, XML Formatter, .env ↔ JSON.

### XML Formatter & XPath (`/xml-formatter-and-xpath/`)

- Intent: format XML or test an XPath expression.
- Keywords: xml formatter, xpath tester, xml pretty print, xml minify, xml validator.
- Title (48): XML Formatter and XPath Tester, Free and Private
- Description (148): Pretty-print, minify and validate XML, then test XPath expressions with live results and namespace support. Free XML tool that runs in your browser.
- H1: XML Formatter and XPath Tester
- Intro: Format or minify XML, pinpoint well-formedness errors, browse a collapsible tree and test XPath 1.0 expressions with namespace prefixes.
- How to use: 1. Paste or drop XML. 2. Format or minify. 3. Map namespaces. 4. Test XPath.
- FAQ: Why does my XPath return nothing with a default namespace? Does it validate against XSD? Are external entities loaded? How do I minify XML? Can I convert XML to JSON?
- Related: JSON ↔ XML converter, YAML Validator, Table converter.

### .env ↔ JSON (`/env-json/`)

- Intent: convert .env files and produce deployment formats.
- Keywords: env to json, json to env, dotenv converter, env file to kubernetes configmap, .env.example generator.
- Title (52): .env to JSON Converter, Docker and Kubernetes Output
- Description (147): Convert .env files to JSON and JSON to .env, expand variables, nest keys and export for Docker, Kubernetes or GitHub Actions. Runs in your browser.
- H1: .env to JSON Converter (and Back)
- Intro: Turn .env files into JSON and back, expand variables, nest keys, export for Docker, Kubernetes or GitHub Actions, and compare two files without uploading secrets.
- How to use: 1. Paste the .env or JSON. 2. Choose direction and options. 3. Pick the output format. 4. Copy or download.
- FAQ: Is it safe to paste my .env file here? How do I make a Kubernetes Secret from a .env? Is base64 encryption? How are nested keys built? How do I make a .env.example?
- Related: JSON ↔ YAML converter, YAML Validator, Table converter.

### Table to Markdown/HTML/LaTeX (`/table-to-markdown-html-latex/`)

- Intent: turn a spreadsheet table into Markdown, HTML or LaTeX.
- Keywords: table to markdown, csv to markdown table, excel to latex table, html table to markdown, markdown table generator.
- Title (43): Table to Markdown, HTML and LaTeX Converter
- Description (150): Paste a table from Excel, Sheets or CSV and get Markdown, HTML or LaTeX code with alignment and proper escaping. Free table converter in your browser.
- H1: Table to Markdown, HTML and LaTeX Converter
- Intro: Paste a table from a spreadsheet, CSV, HTML, Markdown or JSON, tweak it in a grid and copy Markdown, HTML, LaTeX, SQL and more.
- How to use: 1. Paste the table. 2. Edit and align columns. 3. Pick the output. 4. Copy or download.
- FAQ: How do I convert Excel to a Markdown table? How are pipes escaped? Which LaTeX packages do I need? Can I make SQL inserts from a table? What happens to merged cells?
- Related: JSON ↔ CSV converter, XML Formatter, .env ↔ JSON.

### Site pages

| Page | Title | Description |
|---|---|---|
| Home | JSON Formatter, Diff, jq and Data Converter (43) | Format and validate JSON, compare files, test jq and JSONPath, generate types and convert YAML, XML, TOML, CSV and .env. Free and private in your browser. (154) |
| About | About JSON & Data Converter (27) | Who builds JSON & Data Converter, how its parsers and query engines run in your browser without eval, and why your data is never sent to a server. (146) |
| Contact | Contact JSON & Data Converter (29) | Email the maker of JSON & Data Converter about a parsing bug, a missing jq feature or a new format. Include a small sample if you can. No forms here. (149) |
| Privacy | Privacy Policy, JSON & Data Converter (37) | How JSON & Data Converter handles data: everything is processed in your browser, inputs stay on your device, and analytics load only with consent. (146) |
| Cookies | Cookie Policy, JSON & Data Converter (36) | The cookies and local storage JSON & Data Converter uses, what each stores, how long it lasts, and how to change consent or clear all saved inputs. (147) |
| Sponsors | Sponsors of JSON & Data Converter (33) | The sponsors who keep JSON & Data Converter free and ad-free in the work area, and how your company can join the sponsor list shown beside each tool. (149) |

### Blog post outlines

1. **Slug:** `/blog/json-big-numbers-precision/`
   - Angle: why IDs like 1234567890123456789 change after `JSON.parse`, how to spot it, and how to keep them safe across languages.
   - Sections: the 2^53 limit; how it shows up in APIs and databases; checking a payload with the formatter's precision warnings; options per language (strings, BigInt, custom parsers); common mistakes; FAQ.
   - Links to: JSON Formatter & Validator, JSON to Types, JSON Diff, and the sister site Developer Code Converters.
   - Verify first: the ECMAScript number specification and RFC 8259's note on interoperability, plus the exact behaviour of `JSON.parse` with a test in current Chrome, Firefox and Safari.
2. **Slug:** `/blog/env-file-to-kubernetes-secret/`
   - Angle: turning a .env file into a ConfigMap and Secret without leaking values, and what base64 does and does not protect.
   - Sections: dotenv parsing rules that trip people up; ConfigMap versus Secret; base64 is not encryption; generating `.env.example`; comparing environments; common mistakes.
   - Links to: .env ↔ JSON, YAML Validator, JSON ↔ YAML converter, and the sister site Developer and Text Utilities.
   - Verify first: the current Kubernetes documentation for Secret and ConfigMap formats and the dotenv parsing rules used by the most common libraries.

## 9. Quality bar: not vibe coded

**Writing.**

- No em dashes or en dashes anywhere. Known leftovers to fix: the site description in `site.config.ts` (an em dash), the JSON Diff `h1` in `site.config.ts` (an en dash), the custom titles in `app/xml-formatter-and-xpath/page.tsx` and `app/yaml-validator/page.tsx` (en dashes), the "Valid YAML" line in `app/yaml-validator/Tool.tsx`, the empty-cell marker in `app/_components/TableView.tsx` and the property table in `app/json-schema-generator-and-validator/Tool.tsx` (em dashes used as placeholders; use an empty cell with an `aria-label` or the word "none"), and the comment in `app/_components/meta.ts`.
- None of the banned phrases in `docs/PROJECT_RULES.md` ("unlock", "seamless", "elevate", "delve", "robust" and the rest).
- No invented numbers ("used by 1 million developers"); performance claims only from measured benchmarks with the input size named.
- Explainers stay technical and specific, as the current formatter explainer is: RFC numbers, concrete error examples, exact limits.

**Design.**

- No gradient hero, no emoji, no lorem ipsum, no fake terminal animations typing text.
- No default component-library look; the console style is applied to every control.
- 4 px spacing scale (4, 8, 12, 16, 24, 32); editor line height 20 px at 13 px.
- Real empty states with Load example in every tool (already present).

**Code.**

- TypeScript strict; keep the existing pure modules and their tests (`json.test.ts`, `diff.test.ts`, `schema.test.ts`, `query.test.ts`, `types.test.ts`, `tree.test.ts`, `ops.test.ts`, `highlight.test.ts`, and `lib/dc/*.test.ts` for convert, dotenv, table, xml and yaml).
- Every upgrade adds tests with worked examples, for example: `12345678901234567890` survives format and minify unchanged; a diff with arrays matched by `id` reports one change rather than five; jq `def f: . * 2; [.[] | f]` on `[1,2]` gives `[2,4]` once `def` lands; Kotlin output for a nested sample compiles in a CI fixture.
- Error messages from `lib/` move to message keys with parameters for translation.
- No dead code or commented-out blocks; the bundle check passes per route.

**Accuracy.**

- Each standard has its source noted in code comments (RFC 8259, RFC 9535, RFC 6902, RFC 7386, YAML 1.2.2, XPath 1.0, JSON Schema 2020-12).
- Starter schemas (GitHub Actions, docker-compose, OpenAPI, and any new ones) live in one place with their source URL and a "last checked" date shown in the tool.

## 10. Definition of done

- [ ] All 10 tools still pass their existing tests after the identity change
- [ ] Martian Mono and Golos Text via `next/font/google` replace Inter and Poppins; tokens from section 5 applied; brand colour #84CC16 replaces #69db7c in `site.config.ts`
- [ ] Console layout with tab strip and the status line on every tool, reduced motion respected
- [ ] Logo files in `public/brand/` (svg, light svg, lockup, favicon.ico, apple-touch-icon 180, og 1200 x 630)
- [ ] All em and en dashes listed in section 9 removed; `node scripts/check-dashes.mjs` passes
- [ ] Section 3 upgrades shipped in the build order, each with tests
- [ ] `localStorage` keys migrated to one prefix, with a clear-all control
- [ ] Interface and parser messages in all 11 locales, key-parity CI, RTL chrome with LTR code panes checked
- [ ] hreflang on every page, locale sitemaps, `x-default`
- [ ] Section 8 titles and descriptions in place within length limits
- [ ] JSON-LD validated (`WebSite`, `Organization`, `WebApplication`, `BreadcrumbList`, `FAQPage`, `HowTo`); OG image per tool
- [ ] Keyboard and screen reader checks on every tool (NVDA, VoiceOver), axe with no serious issues
- [ ] Bundle check passes (under 150 KB gzip JS per tool route); Lighthouse 95 or more in every category on home and three tools
- [ ] Security headers and CSP in `netlify.toml`
- [ ] Legal pages, owner details from `shared/core/owner.ts`, sponsor list on every tool page, consent banner and GA4 as in `docs/PROJECT_RULES.md`
- [ ] Two blog posts published with facts verified
- [ ] Deployed to https://jsonbench.netlify.app with Search Console and Bing verified
