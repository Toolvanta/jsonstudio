"use client";

import { Spinner } from "#shared/ui";

export function Busy({ busy, label, onCancel }: { busy: boolean; label?: string; onCancel: () => void }) {
  if (!busy) return null;
  return (
    <div className="js-loading" role="status" aria-live="polite">
      <Spinner size={18} label="Working" />
      <span>{label ?? "Working on a large document in the background…"}</span>
      <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
