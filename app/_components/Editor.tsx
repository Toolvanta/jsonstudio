"use client";

import { useId, useImperativeHandle, useMemo, useRef, useState, type DragEvent, type Ref } from "react";

export const LINE_H = 20;
const PAD = 8;
const MAX_GUTTER_LINES = 200_000;

export interface EditorMarker {
  /** 1-based line. */
  line: number;
  kind: "error" | "warn" | "hit";
}

export interface EditorHandle {
  goToOffset: (offset: number) => void;
  goToLine: (line: number, column?: number) => void;
  focus: () => void;
}

function lineStarts(text: string, upTo?: number): number[] {
  const starts = [0];
  let i = text.indexOf("\n");
  while (i !== -1 && (upTo === undefined || i < upTo)) {
    starts.push(i + 1);
    i = text.indexOf("\n", i + 1);
  }
  return starts;
}

/** Plain textarea editor with a line-number gutter, line markers, file drop and programmatic "go to". */
export function Editor({
  value,
  onChange,
  label,
  markers,
  placeholder,
  readOnly,
  height,
  onFile,
  describedBy,
  ref,
}: {
  value: string;
  onChange?: (v: string) => void;
  label: string;
  markers?: EditorMarker[];
  placeholder?: string;
  readOnly?: boolean;
  /** CSS height, default 380px. */
  height?: string;
  onFile?: (file: File) => void;
  describedBy?: string;
  ref?: Ref<EditorHandle>;
}) {
  const id = useId();
  const taRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [drop, setDrop] = useState(false);

  const lineCount = useMemo(() => {
    let n = 1;
    for (let i = value.indexOf("\n"); i !== -1; i = value.indexOf("\n", i + 1)) n++;
    return n;
  }, [value]);
  const gutter = useMemo(() => {
    const n = Math.min(lineCount, MAX_GUTTER_LINES);
    const out: string[] = new Array(n);
    for (let i = 0; i < n; i++) out[i] = String(i + 1);
    return out.join("\n");
  }, [lineCount]);

  useImperativeHandle(
    ref,
    () => {
      const scrollToLine = (line: number) => {
        const ta = taRef.current;
        if (ta) ta.scrollTop = Math.max(0, (line - 1) * LINE_H - ta.clientHeight / 2 + LINE_H);
      };
      const goToOffset = (offset: number) => {
        const ta = taRef.current;
        if (!ta) return;
        const o = Math.max(0, Math.min(offset, ta.value.length));
        ta.focus();
        ta.setSelectionRange(o, o);
        scrollToLine(lineStarts(ta.value, o).length);
      };
      return {
        goToOffset,
        goToLine: (line: number, column = 1) => {
          const ta = taRef.current;
          if (!ta) return;
          const starts = lineStarts(ta.value);
          const l = Math.max(1, Math.min(line, starts.length));
          goToOffset(starts[l - 1] + Math.max(0, column - 1));
        },
        focus: () => taRef.current?.focus(),
      };
    },
    [],
  );

  const onDragOver = (e: DragEvent) => {
    if (!onFile) return;
    e.preventDefault();
    setDrop(true);
  };
  const onDrop = (e: DragEvent) => {
    if (!onFile) return;
    e.preventDefault();
    setDrop(false);
    const f = e.dataTransfer.files[0];
    if (f) onFile(f);
  };

  return (
    <div
      className={`js-editor${drop ? " is-drop" : ""}`}
      style={height ? ({ "--js-h": height } as React.CSSProperties) : undefined}
      onDragOver={onDragOver}
      onDragLeave={() => setDrop(false)}
      onDrop={onDrop}
    >
      <div className="js-gutter" ref={gutterRef} aria-hidden="true">
        <pre>{gutter}</pre>
      </div>
      <div className="js-viewport">
        {markers?.map((m, i) => {
          const top = PAD + (m.line - 1) * LINE_H - scrollTop;
          if (top < -LINE_H || top > 4000) return null;
          return <div key={`${m.line}-${i}`} className={`js-marker is-${m.kind}`} style={{ top }} aria-hidden="true" />;
        })}
        <textarea
          ref={taRef}
          id={id}
          aria-label={label}
          aria-describedby={describedBy}
          value={value}
          readOnly={readOnly}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          onChange={(e) => onChange?.(e.target.value)}
          onScroll={(e) => {
            const t = e.currentTarget.scrollTop;
            if (gutterRef.current) gutterRef.current.scrollTop = t;
            if (markers?.length) setScrollTop(t);
          }}
        />
      </div>
    </div>
  );
}
