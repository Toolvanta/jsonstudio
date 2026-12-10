"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { safeStorage } from "#shared/core";

const storageListeners = new Map<string, Set<() => void>>();
const storageCache = new Map<string, { raw: string | null; value: unknown }>();

function emitStorage(key: string) {
  storageCache.delete(key);
  storageListeners.get(key)?.forEach((fn) => fn());
}

function subscribeStorage(key: string, cb: () => void) {
  let set = storageListeners.get(key);
  if (!set) {
    set = new Set();
    storageListeners.set(key, set);
  }
  set.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === key) emitStorage(key);
  };
  window.addEventListener("storage", onStorage);
  return () => {
    set.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Persists JSON-serialisable state in localStorage via safeStorage.
 * Uses useSyncExternalStore so SSR HTML matches the initial hydration render.
 */
export function useLocalState<T>(key: string, initialValue: T): [T, (next: T | ((prev: T) => T)) => void] {
  const initialRef = useRef(initialValue);

  const subscribe = useCallback((cb: () => void) => subscribeStorage(key, cb), [key]);
  const getSnapshot = useCallback((): T => {
    const raw = safeStorage.get(key);
    const cached = storageCache.get(key);
    if (cached && cached.raw === raw) return cached.value as T;
    let parsed = initialRef.current;
    if (raw !== null) {
      try {
        parsed = JSON.parse(raw) as T;
      } catch {
        parsed = initialRef.current;
      }
    }
    storageCache.set(key, { raw, value: parsed });
    return parsed;
  }, [key]);
  const getServerSnapshot = useCallback((): T => initialRef.current, []);

  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setPersisted = useCallback(
    (next: T | ((prev: T) => T)) => {
      const current = getSnapshot();
      const resolved = typeof next === "function" ? (next as (p: T) => T)(current) : next;
      try {
        safeStorage.set(key, JSON.stringify(resolved));
      } catch {
        /* ignore non-serialisable errors */
      }
      emitStorage(key);
    },
    [getSnapshot, key],
  );

  return [value, setPersisted];
}

const urlListeners = new Set<() => void>();
let lastUrlSearch: string | null = null;
let lastUrlParsed: Record<string, string> = {};

function emitUrl() {
  lastUrlSearch = null;
  urlListeners.forEach((fn) => fn());
}

function subscribeUrl(cb: () => void) {
  urlListeners.add(cb);
  window.addEventListener("popstate", emitUrl);
  return () => {
    urlListeners.delete(cb);
    window.removeEventListener("popstate", emitUrl);
  };
}

/**
 * Syncs string parameters with the URL query string (`?a=1&b=2`) using history.replaceState.
 */
export function useUrlState<T extends Record<string, string>>(
  defaults: T,
): [T, (patch: Partial<T> | ((prev: T) => T)) => void] {
  const defaultsRef = useRef(defaults);

  const getSnapshot = useCallback((): T => {
    const search = typeof window === "undefined" ? "" : window.location.search;
    if (lastUrlSearch === search) return lastUrlParsed as T;
    const params = new URLSearchParams(search);
    const next = { ...defaultsRef.current };
    for (const k of Object.keys(defaultsRef.current) as (keyof T)[]) {
      const v = params.get(String(k));
      if (v !== null) next[k] = v as T[keyof T];
    }
    lastUrlSearch = search;
    lastUrlParsed = next;
    return next;
  }, []);
  const getServerSnapshot = useCallback((): T => defaultsRef.current, []);

  const state = useSyncExternalStore(subscribeUrl, getSnapshot, getServerSnapshot);

  const update = useCallback(
    (patch: Partial<T> | ((prev: T) => T)) => {
      const prev = getSnapshot();
      const next = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        for (const [k, v] of Object.entries(next)) {
          if (v === "" || v === defaultsRef.current[k as keyof T]) url.searchParams.delete(k);
          else url.searchParams.set(k, v);
        }
        window.history.replaceState(null, "", url.toString());
        emitUrl();
      }
    },
    [getSnapshot],
  );

  return [state, update];
}

export type HistoryEntry<T> = { id: string; timestamp: number; data: T };

/** Recent results persisted in localStorage, newest first. */
export function useHistory<T>(key: string, max = 20) {
  const [items, setItems] = useLocalState<HistoryEntry<T>[]>(key, []);

  const add = useCallback(
    (data: T) => {
      const entry: HistoryEntry<T> = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        data,
      };
      setItems((prev) => [entry, ...prev].slice(0, max));
    },
    [max, setItems],
  );

  const remove = useCallback((id: string) => setItems((prev) => prev.filter((item) => item.id !== id)), [setItems]);

  const clear = useCallback(() => setItems([]), [setItems]);

  return { items, add, remove, clear };
}

export type HotkeyBinding = {
  key: string;
  ctrlOrMeta?: boolean;
  shift?: boolean;
  alt?: boolean;
  allowInInputs?: boolean;
  handler: (e: KeyboardEvent) => void;
};

