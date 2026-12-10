"use client";

import { useCallback } from "react";
import { useWorker } from "#shared/ui";
import { WORKER_CHARS } from "../../lib/limits";

/**
 * Runs an operation on the main thread for small input and in a Web Worker (with cancel) for large input.
 * `local` and `sizeOf` must be module-level functions.
 */
export function useOp<Req, Res>(local: (req: Req) => Res, createWorker: () => Worker, sizeOf: (req: Req) => number) {
  const { run, cancel, busy, statusLabel } = useWorker<Req, Res>(createWorker);
  const exec = useCallback(
    async (req: Req): Promise<Res> => {
      if (sizeOf(req) <= WORKER_CHARS || typeof Worker === "undefined") return local(req);
      return run(req);
    },
    [run, local, sizeOf],
  );
  return { exec, busy, cancel, label: statusLabel };
}

export const isCancelled = (e: unknown) => e instanceof Error && e.message === "Cancelled";
export const errMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
