import { pageMetadata, type Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { Tool } from "./Tool";

const SLUG = "json-schema-generator-and-validator";
export const metadata = pageMetadata(site, SLUG);

const STEPS: Step[] = [
  { title: "Paste one or more samples", text: "Add a sample JSON document, or several. Keys missing from some samples become optional in the merged schema." },
  { title: "Pick draft and options", text: "Choose draft 2020-12, 2019-09 or draft-07, whether keys are required, how nulls are written, and whether to detect formats, enums and repeated shapes for $defs." },
  { title: "Generate and edit the schema", text: "Press Generate schema, then edit the result in place. It is checked against your sample live, and a property table summarises names, types and required flags." },
  { title: "Validate any document", text: "Switch to Validate document, paste JSON, and see every error with its JSON pointer, keyword and message. Click an error to jump to the value in the document." },
];

const FAQS: Faq[] = [
  { q: "How do I generate a JSON Schema from JSON?", a: "Paste a sample document and press Generate schema. The tool infers the type of every value, marks keys as required, detects formats such as date-time, email and uuid, and writes a schema for your chosen draft. Add more samples to merge them into one schema that covers all of them." },
  { q: "Which JSON Schema draft should I use?", a: "Use draft 2020-12 for new work: it is the current version and is supported by most modern validators. Draft-07 is still the most widely supported in older tools, code generators and editors, and 2019-09 sits between them. The generated schemas for simple data differ only in the $schema URI and a few keywords such as $defs versus definitions." },
  { q: "How do I validate JSON against a schema?", a: "Open the Validate document tab, make sure the schema box holds your schema, and paste the document. Validation runs as you type and lists every problem with the instance path, for example /items/2/age, the failing keyword and a plain message such as must be >= 0." },
  { q: "What does \"additionalProperties\" do?", a: "It controls keys that are not listed under properties. With additionalProperties false, any extra key is an error, which catches typos in API payloads. With true, or when the keyword is absent, extra keys are allowed. This tool lets you choose whether to write it when generating." },
  { q: "Why is a field not marked as required?", a: "A schema generated from samples marks a key required only if it appears in every sample object. If one sample or one array element lacks the key, it becomes optional. Choose Nothing required to make every key optional, or add more complete samples." },
  { q: "Is a remote $ref downloaded?", a: "No. Nothing is fetched. A reference to an http URL is reported as unresolved, and you can paste the referenced schema into the Definitions box so validation can use it." },
];

const ABOUT = (
  <>
    <h2>What JSON Schema is and why generate it</h2>
    <p>
      JSON Schema is a vocabulary for describing the shape of JSON: which keys exist, which types and formats values have, which are required, and which constraints apply, such as a
      minimum, a pattern or an enum of allowed values. Teams use schemas as API contracts, to validate configuration files, to drive form generators and to give editors autocomplete
      and inline errors. Writing one by hand is tedious, so inferring a starting point from real data and then tightening it is the fastest route.
    </p>
    <h3>Drafts compared</h3>
    <p>
      Draft-07 introduced if/then/else and is the most broadly supported. Draft 2019-09 added <code>$defs</code>, <code>unevaluatedProperties</code> and
      <code> dependentRequired</code>. Draft 2020-12 changed array tuples to <code>prefixItems</code> and refined <code>$ref</code> handling. For plain objects, arrays, strings and
      numbers the three look almost identical, so pick the one your validator or tooling supports.
    </p>
    <h3>Required versus optional, formats and nulls</h3>
    <p>
      An inferred schema can only know what the samples show. A key that appears everywhere is marked required; one that is sometimes missing is optional. A value that is sometimes
      null becomes <code>type: [&quot;string&quot;, &quot;null&quot;]</code> or an <code>anyOf</code>. Strings that look like dates, emails, UUIDs, URIs or IPv4 addresses get a
      <code> format</code> annotation, and low-cardinality strings can be turned into an <code>enum</code>. Review the result: a sample is not a contract, and an enum built from
      three values may be too strict.
    </p>
    <h3>Using schemas in practice</h3>
    <p>
      Validate request and response bodies in tests, reference the schema from an editor setting for autocomplete, or generate typed models from it. Validation here is local and
      never fetches remote references. To turn the same samples into code, try <a href="/json-to-types/">JSON to Types</a>, and to inspect a failing document use the{" "}
      <a href="/">JSON formatter</a>.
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
