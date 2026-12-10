"use client";

import { useEffect, useRef, useState } from "react";
import { safeStorage } from "#shared/core";

const MAX_PERSIST = 200_000;

/** Text state remembered in localStorage (loaded after mount, saved debounced, skipped for big documents). */
export function usePersistedText(key: string, initial = ""): [string, (v: string) => void, boolean] {
  const [text, setText] = useState(initial);
  const [loaded, setLoaded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const saved = safeStorage.get(key);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved !== null) setText(saved);
    setLoaded(true);
  }, [key]);

  useEffect(() => {
    if (!loaded) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => safeStorage.set(key, text.length <= MAX_PERSIST ? text : ""), 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [key, text, loaded]);

  return [text, setText, loaded];
}
