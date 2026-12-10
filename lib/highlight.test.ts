import assert from "node:assert/strict";
import { test } from "node:test";
import { highlight } from "./highlight.ts";

test("highlighter classifies tokens and reproduces the input", () => {
  const code = 'export interface Root {\n  id: number; // key "x"\n  name: "a\\"b";\n}';
  const toks = highlight(code, "typescript");
  assert.equal(toks.map((t) => t.text).join(""), code);
  assert.ok(toks.some((t) => t.kind === "k" && t.text === "export"));
  assert.ok(toks.some((t) => t.kind === "t" && t.text === "Root"));
  assert.ok(toks.some((t) => t.kind === "c" && t.text.startsWith("// key")));
  assert.ok(toks.some((t) => t.kind === "s" && t.text === '"a\\"b"'));
});

test("python comments use #", () => {
  const toks = highlight("x: int  # JSON key: \"a-b\"", "python");
  assert.ok(toks.some((t) => t.kind === "c" && t.text.startsWith("# JSON")));
});
