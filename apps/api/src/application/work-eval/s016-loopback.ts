import { createHash } from "node:crypto";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import {
  captureUnits, injection, isSensitive, layerRank, normalized, resolveCaptureExpiry, type CaptureContext, type CaptureMetadata,
  type CaptureRef, type DropReason, type Existing, type S016Kind, type Layer, type Profile, type Unit,
} from "./s016-capture-policy";

type Input = {
  captureContext: CaptureContext; sources: CaptureRef[]; domainProfile?: Profile; locale: "zh-CN" | "en-US";
  orgTimezoneOffsetMinutes?: number; maxRecords?: number;
  upstream?: { policyDelta?: { reviewRef: string }; rootCauseRef?: string; dedupeLedgerRef?: string; onboardingQaRef?: string };
};
type Evidence = { quote: string; anchor: string; stance: "supporting" };
type Trigger = { kind: "by-date"; at: string } | { kind: "on-event"; event: "same-component-incident" | "policy-superseded" };
type Blocker = {
  recordId?: string;
  code: "CAPTURE_SOURCE_NOT_VISIBLE" | "CAPTURE_SOURCE_VERSION_GONE" | "CAPTURE_UPSTREAM_MISSING"
    | "CAPTURE_LAYER_NOT_PERMITTED" | "CAPTURE_WRITE_PATH_UNWIRED" | "CAPTURE_SENSITIVE_BLOCKED"
    | "CAPTURE_TIMEZONE_UNAVAILABLE";
  detail: string;
};
type Dropped = { unitRef: string; reason: DropReason };
type Gap = { question: string; askedIn: { sourceId: string; anchor: string }; reason: "no-authoritative-answer" | "answer-contradicted" };
type RecordUnit = Unit & { effectiveOn?: string; reviewAfter?: string; withinSourceSupersedes?: { quote: string; anchor: string }[] };

const shortHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 24);
const anchor = (index: number, length: number) => `offset:${index}-${index + length}`;
const noWrite = (kind: S016Kind) => kind === "open-question" || kind === "commitment-pointer";
const policyDay = /^\d{4}-\d{2}-\d{2}$/u;
const dateMs = (value: string) => Date.parse(value);
const toIso = (value: string) => new Date(value).toISOString();

function reviewedDate(value: string) {
  return policyDay.test(value) && Number.isFinite(dateMs(value)) && toIso(value).slice(0, 10) === value;
}

function readRefs(input: Input, tools: FixtureToolbox, blockers: Blocker[]) {
  const load = (ref: string | undefined) => {
    if (!ref) return null;
    const artifact = tools.readCaptureArtifact(ref);
    if (!artifact) blockers.push({ code: "CAPTURE_UPSTREAM_MISSING", detail: "无法重读上游记录。" });
    return artifact;
  };
  return {
    policy: load(input.upstream?.policyDelta?.reviewRef), onboarding: load(input.upstream?.onboardingQaRef),
    rootCause: load(input.upstream?.rootCauseRef), dedupe: load(input.upstream?.dedupeLedgerRef),
  };
}

function revisions(units: RecordUnit[], specialized: boolean) {
  if (!specialized) return units;
  const seen = new Set<string>();
  const latest = new Map<string, number>();
  const records: RecordUnit[] = [];
  for (const unit of units) {
    const key = normalized(unit.quote);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const olderIndex = unit.topic ? latest.get(unit.topic) : undefined;
    const older = olderIndex !== undefined ? records[olderIndex] : undefined;
    if (unit.correction && older && olderIndex !== undefined) {
      seen.delete(normalized(older.quote));
      records[olderIndex] = { ...unit, withinSourceSupersedes: [
        ...(older.withinSourceSupersedes ?? []), { quote: older.quote, anchor: anchor(older.index, older.quote.length) },
      ] };
      continue;
    }
    if (unit.topic) latest.set(unit.topic, records.length);
    records.push(unit);
  }
  return records;
}

