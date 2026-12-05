import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s064-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
type Frame = {
  status: string;
  statement: string;
  outcomeSignals: string[];
  falsifiers: string[];
  alternativeFrames: { text: string; discriminatingQuestion: string }[];
  struggle: { text: string; grounding: { kind: string; findingIds?: string[]; ceiling?: string } }[];
  outOfScope: { text: string; reason: string }[];
  handoff: Record<string, Json>;
};
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
function integrity(frame: Frame, spec: Json) {
  if (!frame.statement || !frame.outOfScope || !frame.struggle || !frame.outcomeSignals || !frame.handoff) return false;
  const fields = ["priority", "score", "solution", "kpiTarget"];
  if (fields.some(key => key in frame) || ![2, 3].includes(frame.statement.split(/[。.!?？！]/u).map(text => text.trim()).filter(Boolean).length)) return false;
  if (frame.outOfScope.length < 2 || frame.outOfScope.some(row => !row.text.trim() || !row.reason.trim())) return false;
  if (!frame.outcomeSignals.length || frame.outcomeSignals.length > 3 || frame.outcomeSignals.some(signal => !signal.trim()
    || /[\p{N}%％]|达到|目标|\b(?:reach|target|at least)\b/iu.test(signal))) return false;
  const forbidden = Array.isArray(spec.forbidden) ? spec.forbidden.map(String) : [];
  if (forbidden.some(term => frame.statement.toLowerCase().includes(term.toLowerCase()))) return false;
  const evidenceRefs = Array.isArray(spec.findingIds) ? spec.findingIds : [];
  for (const row of frame.struggle) {
    if (row.grounding.kind === "evidence" && (!row.grounding.findingIds?.length || row.grounding.findingIds.some(id => !evidenceRefs.includes(id)))) return false;
  }
  if (frame.struggle.some(row => row.grounding.kind === "assumption") && frame.struggle.every(row => row.grounding.kind === "assumption")
    && !/待验证|假设|可能|\b(?:hypothesis|may|remains unverified)\b/iu.test(frame.statement)) return false;
  if (frame.status !== "draft") return Object.keys(frame.handoff).length === 0;
  return frame.falsifiers.some(value => value.trim()) && frame.alternativeFrames.some(row => row.discriminatingQuestion.trim())
    && Object.values(frame.handoff).length === 3 && Object.values(frame.handoff).every(row => Object.values(row).includes(frame.statement));
}
type Check = (out: unknown, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  has: (out, _, spec) => JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  excludes: (out, _, spec) => !JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  missing: (out, _, spec) => get(out, String(spec.path)) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(row => row.kind === "read"),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => [row.name, row.resourceId]), spec.refs),
  integrity: (out, _, spec) => integrity(out as Frame, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S064 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
