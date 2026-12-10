import { pageMetadata, type Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { Tool } from "./Tool";

const SLUG = "json-to-types";
export const metadata = pageMetadata(site, SLUG);

const STEPS: Step[] = [
  { title: "Paste a sample", text: "Paste a representative JSON document or load the example. Add more samples if some fields are only sometimes present." },
  { title: "Pick a language", text: "Choose TypeScript, Go, C#, Java, Python, Zod or Rust. Each language has its own style choices such as interface or type, class or record, dataclass, TypedDict or Pydantic." },
  { title: "Tune the options", text: "Set the root name, how optional and null fields are modelled, the naming convention, date detection and map detection. The output updates as you change them." },
  { title: "Copy or download", text: "Copy the code or download it as a single file. Notes list anything worth a look, such as precision limits, unknown types and renamed keys." },
];

const FAQS: Faq[] = [
  { q: "How do I convert JSON to a TypeScript interface?", a: "Paste the JSON, keep TypeScript selected, and copy the generated interfaces. Nested objects become their own named interfaces, arrays become T[], and mixed arrays become unions such as (string | number)[]. Keys that are not valid identifiers, like user-name, are quoted." },
  { q: "How do I generate Go structs from JSON?", a: "Select Go. Each object becomes a struct with exported PascalCase fields and a json tag holding the original key, so encoding/json maps them correctly. Optional fields get omitempty and pointer types, large integers use int64, and date-time strings use time.Time." },
  { q: "How are optional fields detected?", a: "A field is optional when it is missing from at least one object in your samples, including objects inside the same array. With one sample that has every key, everything is required. Add more samples, or use the All optional setting, when the API omits fields." },
  { q: "How do I handle null values in the generated types?", a: "By default a field seen as null becomes a nullable type such as string | null, or a pointer in Go and a nullable reference in C#. You can switch to modelling it as an optional field instead. A field that is only ever null has no known type, so it is emitted as unknown or any with a note." },
  { q: "Can I use several JSON samples for better types?", a: "Yes. Add samples with Add another sample. They are merged into one model: missing keys become optional, a number in one sample and a decimal in another becomes a float, and differing types become unions. More varied samples give more accurate types." },
  { q: "Why does a large ID have a warning in TypeScript?", a: "JavaScript numbers are exact only up to 2^53 - 1. An ID such as 12345678901234567890 would be rounded when parsed, so the TypeScript output notes it. Go, Java and C# map such integers to int64 or long, which hold up to about 9.2 quintillion." },
];

const ABOUT = (
  <>
    <h2>Generating types from JSON samples</h2>
    <p>
      Typed models make API code safer: the compiler catches a misspelled field, and editors autocomplete what the service returns. Writing them by hand from a response is slow and
      error prone, so generating them from a sample is a common first step when integrating with a new API. This tool infers a single model from one or several samples and prints it
      in the language you choose.
    </p>
    <h3>What a sample can and cannot tell you</h3>
    <p>
      A sample is not a contract. If a field was null in your example you cannot know its real type, and if an optional field happened to be present you cannot know it is optional.
      That is why the tool merges multiple samples, marks fields missing from some objects as optional, reports fields that were only null as unknown, and lets you override the
      optional and null behaviour. Treat the output as a strong starting point, then refine it against the API documentation or an OpenAPI or JSON Schema file.
    </p>
    <h3>Naming conventions per language</h3>
    <p>
      TypeScript usually keeps the JSON key as written, Go and C# use PascalCase properties with a tag or attribute that stores the original key, Java uses camelCase with a Jackson
      annotation, and Python uses snake_case. Keys such as <code>user-name</code>, <code>1st</code> or a reserved word like <code>class</code> are sanitised into valid identifiers,
      with the original key kept in an attribute, alias or comment so serialisation still works. Name collisions between nested objects get numeric suffixes, and objects with the same
      shape share one type.
    </p>
    <h3>Numbers, dates and maps</h3>
    <p>
      Integers become int, long or int64 depending on size, decimals become double or float64, and ISO 8601 strings can become date types such as <code>time.Time</code> or{" "}
      <code>Instant</code>. Objects whose keys all look like IDs are treated as maps (<code>Record&lt;string, T&gt;</code> or <code>map[string]T</code>) instead of a type with hundreds of
      fields. For validation as well as typing, generate a schema with the <a href="/json-schema-generator-and-validator/">JSON Schema generator</a>, and tidy your sample first in the{" "}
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
