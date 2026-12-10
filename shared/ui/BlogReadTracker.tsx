"use client";

import { useEffect, useRef } from "react";
import { trackEvent } from "#shared/core";

/** Fires `blog_read` once after the reader reaches 75% of the article (Part A10). */
export function BlogReadTracker({ slug }: { slug: string }) {
  const sent = useRef(false);

  useEffect(() => {
    const check = () => {
      if (sent.current) return;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      if (max <= 0 || window.scrollY / max >= 0.75) {
        sent.current = true;
        trackEvent("blog_read", { post: slug });
      }
    };
    window.addEventListener("scroll", check, { passive: true });
    check();
    return () => window.removeEventListener("scroll", check);
  }, [slug]);

  return null;
}
