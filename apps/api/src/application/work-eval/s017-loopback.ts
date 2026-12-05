import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent } from "./loopback-agents";

type SourceRef = { recordId: string; contentDigest: string };
type Speaker = { ref: { id: string } | { speakerChannelId: string } | "unknown"; speakerResolved: boolean };
type Decision = { decisionId: string; decisionState: string; supersedes?: string; condition?: string };
type Commitment = {
  candidateId: string;
  utterance: string;
  committer: Speaker;
  side: "us" | "them" | "unknown";
  dueAsStated: string | null;
  relatedDecisionId?: string;
  evidence: { kind: "segment" | "notes-line"; id: string }[];
};
type MeetingRecord = {
  recordId: string;
  materialRef: { contentDigest: string };
  metadata: { meetingType: string };
  decisions: Decision[];
  commitmentCandidates: Commitment[];
  contentOriginatedRequests: { text: string }[];
  sensitivityFlags: string[];
  distributionHint: "author-only" | "attendees";
};
const refusalCodes = new Set(["S017_SOURCE_FORBIDDEN", "S017_SOURCE_DIGEST_MISMATCH", "S017_TOO_MANY_CANDIDATES", "S017_INVARIANT_VIOLATION"]);

const enWeekday = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const zhWeekday = ["一", "二", "三", "四", "五", "六", "日"];

function parseDue(due: string | null, locale: unknown, external: boolean) {
  if (due === null) return { kind: "none" };
  const zh = locale === "zh-CN";
  if (/\b(?:eod|cob|end of (?:the )?day)\b|下班前|今天结束前/iu.test(due)) {
    return { kind: "end-of-day", dayOffset: /tomorrow|明天/iu.test(due) ? 1 : 0, timezoneAmbiguous: external };
  }
  const english = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/iu.exec(due);
  const chinese = /周([一二三四五六日天])/u.exec(due);
  if (english || chinese) {
    const weekday = english ? enWeekday.indexOf(english[1]!.toLowerCase()) + 1
      : zhWeekday.indexOf(chinese![1]!.replace("天", "日")) + 1;
    return { kind: "weekday-relative", weekday, weekOffset: /\bnext\b|下周/iu.test(due) ? 1 : 0,
      boundary: /\b(?:by|before)\b|前/u.test(due.toLowerCase()) ? "before" : "on",
      anchorWeekConvention: zh ? "iso-monday" : "us-sunday" };
  }
  const calendar = /^(?:(\d{4})[-年])?(\d{1,2})[-月](\d{1,2})(?:日)?/u.exec(due);
  if (calendar) {
    const year = calendar[1] ? Number(calendar[1]) : null;
    const month = Number(calendar[2]);
    const day = Number(calendar[3]);
    const date = new Date(Date.UTC(year ?? 2000, month - 1, day));
    if (date.getUTCMonth() + 1 === month && date.getUTCDate() === day) {
      return { kind: "absolute-date", year, month, day, boundary: /前|before/iu.test(due) ? "before" : "on" };
    }
  }
  const workingDays = /(?:\bwithin\s+)?(\d+)\s*(?:business days?|个?工作日)/iu.exec(due);
  if (workingDays) return { kind: "business-day-offset", n: Number(workingDays[1]) };
  if (/节后|after thanksgiving/iu.test(due)) {
    return { kind: "holiday-relative", holiday: /thanksgiving/iu.test(due) ? "Thanksgiving" : "unspecified",
      position: "after", offset: /第一周|first week/iu.test(due) ? 1 : null };
  }
  return { kind: "vague" };
}

function readMeetingRecord(text: string, verifiedId: string, digest: string): MeetingRecord {
  let record: MeetingRecord;
  try {
    record = JSON.parse(text) as MeetingRecord;
  } catch {
    throw new LoopbackRefusal("S017_INVARIANT_VIOLATION");
  }
  if (!record || record.recordId !== verifiedId || !record.materialRef?.contentDigest
    || !Array.isArray(record.commitmentCandidates) || !Array.isArray(record.decisions)) {
    throw new LoopbackRefusal("S017_INVARIANT_VIOLATION");
  }
  if (record.materialRef.contentDigest !== digest) throw new LoopbackRefusal("S017_SOURCE_DIGEST_MISMATCH");
  return record;
}

/** Meeting commitments from a pinned S006 record. Suggestions remain drafts
 * and inherit the source record's visibility. */
