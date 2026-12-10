"use client";

import type { JsonError } from "../../lib/json";

/** "Unexpected token `}` at line 12, column 5" with a Go to error button. */
export function ErrorLine({ error, onGo, prefix }: { error: JsonError; onGo?: () => void; prefix?: string }) {
  return (
    <div className="js-status" role="alert">
      <span className="js-bad">
        {prefix ? `${prefix}: ` : ""}
        {error.message}
      </span>
      {onGo && (
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={onGo}>
          Go to error
        </button>
      )}
    </div>
  );
}
