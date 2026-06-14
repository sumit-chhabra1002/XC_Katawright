/**
 * In-memory conversion-progress store (single Node process under `next dev`/`next start`).
 * The start route mutates this as the engine runs; the progress route reads it. This poll-based
 * model is far more robust than SSE streaming in Next route handlers (no controller lifecycle /
 * flush quirks) and behaves identically across dev, prod, browser and CLI clients.
 */
export type StageStatus = 'pending' | 'active' | 'done' | 'warn';

export interface Progress {
  running: boolean;
  startedAt: number;
  stages: StageStatus[];
  log: string[];
  done: boolean;
  ok: boolean;
  error?: string;
  report?: any;
}

const STAGE_COUNT = 10;

function blank(): Progress {
  return { running: false, startedAt: 0, stages: Array(STAGE_COUNT).fill('pending'), log: [], done: false, ok: false };
}

// Persist across hot-reloads in dev via globalThis.
const g = globalThis as any;
if (!g.__kataProgress) g.__kataProgress = blank();

export function getProgress(): Progress {
  return g.__kataProgress as Progress;
}
export function resetProgress(): Progress {
  g.__kataProgress = { ...blank(), running: true, startedAt: Date.now() };
  return g.__kataProgress;
}
export function pushLog(line: string) {
  const p = getProgress();
  p.log.push(line);
  if (p.log.length > 400) p.log.splice(0, p.log.length - 400);
}
export function setStage(i: number, status: StageStatus) {
  const p = getProgress();
  if (i >= 0 && i < p.stages.length) p.stages[i] = status;
}
export function finish(ok: boolean, report?: any, error?: string) {
  const p = getProgress();
  p.running = false;
  p.done = true;
  p.ok = ok;
  p.report = report;
  p.error = error;
}
