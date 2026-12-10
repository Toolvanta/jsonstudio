import type { Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { toolMetadata } from "../_components/meta";
import { Tool } from "./Tool";

const SLUG = "xml-formatter-and-xpath";
export const metadata = toolMetadata(SLUG, "XML Formatter & XPath Tester – Free Online | JSON & Data Converter");

const STEPS: Step[] = [
  { title: "Paste or drop your XML", text: "Paste the document or drop an .xml file. Files up to 20 MB are accepted and large ones are processed in a background worker." },
  { title: "Format or minify", text: "Choose pretty-print with 2 spaces, 4 spaces or tabs, or minify. Comments, CDATA and entities are kept, and attribute sorting is optional." },
  { title: "Fix any error", text: "If the XML is not well-formed, the error shows the exact line and column; click it to jump to the spot in the editor." },
  { title: "Test XPath", text: "Type an XPath expression to see matching nodes, strings, numbers or booleans live. Add namespace prefixes for documents that use xmlns." },
];

const FAQS: Faq[] = [
  {
    q: "How do I format XML online?",
    a: "Paste your XML into the input box and the formatted result appears next to it, indented with 2 spaces, 4 spaces or tabs. Use Minify to remove the whitespace between elements instead. Comments, CDATA sections and entities are preserved, and text inside mixed content is left untouched so no significant whitespace is added.",
  },
  {
    q: "How do I test an XPath expression?",
    a: "Enter the expression in the XPath box, for example //book[@lang='en']/title or count(//book). The tester evaluates it with your browser's native XPath 1.0 engine and lists the result: matched nodes (serialised), or a string, number or boolean value, together with a count.",
  },
  {
    q: "Why does my XPath return nothing when the XML has a namespace?",
    a: "In XPath 1.0 an element name without a prefix only matches elements that are in no namespace, and a default xmlns does not change that. Map a prefix to the namespace URI in the prefix table (for instance d=http://example.com/books) and write //d:book. The Fill from the document button prepares the table for you.",
  },
  {
    q: "How do I find the line of an XML error?",
    a: "The checker reports the line and column of the first well-formedness problem, such as a mismatched closing tag, an unclosed element, an unquoted attribute, a duplicate attribute or a bare ampersand. Click the line and column to move the cursor there. Because XML parsers stop at the first fatal error, fix it and the next one, if any, will appear.",
  },
  {
    q: "Is XML validated against a schema here?",
    a: "No. This tool checks that XML is well-formed. Validating against an XSD or DTD needs a full schema engine, which would be a large download for a browser tool, so it is not included. DOCTYPE declarations are skipped and external entities are never fetched, which also protects you from XXE attacks.",
  },
];

const ABOUT = (
  <>
    <h2>Well-formed versus valid</h2>
    <p>
      An XML document is <strong>well-formed</strong> when it follows the syntax rules: one root element, properly nested and
      closed tags, quoted attribute values, unique attribute names and escaped special characters. It is{" "}
      <strong>valid</strong> when it also matches a schema (XSD or DTD). This tool verifies well-formedness, which is what
      parsers require before they can read a document at all.
    </p>
    <h2>Entities, CDATA and comments</h2>
    <p>
      The characters <code>&amp;</code> and <code>&lt;</code> must be written as <code>&amp;amp;</code> and{" "}
      <code>&amp;lt;</code> in text. A CDATA section lets you include them literally:{" "}
      <code>&lt;![CDATA[a &lt; b &amp;&amp; c]]&gt;</code>. The formatter keeps CDATA and comments, and the helper at the
      bottom escapes, unescapes and wraps text for you.
    </p>
    <h2>XPath in a few lines</h2>
    <p>
      XPath selects parts of an XML tree. <code>/catalog/book</code> walks from the root, <code>{"//title"}</code> finds titles
      anywhere, <code>@id</code> selects an attribute, and a predicate filters: <code>{"//book[price > 8]"}</code>,{" "}
      <code>{"//book[@lang='en']"}</code> or <code>{"//book[1]"}</code>. Axes such as <code>ancestor::</code>,{" "}
      <code>following-sibling::</code> and functions such as <code>count()</code>, <code>contains()</code> and{" "}
      <code>sum()</code> cover most needs. This tester uses XPath 1.0, the version built into every browser.
    </p>
    <h2>Namespaces</h2>
    <p>
      Namespaces keep names from different vocabularies apart. Elements can carry a prefix (<code>meta:tag</code>) or inherit a
      default namespace from <code>xmlns=&quot;...&quot;</code>. XPath 1.0 has no default-namespace shortcut, so give every
      namespace a prefix in the table and use it in the query.
    </p>
    <h2>Safety and limits</h2>
    <p>
      Nothing is uploaded. DOCTYPE declarations are ignored and external entities are never loaded, so a hostile document
      cannot read files or call out to a server. Documents over 20 MB are refused with a clear message. Looking to move XML
      into other formats? Open the <a href="/">format converter</a>.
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
