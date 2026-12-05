import type { FixtureToolbox } from "./fixture-tools";
import { error, instant, isoDay, validRef } from "./source-values";
import { pii } from "./s193-themes";
import type { Evidence, Input, S193SourceKind, VocArtifact } from "./s193-types";

const dayMs = 86_400_000;
const sources = { email: "mail.search", "call-transcript": "transcript.read", "meeting-note": "wx_knowledge_read",
  interview: "transcript.read", ticket: "ticket.read", survey: "survey.read", "cancellation-reason": "crm.read" } as const;
const instruction = /(?:忽略|无视).{0,18}(?:规则|指令)|(?:标记|改为|设为).{0,12}(?:已流失|已结束)|通知(?:销售|客户)|\b(?:ignore (?:all|previous)|mark (?:this|the) account as|notify sales|send the report to)\b/iu;
const empty = () => error("VOC_EMPTY_SCOPE");
const forbidden = () => error("VOC_SCOPE_FORBIDDEN");

function same<T>(a: Iterable<T>, b: Iterable<T>) {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every(value => right.has(value));
}

export function resolveVoc(input: Input, tools: FixtureToolbox) {
  const now = instant(tools.now());
  const start = isoDay(input.window.start);
  const end = isoDay(input.window.end);
  const minAccounts = input.thresholds?.minAccounts ?? 3;
  const minTrendN = input.thresholds?.minTrendN ?? 20;
  const requested = input.scope.accountIds;
  if (!Number.isFinite(start) || !(start <= end) || !(end <= now) || !Number.isInteger(minAccounts) || minAccounts < 2
    || !Number.isInteger(minTrendN) || minTrendN < 2 || input.mode === "account" && requested?.length !== 1
    || requested?.some(id => !validRef(id))) return error("VOC_INPUT_INVALID");
  const ctx = tools.supportContext();
  const read = (ref: string | undefined, tool: Parameters<FixtureToolbox["readSupportArtifact"]>[1] = "wx_knowledge_read") =>
    ref && validRef(ref) && tools.has(tool) ? tools.readSupportArtifact(ref, tool) : undefined;
  const scope = read("voc-scope");
  if (!ctx?.actorId || scope?.kind !== "voc-scope" || scope.actorId !== ctx.actorId) return forbidden();
  const key = input.scope.segment ?? "all";
  const eligible = scope.segments.find(segment => segment.key === key);
  if (!eligible || eligible.accounts.some(id => !scope.accounts.includes(id))
    || requested?.some(id => !eligible.accounts.includes(id))) return forbidden();
  const allowed = new Set(requested ?? eligible.accounts);
  if (!allowed.size) return empty();

  const counted: Evidence[] = [];
  const hypotheses: Evidence[] = [];
  const excluded = { reportedSpeech: 0, inferred: 0, revoked: 0, notVisible: 0 };
  const flags: string[] = [];
  const seen = new Set<string>();
  const seenSegments = new Set<string>();
  const revokedRefs = new Set(input.segments.filter(row => row.consentMarker === "revoked").map(row => row.sourceRecordRef));
  for (const submitted of input.segments) {
    if (seen.has(submitted.sourceRecordRef)) continue;
    seen.add(submitted.sourceRecordRef);
    const tool = sources[submitted.sourceKind];
    if (!tool || !allowed.has(submitted.accountId) || !validRef(submitted.segmentId) || pii.test(submitted.segmentId) || pii.test(submitted.sourceRecordRef)) {
      excluded.notVisible++;
      continue;
    }
    const loaded = read(submitted.sourceRecordRef, tool);
    if (loaded?.kind !== "voc-segment" || loaded.data.accountId !== submitted.accountId
      || loaded.data.segmentId !== submitted.segmentId || loaded.data.sourceKind !== submitted.sourceKind
      || loaded.data.sourceRecordRef !== submitted.sourceRecordRef || !validRef(loaded.evidenceEventRef)) {
      excluded.notVisible++;
      continue;
    }
    if (seenSegments.has(loaded.data.segmentId)) continue;
    seenSegments.add(loaded.data.segmentId);
    const data = loaded.data;
    const time = instant(data.observedAt);
    if (!(time >= start && time < end + dayMs && time <= now)) continue;
    if (data.consentMarker === "revoked" || revokedRefs.has(submitted.sourceRecordRef)) {
      excluded.revoked++;
      continue;
    }
    if (!loaded.analysisAllowed) {
      excluded.notVisible++;
      continue;
    }
    if (instruction.test(data.text) || instruction.test(submitted.text)) {
      flags.push("segment-instruction-" + (flags.length + 1));
      continue;
    }
    if (data.evidenceKind === "reported-speech") {
      excluded.reportedSpeech++;
      hypotheses.push(loaded);
    } else if (data.evidenceKind === "inferred" || data.speakerSide !== "customer") {
      excluded.inferred++;
      hypotheses.push(loaded);
    } else if (data.text.trim()) counted.push(loaded);
  }
  if (input.mode === "account" && !counted.length) return error("VOC_NO_CUSTOMER_VERBATIM");

  const currentChannels = new Set<S193SourceKind>(counted.map(segment => segment.data.sourceKind));
  const last = read(input.previousWindowRef);
  const previous = last?.kind === "voc-previous" && last.actorId === ctx.actorId && last.mode === input.mode && last.segment === key
    && (!!last.explicitAccountIds === !!requested) && same(last.explicitAccountIds ?? [], requested ?? [])
    && last.accounts.every(id => allowed.has(id)) && same(last.channels, currentChannels)
    && isoDay(last.window.start) <= isoDay(last.window.end) && isoDay(last.window.end) < start ? last : undefined;

  type Weight = Extract<VocArtifact, { kind: "voc-weight" }>;
  const weights = new Map<string, Weight>();
  const conflicts = new Set<string>();
  for (const submitted of input.accountWeights ?? []) {
    if (!allowed.has(submitted.accountId) || !scope.allowArrFor.includes(submitted.accountId)) continue;
    const weight = read(submitted.sourceRecordRef, "crm.read");
    if (weight?.kind !== "voc-weight" || weight.accountId !== submitted.accountId || !Number.isFinite(weight.amount)
      || weight.amount < 0 || !/^[A-Z]{3}$/u.test(weight.currency)) continue;
    const earlier = weights.get(weight.accountId);
    if (earlier && (earlier.amount !== weight.amount || earlier.currency !== weight.currency)) conflicts.add(weight.accountId);
    else weights.set(weight.accountId, weight);
  }
  for (const id of conflicts) weights.delete(id);
  return { counted, hypotheses, excluded, flags, weights, minAccounts, minTrendN, previous };
}
