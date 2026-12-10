"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { CopyButton, ProgressBar, useDebounced, useWorker } from "#shared/ui";
import { downloadText, formatBytes, safeStorage } from "#shared/core";
import type { ParseIssue } from "../../lib/dc/types.ts";
import type { WorkRequest, WorkResponse } from "../../lib/dc/work.ts";

const WORKER_THRESHOLD = 1_000_000;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** State that is remembered in localStorage (opt-in per tool) and restored after mount. */
export function usePersisted<T>(key: string, initial: T, enabled = true): [T, (v: T) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (enabled) {
      const raw = safeStorage.get(key);
      if (raw !== null) {
        try {
          setValue(JSON.parse(raw) as T);
        } catch {
          /* ignore a corrupted draft */
        }
      }
    }
    setLoaded(true);
  }, [key, enabled]);
  useEffect(() => {
    if (!loaded || !enabled) return;
    const s = JSON.stringify(value);
    if (s.length < 800_000) safeStorage.set(key, s);
  }, [key, value, loaded, enabled]);
  return [value, setValue, loaded];
}

/** Runs a job on the main thread for small inputs and in the shared worker above 1 MB. */
export function useCompute<TReq extends WorkRequest = WorkRequest, TRes extends WorkResponse = WorkResponse>(
  req: TReq | null,
  size: number,
  runLocal: (r: TReq) => TRes,
) {
  const big = size > WORKER_THRESHOLD;
  const debounced = useDebounced(req, big ? 400 : 0);
  const createWorker = useCallback(() => new Worker(new URL("../../lib/dc/dc.worker.ts", import.meta.url)), []);
  const worker = useWorker<WorkRequest, WorkResponse>(createWorker);
  const [asyncRes, setAsyncRes] = useState<WorkResponse | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const { run, cancel } = worker;

  const sync = useMemo(() => (!big && req ? runLocal(req) : null), [big, req, runLocal]);

  useEffect(() => {
    if (!big || !debounced) return;
    let live = true;
    run(debounced)
      .then((r) => live && (setAsyncRes(r), setWorkerError(null)))
      .catch((e: unknown) => live && e instanceof Error && e.message !== "Cancelled" && setWorkerError(e.message));
    return () => {
      live = false;
    };
  }, [big, debounced, run]);

  return { res: big ? asyncRes : sync, busy: big && worker.busy, progress: worker.progress, cancel, error: workerError, big };
}

export function BusyBar({ busy, progress, onCancel }: { busy: boolean; progress: number | null; onCancel: () => void }) {
  if (!busy) return null;
  return <ProgressBar value={progress ?? 0} label="Processing a large input in the background" onCancel={onCancel} />;
}

export function focusPosition(ta: HTMLTextAreaElement | null, line: number, column: number) {
  if (!ta) return;
  const lines = ta.value.split("\n");
  let offset = 0;
  for (let i = 0; i < Math.min(line - 1, lines.length - 1); i++) offset += lines[i].length + 1;
  offset = Math.min(ta.value.length, offset + Math.max(0, column - 1));
  ta.focus();
  ta.setSelectionRange(offset, offset);
  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 21;
  ta.scrollTop = Math.max(0, (line - 4) * lh);
}

export function IssueBox({ title, issue, taRef }: { title: string; issue: ParseIssue; taRef?: RefObject<HTMLTextAreaElement | null> }) {
  return (
    <div className="dc-msg is-error" role="alert">
      <strong>{title}</strong>: {issue.message}{" "}
      {taRef ? (
        <button type="button" className="dc-link" onClick={() => focusPosition(taRef.current, issue.line, issue.column)}>
          Line {issue.line}, column {issue.column}
        </button>
      ) : (
        <span>
          (line {issue.line}, column {issue.column})
        </span>
      )}
      {issue.hint && <span className="dc-msg-hint">{issue.hint}</span>}
    </div>
  );
}

