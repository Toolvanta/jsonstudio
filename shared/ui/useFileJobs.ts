"use client";

import { useRef, useState } from "react";
import type { FileResult } from "./FileResults.tsx";

export type FileJob = { id: number; file: File; result?: FileResult };
export type JobOutput = { blob: Blob; name: string; note?: string };

let nextId = 1;

/**
 * File list + sequential queue runner for file tools.
 * Supports cancellation via AbortSignal and batch progress tracking.
 */
export function useFileJobs() {
  const [jobs, setJobs] = useState<FileJob[]>([]);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const add = (files: File[]) => setJobs((prev) => [...prev, ...files.map((file) => ({ id: nextId++, file }))]);
  const remove = (id: number | string) => setJobs((prev) => prev.filter((j) => j.id !== id));
  const clear = () => {
    abortRef.current?.abort();
    setJobs([]);
    setBusy(false);
  };
  /** Drops old results, e.g. after a setting changed. */
  const reset = () => setJobs((prev) => prev.map(({ id, file }) => ({ id, file })));

  const cancel = () => {
    abortRef.current?.abort();
    setBusy(false);
  };

  const run = async (fn: (file: File, signal: AbortSignal) => Promise<JobOutput>) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);

    for (const job of jobs) {
      if (controller.signal.aborted) break;
      let result: FileResult;
      try {
        const out = await fn(job.file, controller.signal);
        if (controller.signal.aborted) break;
        result = { id: job.id, name: out.name, originalSize: job.file.size, blob: out.blob, note: out.note };
      } catch (e) {
        if (controller.signal.aborted) break;
        const error = e instanceof Error ? e.message : "Something went wrong with this file.";
        result = { id: job.id, name: job.file.name, originalSize: job.file.size, error };
      }
      setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, result } : j)));
    }
    setBusy(false);
  };

  const results: FileResult[] = jobs.map((j) => j.result ?? { id: j.id, name: j.file.name, originalSize: j.file.size });
  const completed = jobs.filter((j) => j.result !== undefined).length;
  const total = jobs.length;
  const progress = {
    completed,
    total,
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
  };

  return { jobs, results, progress, add, remove, clear, reset, run, cancel, busy };
}
