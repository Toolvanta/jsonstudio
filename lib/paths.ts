// Path syntaxes for the same location: JSONPath, jq, JMESPath, lodash, JSON Pointer.
import { toJsonPath, toPointer, type PathSeg } from "./json.ts";

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function toJqPath(path: PathSeg[]): string {
  if (!path.length) return ".";
  let s = "";
  for (const p of path) {
    if (typeof p === "number") s += `[${p}]`;
    else if (IDENT.test(p)) s += `.${p}`;
    else s += `[${JSON.stringify(p)}]`;
  }
  return s.startsWith("[") ? `.${s}` : s;
}

export function toJmesPath(path: PathSeg[]): string {
  if (!path.length) return "@";
  let s = "";
  path.forEach((p, i) => {
    if (typeof p === "number") s += `[${p}]`;
    else s += (i ? "." : "") + (IDENT.test(p) ? p : JSON.stringify(p));
  });
  return s;
}

export function toLodashPath(path: PathSeg[]): string {
  let s = "";
  path.forEach((p, i) => {
    if (typeof p === "number") s += `[${p}]`;
    else if (IDENT.test(p)) s += (i ? "." : "") + p;
    else s += `[${JSON.stringify(p)}]`;
  });
  return s;
}

export interface PathForms {
  jsonpath: string;
  jq: string;
  jmespath: string;
  lodash: string;
  pointer: string;
}

export function pathForms(path: PathSeg[]): PathForms {
  return { jsonpath: toJsonPath(path), jq: toJqPath(path), jmespath: toJmesPath(path), lodash: toLodashPath(path), pointer: toPointer(path) };
}