export function Notes({ title, items, tone = "plain" }: { title: string; items: string[]; tone?: "plain" | "ok" }) {
  if (!items.length) return null;
  return (
    <div className={tone === "ok" ? "dc-msg is-ok" : "dc-msg"} role="status">
      <strong>{title}</strong>
      <ul>
        {items.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

/** Editable text area that also accepts a dropped file, plus Upload / Copy / Download / Clear actions. */
export function Pane({
  title,
  value,
  onChange,
  readOnly = false,
  placeholder,
  accept,
  fileName,
  mime = "text/plain",
  taRef,
  onSample,
  extra,
  small = false,
  onFileName,
  copyText,
}: {
  title: string;
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  accept?: string;
  fileName?: string;
  mime?: string;
  taRef?: RefObject<HTMLTextAreaElement | null>;
  onSample?: () => void;
  extra?: ReactNode;
  small?: boolean;
  onFileName?: (name: string) => void;
  /** Text copied/downloaded instead of the displayed value (e.g. when the display is masked). */
  copyText?: string;
}) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  const ref = taRef ?? inner;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [over, setOver] = useState(false);
  const [note, setNote] = useState("");

  const load = async (file: File | undefined) => {
    if (!file || !onChange) return;
    if (file.size > MAX_FILE_BYTES) {
      setNote(`${file.name} is ${formatBytes(file.size)}; the limit is ${formatBytes(MAX_FILE_BYTES)}.`);
      return;
    }
    try {
      onChange(await file.text());
      onFileName?.(file.name);
      setNote(`Loaded ${file.name} (${formatBytes(file.size)})`);
    } catch {
      setNote(`Could not read ${file.name}.`);
    }
  };

  return (
    <div className="dc-pane">
      <div className="dc-pane-head">
        <span className="dc-pane-title">{title}</span>
        <span className="dc-pane-meta" aria-live="polite">
          {note || `${value.length.toLocaleString("en-US")} chars`}
        </span>
      </div>
      <textarea
        ref={ref}
        className={`dc-area is-nowrap${over ? " is-over" : ""}${small ? " dc-small-area" : ""}`}
        aria-label={title}
        value={value}
        readOnly={readOnly}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(e) => onChange?.(e.target.value)}
        onDragOver={(e) => {
          if (readOnly) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          setOver(false);
          if (readOnly) return;
          e.preventDefault();
          void load(e.dataTransfer.files[0]);
        }}
      />
      <div className="dc-actions">
        {!readOnly && (
          <>
            <input
              ref={fileRef}
              type="file"
              className="dc-file"
              accept={accept}
              tabIndex={-1}
              aria-label={`Upload a file into ${title}`}
              onChange={(e) => {
                void load(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => fileRef.current?.click()}>
              Upload file
            </button>
            {onSample && (
              <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={onSample}>
                Sample
              </button>
            )}
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => onChange?.("")} disabled={!value}>
              Clear
            </button>
          </>
        )}
        <CopyButton text={copyText ?? value} />
        {fileName && (
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" disabled={!value} onClick={() => downloadText(copyText ?? value, fileName, mime)}>
            Download
          </button>
        )}
        {extra}
      </div>
    </div>
  );
}

export function TextInput({ label, value, onChange, hint, maxLength = 40 }: { label: string; value: string; onChange: (v: string) => void; hint?: string; maxLength?: number }) {
  return (
    <label className="tk-field">
      <span className="tk-field-label">{label}</span>
      <span className="tk-field-control">
        <input type="text" value={value} maxLength={maxLength} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
      </span>
      {hint && <span className="tk-field-hint">{hint}</span>}
    </label>
  );
}

/** One-off job runner for button actions: main thread for small inputs, the shared worker for large ones. */
export function useRunWork() {
  const createWorker = useCallback(() => new Worker(new URL("../../lib/dc/dc.worker.ts", import.meta.url)), []);
  const worker = useWorker<WorkRequest, WorkResponse>(createWorker);
  const { run } = worker;
  const runJob = useCallback(
    (req: WorkRequest, size: number): Promise<WorkResponse> =>
      size > WORKER_THRESHOLD ? run(req) : import("../../lib/dc/work.ts").then((m) => m.runWork(req)),
    [run],
  );
  return { runJob, busy: worker.busy, progress: worker.progress, cancel: worker.cancel };
}
