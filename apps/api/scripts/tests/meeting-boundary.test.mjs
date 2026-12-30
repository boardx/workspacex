import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MEETING_PATH, checkMeetingBoundary } from "../lib/meeting-boundary.mjs";

const source = readFileSync(new URL("../../" + MEETING_PATH, import.meta.url), "utf8");
test("meeting adapter is limited to its reviewed data domain", () => {
  assert.deepEqual(checkMeetingBoundary(source, ["workspace_meetings", "workspace_meeting_plans", "credentials"]), []);
  assert.ok(checkMeetingBoundary(source, ["artifacts"]).length);
});

for (const guard of [
  "me.user_id = $2", "rm.user_id = me.user_id", "WHERE m.org_id = $1",
  "!row.linked", "orgId !== actor.orgId", "rm.user_id IS NOT NULL", "personal ? projectMeeting(live) : live",
  "assertPrincipal(actor)", "numberLookups.hit(actor.userId)", "if (!budget.allowed) throw", "s.active && s.meeting",
  "matches.length > 1", "!live?.active", "participants: []", "expectedId && expectedId === roomId",
  "!route?.session.meeting", "this.presence.findMeeting(expectedId)", "expectedId && current?.huddleId !== expectedId",
  "invited && (!meeting || planId || createOnly)", "!standalone && (meeting ||", "invited ? projectMeeting(next)",
  "set_config('app.meeting_user_id', $1, true)", "WHERE user_id = $1 AND ($2::uuid IS NULL OR huddle_id = $2)",
  "[actor.userId, huddleId ?? null]", "partitions.length !== 1", "await this.attendancePartition(actor, huddleId)",
  "viewer.user_id = $2", "viewer.user_id = $3", "plan.createdByUserId !== actor.userId", "FOR UPDATE OF p",
  "p.room_id IS NULL AND p.created_by_user_id = $2", "set_config('app.meeting_plan_user_id', $1, true)",
  "p.org_id = $1 AND EXISTS", "roomId !== plan.roomId", "created_by_user_id = $3 AND plan_id = $9",
  "current?.passwordRequired", "if (hash == null) missing()", "temporaryGuests.passwordKey(userId)",
  "await requireMeetingPassword", "hash = plan.password_hash", "if (hash !== null) next.passwordRequired = true",
  "if (!meeting) missing();", "me.recording_allowed", "s.huddle_id = $2",
]) {
  test("meeting adapter fails closed without " + guard, () => {
    assert.ok(checkMeetingBoundary(source.replaceAll(guard, "TRUE"), []).length);
  });
}

test("meeting adapter rejects any additional membership directory read", () => {
  assert.ok(checkMeetingBoundary(source + " SELECT * FROM org_memberships", ["org_memberships"]).length);
});
