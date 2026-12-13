import { SearchBudget, GUIDED_REPORT_MODEL_BUDGET_MS } from "./guided-search-budget";

export type ReportQueuePriority = "high" | "normal";

export interface ReportWorkQueueStats {
  readonly active: number;
  readonly queued: number;
  readonly completed: number;
  readonly aborted: number;
  readonly avgWaitMs: number;
}

/** One request quota shared by evidence, prose and review, including retries.
 * Permits cover external calls only; never hold a permit while awaiting another.
 */
export function reportWorkQueue(limit = 4) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Invalid report concurrency");
  let active = 0;
  let completed = 0;
  let aborted = 0;
  let totalWaitMs = 0;
  let admittedCount = 0;
  const highPending: Array<() => void> = [];
  const normalPending: Array<() => void> = [];
  const nextPending = () => (highPending.length ? highPending.shift() : normalPending.shift());
  const drain = () => {
    while (active < limit) {
      const next = nextPending();
      if (!next) break;
      next();
    }
  };
  return {
    run<T>(work: () => Promise<T>, signal?: AbortSignal, options?: { priority?: ReportQueuePriority }): Promise<T> {
      const priority = options?.priority ?? "normal";
      const enqueuedAt = performance.now();
      return new Promise<T>((resolve, reject) => {
        const lane = priority === "high" ? highPending : normalPending;
        const abort = () => {
          const index = lane.indexOf(start);
          if (index >= 0) lane.splice(index, 1);
          aborted++;
          reject(signal!.reason);
        };
        const start = () => {
          signal?.removeEventListener("abort", abort);
          if (signal?.aborted) { aborted++; reject(signal.reason); return; }
          totalWaitMs += Math.max(0, performance.now() - enqueuedAt);
          admittedCount++;
          active++;
          Promise.resolve().then(work).then(
            (value) => { completed++; resolve(value); },
            (error) => { completed++; reject(error); },
          ).finally(() => { active--; drain(); });
        };
        if (signal?.aborted) { aborted++; reject(signal.reason); return; }
        signal?.addEventListener("abort", abort, { once: true });
        lane.push(start); drain();
      });
    },
    stats(): ReportWorkQueueStats {
      return {
        active,
        queued: highPending.length + normalPending.length,
        completed,
        aborted,
        avgWaitMs: admittedCount > 0 ? Math.round(totalWaitMs / admittedCount) : 0,
      };
    },
  };
}

/** Provider time begins at admission. A timeout rejects the caller without
 * releasing its permit before the actual (possibly abort-ignoring) request ends.
 */
export async function queuedReportRequest<T>(
  queue: ReturnType<typeof reportWorkQueue>,
  work: (budget: SearchBudget) => Promise<T>,
  signal?: AbortSignal,
  options?: { priority?: ReportQueuePriority },
): Promise<T> {
  let admit!: (budget: SearchBudget) => void;
  let rejectAdmission!: (error: unknown) => void;
  const admitted = new Promise<SearchBudget>((resolve, reject) => { admit = resolve; rejectAdmission = reject; });
  const request = queue.run(async () => {
    const budget = new SearchBudget(GUIDED_REPORT_MODEL_BUDGET_MS, "RESEARCH_REPORT_MODEL_TIME_BUDGET_EXCEEDED", signal);
    try {
      budget.check();
      admit(budget);
      return await work(budget);
    }
    finally { budget.dispose(); }
  }, signal, options);
  // Parent cancellation may reject a queued request before any budget exists.
  // Keep this handler even after admission to consume late provider rejection.
  void request.catch(rejectAdmission);
  const budget = await admitted;
  try { return await budget.run(() => request); }
  finally { budget.dispose(); }
}
