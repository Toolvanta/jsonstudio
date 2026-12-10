import type { Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { toolMetadata } from "../_components/meta";
import { Tool } from "./Tool";

const SLUG = "env-json";
export const metadata = toolMetadata(SLUG, ".env to JSON Converter (and Back) | JSON & Data Converter");

const STEPS: Step[] = [
  { title: "Choose a direction", text: "Pick .env to JSON, or JSON to .env, then paste your text or drop a file. Sample data is one click away." },
  { title: "Set the options", text: "Nest keys on __ or _, detect numbers and booleans, change key case, sort keys and expand ${VARIABLES} with a list of unresolved references." },
  { title: "Pick the output", text: "Get JSON, a normalised .env, a Docker env-file, a docker-compose environment block, a Kubernetes ConfigMap or Secret, a GitHub Actions env block or shell exports." },
  { title: "Copy, compare or share safely", text: "Secret-looking values are masked in the preview. Compare two files, or generate a .env.example with every value blanked." },
];

const FAQS: Faq[] = [
  {
    q: "How do I convert a .env file to JSON?",
    a: "Paste the .env text and choose JSON as the output. Each KEY=value line becomes a property of a flat object. Turn on nesting to split DB__HOST into {\"DB\": {\"HOST\": ...}}, and turn on number and boolean detection if you want 5432 and true instead of strings. Comments, blank lines and the export prefix are handled for you.",
  },
  {
    q: "How do quotes work in .env files?",
    a: "Unquoted values end at an inline comment (a # after whitespace) and are trimmed. Single quotes keep everything literal, including $ and backslashes. Double quotes allow escapes such as \\n and \\\", and expand variables. Both quote styles can span several lines. Dialects differ slightly: Docker's --env-file does not interpret quotes at all, which is why a dedicated Docker output is provided.",
  },
  {
    q: "Can I paste my real secrets into an online converter?",
    a: "Here, nothing is uploaded: parsing happens in your browser, no network request carries your data, and your input is not stored unless you switch on the remember option. Still, prefer placeholders where you can. Secret-looking keys (KEY, TOKEN, PASSWORD and similar) are masked in the preview, and a Kubernetes Secret uses base64, which is an encoding and not encryption.",
  },
  {
    q: "How do I turn JSON into a .env file?",
    a: "Switch the direction to JSON to .env and paste an object. Nested objects are flattened with a separator (double underscore by default), arrays use numbered keys, null becomes an empty value, and values with spaces, # or $ are quoted correctly. You can also add an export prefix, change the key case and sort the keys.",
  },
  {
    q: "How do I create a .env.example from my .env?",
    a: "Paste your .env and open the compare section: the .env.example is generated automatically with every value removed while your comments, blank lines, ordering and export prefixes stay in place. Commit that file and keep the real .env out of version control.",
  },
];

const ABOUT = (
  <>
    <h2>dotenv syntax in brief</h2>
    <p>
      A .env file is a list of <code>KEY=value</code> lines. Keys are usually upper case letters, digits and underscores and do
      not start with a digit. Lines that begin with <code>#</code> are comments, blank lines are ignored and an optional{" "}
      <code>export </code> prefix lets the same file be sourced by a shell. A value can be unquoted, single-quoted (literal),
      double-quoted (escapes and expansion) or wrapped in backticks, and quoted values may continue over several lines.
    </p>
    <h2>Dialect differences</h2>
    <p>
      Libraries do not agree on every detail. The Node dotenv package, Python&apos;s python-dotenv, Docker Compose and Docker
      <code> --env-file</code> treat quotes, escapes and inline comments differently, and shells treat the same file as code.
      This converter follows the common dotenv rules, reports duplicate keys (the last value wins), invalid names and
      unterminated quotes with the line number, and offers a Docker-specific output that writes values raw.
    </p>
    <h2>Variable expansion</h2>
    <p>
      With expansion on, <code>$NAME</code>, <code>{"${NAME}"}</code> and <code>{"${NAME:-default}"}</code> are resolved from
      other entries in the file. Single-quoted values are left alone, references to undefined names are listed, and circular
      references such as A referring to B and B referring to A are detected instead of looping.
    </p>
    <h2>Docker, Kubernetes and GitHub Actions</h2>
    <p>
      Use the output list to move the same settings into a docker-compose <code>environment:</code> block, a Kubernetes
      ConfigMap for plain settings, or a Kubernetes Secret where values are base64-encoded. Base64 only hides values from
      casual reading, so use sealed secrets or an external secret manager for real protection. For GitHub Actions, put
      sensitive values in repository secrets rather than committing them to a workflow.
    </p>
    <h2>Security notes</h2>
    <p>
      .env files hold credentials, so this tool never sends them anywhere and does not keep them by default. Nothing is saved
      unless you turn on the remember switch. See also the <a href="/">format converter</a> and the{" "}
      <a href="/yaml-validator/">YAML validator</a> for the generated manifests.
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