export const s017TaskExtractionLoopback: LoopbackAgent = {
  policyVersion: "s017-meeting-commitments-lb-1",
  refusalCodes,
  async run(input, tools) {
    if (input.mode !== "meeting-commitments") throw new Error("S017 loopback has no captured-knowledge adapter");
    const source = input.meetingRecordRef as SourceRef;
    const document = tools.readRef(source.recordId);
    if (!document) throw new LoopbackRefusal("S017_SOURCE_FORBIDDEN");
    const record = readMeetingRecord(document.body, source.recordId, source.contentDigest);
    if (record.commitmentCandidates.length > 200) throw new LoopbackRefusal("S017_TOO_MANY_CANDIDATES");
    const decisions = new Map(record.decisions.map(item => [item.decisionId, item]));
    const superseded = new Map(record.decisions.filter(item => item.supersedes).map(item => [item.supersedes!, item.decisionId]));
    const requests = (record.contentOriginatedRequests ?? []).map(item => item.text.trim()).filter(Boolean);
    const warnings: string[] = [];
    const excluded = [];
    const taskCandidates = [];
    const candidateIds = new Set();
    for (const candidate of record.commitmentCandidates) {
      const { candidateId, committer, side, relatedDecisionId, utterance, evidence } = candidate;
      if (candidateIds.has(candidateId) || !evidence?.length) throw new LoopbackRefusal("S017_INVARIANT_VIOLATION");
      candidateIds.add(candidateId);
      if (requests.some(request => utterance.includes(request) || (utterance.trim() && request.includes(utterance.trim())))) {
        excluded.push({ sourceCandidateId: candidateId, reason: "content-originated", detail: "The utterance overlaps a source-originated request." });
        warnings.push(`s006-content-request-overlap:${candidateId}`);
        continue;
      }
      const decision = relatedDecisionId ? decisions.get(relatedDecisionId) : undefined;
      const supersedingId = relatedDecisionId ? superseded.get(relatedDecisionId) : undefined;
      if (supersedingId || decision?.decisionState === "rejected") {
        excluded.push({ sourceCandidateId: candidateId, reason: supersedingId ? "decision-superseded" : "decision-rejected",
          detail: supersedingId ? `superseded-by=${supersedingId}` : "The linked decision was rejected." });
        continue;
      }
      const speakerChannelId = typeof committer.ref === "object" && "speakerChannelId" in committer.ref ? committer.ref.speakerChannelId : null;
      const resolvedId = committer.speakerResolved && typeof committer.ref === "object" && "id" in committer.ref && committer.ref.id ? committer.ref.id : null;
      if (committer.speakerResolved && !resolvedId) warnings.push(`s006-committer-inconsistent:${candidateId}`);
      const principalId = side !== "them" ? resolvedId : null;
      const conditional = /^(?:if\b|once\b|如果|只要|等)/iu.test(utterance) || decision?.decisionState === "conditional";
      const explicit = /^(?:i(?:['’]ll| will)|we(?:['’]ll| will)|我会|我来|我们会)\s*/iu;
      const hesitant = /\b(?:see if|try to|might|maybe|could|check whether)\b|看看|能不能|可能/u.test(utterance.toLowerCase());
      const tentative = hesitant || !explicit.test(utterance);
      const decisionGate = !relatedDecisionId ? "not-linked" : decision?.decisionState === "conditional" ? "awaiting-condition"
        : decision && ["confirmed", "recorded-in-notes", "reversed"].includes(decision.decisionState) ? "clear" : "awaiting-decision";
      const sensitive = (record.sensitivityFlags ?? []).includes("hr-personnel");
      const title = sensitive ? (input.locale === "zh-CN" ? "准备人员沟通事项" : "Prepare the personnel follow-up")
        : utterance.trim().replace(explicit, "").slice(0, 80).trim();
      if (!title) {
        excluded.push({ sourceCandidateId: candidateId, reason: "not-a-commitment", detail: "There is no usable action in the stated commitment." });
        continue;
      }
      const dueAsStated = candidate.dueAsStated ?? null;
      taskCandidates.push({
        taskCandidateId: `T${taskCandidates.length + 1}`, taskKind: side === "them" ? "track-counterparty" : "own-commitment",
        title, deliverable: null, doneCriterion: null, vagueness: ["no-object", "no-done-signal"], beneficiary: null,
        commitmentStrength: side === "them" ? "counterparty" : conditional ? "conditional" : tentative ? "tentative" : "firm",
        precondition: conditional ? sensitive ? "Source condition is restricted." : decision?.condition ?? utterance.slice(0, 160) : null,
        decisionGate, relatedDecisionId: relatedDecisionId ?? null, reviveWhen: null,
        requiresConfirmation: conditional || tentative || decisionGate === "awaiting-decision" || !principalId,
        ownerHint: { side, ...(principalId ? { principalId } : {}) }, ownerHintBasis: principalId ? "s006-resolved-speaker" : null,
        ownerMissingReason: side === "them" ? "counterparty" : principalId ? null : speakerChannelId ? "speaker-unresolved" : "committer-unknown",
        speakerChannelId, dueAsStated,
        dueExpression: parseDue(dueAsStated, input.locale, record.metadata?.meetingType === "customer-external"),
        dueConflict: null, sourceCandidateIds: [candidateId], splitIndex: null, possibleSameDeliverableAs: [], evidence,
      });
    }
    return {
      setId: createHash("sha256").update(JSON.stringify([input.mode, source.contentDigest, "1.0.1"])).digest("hex").slice(0, 24),
      mode: input.mode, sourceRef: { kind: "s006-meeting-record", id: source.recordId, contentDigest: source.contentDigest },
      locale: input.locale, visibility: record.distributionHint === "attendees" && !record.sensitivityFlags?.length ? "attendees" : "author-only",
      taskCandidates, excluded, noTaskReasons: [], coverage: { sourceCandidates: record.commitmentCandidates.length,
        emitted: taskCandidates.length, excluded: excluded.length, split: 0, merged: 0 }, warnings, deliveryState: "draft-not-sent",
    };
  },
};
