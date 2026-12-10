import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeAttr, escapeText, formatXml, minifyXml, namespacesOf, parseXmlTree, unescapeEntities, wrapCdata, xmlToValue } from "./xml.ts";
import { parseNamespaceTable, suggestNamespaces } from "./xpath.ts";

function fmt(xml: string, opts = {}): string {
  const r = formatXml(xml, opts);
  assert.ok(r.ok, JSON.stringify(r));
  return r.text;
}

test("pretty print with 2, 4 and tab indents", () => {
  const src = '<?xml version="1.0"?><a><b x="1"><c>t</c><d/></b></a>';
  assert.equal(fmt(src), '<?xml version="1.0"?>\n<a>\n  <b x="1">\n    <c>t</c>\n    <d/>\n  </b>\n</a>\n');
  assert.equal(fmt("<a><b/></a>", { indent: "4" }), "<a>\n    <b/>\n</a>\n");
  assert.equal(fmt("<a><b/></a>", { indent: "tab" }), "<a>\n\t<b/>\n</a>\n");
});

test("format and minify are idempotent", () => {
  const src = '<root>\n  <!-- note -->\n  <item id="1">  text  </item>\n  <item id="2"><![CDATA[a < b]]></item>\n  <empty></empty>\n</root>';
  const once = fmt(src);
  assert.equal(fmt(once), once);
  const min = minifyXml(src);
  assert.ok(min.ok);
  assert.equal(min.text, '<root><!-- note --><item id="1">  text  </item><item id="2"><![CDATA[a < b]]></item><empty/></root>');
  const again = minifyXml(min.text);
  assert.ok(again.ok && again.text === min.text);
});

test("comments, CDATA and entities are preserved; sorting attributes and dropping comments are options", () => {
  const out = fmt('<a z="1" b="2"><!--c--><x>&amp; &lt; <![CDATA[<raw>]]></x></a>');
  assert.ok(out.includes("<!--c-->"));
  assert.ok(out.includes("<![CDATA[<raw>]]>"));
  assert.ok(out.includes("&amp; &lt; "));
  assert.ok(fmt('<a z="1" b="2"/>', { sortAttributes: true }).includes('<a b="2" z="1"/>'));
  assert.ok(!fmt("<a><!--c--><b/></a>", { keepComments: false }).includes("<!--"));
  assert.ok(!fmt('<?xml version="1.0"?><a/>', { keepDeclaration: false }).includes("<?xml"));
});

test("mixed content stays inline so no whitespace is introduced", () => {
  assert.equal(fmt("<p>Hello <b>bold</b> world</p>"), "<p>Hello <b>bold</b> world</p>\n");
});

test("well-formedness errors point at the right line and column", () => {
  const mismatch = parseXmlTree("<a>\n  <b>\n  </c>\n</a>");
  assert.ok(!mismatch.ok);
  assert.equal(mismatch.error.line, 3);
  assert.equal(mismatch.error.column, 3);
  assert.match(mismatch.error.message, /expected <\/b>/);
  const unclosed = parseXmlTree("<a>\n  <b>text\n");
  assert.ok(!unclosed.ok);
  assert.equal(unclosed.error.line, 2);
  assert.match(unclosed.error.message, /Unclosed element <b>/);
  const attr = parseXmlTree('<a x=1/>');
  assert.ok(!attr.ok && /quoted/.test(attr.error.message));
  const dup = parseXmlTree('<a x="1" x="2"/>');
  assert.ok(!dup.ok && /Duplicate attribute/.test(dup.error.message));
  const two = parseXmlTree("<a/><b/>");
  assert.ok(!two.ok && /one root/i.test(two.error.message));
  const amp = parseXmlTree("<a>Tom & Jerry</a>");
  assert.ok(!amp.ok && amp.error.column === 8);
  const ent = parseXmlTree("<a>&nbsp;</a>");
  assert.ok(!ent.ok && /Unknown entity/.test(ent.error.message));
  assert.ok(!parseXmlTree("").ok);
  assert.ok(!parseXmlTree("text only").ok);
  assert.ok(!parseXmlTree("<a><!-- bad -- comment --></a>").ok);
  assert.ok(!parseXmlTree("<a>\u0001</a>").ok);
  assert.ok(!parseXmlTree('<a b="<"/>').ok);
});

test("DOCTYPE is skipped and never loaded; entities from it are rejected", () => {
  const r = parseXmlTree('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>ok</a>');
  assert.ok(r.ok);
  assert.ok(r.warnings.some((w) => w.includes("never loaded")));
  const ext = parseXmlTree('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>');
  assert.ok(!ext.ok);
});

test("namespaces are collected and a prefix table can be parsed and suggested", () => {
  const xml = '<r xmlns="http://d.example/ns" xmlns:a="http://a.example/"><a:x/></r>';
  assert.deepEqual(namespacesOf(xml), { "": "http://d.example/ns", a: "http://a.example/" });
  assert.deepEqual(suggestNamespaces(namespacesOf(xml)), { d: "http://d.example/ns", a: "http://a.example/" });
  assert.deepEqual(parseNamespaceTable("a = http://a.example/\n\nbad line\nb=urn:b"), { a: "http://a.example/", b: "urn:b" });
  const v = xmlToValue(xml);
  assert.ok(v.ok);
  assert.deepEqual(v.value, { r: { "@_xmlns": "http://d.example/ns", "@_xmlns:a": "http://a.example/", "a:x": "" } });
});

test("entity helpers", () => {
  assert.equal(escapeText("a & b < c > d"), "a &amp; b &lt; c &gt; d");
  assert.equal(escapeAttr('say "hi" & <go>'), "say &quot;hi&quot; &amp; &lt;go>");
  assert.equal(unescapeEntities("&lt;a&gt; &amp; &quot;q&quot; &apos;s&apos; &#65;&#x42;"), "<a> & \"q\" 's' AB");
  assert.equal(wrapCdata("a]]>b"), "<![CDATA[a]]]]><![CDATA[>b]]>");
});

test("large documents format quickly", () => {
  const body = Array.from({ length: 30000 }, (_, i) => `<row id="${i}"><v>${i}</v></row>`).join("");
  const t = Date.now();
  const r = formatXml(`<rows>${body}</rows>`);
  assert.ok(r.ok);
  assert.ok(Date.now() - t < 5000);
});
