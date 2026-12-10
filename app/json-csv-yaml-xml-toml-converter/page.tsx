import type { Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { toolMetadata } from "../_components/meta";
import { Tool } from "./Tool";

const SLUG = "json-csv-yaml-xml-toml-converter";
export const metadata = toolMetadata(SLUG, "JSON to YAML, CSV, XML & TOML Converter | JSON & Data Converter");

const STEPS: Step[] = [
  { title: "Paste or drop your data", text: "Paste text into the input box or drop a file onto it. The format is detected automatically, or you can pick it yourself." },
  { title: "Choose the target format", text: "Pick JSON, YAML, XML, TOML, CSV, TSV, .env or a query string. The swap button flips the direction in one click." },
  { title: "Adjust the options", text: "Set indentation, quote style, XML attribute prefix, CSV delimiter, type inference or flattening, and read the warnings about anything the target format cannot hold." },
  { title: "Copy or download", text: "Copy the result or download it with the right file extension. Turn on the round-trip check to confirm nothing was lost." },
];

const FAQS: Faq[] = [
  {
    q: "How do I convert JSON to YAML?",
    a: "Paste the JSON into the input box and choose YAML as the target. Because every JSON document is also a valid YAML value, the conversion is lossless: objects become mappings, arrays become lists and numbers, booleans and null keep their types. You can pick the indent width, block or flow style and the quote style.",
  },
  {
    q: "How do I convert a CSV file to JSON?",
    a: "Drop the .csv file onto the input or paste its text and choose JSON. With the header option on, each row becomes an object keyed by the header; with it off you get an array of arrays. The delimiter is auto-detected (comma, semicolon, tab or pipe), a UTF-8 BOM from Excel is removed, and the type inference toggle decides whether 42, true and empty cells become numbers, booleans and null or stay strings.",
  },
  {
    q: "Why are my XML attributes missing after conversion?",
    a: "XML has two places to put data, attributes and child elements, while JSON has only keys. This converter keeps attributes as keys that start with a prefix (@_ by default), and text next to attributes as #text. If your tool expects something else, change the attribute prefix and text key in the options. Converting from JSON to XML uses the same prefix to decide which keys become attributes.",
  },
  {
    q: "What does the YAML \"Norway problem\" mean?",
    a: "In YAML 1.1, unquoted yes, no, on, off, y and n are booleans, so the country code NO (Norway) silently becomes false. YAML 1.2 only treats true and false as booleans. Use the YAML version switch to see both behaviours; when writing YAML this tool always quotes such strings so every parser reads them as text.",
  },
  {
    q: "Is my data uploaded when I convert it?",
    a: "No. Parsing and conversion run entirely in your browser, large inputs in a background Web Worker, and nothing is sent to a server. Your last input is kept only in this browser's local storage so you can come back to it, and you can clear it with the Clear button.",
  },
];

const ABOUT = (
  <>
    <h2>How each format models data</h2>
    <p>
      <strong>JSON</strong> has objects, arrays, strings, numbers, booleans and null. <strong>YAML</strong> is a superset with
      comments, anchors and multi-line strings. <strong>TOML</strong> is built for configuration: tables, arrays of tables and
      dates, but no null and no top-level list. <strong>XML</strong> is a tree of elements with attributes and text, so it has
      no native list or number. <strong>CSV</strong> and <strong>TSV</strong> are flat tables of text, and a <strong>.env</strong>{" "}
      file is a flat list of KEY=value pairs.
    </p>
    <h2>What is lost between formats</h2>
    <p>
      Converting through a common in-memory model keeps data intact only when both ends can express it. YAML comments are dropped
      when you go to JSON, and anchors are expanded into copies. XML attributes become prefixed keys. CSV and .env flatten nested
      objects into dotted or double-underscore keys, and everything becomes text. TOML cannot hold null, so you choose to drop
      those keys or write empty strings. The converter lists each of these as a warning, and the optional round-trip check
      converts back and shows exactly which paths differ.
    </p>
    <h2>YAML 1.1 versus 1.2</h2>
    <p>
      The same file can mean different things to different parsers. Under YAML 1.1, <code>yes</code>, <code>no</code>,{" "}
      <code>on</code> and <code>off</code> are booleans and <code>010</code> is octal 8. Under YAML 1.2, they are the text
      &quot;yes&quot;, the text &quot;no&quot; and the number 10. Quote ambiguous values and prefer true and false.
    </p>
    <h2>CSV quoting (RFC 4180)</h2>
    <p>
      A field containing the delimiter, a double quote or a line break must be wrapped in double quotes, and a quote inside a
      quoted field is written twice. Example: <code>&quot;Smith, J&quot;,&quot;He said &quot;&quot;hi&quot;&quot;&quot;</code>.
      Rows with a different number of columns are reported by row number, and duplicate headers get a numeric suffix. For
      spreadsheets, the Excel-safe export adds a UTF-8 byte order mark and prefixes cells that start with =, +, - or @ so they
      cannot run as formulas.
    </p>
    <h2>Big numbers and dates</h2>
    <p>
      Integers beyond 2^53 cannot be stored exactly in a JavaScript number, so they are kept as strings instead of being
      rounded. Dates are never reformatted: 2024-01-05 stays exactly as written.
    </p>
    <p>
      Need to check one format in depth? Try the <a href="/yaml-validator/">YAML validator</a>, the{" "}
      <a href="/xml-formatter-and-xpath/">XML formatter</a>, the <a href="/env-json/">.env converter</a> or the{" "}
      <a href="/table-to-markdown-html-latex/">table converter</a>.
    </p>
  </>
);

export default function Page() {
  return (
    <ToolPage site={site} slug={SLUG} steps={STEPS} faqs={FAQS} about={ABOUT}>
      <Tool />
    </ToolPage>
  );
}
