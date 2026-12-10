import { pageMetadata, type Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { Tool } from "./Tool";

const SLUG = "jsonpath-jq";
export const metadata = pageMetadata(site, SLUG);

const STEPS: Step[] = [
  { title: "Paste your JSON", text: "Paste a document or JSON Lines, drop a file, or load the example. Matches are highlighted in the editor for JSONPath." },
  { title: "Choose a language", text: "Switch between JSONPath (RFC 9535), jq and JMESPath. Each keeps its own cheat sheet, and clicking an entry loads it into the query box." },
  { title: "Type a query", text: "Results update as you type, with the matched path for JSONPath, a count, and clear errors that point at the position in your expression." },
  { title: "Pick paths and reuse queries", text: "Open the document tree and click a node to insert its path in the current language. Recent queries are remembered on your device, and the share link carries small documents and the query." },
];

const FAQS: Faq[] = [
  { q: "How do I query JSON with JSONPath?", a: "Start with $ for the root and chain selectors: $.store.book[0].title picks one value, $.store.book[*].author picks every author, and $..price finds every price at any depth. Filters use ?(), for example $.items[?(@.price > 10)]. Results list each match with its full path." },
  { q: "What is the difference between JSONPath and jq?", a: "JSONPath selects values and returns them, with a syntax modelled on XPath. jq is a complete filter language: it can select, but also transform, build new objects, sort, group, aggregate and format output. Use JSONPath for simple extraction and jq when you need to reshape data. JMESPath sits in between and is common in cloud CLIs." },
  { q: "How do I filter an array of objects by a value?", a: "In JSONPath use [?(@.status == 'active')]. In jq use .[] | select(.status == \"active\"). In JMESPath use [?status == `active`] for a literal or [?status == 'active'] for a string. The cheat sheet has a working example for each language." },
  { q: "Why does jq print multiple results?", a: "A jq filter is a generator: .items[] emits each element as its own output, and a comma emits several values. If you want one array, wrap the expression in brackets, as in [.items[] | .sku], or use map. Each output is shown as a separate item here." },
  { q: "Is JSONPath standardised?", a: "Yes. RFC 9535 standardised JSONPath in 2024, after years of slightly different implementations. This tester follows it, including filters, slices, recursive descent and the match, search, length and count functions. Script expressions that call arbitrary code are rejected rather than executed." },
  { q: "Does jq run in my browser?", a: "Yes. This tester includes its own jq interpreter written for the browser, so there is no download and nothing is uploaded. It covers the common filters and about a hundred builtins. Programs that loop forever are stopped by a step and time limit." },
];

const ABOUT = (
  <>
    <h2>Querying JSON: JSONPath, jq and JMESPath</h2>
    <p>
      Large JSON responses are hard to read, so developers query them. Three languages dominate. <strong>JSONPath</strong> was proposed in 2007 as XPath for JSON and became RFC 9535
      in 2024. <strong>jq</strong> is a command-line processor with a rich filter language. <strong>JMESPath</strong> is a specification with a compliance test suite, used by the AWS
      CLI and Ansible. This page lets you try all three on the same document and see the result live.
    </p>
    <h3>JSONPath essentials</h3>
    <p>
      <code>$</code> is the root, <code>.name</code> or <code>[&apos;name&apos;]</code> selects a child, <code>[*]</code> selects all children, <code>[0]</code> and
      <code> [-1]</code> index from the start or end, <code>[1:3]</code> slices, and <code>..</code> descends recursively. A filter such as <code>[?(@.price &lt; 10)]</code> keeps
      elements whose condition is true. A query that finds nothing returns an empty list, which is different from an error.
    </p>
    <h3>jq basics</h3>
    <p>
      In jq, <code>.</code> is the current value and the pipe <code>|</code> feeds one filter&apos;s output into the next. <code>.items[]</code> iterates, <code>select(cond)</code>
      filters, <code>map(f)</code> transforms every element, and <code>{`{a: .x, b: .y}`}</code> builds a new object. Aggregations such as <code>add</code>, <code>length</code>,
      <code> group_by(.k)</code> and <code>sort_by(.k)</code> cover most reporting needs, and <code>-r</code> prints strings without quotes.
    </p>
    <h3>JMESPath and examples</h3>
    <p>
      JMESPath uses projections: <code>people[*].name</code> returns the name of every person, <code>people[?age &gt; `30`].name</code> filters first, and functions like
      <code> max()</code>, <code>sort_by()</code> and <code>length()</code> aggregate. To filter, project and aggregate in one query, try{" "}
      <code>sum(items[*].price)</code> in jq as <code>[.items[].price] | add</code>. Once you have the path you need, format the document with the <a href="/">JSON formatter</a>, compare
      versions with <a href="/json-diff/">JSON Diff</a>, or generate types for the result with <a href="/json-to-types/">JSON to Types</a>.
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
