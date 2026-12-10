import { pageMetadata, type Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../site.config";
import { Tool } from "./Tool";

const SLUG = "";
export const metadata = pageMetadata(site, SLUG);

const STEPS: Step[] = [
  { title: "Paste, drop or upload JSON", text: "Paste into the editor, drop a .json or .jsonl file on it, or load the example. Files up to 50 MB work; anything over 1 MB is processed in a background worker." },
  { title: "Check the validation message", text: "A valid document shows its size, depth and key counts. An invalid one shows the exact line and column with a Go to error button, and offers a reviewed fix for single quotes, comments or trailing commas." },
  { title: "Format, minify or sort", text: "Choose 2 spaces, 4 spaces or tab and press Format (Ctrl+Enter), Minify (Ctrl+Shift+M) or Sort keys. Big integers and number spellings such as 1.0 are preserved exactly." },
  { title: "Explore and copy", text: "Switch to the Tree tab to expand nodes, search keys and values, and click a node to copy its JSONPath. The Table tab turns arrays of objects into a sortable table with CSV export." },
];

const FAQS: Faq[] = [
  { q: "How do I format JSON online?", a: "Paste your JSON into the editor and press Format, or use Ctrl+Enter. Pick 2 spaces, 4 spaces or a tab for indentation. The formatter runs entirely in your browser, keeps the order of your keys and the exact spelling of numbers, and shows the line and column of any syntax error." },
  { q: "Why does my JSON say \"Unexpected token\"?", a: "The parser found a character that JSON does not allow at that position. The usual causes are a trailing comma before a closing bracket, single quotes instead of double quotes, an unquoted key, a comment, or a missing comma between items. The error message names the character and gives its line and column, and Go to error moves the cursor there." },
  { q: "What is the difference between JSON and a JavaScript object?", a: "JSON is a strict text format: keys and strings must use double quotes, there are no comments, no trailing commas, and values cannot be undefined, NaN or functions. A JavaScript object literal allows all of those. JSON5 and JSONC are supersets that add some of them back, which is why configuration files often look like JSON but fail to parse." },
  { q: "Is it safe to paste API responses or tokens here?", a: "Yes. Parsing, formatting, the tree and every other feature run in your browser. No request carries your input to a server, and you can confirm that in the Network tab of your browser DevTools. Your last input is remembered only in your own browser storage, and only when it is small." },
  { q: "How do I fix trailing commas and single quotes in JSON?", a: "When the input fails to parse but looks like JSON5 or a JavaScript object, a notice lists every change that would be made, such as quoting a key or removing a comma. Press Fix it to apply them. Nothing is changed silently, and the result is verified as strict JSON before it replaces your text." },
  { q: "Does it handle numbers larger than JavaScript allows?", a: "Yes. Integers beyond 2^53 such as 12345678901234567890 are kept digit for digit when formatting, instead of being rounded the way JSON.parse would round them, and values like 1.0 or 1E5 keep their spelling." },
];

const ABOUT = (
  <>
    <h2>JSON formatting, validation and common syntax errors</h2>
    <p>
      JSON (JavaScript Object Notation) is defined by RFC 8259. A document is a single value: an object, array, string, number, true, false or null. Objects use double-quoted
      keys, strings use double quotes with a small set of escapes, and values are separated by commas with no trailing comma. Top-level scalars such as <code>42</code> or{" "}
      <code>&quot;x&quot;</code> are valid JSON, which surprises people who expect an object.
    </p>
    <h3>The mistakes that cause most errors</h3>
    <p>
      A trailing comma, <code>{`{"a": 1,}`}</code>, is the most common. Next come single quotes <code>{`{'a': 1}`}</code>, unquoted keys <code>{`{a: 1}`}</code>, comments, Python
      literals such as <code>True</code> and <code>None</code>, and JavaScript values like <code>NaN</code> or <code>undefined</code>. Numbers also trip people up: leading zeros
      such as <code>01</code> are not allowed. This tool reports the exact line and column and, when the text looks like JSON5 or a JavaScript object, lists each repair before applying
      it.
    </p>
    <h3>JSON, JSON5 and JSONC</h3>
    <p>
      JSON5 allows comments, single quotes, unquoted keys, trailing commas and hex numbers. JSONC (JSON with comments), used by editors for settings files, allows comments and trailing
      commas only. Neither is accepted by a strict JSON parser, so convert before sending data to an API.
    </p>
    <h3>Precision limits of JavaScript numbers</h3>
    <p>
      JavaScript stores numbers as 64-bit floating point, so integers above 9,007,199,254,740,991 (2^53 − 1) cannot be represented exactly. Database IDs and snowflake IDs often exceed
      that, and <code>JSON.parse</code> silently rounds them. This formatter works on the text rather than on JavaScript numbers, so the digits you paste are the digits you get, and a
      warning appears when a value would lose precision in JavaScript.
    </p>
    <h3>When to minify</h3>
    <p>
      Minifying removes insignificant whitespace and typically shrinks pretty-printed JSON by 20 to 40 percent, which helps for payloads, configuration embedded in URLs and
      environment variables. Keep the formatted version for reviews and diffs. Sorting keys makes two files comparable line by line, but remember that key order has no meaning in JSON
      objects while array order does. For deeper comparisons use the <a href="/json-diff/">JSON Diff</a> tool, and to query a document use <a href="/jsonpath-jq/">JSONPath and jq</a>.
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
