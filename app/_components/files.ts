import { MAX_BYTES } from "../../lib/limits";

/** Reads a dropped / chosen file as text; refuses files above the 50 MB limit with a clear message. */
export async function readTextFile(file: File): Promise<string> {
  if (file.size > MAX_BYTES) {
    throw new Error(`${file.name} is ${(file.size / 1048576).toFixed(1)} MB. Files over 50 MB are not supported in the browser editor.`);
  }
  return file.text();
}
