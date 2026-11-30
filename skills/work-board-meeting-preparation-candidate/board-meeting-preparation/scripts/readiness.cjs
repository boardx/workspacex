"use strict";

const statuses = ["not-started", "draft", "in-review", "final"];

function readiness(input) {
  if (input?.compatibility !== "S196-synthetic-readiness-v1" || input.syntheticOnly !== true ||
      input.mode !== "readiness-check" || !input.meeting || !Array.isArray(input.materials) ||
      new Set(input.materials.map(item => item.materialId)).size !== input.materials.length ||
      input.materials.some(item => !statuses.includes(item.status)) ||
      (input.governanceProfile !== null &&
        (!Number.isInteger(input.governanceProfile?.preReadCalendarDays) || input.governanceProfile.preReadCalendarDays < 0 ||
          input.governanceProfile.preReadCalendarDays > 90 || !input.governanceProfile.sourceRef))) {
    return { ok: false, error: "BOARD_INPUT_INVALID" };
  }
  const meetingEpoch = Date.parse(input.meeting.date);
  const asOfEpoch = Date.parse(input.asOf);
  if (!Number.isFinite(meetingEpoch) || !Number.isFinite(asOfEpoch)) return { ok: false, error: "BOARD_INPUT_INVALID" };
  if (meetingEpoch <= asOfEpoch) return { ok: false, error: "BOARD_MEETING_PAST" };

  const profile = input.governanceProfile;
  const preReadDeadline = profile
    ? new Date(meetingEpoch - profile.preReadCalendarDays * 86_400_000).toISOString().slice(0, 10)
    : null;

  const readAhead = input.materials.map(item => {
    let readiness = "deadline-unknown";
    if (item.status === "final") readiness = item.docRef ? "ready-for-review" : "material-evidence-missing";
    else if (preReadDeadline !== null) {
      if (input.asOf > preReadDeadline) readiness = "overdue";
      else if (input.asOf === preReadDeadline) readiness = "due-today";
      else readiness = "pending";
    }
    return { ...item, readiness };
  });

  return {
    ok: true, draftStatus: "draft", sensitivity: "board-confidential", meetingId: input.meeting.meetingId, asOf: input.asOf,
    preReadDeadline, deadlineSourceRef: profile?.sourceRef ?? null, readAhead,
    governanceChecks: [{ check: "predeliver-period", state: "unknown" }],
    limitations: ["no-delivery-evidence", "no-governance-determination"],
  };
}

module.exports = { readiness };
