"use client";

import { useRef } from "react";

export function UploadButton({ onFile, label = "Upload file" }: { onFile: (file: File) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => ref.current?.click()}>
        {label}
      </button>
      <input
        ref={ref}
        type="file"
        hidden
        accept=".json,.jsonl,.ndjson,.txt,.json5,.jsonc,application/json,text/plain"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </>
  );
}
