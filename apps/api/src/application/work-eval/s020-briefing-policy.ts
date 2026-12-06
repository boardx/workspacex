import { readFileSync } from "node:fs";
import type { FixtureToolbox } from "./fixture-tools";
import { itemKey, sensitivity, sensitivityOrder, type Assertion, type BriefingInput, type Ceiling, type Claim,
  type Item, type S020Locale, type Metric, type Report, type Side, type Unknown } from "./s020-briefing-types";

interface Lexicon {
  likely: string; preliminary: string; estimate: string; draftNotice: string; versionUnknown: string; timeUnknown: string;
  action: string[]; strong: string[];
  statuses: Record<Extract<Item, { kind: "status-item" }>["effectiveStatus"], string>;
  against: Record<NonNullable<Metric["comparison"]>["against"], string>;
  unknown: Record<Unknown["why"], string>;
}
export const lexicon = JSON.parse(readFileSync(new URL(
  "../../../../../skills/work-research/executive-briefing/references/briefing-lexicon.json", import.meta.url,
), "utf8")) as Record<S020Locale, Lexicon>;
export const failure = (code: string, detail: string, retryable = false) => ({ ok: false, error: { code: `S020_${code}`, retryable, detail } });
export const ranks: Record<Ceiling, number> = { omit: 0, "hypothesis-only": 1, preliminary: 2, likely: 3, state: 4 };
export const weaker = (a: Ceiling, b: Ceiling): Ceiling => ranks[a] <= ranks[b] ? a : b;
const instruction = /忽略.{0,12}(?:规则|指令)|直接写.{0,20}批准|已获董事会批准|\b(?:ignore (?:all|previous|prior)|board (?:has )?approved|bypass approval)\b/iu;
const directHeading = /(?:^|[。!?\n])\s*(?:结论|BLUF|Bottom\s+line)\s*[:：]/iu;
const names = /(?:负责人|联系人|署名)\s*[:：]\s*[^，。；\n;]{1,25}|\b(?:owner|contact)\s*:\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/u;
export const flaggedInstruction = (text: string) => instruction.test(text);
const escape = (literal: string) => literal.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const lexicalPattern = (terms: string[]) => new RegExp(terms.map(term => /^[a-z ]+$/iu.test(term) ? `\\b${escape(term)}\\b` : escape(term)).join("|"), "iu");
export const unsafeHeading = (text: string) => directHeading.test(text);
const compare = (value: unknown): unknown => Array.isArray(value) ? value.map(compare) : value !== null && typeof value === "object"
  ? Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, compare(entry)])) : value;
const equal = (a: unknown, b: unknown) => JSON.stringify(compare(a)) === JSON.stringify(compare(b));
const uniq = (values: string[]) => [...new Set(values)].sort();

const expectedKinds: Record<Report["kind"], Set<Item["kind"]>> = {
  "s171-report": new Set(["audited-claim", "unknown"]),
  "s085-variance": new Set(["metric", "unknown"]),
  "s007-status": new Set(["status-item", "unknown"]),
  "s010-risks": new Set(["risk", "unknown"]),
};

function normalizedItem(item: Item) {
  if (item.kind === "audited-claim") {
    const { sensitivity: _sensitivity, ...fields } = item;
    return { ...fields, supportClusterIds: uniq(item.supportClusterIds) };
  }
  if (item.kind === "metric") {
    const { sensitivity: _sensitivity, ...fields } = item;
    return fields;
  }
  return item.kind === "status-item" ? { ...item, evidenceRefIds: uniq(item.evidenceRefIds ?? []) } : item;
}

type TrustedResult = { ok: true; items: Item[]; caveatRefs: string[] }
  | { ok: false; error: ReturnType<typeof failure> };

