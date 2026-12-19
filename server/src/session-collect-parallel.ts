// Parallel Session Load collect workers (2026-12-18).
//
// One worker per selected Active credit-less backend candidate
// (capped), all claiming combos from the same queue. Claiming is
// serialized through an async mutex + a conditional DB update in
// actions.ts, so two workers can never claim the same combo.
// A lock/rate-limit outcome waits only that worker (its runOnce
// returns waitMs); the other candidates keep loading. Pause
// flips shouldContinue: no new combo is claimed, an in-flight
// combo finishes and records its outcome. No credit/card here —
// runOnce is the existing credit-less collect path.

export const COLLECT_MAX_PARALLEL_WORKERS = 30;
/** 30 workers start over ~7.5s, not all in the same instant. */
export const COLLECT_WORKER_STAGGER_MS = 250;

/** Dedupe selected candidate ids and cap parallel workers. */
export function planCollectWorkers(
  candidateIds: number[],
  maxWorkers: number = COLLECT_MAX_PARALLEL_WORKERS,
): number[] {
  const cap = Math.max(1, Math.min(maxWorkers, COLLECT_MAX_PARALLEL_WORKERS));
  return [...new Set(candidateIds.filter((id) => Number.isInteger(id) && id > 0))].slice(0, cap);
}

/** Serialize an async critical section (queue claim / prepare). */
export function createAsyncMutex(): <T>(fn: () => Promise<T>) => Promise<T> {
  let tail: Promise<void> = Promise.resolve();
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = tail;
    tail = prev.then(() => gate);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  };
}

export type CollectWorkerStep = {
  claimed: boolean;
  /** Extra wait for THIS worker only (lock/rate retry, pacing). */
  waitMs?: number;
  /** Candidate deselected/expired: this worker exits. */
  stopWorker?: boolean;
};

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Run one worker loop per candidate concurrently. Each worker
 * paces itself (paceMs after a claimed combo, or its own longer
 * lock/rate waitMs); a waiting worker never blocks the others.
 * Long waits sleep in chunks so Pause takes effect promptly
 * instead of after a 10/30-minute lock/rate retry.
 */
export async function runParallelCollectWorkers(args: {
  candidateIds: number[];
  maxWorkers?: number;
  paceMs: number;
  staggerMs?: number;
  shouldContinue: () => boolean;
  runOnce: (candidateId: number) => Promise<CollectWorkerStep>;
  sleep?: (ms: number) => Promise<void>;
  onWorkerEnd?: (candidateId: number) => void;
}): Promise<{ workers: number; claimed: number }> {
  const sleep = args.sleep ?? defaultSleep;
  const ids = planCollectWorkers(args.candidateIds, args.maxWorkers);
  let claimed = 0;

  const sleepWhileRunning = async (ms: number) => {
    let left = ms;
    while (left > 0 && args.shouldContinue()) {
      const chunk = Math.min(left, 1000);
      await sleep(chunk);
      left -= chunk;
    }
  };

  const worker = async (candidateId: number, index: number) => {
    try {
      const stagger = (args.staggerMs ?? 0) * index;
      if (stagger > 0) await sleepWhileRunning(stagger);
      while (args.shouldContinue()) {
        let step: CollectWorkerStep;
        try {
          step = await args.runOnce(candidateId);
        } catch {
          // runOnce records its own note; never let one worker's
          // error kill the pool. Back off this worker only.
          step = { claimed: false, waitMs: 60_000 };
        }
        if (step.stopWorker) return;
        if (step.claimed) claimed++;
        const wait = Math.max(
          step.claimed ? args.paceMs : 0,
          step.waitMs ?? (step.claimed ? 0 : args.paceMs),
        );
        if (wait > 0) await sleepWhileRunning(wait);
      }
    } finally {
      args.onWorkerEnd?.(candidateId);
    }
  };

  await Promise.all(ids.map((id, i) => worker(id, i)));
  return { workers: ids.length, claimed };
}

/** Bounded-concurrency map: at most `limit` fn calls in flight. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const lanes = Math.max(1, Math.min(limit, items.length || 1));
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!, i);
      }
    }),
  );
  return out;
}