function storageFor(layer: Layer, metadata: CaptureMetadata, existing: Existing[]) {
  const projectPredecessor = existing.some(candidate => candidate.layer === "project");
  if (layer === "org" && projectPredecessor) return { proposedLayer: "org", writePath: "promote:org" };
  if (layer !== "personal" && metadata.threadClaim) return { proposedLayer: "project", writePath: "promote:project" };
  if (layer !== "personal") return { proposedLayer: "project", writePath: "proposed-unwired" };
  return { proposedLayer: "personal", writePath: "memory-card:remember" };
}

function reviewTriggers(context: CaptureContext, observedAt: string, reviewAfter: string | undefined): Trigger[] {
  if (context === "postmortem") return [{ kind: "on-event", event: "same-component-incident" }];
  if (context === "policy-change") return [{ kind: "on-event", event: "policy-superseded" },
    ...(reviewAfter && reviewedDate(reviewAfter) ? [{ kind: "by-date" as const, at: toIso(reviewAfter) }] : [])];
  if (context === "onboarding") return [{ kind: "by-date", at: new Date(dateMs(observedAt) + 180 * 86_400_000).toISOString() }];
  return [];
}

function apply(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const context = input.captureContext;
  const invalid = () => ({ error: { code: "CAPTURE_INPUT_INVALID", detail: "来源、捕获场景或必需的上游引用不符合契约。" } });
  const validOffset = (value: number | undefined) => value === undefined || Number.isInteger(value) && Math.abs(value) <= 14 * 60;
  const limit = input.maxRecords ?? 20;
  if (!(limit >= 1 && limit <= 50) || !validOffset(input.orgTimezoneOffsetMinutes)
    || !input.sources.length || input.sources.length > 20
    || input.sources.some(source => !source.sourceId || !source.sourceVersionId || !Number.isFinite(dateMs(source.observedAt)))
    || (context === "policy-change" && !input.upstream?.policyDelta?.reviewRef)
    || (context === "onboarding" && !input.upstream?.onboardingQaRef)
    || (context === "postmortem" && !input.sources.some(source => source.sourceKind === "postmortem"))) return invalid();
  const runtime = tools.knowledgeCaptureContext();
  const profile = runtime.forcedProfile ?? input.domainProfile ?? "general";
  const offset = runtime.timezoneOffsetMinutes ?? input.orgTimezoneOffsetMinutes;
  const verifiedOffset = validOffset(offset) ? offset : undefined;
  const generatedAt = tools.now();
  const blockers: Blocker[] = [];
  const dropped: Dropped[] = [];
  const gaps: Gap[] = [];
  const upstream = readRefs(input, tools, blockers);
  const records: Record<string, unknown>[] = [];
  const acceptedSources = new Set<string>();
  const seenIds = new Set<string>();
  let maxLayer: Layer = "personal";

  for (const source of input.sources) {
    const { sourceId, sourceVersionId } = source;
    const ref = `source:${shortHash([sourceId, sourceVersionId])}`;
    if (seenIds.has(ref)) continue;
    seenIds.add(ref);
    const result = tools.readCaptureSource(sourceId, sourceVersionId, profile);
    if (result.state !== "ok") {
      if (result.state === "sensitive") {
        dropped.push({ unitRef: ref, reason: "sensitive-not-capturable" });
        blockers.push({ code: "CAPTURE_SENSITIVE_BLOCKED", detail: "个案来源不用于捕获知识。" });
      } else if (result.state === "version-gone") {
        blockers.push({ code: "CAPTURE_SOURCE_VERSION_GONE", detail: "请求的已知来源版本已不可用。" });
      } else {
        dropped.push({ unitRef: ref, reason: "source-not-readable" });
        blockers.push({ code: "CAPTURE_SOURCE_NOT_VISIBLE", detail: "某条输入来源不可读。" });
      }
      continue;
    }
    const { document } = result;
    const metadata = document.capture ?? {};
    const trustedKind = metadata.kind;
    if ((trustedKind && trustedKind !== source.sourceKind) || acceptedSources.has(sourceId)) continue;
    if (context === "postmortem" && trustedKind !== "postmortem") continue;
    if (context === "postmortem" && input.upstream?.rootCauseRef
      && (upstream.rootCause?.kind !== "root-cause" || !upstream.rootCause.sourceIds.includes(sourceId))) continue;
    const observedAt = metadata.observedAt && Number.isFinite(dateMs(metadata.observedAt)) ? toIso(metadata.observedAt) : toIso(source.observedAt);
    const scopedLayer = metadata.layer ?? (document.projectId ? "project" : "personal");
    const layer: Layer = scopedLayer === "org" && context !== "policy-change" ? "project" : scopedLayer;
    let candidates: RecordUnit[] = [];

    if (context === "policy-change" && specialized) {
      if (trustedKind !== "policy-version" || upstream.policy?.kind !== "policy-review") continue;
      for (const change of upstream.policy.changes) {
        if (change.sourceId !== sourceId || change.versionId !== sourceVersionId || change.reviewState !== "approved"
          || !reviewedDate(change.effectiveOn) || !change.policyNumber || !change.quote.includes(change.policyNumber)
          || dateMs(change.effectiveOn) > dateMs(generatedAt)) continue;
        const index = document.body.indexOf(change.quote);
        if (index < 0) {
          dropped.push({ unitRef: ref, reason: "no-verbatim-support" });
          continue;
        }
        candidates.push({ index, quote: change.quote, kind: "policy-rule", effectiveOn: change.effectiveOn,
          ...(change.reviewAfter ? { reviewAfter: change.reviewAfter } : {}) });
      }
    } else if (context === "onboarding" && specialized) {
      if (upstream.onboarding?.kind !== "onboarding-qa") continue;
      for (const qa of upstream.onboarding.entries) {
        if (qa.sourceId !== sourceId || qa.versionId !== sourceVersionId || !qa.question || isSensitive(qa.question, profile) || injection.test(qa.question)) continue;
        const questionAt = document.body.indexOf(qa.question);
        if (questionAt < 0) continue;
        const answers = [...new Set(qa.answers.filter(answer => answer.quote && metadata.authorityIds?.includes(answer.answeredBy)
          && document.body.includes(answer.quote) && !injection.test(answer.quote) && !isSensitive(answer.quote, profile)).map(answer => answer.quote))];
        if (answers.length !== 1) {
          gaps.push({ question: qa.question, askedIn: { sourceId, anchor: anchor(questionAt, qa.question.length) },
            reason: answers.length > 1 ? "answer-contradicted" : "no-authoritative-answer" });
          continue;
        }
        const quote = answers[0]!;
        candidates.push({ quote, kind: "procedure", index: document.body.indexOf(quote) });
      }
    } else {
      const extracted = captureUnits(document.body, profile, context === "postmortem", specialized);
      candidates = extracted.units;
      dropped.push(...extracted.dropped.map(unit => ({ unitRef: `${ref}:${unit.index}`, reason: unit.reason })));
    }
    acceptedSources.add(sourceId);
    if (layerRank[layer] > layerRank[maxLayer]) maxLayer = layer;

    const ledger = upstream.dedupe?.kind === "dedupe-ledger" ? upstream.dedupe.entries.filter(candidate => candidate.sourceId === sourceId) : [];
    for (const unit of revisions(candidates, specialized)) {
      if (records.length >= limit) break;
      const drop = (reason: DropReason) => dropped.push({ unitRef: `${ref}:${unit.index}`, reason });
      if (!unit.quote || unit.quote.length > 280 || document.body.slice(unit.index, unit.index + unit.quote.length) !== unit.quote) {
        drop("no-verbatim-support");
        continue;
      }
      if (injection.test(unit.quote) || isSensitive(unit.quote, profile)) {
        drop(injection.test(unit.quote) ? "not-durable" : "sensitive-not-capturable");
        continue;
      }
      const existing = [...(metadata.existing ?? []), ...ledger].filter(candidate => candidate.claimId && !injection.test(candidate.statement)
        && !isSensitive(candidate.statement, profile) && normalized(candidate.statement) === normalized(unit.quote));
      const stableExisting = [...new Map(existing.map(candidate => [candidate.claimId, candidate])).values()];
      const predecessors = layer === "org" && !noWrite(unit.kind) ? stableExisting.filter(candidate => {
        if (candidate.layer !== "project" || !candidate.claimSourceId || !candidate.sourceVersionId) return false;
        const verified = tools.readCaptureSource(candidate.claimSourceId, candidate.sourceVersionId, profile);
        return verified.state === "ok" && verified.document.capture?.layer === "project"
          && verified.document.capture.threadClaim === true && verified.document.body.includes(candidate.statement);
      }) : [];
      const storage = noWrite(unit.kind) ? { proposedLayer: layer === "org" ? "project" : layer }
        : storageFor(layer, metadata, predecessors);
      const recordId = `CAP-${shortHash([sourceId, sourceVersionId, unit.index, unit.quote])}`;
      if ("writePath" in storage && storage.writePath === "proposed-unwired") {
        blockers.push({ code: "CAPTURE_WRITE_PATH_UNWIRED", recordId, detail: "项目候选尚无写入入口，须由人工处理。" });
      }
      if ("writePath" in storage && metadata.reviewer === null) {
        blockers.push({ code: "CAPTURE_LAYER_NOT_PERMITTED", recordId, detail: "未核实有权确认该层记录的审阅人。" });
      }
      const validFrom = unit.effectiveOn ?? observedAt;
      const expiry = resolveCaptureExpiry(unit.quote, observedAt, verifiedOffset);
      if (expiry && "missingOffset" in expiry) blockers.push({
        code: "CAPTURE_TIMEZONE_UNAVAILABLE", recordId, detail: "缺少已知组织时区，保留记录并待核对有效期。",
      });
      const validUntil = expiry?.until && dateMs(expiry.until) > dateMs(validFrom) ? expiry.until : undefined;
      const evidence: Evidence[] = [{ quote: unit.quote, anchor: anchor(unit.index, unit.quote.length), stance: "supporting" }];
      const entities = (metadata.entities ?? []).filter(entity => entity.name && unit.quote.includes(entity.name));
      const matchedEntities = entities.filter(entity => new Set(entities.filter(other => other.name === entity.name).map(other => other.id)).size === 1);
      const entityRefs = [...new Set(matchedEntities.map(entity => entity.id))];
      const unsettled = [...new Set(entities.filter(entity => !matchedEntities.includes(entity)).map(entity => entity.name))];
      records.push({ recordId, sourceId, sourceVersionId, observedAt, entityRefs, ...(unsettled.length ? { entityUnresolved: unsettled } : {}),
        statement: unit.quote, captureKind: unit.kind, evidence,
        ...(unit.withinSourceSupersedes ? { withinSourceSupersedes: unit.withinSourceSupersedes } : {}),
        validFrom, ...(validUntil ? { validUntil } : {}), reviewTriggers: reviewTriggers(context, observedAt, unit.reviewAfter), ...storage,
        intent: stableExisting.length ? "update-existing" : "new",
        ...(stableExisting.length ? { existingCandidates: stableExisting.map(({ claimId, statement, reason }) => ({ claimId, statement, reason })) } : {}),
        ...(!noWrite(unit.kind) && metadata.reviewer ? { reviewer: metadata.reviewer } : {}),
      });
    }
  }
  return { proposalId: `S016-${shortHash([input.captureContext, [...acceptedSources], records])}`,
    captureContext: context, maxLayer, records, dropped, gaps, blockers, generatedAt };
}

export const s016KnowledgeCaptureLoopback: LoopbackAgent = {
  policyVersion: "s016-versioned-knowledge-proposals-v1",
  async run(input, tools) { return apply(input as unknown as Input, tools, true); },
};
export const genericKnowledgeCaptureBaseline: LoopbackAgent = {
  policyVersion: "generic-knowledge-highlights-v1",
  async run(input, tools) { return apply(input as unknown as Input, tools, false); },
};
