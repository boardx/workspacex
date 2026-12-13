/** Private operational metrics only: no prompts, evidence, responses or reasoning. */
export interface ReportPerformanceEvent {
  stage: string;
  sectionId?: string;
  durationMs: number;
  failed: boolean;
  inputCharacters?: number;
  outputCharacters?: number;
}
export interface ReportStageSummary {
  count: number;
  failedCount: number;
  totalDurationMs: number;
  avgDurationMs: number;
  maxDurationMs: number;
}
export interface ReportPerformanceSummary {
  totalEvents: number;
  failedEvents: number;
  totalInputCharacters: number;
  totalOutputCharacters: number;
  elapsedMs: number;
  stages: Record<string, ReportStageSummary>;
  milestones: Record<string, number>;
}
export type ReportPerformanceSink = (event: ReportPerformanceEvent) => void;
export function reportPerformance(sink?: ReportPerformanceSink) {
  const started = performance.now();
  const seen = new Set<string>();
  const events: ReportPerformanceEvent[] = [];
  const milestones: Record<string, number> = {};
  const record = (event: ReportPerformanceEvent) => {
    events.push(event);
    try { sink?.(event); } catch { /* Diagnostics cannot fail a research task. */ }
  };
  return {
    record,
    milestone(stage: string, failed = false) {
      if (seen.has(stage)) return;
      seen.add(stage);
      const durationMs = Math.max(0, performance.now() - started);
      milestones[stage] = Math.round(durationMs);
      record({ stage, failed, durationMs });
    },
    summary(): ReportPerformanceSummary {
      const stages: Record<string, ReportStageSummary> = {};
      let failedEvents = 0;
      let totalInputCharacters = 0;
      let totalOutputCharacters = 0;
      for (const e of events) {
        if (e.failed) failedEvents++;
        totalInputCharacters += e.inputCharacters ?? 0;
        totalOutputCharacters += e.outputCharacters ?? 0;
        const bucket = stages[e.stage] ?? { count: 0, failedCount: 0, totalDurationMs: 0, avgDurationMs: 0, maxDurationMs: 0 };
        bucket.count++;
        if (e.failed) bucket.failedCount++;
        bucket.totalDurationMs += e.durationMs;
        bucket.maxDurationMs = Math.max(bucket.maxDurationMs, e.durationMs);
        bucket.avgDurationMs = Math.round(bucket.totalDurationMs / bucket.count);
        stages[e.stage] = bucket;
      }
      return {
        totalEvents: events.length,
        failedEvents,
        totalInputCharacters,
        totalOutputCharacters,
        elapsedMs: Math.max(0, Math.round(performance.now() - started)),
        stages,
        milestones: { ...milestones },
      };
    },
  };
}
