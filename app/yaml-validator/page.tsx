import type { Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { toolMetadata } from "../_components/meta";
import { Tool } from "./Tool";

const SLUG = "yaml-validator";
export const metadata = toolMetadata(SLUG, "YAML Validator & Linter – Check Syntax Online | JSON & Data Converter");

const STEPS: Step[] = [
  { title: "Paste or drop your YAML", text: "Paste the text or drop a .yaml or .yml file. Files with several documents separated by --- are checked one by one." },
  { title: "Read the verdict", text: "A valid file shows a green result. An invalid one shows the error, its line and column and a plain-English hint; click the position to jump to it." },
  { title: "See how values are typed", text: "Check the parsed JSON and the type table to see why yes became a boolean or 010 became a number, and switch between YAML 1.1 and 1.2." },
  { title: "Lint, validate and format", text: "Toggle lint rules, validate against a bundled or pasted JSON Schema, then press Format to re-indent the file while keeping your comments." },
];

const FAQS: Faq[] = [
  {
    q: "How do I check if my YAML is valid?",
    a: "Paste it into the editor. The validator parses it as you type and reports the first syntax error with its line and column and a suggested fix. When there is no error you get the parsed result as JSON, so you can confirm that the structure is what you intended, not only that it parses.",
  },
  {
    q: "Why does YAML not allow tabs?",
    a: "Indentation defines structure in YAML, and a tab can be displayed with a different width in every editor, which would make the structure ambiguous. The specification therefore forbids tabs for indentation. Replace leading tabs with spaces; tabs inside a value or after the content on a line are fine.",
  },
  {
    q: "Why was my value turned into a boolean or number?",
    a: "Unquoted scalars are typed by their shape. Under YAML 1.1, yes, no, on and off are booleans and 010 is octal; under 1.2, only true and false are booleans and 010 is 10. A value such as 1.10 becomes the number 1.1. Quote the value (\"1.10\", \"no\") to force a string. The type table lists every plain value and flags the surprising ones.",
  },
  {
    q: "How do I validate Kubernetes or GitHub Actions YAML?",
    a: "Choose a bundled starter schema (GitHub Actions workflow, docker-compose, OpenAPI 3.0 root) or paste your own JSON Schema. Problems are listed with the JSON path and the line they refer to. The bundled schemas are small structural checks that work offline; for the complete Kubernetes schema paste the official JSON Schema for your resource.",
  },
  {
    q: "What do anchors and aliases do in YAML?",
    a: "An anchor (&name) labels a node and an alias (*name) reuses it, which avoids repeating blocks. The merge key <<: *name copies a mapping's keys into another. The anchor explorer lists where each anchor is defined and used. To protect against alias bombs, expansion is capped at one million nodes.",
  },
];

const ABOUT = (
  <>
    <h2>YAML syntax rules that cause most errors</h2>
    <p>
      YAML describes data with three building blocks: <strong>mappings</strong> (<code>key: value</code>),{" "}
      <strong>sequences</strong> (lines starting with <code>- </code>) and <strong>scalars</strong> (text, numbers, booleans,
      null). Nesting is expressed only with indentation by spaces, and every entry at the same level must start in the same
      column. A colon must be followed by a space, so <code>url: http://x.com</code> is fine while <code>title: Note: this</code>{" "}
      is not, because the second colon starts a new mapping. Wrap such a value in quotes.
    </p>
    <h2>Scalars and quoting</h2>
    <p>
      Plain scalars are typed automatically. Single quotes keep text literal (write a quote as two), and double quotes
      support escapes such as <code>\n</code> and <code>{"\\uXXXX"}</code>. Block scalars use <code>|</code> to keep line breaks
      and <code>&gt;</code> to fold them into spaces, with <code>-</code> or <code>+</code> to strip or keep the final newline.
    </p>
    <h2>Common mistakes</h2>
    <ul>
      <li>Tabs used for indentation.</li>
      <li>A list item or key that is indented one space too many or too few.</li>
      <li>Duplicate keys in the same mapping, which many parsers silently overwrite.</li>
      <li>Unquoted values such as no, on, 1.10 or 2024-01-05 that are not the type you meant.</li>
      <li>A missing closing quote or bracket in a flow collection like <code>[a, b</code>.</li>
    </ul>
    <h2>YAML versus JSON</h2>
    <p>
      JSON is a subset of YAML 1.2 for practical purposes, so any JSON document is valid YAML. YAML adds comments, anchors,
      multi-line strings and less punctuation, at the cost of subtler rules. Use the <a href="/">format converter</a> to move
      between the two, or the <a href="/env-json/">.env converter</a> for environment files.
    </p>
    <p>
      The linter mirrors popular yamllint rules: trailing spaces, line length, truthy values, key ordering and consistent
      indentation, each of which you can switch off. Everything runs locally in your browser, large files in a background
      worker.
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
