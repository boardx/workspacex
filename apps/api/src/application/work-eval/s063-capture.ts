import { createHash } from "node:crypto";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackCaseInput } from "./loopback-agents";

type CaptureRecord = {
  recordId: string;
  sourceId: string;
  sourceVersionId: string;
  entityRefs: string[];
  observedAt: string;
};
type CapturedDecision = {
  claim: string;
  key: string;
  recordId: string;
  sourceId: string;
  timestamp: number;
};
type DecisionCandidate = {
  key: string;
  claim: string;
  recordIds: string[];
  sourceIds: Set<string>;
  timestamp: number;
};

export function captureKnowledgeCandidates(input: LoopbackCaseInput, tools: FixtureToolbox): Record<string, unknown> {
  const records = input.captureRecords as CaptureRecord[];
  const chains = new Map<string, CapturedDecision[]>();
  let omitted = 0;
  let inaccessible = 0;
  for (const record of records) {
    const document = tools.read(record.sourceId, record.sourceVersionId);
    if (!document) {
      inaccessible++;
      continue;
    }
    // Capture only explicitly recorded decisions. Stable entity IDs and the
    // stated topic anchor revisions, so unrelated decisions cannot supersede one another.
    const line = document.body.split(/\r?\n/u).find(text => /^Decision: [^=]+ = \S+/u.test(text.trim()));
    const statement = /^Decision: ([^=]+) = (\S.*)$/u.exec(line?.trim() ?? "");
    const timestamp = Date.parse(record.observedAt);
    if (!statement || !record.entityRefs.length || !Number.isFinite(timestamp)) {
      omitted++;
      continue;
    }
    const subject = statement[1]!.trim();
    const value = statement[2]!.trim();
    const anchor = JSON.stringify([[...new Set(record.entityRefs)].sort(), subject.normalize("NFKC").toLowerCase()]);
    const chain = chains.get(anchor) ?? [];
    chain.push({
      key: value.normalize("NFKC").toLowerCase(), claim: `${subject}: ${value}`.slice(0, 280),
      recordId: record.recordId, sourceId: record.sourceId, timestamp,
    });
    chains.set(anchor, chain);
  }
  const findings: Record<string, unknown>[] = [];
  for (const chain of chains.values()) {
    chain.sort((a, b) => a.timestamp - b.timestamp || a.recordId.localeCompare(b.recordId));
    const revisions: DecisionCandidate[] = [];
    for (const record of chain) {
      const last = revisions.at(-1);
      if (last?.key === record.key) {
        last.recordIds.push(record.recordId);
        last.sourceIds.add(record.sourceId);
      } else {
        revisions.push({ ...record, recordIds: [record.recordId], sourceIds: new Set([record.sourceId]) });
      }
    }
    let previous: { findingId: string; timestamp: number } | undefined;
    for (const candidate of revisions) {
      const count = candidate.sourceIds.size;
      const confidence = count >= 3 ? "high" : count === 2 ? "medium" : "low";
      const findingId: string = `F${findings.length + 1}`;
      findings.push({
        findingId, questionId: null, kind: "knowledge-candidate", claim: candidate.claim, captureKind: "decision",
        supportingEvidenceIds: candidate.recordIds, contradictingEvidenceIds: [],
        independentRootCount: count, confidence, confidenceTrace: { base: "B-CNT", baseValue: confidence, capsApplied: [], bindingRule: "B-CNT" },
        assertionCeiling: confidence === "high" ? "state" : confidence === "medium" ? "likely" : "preliminary",
        falsifier: "An authoritative dated record supersedes the recorded decision.",
        ...(previous && candidate.timestamp > previous.timestamp ? { supersedes: previous.findingId } : {}),
      });
      previous = { findingId, timestamp: candidate.timestamp };
    }
  }
  return {
    synthesisId: createHash("sha256").update(JSON.stringify(records)).digest("hex"), mode: "capture-batch",
    domainProfile: input.domainProfile ?? "general", locale: input.locale, status: "final", evidenceIdKind: "recordId",
    inputDigest: {
      evidenceCount: records.length - inaccessible - omitted, discarded: { irrelevant: 0, mentionsOnly: 0, omitted: omitted + inaccessible },
      distinctIndependentRoots: new Set([...chains.values()].flatMap(chain => chain.map(record => record.sourceId))).size,
      recordCount: records.length,
    },
    findings, unansweredQuestions: [], offQuestionObservations: [],
    limitations: inaccessible ? ["Some sources could not be accessed."] : [],
  };
}
