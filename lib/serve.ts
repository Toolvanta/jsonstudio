// Entry helper for the per-tool Web Workers: runs the tool's pure function and reports the result.
export function serve<Req, Res>(run: (req: Req) => Res): void {
  const scope = self as unknown as {
    onmessage: ((ev: MessageEvent<Req>) => void) | null;
    postMessage: (msg: unknown) => void;
  };
  scope.onmessage = (ev) => {
    scope.postMessage({ type: "progress", progress: 5, label: "Working…" });
    try {
      scope.postMessage({ type: "result", data: run(ev.data) });
    } catch (e) {
      scope.postMessage({ type: "error", error: e instanceof Error ? e.message : "Unexpected error" });
    }
  };
}