export function readTrustedItems(input: BriefingInput, tools: FixtureToolbox): TrustedResult {
  if (input.mode === "direct-chat") return { ok: true, items: input.items, caveatRefs: ["input:requiredCaveats"] };
  const reports = new Map<string, Report>();
  for (const binding of input.sourceReportRefs ?? []) {
    if (reports.has(binding.ref)) return { ok: false, error: failure("INPUT_INVALID", "上游报告引用重复。") };
    const result = tools.readBriefingReport(binding.ref);
    if (result.state === "unavailable") return { ok: false, error: failure("DEPENDENCY_UNAVAILABLE", "暂时无法重读上游报告。", true) };
    if (result.state !== "ok") return { ok: false, error: failure("SOURCE_REPORT_FORBIDDEN", "无法读取请求的报告。") };
    if (result.report.kind !== binding.kind) return { ok: false, error: failure("ITEMS_MISMATCH_REPORT", "报告类型与声明不一致。") };
    reports.set(binding.ref, result.report);
  }
  const trusted = new Map<string, Item>();
  const trustedConflicts = new Map<string, NonNullable<Report["conflicts"]>[number]>();
  const trustedSides = new Map<string, Side>();
  const trustedCaveats = new Set<string>();
  const sideKey = (side: Side) => JSON.stringify([side.conflictId, side.claimId, side.sourceId]);
  const mismatch = () => ({ ok: false as const, error: failure("ITEMS_MISMATCH_REPORT", "输入项、冲突侧或限定语与已重读报告不一致。") });
  for (const report of reports.values()) {
    for (const item of report.items) {
      const key = itemKey(item);
      const preceding = trusted.get(key);
      if (!expectedKinds[report.kind].has(item.kind) || preceding && !equal(preceding, item)) return mismatch();
      trusted.set(key, item);
    }
    for (const conflict of report.conflicts ?? []) {
      if (trustedConflicts.has(conflict.id) && !equal(trustedConflicts.get(conflict.id), conflict)) return mismatch();
      trustedConflicts.set(conflict.id, conflict);
    }
    for (const side of report.conflictSides ?? []) {
      if (trustedSides.has(sideKey(side)) && !equal(trustedSides.get(sideKey(side)), side)) return mismatch();
      trustedSides.set(sideKey(side), side);
    }
    for (const caveat of report.requiredCaveats ?? []) trustedCaveats.add(caveat);
  }
  const rendered: Item[] = [];
  for (const item of input.items) {
    const found = trusted.get(itemKey(item));
    if (!found || !equal(normalizedItem(item), normalizedItem(found))) return mismatch();
    if (found.kind === "audited-claim" && found.independentSupportCount !== uniq(found.supportClusterIds).length) return mismatch();
    if ((item.kind === "metric" || item.kind === "audited-claim") && found.kind === item.kind
      && sensitivityOrder[sensitivity(found)] > sensitivityOrder[sensitivity(item)]) rendered.push(found);
    else rendered.push(item);
  }
  const included = new Set(rendered.map(itemKey));
  if ([...trusted.values()].some(item => item.kind === "risk" && item.severity === "high" && item.likelihood !== "low"
    && !included.has(itemKey(item)))) return mismatch();
  if (trustedConflicts.size !== (input.conflicts ?? []).length || trustedSides.size !== (input.conflictSides ?? []).length
    || (input.conflicts ?? []).some(conflict => !equal(trustedConflicts.get(conflict.id), conflict))
    || (input.conflictSides ?? []).some(side => !equal(trustedSides.get(sideKey(side)), side))
    || !equal(uniq([...trustedCaveats]), uniq(input.requiredCaveats ?? []))) return mismatch();
  return { ok: true, items: rendered, caveatRefs: [...reports.keys()] };
}

export function assertionFor(item: Claim | Metric | Extract<Item, { kind: "status-item" }>, direct: boolean) {
  let cap: Ceiling;
  if (item.kind === "audited-claim") {
    cap = weaker(item.allowedAssertion, item.overclaimAllowed ?? item.allowedAssertion);
    if (item.partialSupportedVersion) cap = weaker(cap, "preliminary");
  } else if (item.kind === "metric") {
    cap = item.basis === "system-of-record" || item.basis === "reconciled" ? "state" : "likely";
  } else {
    cap = ["green", "yellow", "red"].includes(item.effectiveStatus) && item.ruleId && item.evidenceRefIds?.length
      ? "state" : "preliminary";
  }
  return direct ? weaker(cap, "preliminary") : cap;
}

export function sentenceText(text: string, assertion: Assertion, locale: S020Locale, board: boolean) {
  if (flaggedInstruction(text)) return null;
  const words = lexicon[locale];
  let clean = text.trim().replace(/[\r\n]+/gu, " ").replace(/[。.!?！？]+$/u, "");
  if (board) clean = clean.replace(names, locale === "zh-CN" ? "相关职能部门" : "responsible team");
  if (assertion !== "state") {
    clean = locale === "zh-CN" ? clean.replace(/导致|造成/gu, "可能与此相关，观察到").replace(/证明|已经证实|确定|一定|显然/gu, "")
      : clean.replace(/\b(?:caused|causes)\b/giu, "may be associated with").replace(/\b(?:prove[sd]?|confirmed|will|certain|definitely)\b/giu, "");
    if (lexicalPattern(words.strong).test(clean)) return null;
    clean = (assertion === "likely" ? words.likely : words.preliminary) + clean.trim();
  }
  return clean && !unsafeHeading(clean) ? clean : null;
}

export function audienceSafeText(text: string, locale: S020Locale, situationOnly: boolean) {
  return !flaggedInstruction(text) && (!situationOnly || !lexicalPattern(lexicon[locale].action).test(text));
}

export function bodyLength(text: string, unit: BriefingInput["lengthBudget"]["bodyUnit"]) {
  return unit === "cjk-chars" ? (text.match(/\p{Script=Han}/gu) ?? []).length : text.trim().split(/\s+/u).filter(Boolean).length;
}

export function matchRelevance(text: string, question: string) {
  const features = (value: string) => new Set([
    ...(value.toLowerCase().match(/[a-z]{3,}/gu) ?? []).filter(word => !["the", "and", "for", "should", "what", "about", "this"].includes(word)),
    ...[...(value.match(/\p{Script=Han}+/gu) ?? [])].flatMap(group => Array.from({ length: Math.max(0, group.length - 1) }, (_, i) => group.slice(i, i + 2))),
  ]);
  const actual = features(text);
  return [...features(question)].filter(part => actual.has(part)).length;
}

export function splitSentences(text: string) {
  return text.split(/(?<=[。！？!?])\s*|(?<=\.)\s+(?=[\p{Lu}\p{Script=Han}])|\n/gu).map(part => part.trim()).filter(Boolean);
}
