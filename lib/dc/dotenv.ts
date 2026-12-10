import { flatten, hasKey, inferScalar, isObj, ParseError, setKey, toIssue, unflatten, type Obj, type Value } from "./types.ts";

export type EnvEntry = {
  key: string;
  value: string;
  /** Quote style used in the source. */
  quote: "none" | "single" | "double" | "backtick";
  line: number;
  endLine: number;
  hasExport: boolean;
  valid: boolean;
};

export type EnvParse = { ok: true; entries: EnvEntry[]; warnings: string[] } | { ok: false; error: ReturnType<typeof toIssue> };

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

function unescapeDouble(s: string): string {
  return s.replace(/\\([nrt"\\$`'])/g, (_m, c: string) => (c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c));
}

/** dotenv-style parser: export prefix, quotes, escapes, inline comments, multi-line quoted values. */
export function parseEnv(input: string): EnvParse {
  try {
    const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const lines = text.split("\n");
    const entries: EnvEntry[] = [];
    const warnings: string[] = [];
    const seen = new Map<string, number>();
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const trimmed = raw.trim();
      if (trimmed === "" || trimmed.startsWith("#")) continue;
      const m = /^\s*(export\s+)?([^=\s][^=]*?)\s*=\s?([\s\S]*)$/.exec(raw);
      if (!m) throw new ParseError(`Line is not KEY=value: "${trimmed.length > 40 ? trimmed.slice(0, 40) + "..." : trimmed}"`, i + 1, 1, "Each line needs a key, an equals sign and a value. Comment lines start with #.");
      const key = m[2];
      const hasExport = !!m[1];
      let rest = m[3].replace(/^[ \t]+/, "");
      let value: string;
      let quote: EnvEntry["quote"] = "none";
      let endLine = i;
      const q = rest[0];
      if (q === '"' || q === "'" || q === "`") {
        quote = q === '"' ? "double" : q === "'" ? "single" : "backtick";
        let body = "";
        let cur = rest.slice(1);
        let closed = false;
        for (;;) {
          let j = 0;
          for (; j < cur.length; j++) {
            if (q === '"' && cur[j] === "\\") {
              j++;
              continue;
            }
            if (cur[j] === q) {
              closed = true;
              break;
            }
          }
          body += cur.slice(0, j);
          if (closed) {
            rest = cur.slice(j + 1);
            break;
          }
          endLine++;
          if (endLine >= lines.length) throw new ParseError(`Unterminated ${q} quote`, i + 1, raw.indexOf(q) + 1, `The value starting on line ${i + 1} never closes. Add the closing ${q}, or escape it.`);
          body += "\n";
          cur = lines[endLine];
        }
        const tail = rest.trim();
        if (tail !== "" && !tail.startsWith("#")) warnings.push(`Line ${endLine + 1}: text after the closing quote was ignored.`);
        value = q === '"' ? unescapeDouble(body) : body;
      } else {
        const hash = rest.search(/\s#/);
        value = (hash >= 0 ? rest.slice(0, hash) : rest).trim();
      }
      const valid = KEY_RE.test(key);
      if (!valid) warnings.push(`Line ${i + 1}: "${key}" is not a valid variable name (use letters, digits and underscores; no leading digit or spaces).`);
      if (seen.has(key)) {
        warnings.push(`Line ${i + 1}: "${key}" was already defined on line ${seen.get(key)}; the last value wins.`);
        const prev = entries.findIndex((e) => e.key === key);
        if (prev >= 0) entries.splice(prev, 1);
      }
      seen.set(key, i + 1);
      entries.push({ key, value, quote, line: i + 1, endLine: endLine + 1, hasExport, valid });
      i = endLine;
    }
    return { ok: true, entries, warnings };
  } catch (e) {
    return { ok: false, error: toIssue(e) };
  }
}

/* ---------- variable expansion ---------- */

export type Unresolved = { key: string; ref: string; reason: "undefined" | "circular" };

/** Expands ${VAR}, $VAR and ${VAR:-default}. Single-quoted values are literal. */
export function expandEnv(entries: EnvEntry[], external: Record<string, string> = {}): { values: Record<string, string>; unresolved: Unresolved[] } {
  const raw = new Map(entries.map((e) => [e.key, e]));
  const done = new Map<string, string>();
  const unresolved: Unresolved[] = [];
  const resolve = (key: string, stack: string[]): string => {
    if (done.has(key)) return done.get(key) as string;
    const e = raw.get(key);
    if (!e) return external[key] ?? "";
    if (e.quote === "single") {
      done.set(key, e.value);
      return e.value;
    }
    const out = e.value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?-([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, braced: string | undefined, def: string | undefined, bare: string | undefined) => {
      const ref = braced ?? (bare as string);
      if (stack.includes(ref) || ref === key) {
        unresolved.push({ key, ref, reason: "circular" });
        return "";
      }
      if (!raw.has(ref) && !(ref in external)) {
        if (def !== undefined) return def;
        unresolved.push({ key, ref, reason: "undefined" });
        return m;
      }
      const v = resolve(ref, [...stack, key]);
      return v === "" && def !== undefined ? def : v;
    });
    done.set(key, out);
    return out;
  };
  const values: Record<string, string> = {};
  for (const e of entries) values[e.key] = resolve(e.key, []);
  return { values, unresolved };
}

/* ---------- to/from value ---------- */

export type EnvToValueOptions = {
  /** Split keys on this separator into nested objects ("" = flat). */
  nest: "" | "__" | "_";
  infer: boolean;
  keyCase: "keep" | "upper" | "lower";
  sort: boolean;
  expand: boolean;
};

export const ENV_TO_VALUE_DEFAULTS: EnvToValueOptions = { nest: "", infer: false, keyCase: "keep", sort: false, expand: false };

export function applyKeyCase(key: string, c: EnvToValueOptions["keyCase"]): string {
  return c === "upper" ? key.toUpperCase() : c === "lower" ? key.toLowerCase() : key;
}

export function envToValue(text: string, opts: Partial<EnvToValueOptions> = {}): { ok: true; value: Value; warnings: string[]; unresolved: Unresolved[] } | { ok: false; error: ReturnType<typeof toIssue> } {
  const o = { ...ENV_TO_VALUE_DEFAULTS, ...opts };
  const parsed = parseEnv(text);
  if (!parsed.ok) return parsed;
  const warnings = [...parsed.warnings];
  let values: Record<string, string> = Object.fromEntries(parsed.entries.map((e) => [e.key, e.value]));
  let unresolved: Unresolved[] = [];
  if (o.expand) {
    const ex = expandEnv(parsed.entries);
    values = ex.values;
    unresolved = ex.unresolved;
    if (unresolved.length) warnings.push(`${unresolved.length} variable reference${unresolved.length === 1 ? " is" : "s are"} unresolved.`);
  }
  let keys = Object.keys(values);
  if (o.sort) keys = keys.sort();
  const flat: Obj = {};
  for (const k of keys) setKey(flat, applyKeyCase(k, o.keyCase), o.infer ? inferScalar(values[k], false) : values[k]);
  if (!o.nest) return { ok: true, value: flat, warnings, unresolved };
  const nested = unflatten(flat, o.nest);
  // Detect keys that could not be nested because a scalar already owns the name.
  const lost = Object.keys(flat).filter((k) => !leafExists(nested, k.split(o.nest)));
  if (lost.length) warnings.push(`${lost.length} key${lost.length === 1 ? "" : "s"} could not be nested because another key already uses that name as a value: ${lost.slice(0, 3).join(", ")}.`);
  return { ok: true, value: nested, warnings, unresolved };
}

function leafExists(o: Obj, parts: string[]): boolean {
  let cur: Value = o;
  for (const p of parts) {
    if (!isObj(cur) || !hasKey(cur, p)) return false;
    cur = cur[p];
  }
  return !isObj(cur);
}

/** Quotes a value only when .env syntax requires it. */
export function quoteEnvValue(v: string): string {
  if (v === "") return "";
  if (!/[\s#"'`$\\=]|^[\s]|[\s]$/.test(v) && !v.includes("\n")) return v;
  if (!v.includes("'") && !v.includes("\n") && /[$\\]/.test(v)) return `'${v}'`;
  if (!v.includes("'") && !v.includes("\n") && !/[\\"]/.test(v) && !v.includes("$")) return `"${v}"`;
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r")}"`;
}

export type ValueToEnvOptions = { sep: string; keyCase: EnvToValueOptions["keyCase"]; sort: boolean; exportPrefix: boolean };
export const VALUE_TO_ENV_DEFAULTS: ValueToEnvOptions = { sep: "__", keyCase: "keep", sort: false, exportPrefix: false };

export function flatEnvPairs(value: Value, opts: Partial<ValueToEnvOptions> = {}): { pairs: [string, string][]; warnings: string[] } {
  const o = { ...VALUE_TO_ENV_DEFAULTS, ...opts };
  const warnings: string[] = [];
  const flat = isObj(value) || Array.isArray(value) ? flatten(value, o.sep) : ({ VALUE: value } as Obj);
  if (!isObj(value)) warnings.push('The data is not an object, so it is written as indexed keys (or VALUE).');
  let pairs: [string, string][] = Object.entries(flat).map(([k, v]) => [applyKeyCase(k, o.keyCase), v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)]);
  if (o.sort) pairs = pairs.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (Object.values(flat).some((v) => v === null)) warnings.push("null values became empty values.");
  for (const [k] of pairs) if (!KEY_RE.test(k)) warnings.push(`"${k}" is not a conventional variable name.`);
  return { pairs, warnings: [...new Set(warnings)] };
}

export function valueToEnv(value: Value, opts: Partial<ValueToEnvOptions> = {}): { text: string; warnings: string[] } {
  const o = { ...VALUE_TO_ENV_DEFAULTS, ...opts };
  const { pairs, warnings } = flatEnvPairs(value, o);
  const text = pairs.map(([k, v]) => `${o.exportPrefix ? "export " : ""}${k}=${quoteEnvValue(v)}`).join("\n");
  return { text: text + (text ? "\n" : ""), warnings };
}

/* ---------- other targets ---------- */

export type EnvTarget = "env" | "docker" | "compose" | "configmap" | "secret" | "github" | "shell";

export function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function yamlValue(v: string): string {
  if (v === "" || /^[\s]|[\s]$|[:#{}[\],&*!|>'"%@`]|^(?:true|false|null|yes|no|on|off|~)$/i.test(v) || /^[-+]?[\d.]+(?:e[-+]?\d+)?$/i.test(v) || v.includes("\n")) return JSON.stringify(v);
  return v;
}

export function exportEnv(pairs: [string, string][], target: EnvTarget): { text: string; warnings: string[] } {
  const warnings: string[] = [];
  const lines: string[] = [];
  switch (target) {
    case "docker":
      for (const [k, v] of pairs) {
        if (v.includes("\n")) warnings.push(`${k} contains a line break, which docker --env-file cannot hold.`);
        lines.push(`${k}=${v.replace(/\n/g, "\\n")}`);
      }
      warnings.push("docker --env-file does not interpret quotes, so values are written raw.");
      break;
    case "compose":
      lines.push("environment:");
      for (const [k, v] of pairs) lines.push(`  ${k}: ${yamlValue(v)}`);
      break;
    case "configmap":
      lines.push("apiVersion: v1", "kind: ConfigMap", "metadata:", "  name: app-config", "data:");
      for (const [k, v] of pairs) lines.push(`  ${k}: ${yamlValue(v)}`);
      break;
    case "secret":
      lines.push("apiVersion: v1", "kind: Secret", "metadata:", "  name: app-secrets", "type: Opaque", "data:");
      for (const [k, v] of pairs) lines.push(`  ${k}: ${utf8ToBase64(v)}`);
      warnings.push("Base64 is an encoding, not encryption: anyone who can read this manifest can read the values.");
      break;
    case "github":
      lines.push("env:");
      for (const [k, v] of pairs) lines.push(`  ${k}: ${yamlValue(v)}`);
      warnings.push("Store real secrets in GitHub Actions secrets and reference them as ${{ secrets.NAME }} instead of committing values.");
      break;
    case "shell":
      for (const [k, v] of pairs) lines.push(`export ${k}='${v.replace(/'/g, "'\\''")}'`);
      break;
    default:
      for (const [k, v] of pairs) lines.push(`${k}=${quoteEnvValue(v)}`);
  }
  return { text: lines.join("\n") + (lines.length ? "\n" : ""), warnings };
}

/* ---------- compare, example, secrets ---------- */

export type EnvDiff = { onlyA: string[]; onlyB: string[]; different: string[]; same: string[] };

export function compareEnv(a: string, b: string): { ok: true; diff: EnvDiff; valuesA: Record<string, string>; valuesB: Record<string, string> } | { ok: false; error: ReturnType<typeof toIssue>; which: "A" | "B" } {
  const pa = parseEnv(a);
  if (!pa.ok) return { ok: false, error: pa.error, which: "A" };
  const pb = parseEnv(b);
  if (!pb.ok) return { ok: false, error: pb.error, which: "B" };
  const valuesA = Object.fromEntries(pa.entries.map((e) => [e.key, e.value]));
  const valuesB = Object.fromEntries(pb.entries.map((e) => [e.key, e.value]));
  const diff: EnvDiff = { onlyA: [], onlyB: [], different: [], same: [] };
  for (const k of Object.keys(valuesA)) {
    if (!hasKey(valuesB, k)) diff.onlyA.push(k);
    else if (valuesA[k] !== valuesB[k]) diff.different.push(k);
    else diff.same.push(k);
  }
  for (const k of Object.keys(valuesB)) if (!hasKey(valuesA, k)) diff.onlyB.push(k);
  return { ok: true, diff, valuesA, valuesB };
}

/** .env.example: same file with every value blanked, comments and layout kept. */
export function makeExample(text: string): { ok: true; text: string } | { ok: false; error: ReturnType<typeof toIssue> } {
  const parsed = parseEnv(text);
  if (!parsed.ok) return parsed;
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const start = new Map(parsed.entries.map((e) => [e.line, e]));
  const skip = new Set<number>();
  for (const e of parsed.entries) for (let l = e.line + 1; l <= e.endLine; l++) skip.add(l);
  const out: string[] = [];
  lines.forEach((ln, idx) => {
    const no = idx + 1;
    if (skip.has(no)) return;
    const e = start.get(no);
    out.push(e ? `${e.hasExport ? "export " : ""}${e.key}=` : ln);
  });
  return { ok: true, text: out.join("\n") };
}

const SECRET_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|PWD|PASS$|API[_-]?KEY|PRIVATE|CREDENTIAL|AUTH|SIGNATURE|(^|_)KEY($|_)|DSN|CONNECTION[_-]?STRING)/i;

export function looksSecret(key: string): boolean {
  return SECRET_RE.test(key);
}

export function maskValue(v: string): string {
  return v === "" ? "" : "\u2022".repeat(Math.min(12, Math.max(4, v.length)));
}
