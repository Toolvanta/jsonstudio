import { test } from "node:test";
import assert from "node:assert/strict";
import { breadcrumbJsonLdData, faqJsonLdData, howToJsonLdData, siteJsonLdData, toolJsonLdData } from "./jsonld-data.ts";
import type { SiteConfig } from "./meta.ts";

const site: SiteConfig = {
  name: "Calc Suite",
  tagline: "Fast browser calculators",
  description: "Free math tools",
  url: "https://calc-suite.netlify.app",
  hubUrl: "https://tools.example.com",
  tools: [
    { slug: "", name: "Scientific", description: "Scientific calculator", ready: true },
    { slug: "percentage", name: "Percentage", description: "Percentage calculator", ready: true },
  ],
};

test("toolJsonLdData builds WebApplication schema", () => {
  const d = toolJsonLdData(site, "percentage");
  assert.equal(d["@type"], "WebApplication");
  assert.equal(d.name, "Percentage");
  assert.equal(d.url, "https://calc-suite.netlify.app/percentage/");
  assert.equal(d.offers.price, "0");
});

test("faqJsonLdData builds FAQPage schema", () => {
  const d = faqJsonLdData([{ q: "Is it free?", a: "Yes." }]);
  assert.equal(d["@type"], "FAQPage");
  assert.equal(d.mainEntity.length, 1);
  assert.equal(d.mainEntity[0].acceptedAnswer.text, "Yes.");
});

test("breadcrumbJsonLdData includes hubUrl, site home, and tool page", () => {
  const d = breadcrumbJsonLdData(site, "percentage");
  assert.equal(d["@type"], "BreadcrumbList");
  assert.deepEqual(
    d.itemListElement.map((i) => i.name),
    ["All tools", "Calc Suite", "Percentage"],
  );
  assert.deepEqual(
    d.itemListElement.map((i) => i.position),
    [1, 2, 3],
  );
});

test("howToJsonLdData builds numbered HowTo steps", () => {
  const d = howToJsonLdData("Percentage", "Calculate percentages", [
    { title: "Enter values", text: "Type X and Y." },
    { title: "Read result", text: "Copy the answer." },
  ]);
  assert.equal(d["@type"], "HowTo");
  assert.equal(d.step.length, 2);
  assert.equal(d.step[1].position, 2);
});

test("siteJsonLdData builds Organization and WebSite graph", () => {
  const d = siteJsonLdData(site);
  assert.equal(d["@graph"].length, 2);
  assert.equal(d["@graph"][0]["@type"], "Organization");
  assert.equal(d["@graph"][1]["@type"], "WebSite");
});
