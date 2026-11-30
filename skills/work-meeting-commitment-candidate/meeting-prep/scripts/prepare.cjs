"use strict";

const dayMs = 24 * 60 * 60 * 1000;

function citationKey(ref) {
  return JSON.stringify([ref.sourceId, ref.versionId, ref.citationAnchor, ref.accessibleAt]);
}

function prepare(input) {
  const { meetingRef, generatedAt, priorSummaryRefs, commitments } = input;
  if (input.syntheticOnly !== true || input.meetingStage !== "ongoing") {
    throw new Error("S005_ONGOING_SYNTHETIC_INPUT_REQUIRED");
  }
  const now = Date.parse(generatedAt);
  const meetingStart = Date.parse(meetingRef.startAt);
  if (!Number.isFinite(now) || !Number.isFinite(meetingStart)) throw new Error("BRIEF_SCHEMA_VIOLATION");
  if (meetingStart <= now) throw new Error("MEETING_ALREADY_STARTED");

  const references = new Set(priorSummaryRefs.map(citationKey));
  const ids = new Set(commitments.map(item => item.id));
  if (ids.size !== commitments.length || priorSummaryRefs.some(ref => !(Date.parse(ref.accessibleAt) <= now))) {
    throw new Error("BRIEF_SCHEMA_VIOLATION");
  }

  const urgent = [];
  const other = [];
  for (const { recordedStatus, ...item } of commitments) {
    if (!references.has(citationKey(item.ref))) throw new Error("S005_COMMITMENT_SOURCE_UNRESOLVED");
    const dueMs = item.dueAt === undefined ? undefined : Date.parse(item.dueAt);
    if (dueMs !== undefined && !Number.isFinite(dueMs)) throw new Error("BRIEF_SCHEMA_VIOLATION");
    const status = recordedStatus === "open" && dueMs !== undefined && dueMs < now ? "overdue" : recordedStatus;
    const target = item.owner === "us" && status === "overdue" ? urgent : other;
    target.push({ ...item, status });
  }

  return {
    scope: "prior-commitment-ledger",
    meetingStage: "ongoing",
    meetingRef,
    generatedAt,
    validUntil: new Date(Math.min(meetingStart, now + dayMs)).toISOString(),
    priorCommitments: [...urgent, ...other],
    coverageGaps: references.size ? [] : [{ reason: "no-prior-summary", detail: "No prior summary was supplied." }],
  };
}

module.exports = { prepare };
