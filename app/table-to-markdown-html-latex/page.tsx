import type { Faq } from "#shared/seo";
import { ToolPage, type Step } from "#shared/ui";
import { site } from "../../site.config";
import { toolMetadata } from "../_components/meta";
import { Tool } from "./Tool";

const SLUG = "table-to-markdown-html-latex";
export const metadata = toolMetadata(SLUG, "Table to Markdown, HTML & LaTeX Converter | JSON & Data Converter");

const STEPS: Step[] = [
  { title: "Paste your table", text: "Copy cells from Excel or Google Sheets and paste them, or paste CSV, an HTML table, a Markdown table or a JSON array. You can also drop a file." },
  { title: "Tidy it in the grid", text: "Edit cells, add or remove rows and columns, reorder columns, toggle the header row and set the alignment of each column." },
  { title: "Choose the output", text: "Pick Markdown, HTML, LaTeX, CSV, TSV, JSON, SQL INSERT, MediaWiki or reStructuredText and adjust format options such as booktabs or a CSS class." },
  { title: "Copy or download", text: "Copy the code or download it as a file. Special characters are escaped for the target format, and notes warn about wide tables or packages." },
];

const FAQS: Faq[] = [
  {
    q: "How do I convert an Excel table to Markdown?",
    a: "Select the cells in Excel or Google Sheets, copy them and paste into the box. Spreadsheets copy as tab-separated text, which is detected automatically. Choose Markdown as the output and copy the result. The first row becomes the header, and you can toggle that if your data has no header.",
  },
  {
    q: "How do I make a LaTeX table from CSV?",
    a: "Paste the CSV, pick LaTeX as the output and optionally add a caption and a label. The tool writes a tabular environment with a column specification based on your alignments, escapes characters such as & % $ # _ { } and uses booktabs rules by default. Remember to add \\usepackage{booktabs} to your preamble.",
  },
  {
    q: "How do I align columns in a Markdown table?",
    a: "Alignment is set in the separator row under the header: :--- for left, :---: for centre and ---: for right. Set the alignment per column in the grid and the generated separator row is written for you. Numbers are usually best right-aligned, and the Right-align numbers button does that automatically.",
  },
  {
    q: "How do I escape the pipe character in Markdown tables?",
    a: "A pipe inside a cell would be read as a column separator, so GitHub Flavored Markdown requires it to be written as \\|. The converter does this automatically, and it also turns line breaks inside a cell into <br> because Markdown table rows must stay on one line.",
  },
  {
    q: "Can I convert an HTML table to Markdown?",
    a: "Yes. Paste the <table> markup and choose Markdown. Cell contents are reduced to plain text: nested tags are stripped, <br> becomes a line break and entities such as &amp; are decoded. Cells that span columns or rows are expanded into empty cells, and a notice tells you when that happened.",
  },
];

const ABOUT = (
  <>
    <h2>GitHub Flavored Markdown tables</h2>
    <p>
      A GFM table is a header row, a separator row of dashes and then one line per row, with cells divided by pipes. The
      separator row carries alignment: <code>:---</code> left, <code>:---:</code> centre, <code>---:</code> right. Pipes in
      cells are escaped as <code>\|</code> and line breaks are written as <code>&lt;br&gt;</code>. Padding the columns so the
      pipes line up makes the source easier to read but does not change how the table renders, so you can switch it off for
      compact output.
    </p>
    <h2>LaTeX tabular and booktabs</h2>
    <p>
      In LaTeX, a table is a <code>tabular</code> environment with a column specification such as <code>lcr</code>, cells
      separated by <code>&amp;</code> and rows ended with <code>\\</code>. The booktabs package provides cleaner{" "}
      <code>\toprule</code>, <code>\midrule</code> and <code>\bottomrule</code> lines than <code>\hline</code>. Special characters
      (&amp; % $ # _ {"{ }"} ~ ^ and backslash) must be escaped, which the converter handles. Wide tables may need adjustbox or
      tabularx, long ones longtable, and Unicode text needs the utf8 input encoding or XeLaTeX.
    </p>
    <h2>HTML table semantics and accessibility</h2>
    <p>
      Use <code>thead</code> for the header and <code>tbody</code> for the body, and mark header cells with{" "}
      <code>th scope=&quot;col&quot;</code> so screen readers announce the right heading for each cell. The generated code keeps that
      structure, escapes <code>&lt; &gt; &amp;</code> and can add a CSS class or simple inline borders.
    </p>
    <h2>Tips for wide tables</h2>
    <p>
      Consider transposing a table with few rows and many columns, drop columns that are not needed, and shorten headers. In
      Markdown, very wide tables scroll horizontally on most renderers. Other formats such as SQL INSERT, JSON, CSV,
      MediaWiki and reStructuredText are available from the same grid, and you can go the other way too: paste a Markdown or
      HTML table to turn it into the other formats. For general data conversion see the <a href="/">main converter</a>.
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
