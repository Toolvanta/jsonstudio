"use client";

import { useState } from "react";
import { downloadBlob, formatBytes } from "#shared/core";
import { ProgressBar } from "./components.tsx";

export type FileResult = {
  id: string | number;
  /** Output file name used for the download. */
  name: string;
  originalSize?: number;
  blob?: Blob;
  error?: string;
  /** Short extra info, e.g. "1200 × 800" or "kept original". */
  note?: string;
};

/** List of produced files with batch progress, per-file download, and "Download all (ZIP)". */
export function FileResults({
  items,
  zipName = "files.zip",
  busy = false,
  progress,
  onCancel,
}: {
  items: FileResult[];
  zipName?: string;
  busy?: boolean;
  progress?: { completed: number; total: number; percent: number };
  onCancel?: () => void;
}) {
  const [zipping, setZipping] = useState(false);
  const done = items.filter((i): i is FileResult & { blob: Blob } => !!i.blob);
  if (!items.length) return null;

  const downloadAll = async () => {
    setZipping(true);
    try {
      const { zipBlobs } = await import("#shared/core");
      downloadBlob(await zipBlobs(done.map((d) => ({ name: d.name, blob: d.blob }))), zipName);
    } finally {
      setZipping(false);
    }
  };

  return (
    <>
      {busy && progress && progress.total > 0 && (
        <div style={{ marginTop: 20 }}>
          <ProgressBar
            value={progress.completed}
            max={progress.total}
            label={`Processing ${progress.completed} of ${progress.total} files…`}
            onCancel={onCancel}
          />
        </div>
      )}
      {done.length > 1 && (
        <div className="tk-actions" style={{ marginTop: 20 }}>
          <button className="tk-btn tk-btn-dark" type="button" disabled={zipping} onClick={downloadAll}>
            {zipping ? "Making ZIP…" : `Download all (${done.length}) as ZIP`}
          </button>
        </div>
      )}
      <ul className="tk-list" aria-live="polite">
        {items.map((item) => (
          <li key={item.id} className={item.blob ? "is-done" : item.error ? "is-error" : undefined}>
            <span className="tk-name">{item.name}</span>
            <span className="tk-muted">
              {item.originalSize !== undefined && formatBytes(item.originalSize)}
              {item.originalSize !== undefined && item.blob && " → "}
              {item.blob && formatBytes(item.blob.size)}
              {item.note && ` · ${item.note}`}
            </span>
            {item.blob && item.originalSize && item.blob.size < item.originalSize && (
              <span className="tk-saved">−{Math.round((1 - item.blob.size / item.originalSize) * 100)}%</span>
            )}
            {item.blob && (
              <button
                className="tk-btn tk-btn-dark tk-btn-sm"
                type="button"
                onClick={() => {
                  if (item.blob) downloadBlob(item.blob, item.name);
                }}
              >
                Download
              </button>
            )}
            {item.error && <span className="tk-error">{item.error}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}