/** Registers global keyboard shortcuts and cleans up on unmount. */
export function useHotkeys(bindings: HotkeyBinding[]) {
  const ref = useRef(bindings);
  useEffect(() => {
    ref.current = bindings;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      for (const b of ref.current) {
        if (inInput && !b.allowInInputs && !b.ctrlOrMeta) continue;
        const modOk = b.ctrlOrMeta ? e.ctrlKey || e.metaKey : !e.ctrlKey && !e.metaKey;
        const shiftOk = b.shift === undefined ? true : b.shift === e.shiftKey;
        const altOk = b.alt === undefined ? true : b.alt === e.altKey;
        if (e.key.toLowerCase() === b.key.toLowerCase() && modOk && shiftOk && altOk) {
          e.preventDefault();
          b.handler(e);
          break;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export function useDebounced<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function useClipboard(timeoutMs = 2000) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const copy = useCallback(
    async (text: string): Promise<boolean> => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const el = document.createElement("textarea");
          el.value = text;
          el.setAttribute("readonly", "");
          el.style.position = "fixed";
          el.style.opacity = "0";
          document.body.appendChild(el);
          el.select();
          document.execCommand("copy");
          document.body.removeChild(el);
        }
        setError(null);
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), timeoutMs);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not copy to clipboard.");
        return false;
      }
    },
    [timeoutMs],
  );

  return { copy, copied, error };
}

export type WorkerProgressMessage<Res> =
  | { type: "progress"; progress: number; label?: string }
  | { type: "result"; data: Res }
  | { type: "error"; error: string };

/**
 * Runs heavy work in a Web Worker off the main thread with progress and cancellation.
 * Re-creates the worker cleanly if cancelled mid-run, and terminates on unmount.
 */
export function useWorker<Req, Res>(createWorker: () => Worker) {
  const workerRef = useRef<Worker | null>(null);
  const rejectRef = useRef<((reason?: unknown) => void) | null>(null);
  const createRef = useRef(createWorker);
  useEffect(() => {
    createRef.current = createWorker;
  });

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusLabel, setStatusLabel] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const terminate = useCallback(() => {
    workerRef.current?.terminate();
    workerRef.current = null;
  }, []);

  useEffect(() => terminate, [terminate]);

  const cancel = useCallback(() => {
    terminate();
    setBusy(false);
    setProgress(null);
    setStatusLabel(undefined);
    rejectRef.current?.(new Error("Cancelled"));
    rejectRef.current = null;
  }, [terminate]);

  const run = useCallback(
    (payload: Req, transfer?: Transferable[]): Promise<Res> => {
      terminate();
      const worker = createRef.current();
      workerRef.current = worker;
      setBusy(true);
      setProgress(0);
      setStatusLabel(undefined);
      setError(null);

      return new Promise<Res>((resolve, reject) => {
        rejectRef.current = reject;
        worker.onmessage = (ev: MessageEvent<WorkerProgressMessage<Res> | Res>) => {
          const msg = ev.data;
          if (msg && typeof msg === "object" && "type" in msg) {
            if (msg.type === "progress") {
              setProgress(msg.progress);
              setStatusLabel(msg.label);
              return;
            }
            if (msg.type === "error") {
              setBusy(false);
              setProgress(null);
              setError(msg.error);
              rejectRef.current = null;
              reject(new Error(msg.error));
              return;
            }
            if (msg.type === "result") {
              setBusy(false);
              setProgress(100);
              rejectRef.current = null;
              resolve(msg.data);
              return;
            }
          }
          setBusy(false);
          setProgress(100);
          rejectRef.current = null;
          resolve(msg as Res);
        };
        worker.onerror = (err) => {
          const message = err.message || "Worker failed";
          setBusy(false);
          setProgress(null);
          setError(message);
          rejectRef.current = null;
          reject(new Error(message));
        };
        if (transfer?.length) worker.postMessage(payload, transfer);
        else worker.postMessage(payload);
      });
    },
    [terminate],
  );

  return { run, cancel, busy, progress, statusLabel, error };
}

export type LazyStatus = "idle" | "loading" | "ready" | "error";

/** Tracks loading status for a `loadOnce` heavy library/WASM loader. */
export function useLazyLoad<T>(loader: () => Promise<T>) {
  const [status, setStatus] = useState<LazyStatus>("idle");
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loaderRef = useRef(loader);
  useEffect(() => {
    loaderRef.current = loader;
  });

  const load = useCallback(async (): Promise<T> => {
    setStatus("loading");
    setError(null);
    try {
      const mod = await loaderRef.current();
      setValue(mod);
      setStatus("ready");
      return mod;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to load engine.";
      setError(msg);
      setStatus("error");
      throw e;
    }
  }, []);

  return { status, value, error, load };
}
