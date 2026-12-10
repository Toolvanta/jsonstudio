import { zipSync } from "fflate";
import { uniqueNames } from "./index.ts";

/**
 * Packs files into one ZIP Blob. Duplicate names get " (2)" etc.
 * level 0 = store only (best for JPG/PNG/PDF, already compressed); 6 = normal compression.
 */
export async function zipBlobs(files: { name: string; blob: Blob }[], level: 0 | 6 = 0): Promise<Blob> {
  const names = uniqueNames(files.map((f) => f.name));
  const entries: Record<string, Uint8Array> = {};
  for (let i = 0; i < files.length; i++) {
    entries[names[i]] = new Uint8Array(await files[i].blob.arrayBuffer());
  }
  return new Blob([zipSync(entries, { level }) as BlobPart], { type: "application/zip" });
}
