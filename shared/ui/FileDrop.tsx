"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { acceptMatches, formatBytes } from "#shared/core";
import { Icon } from "./icons.tsx";

export type RejectedFile = { file: File; reason: string };

async function readEntryFiles(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    return new Promise((resolve) => {
      (entry as FileSystemFileEntry).file(
        (file) => resolve([file]),
        () => resolve([]),
      );
    });
  }
  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const all: FileSystemEntry[] = [];
    const readBatch = (): Promise<FileSystemEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([]),
        );
      });
    while (true) {
      const batch = await readBatch();
      if (!batch.length) break;
      all.push(...batch);
    }
    const nested = await Promise.all(all.map(readEntryFiles));
    return nested.flat();
  }
  return [];
}

/**
 * Click-or-drop file picker with accept filtering, size limits, clipboard paste, and optional folder drop.
 */
export function FileDrop({
  accept,
  multiple = true,
  maxSize,
  maxFiles,
  pasteFromClipboard = false,
  allowFolders = false,
  onFiles,
  onReject,
  label = "Drop files here",
  hint = "or click to choose · files stay on your device",
}: {
  accept?: string;
  multiple?: boolean;
  maxSize?: number;
  maxFiles?: number;
  pasteFromClipboard?: boolean;
  allowFolders?: boolean;
  onFiles: (files: File[]) => void;
  onReject?: (rejected: RejectedFile[]) => void;
  label?: string;
  hint?: string;
}) {
  const id = useId();
  const [over, setOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const acceptFiles = useCallback(
    (rawList: File[]) => {
      if (!rawList.length) return;
      const accepted: File[] = [];
      const rejected: RejectedFile[] = [];

      for (const file of rawList) {
        if (!acceptMatches(file, accept)) {
          rejected.push({ file, reason: `Unsupported type (${file.name})` });
          continue;
        }
        if (maxSize !== undefined && file.size > maxSize) {
          rejected.push({ file, reason: `${file.name} exceeds ${formatBytes(maxSize)} limit` });
          continue;
        }
        accepted.push(file);
      }

      const cap = multiple ? maxFiles : 1;
      const finalFiles = cap !== undefined ? accepted.slice(0, cap) : accepted;
      if (cap !== undefined && accepted.length > cap) {
        for (const extra of accepted.slice(cap)) {
          rejected.push({ file: extra, reason: `Limit of ${cap} file(s) reached` });
        }
      }

      if (rejected.length) {
        setNotice(
          rejected
            .map((r) => r.reason)
            .slice(0, 3)
            .join("; "),
        );
        onReject?.(rejected);
      } else {
        setNotice(null);
      }

      if (finalFiles.length) onFiles(finalFiles);
    },
    [accept, maxFiles, maxSize, multiple, onFiles, onReject],
  );

  useEffect(() => {
    if (!pasteFromClipboard) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) {
        e.preventDefault();
        acceptFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [acceptFiles, pasteFromClipboard]);

  const handleDrop = async (dt: DataTransfer) => {
    if (allowFolders && dt.items?.length) {
      const entries = Array.from(dt.items)
        .map((item) => item.webkitGetAsEntry?.())
        .filter((e): e is FileSystemEntry => !!e);
      if (entries.length) {
        const files = (await Promise.all(entries.map(readEntryFiles))).flat();
        acceptFiles(files);
        return;
      }
    }
    acceptFiles(Array.from(dt.files ?? []));
  };

  return (
    <div>
      <label
        htmlFor={id}
        className={over ? "tk-drop is-over" : "tk-drop"}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void handleDrop(e.dataTransfer);
        }}
      >
        <input
          id={id}
          type="file"
          accept={accept}
          multiple={multiple}
          className="tk-sr-only"
          onChange={(e) => {
            acceptFiles(Array.from(e.target.files ?? []));
            e.target.value = ""; // allow picking the same file again
          }}
        />
        <span className="tk-drop-icon" aria-hidden="true">
          <Icon name="upload" size={26} />
        </span>
        <span className="tk-drop-label">{label}</span>
        <span className="tk-drop-hint">
          {hint}
          {pasteFromClipboard ? " · or paste (Ctrl+V)" : ""}
        </span>
        <span className="tk-btn tk-btn-dark tk-btn-sm" aria-hidden="true">
          Choose files
        </span>
      </label>
      {notice && (
        <p className="tk-error" role="alert" style={{ marginTop: 10 }}>
          {notice}
        </p>
      )}
    </div>
  );
}
