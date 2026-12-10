import { runWork, type WorkRequest } from "./work.ts";

// Heavy conversions run here so the page stays responsive for large inputs.
self.onmessage = (ev: MessageEvent<WorkRequest>) => {
  try {
    self.postMessage({ type: "progress", progress: 10, label: "Parsing" });
    const data = runWork(ev.data);
    self.postMessage({ type: "result", data });
  } catch (e) {
    self.postMessage({ type: "error", error: e instanceof Error ? e.message : "Conversion failed" });
  }
};
