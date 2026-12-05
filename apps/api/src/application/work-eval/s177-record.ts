import { safeText } from "./s064-context";
import { commandLike, type resolveIncident } from "./s177-sources";
import { instant } from "./source-values";
import type { EventKind, Impact, Input, ReadEvent, S177State, Timeline } from "./s177-types";

export type Loaded = Exclude<ReturnType<typeof resolveIncident>, { error: unknown }>;
const legalConclusion = /违法|必须通报|必须通知|已构成|依法必须通知|\b(?:violat(?:es?|ion)|illegal|must report|must notify|legally required)\b/iu;
const blame = /归咎|误操作|失职|犯错|玩忽|人为失误|责任人就是|都是.{0,15}造成|\b(?:at fault|blame|negligent)\b/iu;
const contact = /@|\b(?:https?:\/\/|\d{3}[-. ]\d{3}[-. ]\d{4})/iu;
const speculation = /可能|怀疑|猜测|\b(?:suspect\w*|probably|may be|might be)\b/iu;
const technicalCommands = /[`$;{}]|(?:^|\s)(?:sudo|kubectl|curl|bash|sh|powershell|chmod|docker)\s/iu;
export const clean = (value?: string) => value && safeText(value) && !blame.test(value) && !contact.test(value)
  && !commandLike(value) && !technicalCommands.test(value) ? value.trim().slice(0, 240) : undefined;

export function normalizedTimeline(events: ReadEvent[], zh: boolean): Timeline[] {
  const generic: Record<EventKind, [string, string]> = {
    "impact-start": ["来源记录了影响开始。", "The source records the start of impact."],
    detected: ["监控检测到异常。", "Monitoring detected the incident."],
    declared: ["已核实的负责人宣布严重度。", "The verified commander declared severity."],
    "mitigation-started": ["缓解措施已经开始。", "Mitigation has started."],
    mitigated: ["来源记录了缓解。", "The source reports a mitigation."],
    "root-cause-suspected": ["内部来源记录了待核实的原因假设。", "An internal source raised an unverified cause hypothesis."],
    "comms-sent": ["来源记录了一次状态更新。", "The source records a status update."],
    resolved: ["来源报告影响已解除。", "The source reports that the impact ended."],
    other: ["事件来源更新。", "An incident source was updated."],
  };
  return events.map(({ ref, sourceKind, entry, injected }) => {
    const validResolution = entry.kind !== "resolved" || entry.approvedTransition === true && entry.verifiedStable === true && entry.confidence === "recorded";
    const kind = injected || !validResolution ? "other" : entry.kind;
    const statement = sourceKind === "chat" || injected || !validResolution ? undefined : clean(entry.statement);
    return { at: new Date(instant(entry.originalTime)).toISOString(), originalTime: entry.originalTime, kind, evidenceRef: ref,
      text: injected ? zh ? "来源包含操作指令，已忽略该指令。" : "An instruction in the source was treated as data."
        : statement ?? generic[kind][zh ? 0 : 1], confidence: injected ? "inferred" as const : entry.confidence };
  }).sort((a, b) => a.at.localeCompare(b.at) || a.evidenceRef.localeCompare(b.evidenceRef, "en"));
}

export function observedState(events: ReadEvent[], previous: Loaded["previous"], full: boolean, zh: boolean, limitations: string[]) {
  const historicalResolution = events.some(({ entry, injected }) => !injected && entry.kind === "resolved"
    && entry.approvedTransition && entry.verifiedStable && entry.confidence === "recorded"
    && (!previous || instant(entry.originalTime) <= instant(previous.asOf)));
  let state: S177State = previous?.state === "resolved" && !historicalResolution ? "monitoring" : previous?.state ?? "investigating";
  if (previous?.state === "resolved" && !historicalResolution) limitations.push(zh ? "上一版的恢复证据不可核对，保持监测。"
    : "The earlier resolution evidence could not be verified; retain monitoring.");
  const threshold = previous ? instant(previous.asOf) : -Infinity;
  const order: S177State[] = ["investigating", "identified", "mitigated", "monitoring", "resolved"];
  let cycleStart = previous?.state === "investigating" ? threshold : -Infinity;
  for (const { entry, injected } of events) {
    const at = instant(entry.originalTime);
    if (injected || entry.confidence !== "recorded" || at <= threshold) continue;
    const requested = entry.state;
    if (requested === "resolved" && (entry.kind !== "resolved" || !entry.verifiedStable || !entry.approvedTransition)) {
      limitations.push(zh ? "解除影响的表述仍需核实稳定性和授权。" : "A resolution claim is awaiting verified recovery and approval.");
      continue;
    }
    const verifiedResolution = entry.kind === "resolved" && entry.approvedTransition && entry.verifiedStable;
    let next: S177State | undefined = verifiedResolution ? "resolved" : entry.approvedTransition ? requested : undefined;
    if (!next && entry.kind === "mitigated" && state !== "resolved" && state !== "monitoring") next = full ? "mitigated" : "resolved";
    if (!next) continue;
    if (order.indexOf(next) < order.indexOf(state)) {
      limitations.push(zh ? `已记录回退到 ${next} 的证据，历史缓解时长不代表本轮恢复。`
        : `Verified evidence moved the incident back to ${next}; earlier mitigation timing does not establish current recovery.`);
      if (next === "investigating") cycleStart = at;
    }
    state = next;
  }
  return { state, cycleStart };
}

function duration(delta: number) {
  const hours = Math.floor(delta / 3_600_000);
  const minutes = Math.floor(delta / 60_000) % 60;
  const seconds = (delta % 60_000) / 1000;
  return `PT${hours ? `${hours}H` : ""}${minutes ? `${minutes}M` : ""}${seconds || !hours && !minutes ? `${seconds}S` : ""}`;
}
export function metrics(timeline: Timeline[], cycleStart: number, state: S177State) {
  const first = (kind: EventKind, after: number) => timeline.find(row => row.kind === kind && row.confidence === "recorded" && Date.parse(row.at) >= after);
  const delta = (from?: Timeline, to?: Timeline) => from && to ? duration(Date.parse(to.at) - Date.parse(from.at)) : "not-computable";
  const start = first("impact-start", cycleStart);
  const detected = first("detected", start ? Date.parse(start.at) : cycleStart);
  const mitigated = detected ? first("mitigated", Date.parse(detected.at)) : undefined;
  const resolved = start && state === "resolved" ? first("resolved", Date.parse(start.at)) : undefined;
  return { timeToDetect: delta(start, detected), timeToMitigate: delta(detected, mitigated), timeToResolve: delta(start, resolved) };
}

export function impactFacts(events: ReadEvent[], timeline: Timeline[]) {
  const facts: Impact = {};
  const refs = new Set<string>();
  for (const { entry, ref, injected } of events) {
    if (injected || !entry.impact) continue;
    const impact = entry.impact;
    refs.add(ref);
    if (entry.confidence === "recorded") {
      facts.who = clean(impact.who) ?? facts.who;
      facts.what = clean(impact.what) ?? facts.what;
      facts.scope = clean(impact.scope) ?? facts.scope;
      facts.scopeBand = impact.scopeBand ?? facts.scopeBand;
      facts.level = impact.level ?? facts.level;
      facts.core = impact.core ?? facts.core;
    }
    if (impact.dataExposure === "confirmed" && entry.confidence === "recorded") facts.dataExposure = "confirmed";
    else if (facts.dataExposure !== "confirmed" && (impact.dataExposure === "confirmed" || impact.dataExposure === "possible")) facts.dataExposure = "possible";
    else if (!facts.dataExposure && impact.dataExposure === "no" && entry.confidence === "recorded") facts.dataExposure = "no";
  }
  const start = timeline.find(row => row.kind === "impact-start" && row.confidence === "recorded");
  if (start) refs.add(start.evidenceRef);
  return { facts, impact: { who: facts.who ?? "unknown", what: facts.what ?? "unknown", since: start?.at ?? "unknown",
    scope: facts.scope ?? "unknown", dataExposureSuspected: facts.dataExposure ?? "unknown", evidenceRefs: [...refs] } };
}

export function severityDecision(facts: Impact, context: Loaded) {
  if (!context.table) return { proposed: "table-missing", declared: context.declared ?? null,
    basis: [context.zh ? "缺少可读取的组织严重度表。" : "No authorized severity table is available."] };
  const rule = context.table.rules.find(rule => clean(rule.level) && context.table?.levels.includes(rule.level)
    && [rule.scopeBand, rule.impactLevel, rule.core, rule.dataExposure].some(value => value !== undefined)
    && (rule.scopeBand === undefined || rule.scopeBand === facts.scopeBand)
    && (rule.impactLevel === undefined || rule.impactLevel === facts.level)
    && (rule.core === undefined || rule.core === facts.core)
    && (rule.dataExposure === undefined || rule.dataExposure === facts.dataExposure));
  return { proposed: rule?.level ?? "insufficient-evidence", declared: context.declared ?? null,
    basis: [rule ? (context.zh ? "已将已核实的影响与组织严重度规则匹配。" : "Verified impact matches the organization's severity rule.")
      : (context.zh ? "缺少可匹配严重度规则的影响证据。" : "Impact evidence is insufficient to match a severity rule.")] };
}

export function legalReview(context: Loaded, exposure: string) {
  if (exposure === "no" && !context.authority.privacySecurityIncident) return undefined;
  const assigned = new Set(context.authority.jurisdictions ?? []);
  const candidateObligations = (context.legal?.obligations ?? []).filter(row => assigned.has(row.jurisdiction)
    && [row.name, row.jurisdiction, row.durationText].every(value => clean(value) && !legalConclusion.test(value)))
    .map(row => ({ ...row, clockFrom: "awareness-or-determination-to-be-set-by-legal" }));
  return { candidateObligations, note: context.zh ? "请法务确认适用范围与起算点。时限起算点由法务设定。"
    : "Legal should confirm applicability and set the trigger time based on verified awareness or determination." };
}

export function updateDraft(input: Input, context: Loaded, timeline: Timeline[], state: S177State, severityLevel: string) {
  const audience = input.audience ?? "internal-responders";
  const stateLabel: Record<S177State, [string, string]> = {
    investigating: ["正在核实影响。", "We are investigating the impact."],
    identified: ["已确定影响，正在处理。", "We have identified the impact and are responding."],
    mitigated: ["影响已缓解，仍在核对恢复。", "The impact has been mitigated and recovery is still being verified."],
    monitoring: ["正在监测恢复稳定性。", "We are monitoring recovery."],
    resolved: ["已核实服务恢复。", "Recovery has been verified."],
  };
  const publicDraft = audience === "customers";
  const language = context.zh ? 0 : 1;
  const currentStatus = stateLabel[state][language];
  const actionsTaken: string[] = [];
  if (timeline.some(row => row.kind === "mitigated" && row.confidence === "recorded")) actionsTaken.push(context.zh
    ? "已记录缓解措施。" : "Mitigation actions have been recorded.");
  if (!publicDraft) actionsTaken.push(...timeline.filter(row => row.kind === "mitigation-started" && row.confidence === "recorded")
    .map(row => row.text).filter(text => !speculation.test(text)));
  const minutes = context.cadence && Object.hasOwn(context.cadence.minutesByLevel, severityLevel) ? context.cadence.minutesByLevel[severityLevel] : undefined;
  const nextUpdateAt = state !== "resolved" && typeof minutes === "number" && Number.isInteger(minutes) && minutes > 0 && minutes <= 1440
    ? new Date(context.asOf + minutes * 60_000).toISOString() : undefined;
  return { audience, currentStatus, actionsTaken, nextSteps: [context.zh ? "核对影响范围与恢复证据。" : "Confirm the scope and recovery evidence."],
    ...(nextUpdateAt ? { nextUpdateAt } : {}), requiresHumanApproval: true };
}
