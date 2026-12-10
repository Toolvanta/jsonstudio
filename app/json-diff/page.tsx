import { pageMetadata, type Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { Tool } from "./Tool";

const SLUG = "json-diff";
export const metadata = pageMetadata(site, SLUG);

const STEPS: Step[] = [
  { title: "Paste or upload both documents", text: "Put the original JSON on the left and the changed JSON on the right, or load the example. Each side reports its own syntax errors with line and column." },
  { title: "Choose how to compare", text: "Key order is ignored by default. You can match arrays of objects by a key such as id, ignore paths with globs, compare strings case-insensitively and treat 1 and 1.0 as equal." },
  { title: "Read the differences", text: "Added, removed and changed values are listed at exact JSON paths and highlighted side by side. Use Next and Previous difference to walk through them." },
  { title: "Export a patch", text: "Copy or download a JSON Patch (RFC 6902) or a JSON Merge Patch (RFC 7386), copy a text report, or apply a patch to the left document to check it." },
];

const FAQS: Faq[] = [
  { q: "How do I compare two JSON files?", a: "Paste or upload one file on each side and press Compare. The tool parses both documents and compares their structure, so differences in whitespace, indentation or key order are ignored. Each difference is shown with its JSON path, such as $.users[2].email, and whether it was added, removed or changed." },
  { q: "Does key order matter when comparing JSON?", a: "Not in JSON objects: the specification treats them as unordered sets of keys, so this tool ignores key order by default. You can switch that off to report order changes. Array order does matter, because arrays are ordered, unless you match the elements by a key." },
  { q: "How do I compare arrays of objects by id?", a: "Type the key name, for example id, in Match array objects by key. Objects are then paired by that key instead of by position, so a reordered list shows no changes and an edited record shows only its changed fields. If your data has a unique key, the tool suggests it for you." },
  { q: "What is a JSON Patch (RFC 6902)?", a: "A JSON Patch is a JSON array of operations such as add, remove and replace, each addressed by a JSON Pointer like /users/0/email. Applying the patch to the left document produces the right one. JSON Merge Patch (RFC 7386) is a simpler format that is itself a partial document, where null means delete, but it cannot express changes to array items individually." },
  { q: "Can I diff large JSON files in the browser?", a: "Yes. Documents over 1 MB are compared in a background worker with a cancel button, so the page stays responsive. Everything happens on your device and nothing is uploaded. Very large documents are limited by your browser memory, and files over 50 MB are refused." },
  { q: "Is null different from a missing key?", a: "Yes. A key set to null is a value, while a missing key is absent, and many APIs treat them differently. The diff reports a key that exists on one side only as added or removed, and a change from a value to null as a changed value." },
];

const ABOUT = (
  <>
    <h2>Structural vs text diff for JSON</h2>
    <p>
      A text diff compares lines. It is the right tool when you care about formatting, but it flags every reindented line and every reordered key as a change, which is noise for JSON.
      A structural diff parses both documents and compares the values at each path, so it answers the real question: what data changed? That is why this tool shows paths such as{" "}
      <code>$.orders[3].total</code> instead of line numbers, and why it still offers a text diff tab for when you do want to see formatting changes.
    </p>
    <h3>Array matching strategies</h3>
    <p>
      Arrays are the hard part. Compared by index, inserting one element at the start makes every following element look changed. Matching objects by a stable key such as{" "}
      <code>id</code>, <code>sku</code> or <code>uuid</code> pairs the same record on both sides regardless of position, so a reorder is silent and an edit shows only the field that
      changed. Use index matching for ordered data such as coordinates, and key matching for lists of records.
    </p>
    <h3>JSON Patch vs Merge Patch</h3>
    <p>
      JSON Patch (RFC 6902) is a list of precise operations (add, remove, replace, move, copy, test) addressed with JSON Pointers. It can express any change, including edits to a
      single array element. JSON Merge Patch (RFC 7386) is a partial document that is merged into the target, with <code>null</code> meaning delete. It is compact and readable but
      replaces whole arrays and cannot set a value to null. Both are generated here from your two documents, and you can apply a patch to the left side to verify it.
    </p>
    <h3>Typical use cases</h3>
    <p>
      API regression testing compares a response against a saved baseline while ignoring volatile paths such as timestamps with a glob like <code>**.updatedAt</code>. Configuration
      drift checks compare environment files, and data migrations compare exports before and after. Numbers are compared exactly, including integers beyond 2^53, and you can choose
      to treat <code>1</code> and <code>1.0</code> as the same value. To format or inspect either document first, open the <a href="/">JSON formatter</a>, or query values with{" "}
      <a href="/jsonpath-jq/">JSONPath and jq</a>.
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
