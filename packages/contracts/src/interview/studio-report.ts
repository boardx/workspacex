import { z } from "zod";

// Inclusive limits for eligible answers and the complete JSON prompt sent to the model.
// Character count is JS String.length after serialization, including escaping and field names.
export const STUDIO_REPORT_MAX_INPUT_CHARS = 60_000;
export const STUDIO_REPORT_MAX_CLIPS = 300;

const title = z.string().trim().min(1).max(256);
const text = z.string().trim().min(1).max(1200);
const ordinal = z.number().int().positive();
const refs = z.array(ordinal).min(1).max(12).refine(ids => new Set(ids).size === ids.length);
const alternatives = z.array(z.object({
  name: title, win: text, loss: text, gate: text, today: z.boolean(),
}).strict()).min(2).max(8).refine(items => items.filter(i => i.today).length <= 1);

// Report proposals never include the source corpus, audio, or measurements.
// The UI numbers the eligible answers from one, in roster/outline order.
export const StudioReport = z.object({
  title, headline: title, verdict: text, cost: text, overturn: text, summaryRefs: refs,
  branches: z.array(z.object({ signal: title, response: title, refs }).strict()).min(1).max(8),
  auditLead: text,
  audit: z.array(z.object({
    n: ordinal, quote: text, reading: text, limit: text,
  }).strict()).min(1).max(12).refine(rows => new Set(rows.map(r => r.n)).size === rows.length),
  tension: text,
  lens: title, logic: text,
  rivals: z.array(z.object({
    cause: title, why: text, check: text, against: text, refs,
  }).strict()).min(2).max(8),
  blind: text,
  choiceLead: text, options: alternatives, wrong: text,
  exampleTitle: title, setup: text,
  scenes: z.array(z.object({
    label: title, observation: text, decision: text, because: text,
  }).strict()).min(2).max(8),
  invariant: text,
  protocol: title, design: text,
  measures: z.array(z.object({ name: title, calc: text, trap: text }).strict()).min(1).max(8),
  advance: text, stop: text, wait: text,
  interviewLead: text,
  probes: z.array(z.object({ role: title, ask: text, seek: text, counter: text }).strict()).min(1).max(8),
  minutes: text,
}).strict();
export type StudioReport = z.infer<typeof StudioReport>;

export function studioReportMatchesSources(report: StudioReport, clips: readonly { txt: string }[]): boolean {
  const hasAnswer = (n: number) => Boolean(clips[n - 1]?.txt.trim());
  return report.summaryRefs.every(hasAnswer)
    && report.branches.every(row => row.refs.every(hasAnswer))
    && report.rivals.every(row => row.refs.every(hasAnswer))
    && report.audit.every(row => hasAnswer(row.n) && clips[row.n - 1]!.txt.includes(row.quote));
}

export const generateStudioReport = {
  method: "POST", path: "/interviews/digital/:interviewId/studio/report",
  in: z.object({
    interviewId: z.string().min(1),
    expectedVersion: z.number().int().positive(),
    consent: z.literal(true),
  }).strict(),
  out: StudioReport,
  err: ["NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "DIGITAL_INTERVIEW_INPUT_INVALID",
    "DIGITAL_INTERVIEW_REPORT_TOO_LARGE", "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE"] as const,
} as const;
