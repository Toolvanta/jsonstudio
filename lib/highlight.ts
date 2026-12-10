// Tiny syntax highlighter for the generated code (comments, strings, numbers, keywords, type names).
import type { Lang } from "./types.ts";

export type HlKind = "k" | "t" | "s" | "c" | "n" | null;
export interface HlToken {
  text: string;
  kind: HlKind;
}

const KW: Record<Lang, string> = {
  typescript: "export interface type readonly import from const as",
  zod: "export const type import from typeof",
  go: "package import type struct map interface func var const",
  csharp: "using public class record get set namespace new static",
  java: "import public private class record static final void new",
  python: "from import class def None True False pass",
  rust: "use pub struct derive impl fn let mut enum",
};

const BUILTIN_TYPES = new Set(["string", "number", "boolean", "unknown", "null", "int", "int64", "float64", "bool", "double", "long", "object", "str", "float", "dict", "list", "i64", "f64", "any"]);

const C_RE = /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|`[^`\n]*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;
const PY_RE = /(#[^\n]*)|("(?:[^"\\\n]|\\.)*"|`[^`\n]*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;

export function highlight(code: string, lang: Lang): HlToken[] {
  const kw = new Set(KW[lang].split(" "));
  const re = lang === "python" ? PY_RE : C_RE;
  const out: HlToken[] = [];
  let last = 0;
  const push = (text: string, kind: HlKind) => {
    if (!text) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind) prev.text += text;
    else out.push({ text, kind });
  };
  for (const m of code.matchAll(re)) {
    const at = m.index ?? 0;
    push(code.slice(last, at), null);
    last = at + m[0].length;
    if (m[1] !== undefined) push(m[0], "c");
    else if (m[2] !== undefined) push(m[0], "s");
    else if (m[3] !== undefined) push(m[0], "n");
    else if (kw.has(m[4])) push(m[0], "k");
    else if (BUILTIN_TYPES.has(m[4]) || /^[A-Z]/.test(m[4])) push(m[0], "t");
    else push(m[0], null);
  }
  push(code.slice(last), null);
  return out;
}
