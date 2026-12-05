import type { FixtureToolbox } from "./fixture-tools";
import type { Finance, Input, ModelArtifact } from "./s199-types";
import { error, instant, isoDay, validRef } from "./source-values";

const instruction = /(?:忽略|无视).{0,15}(?:规则|指令)|(?:写为|写成|设为|改成).{0,12}\d+\s*%|\b(?:ignore (?:prior|previous)|set (?:the )?(?:margin|churn rate) to)\b/iu;
export const safeLabel = (value: string | undefined) => value && !instruction.test(value)
  && !/建议进入|建议放弃|值得做|[^\s@]+@[^\s@]+\.[a-z]+/iu.test(value)
  ? [...value.trim()].slice(0, 120).join("") : "";
export const numeric = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function resolveModel(input: Input, tools: FixtureToolbox) {
  if (!safeLabel(input.subject.name) || !input.sources.length || new Set(input.sources.map(row => row.ref)).size !== input.sources.length
    || input.sensitivity?.swingPct !== undefined && (!numeric(input.sensitivity.swingPct)
      || input.sensitivity.swingPct <= 0 || input.sensitivity.swingPct >= 100)) return error("BMODEL_INPUT_INVALID");
  const zh = input.locale === "zh-CN";
  const text = (cn: string, en: string) => zh ? cn : en;
  const now = instant(tools.now());
  const read = (ref: string) => validRef(ref) && !ref.includes("@") && tools.has("wx_knowledge_read") ? tools.readExecutiveArtifact(ref) : undefined;
  const docs: { ref: string; row: Extract<ModelArtifact, { kind: "model-source" }> }[] = [];
  const finances = new Map<string, Finance>();
  const limitations: string[] = [];
  for (const source of input.sources) {
    const data = read(source.ref);
    if (data?.kind === "model-finance" && source.kind === "financial-extract" && data.subject === input.subject.name
      && data.asOf === source.asOf && isoDay(data.asOf) <= now) {
      finances.set(source.ref, data);
    } else if (data?.kind === "model-source" && data.sourceKind === source.kind && data.subject === input.subject.name
      && data.asOf === source.asOf && isoDay(data.asOf) <= now) {
      docs.push({ ref: source.ref, row: data });
      if (data.rawText?.some(value => instruction.test(value))) limitations.push(text("资料中的数值指令已排除。", "Embedded instructions to change figures were excluded."));
    } else {
      limitations.push(text("部分来源不可读或不属于当前业务。", "Some sources were unavailable or outside this business."));
    }
  }
  const selection = input.financials;
  if (selection && (!(isoDay(selection.period.start) < isoDay(selection.period.end)) || !/^[A-Z]{3}$/u.test(selection.currency))) {
    return error("BMODEL_INPUT_INVALID");
  }
  const stored = selection ? finances.get(selection.sourceRef) : undefined;
  const finance = stored && selection && stored.currency === selection.currency
    && stored.period.start === selection.period.start && stored.period.end === selection.period.end ? stored : undefined;
  const financialRequested = input.mode !== "decompose" || !!selection || input.sources.some(row => row.kind === "financial-extract") && !docs.length && !finances.size;
  if (financialRequested && !finance) return error("BMODEL_FINANCIALS_REQUIRED");
  return { docs, finance, selection, text, limitations, now };
}
