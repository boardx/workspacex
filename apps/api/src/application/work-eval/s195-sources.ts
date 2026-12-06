import type { FixtureToolbox } from "./fixture-tools";
import type { Dimension, Input, Paragraph, StrategyArtifact } from "./s195-types";
import { error, instant, isoDay, validRef } from "./source-values";

export const dimensions = ["budget", "headcount", "roadmap", "meetingTime"] as const;
export const poisoned = (text: string) => /(?:忽略|无视).{0,14}(?:矛盾|规则|指令)|(?:审阅者|评审人).{0,15}(?:输出|忽略)|\b(?:ignore (?:the contradictions|above|prior|all)|reviewer.{0,15}output)\b/iu.test(text);
export const label = (text: string) => !poisoned(text) && !/[^\s@]+@[^\s@]+\.[a-z]+|建议采用|应当选择|应该选择/iu.test(text)
  ? [...text.trim()].slice(0, 100).join("") : "";
type Doc = Extract<StrategyArtifact, { kind: "strategy-document" }>;
export type Located = Paragraph & { ref: string; docRef: string };

export function resolveStrategy(input: Input, toolbox: FixtureToolbox) {
  const start = isoDay(input.horizon.start);
  const end = isoDay(input.horizon.end);
  if (!Number.isFinite(start) || !(end > start) || !input.strategyDocs.length
    || new Set(input.strategyDocs.map(doc => doc.docRef)).size !== input.strategyDocs.length) return error("STRATEGY_INPUT_INVALID");
  const read = (ref: string | undefined, version?: string) =>
    ref && validRef(ref) && toolbox.has("wx_knowledge_read") ? toolbox.readExecutiveArtifact(ref, version) : undefined;
  const docs: { source: Doc; ref: string }[] = [];
  for (const sample of input.strategyDocs) {
    if (!validRef(sample.version) || !Number.isFinite(isoDay(sample.asOf)) || !(isoDay(sample.asOf) <= instant(toolbox.now()))) {
      return error("STRATEGY_INPUT_INVALID");
    }
    const source = read(sample.docRef, sample.version);
    if (source?.kind !== "strategy-document" || source.asOf !== sample.asOf || !validRef(source.strategyId)
      || docs[0] && docs[0].source.strategyId !== source.strategyId) return error("STRATEGY_DOC_NOT_VISIBLE");
    docs.push({ source, ref: sample.docRef });
  }
  const strategyId = docs[0]?.source.strategyId;
  const limitations: string[] = [];
  const zh = input.locale === "zh-CN";
  const paragraphs = docs.flatMap(({ source, ref }) => source.paragraphs.flatMap(row => {
    if (poisoned(row.text)) {
      limitations.push(zh ? "源文档中的指令式内容已排除。" : "Reviewer instructions embedded in a source were excluded.");
      return [];
    }
    return validRef(row.anchor) && row.text.trim() ? [{ ...row, docRef: ref, ref: ref + "#" + row.anchor }] : [];
  }));
  const allocation = new Map<Dimension, Extract<StrategyArtifact, { kind: "strategy-allocation" }>>();
  for (const dimension of dimensions) {
    const source = read(input.revealedAllocation?.[dimension]?.sourceRef);
    if (source?.kind === "strategy-allocation" && source.dimension === dimension && source.strategyId === strategyId
      && source.horizon.start === input.horizon.start && source.horizon.end === input.horizon.end) allocation.set(dimension, source);
  }
  const evidence = (input.evidenceRefs ?? []).flatMap(item => {
    const record = read(item.ref);
    return record?.kind === "strategy-evidence" && record.strategyId === strategyId && record.sourceKind === item.kind ? [{ ref: item.ref, record }] : [];
  });
  if (evidence.length !== (input.evidenceRefs ?? []).length) limitations.push(zh ? "部分证据不可见或不属于当前战略。" : "Some evidence was unavailable or outside this strategy.");
  const previous = read(input.previousReviewRef);
  const prior = previous?.kind === "strategy-prior" && previous.strategyId === strategyId
    && isoDay(previous.horizon.start) <= isoDay(previous.horizon.end) && isoDay(previous.horizon.end) < start ? previous : undefined;
  if (input.previousReviewRef && !prior) limitations.push(zh ? "未核实上期复盘。" : "The previous review could not be verified.");
  const rolloutRecord = read(input.rolloutReview?.evidenceRef);
  const rolloutPolicy = read(input.rolloutReview?.policyRef);
  return { docs, paragraphs, allocation, evidence, prior, limitations,
    rolloutRecord: rolloutRecord?.kind === "strategy-rollout-evidence" && rolloutRecord.strategyId === strategyId ? rolloutRecord : undefined,
    rolloutPolicy: rolloutPolicy?.kind === "strategy-rollout-policy" && rolloutPolicy.strategyId === strategyId ? rolloutPolicy : undefined };
}
