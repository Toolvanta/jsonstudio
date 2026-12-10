/** Inputs larger than this (characters) are processed in a Web Worker with a cancel button. */
export const WORKER_CHARS = 1_000_000;
/** Files larger than this are refused. */
export const MAX_BYTES = 50 * 1024 * 1024;
