import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MEETING_PATH, checkMeetingBoundary } from "../lib/meeting-boundary.mjs";

const source = readFileSync(new URL("../../" + MEETING_PATH, import.meta.url), "utf8");
test("meeting adapter is limited to its reviewed data domain", () => {
  assert.deepEqual(checkMeetingBoundary(source, ["workspace_meetings", "workspace_meeting_plans", "org_memberships"]), []);
  assert.ok(checkMeetingBoundary(source, ["artifacts"]).length);
});

for (const guard of [
  "me.user_id = $2", "rm.user_id = me.user_id", "WHERE m.org_id = $1",
  "m.room_id IS NULL", "rm.user_id IS NOT NULL", "member.org_id = $1", "member.user_id = $2",
  "rows[0] ?? missing()", "await instantMember(tx, actor)", "(tx) => instantMember(tx, actor)",
  "if (!budget.allowed) throw", "s.active && s.meeting && s.standalone", "matches.length !== 1",
  "!live?.standalone", "participants: []",
  "viewer.user_id = $2", "viewer.user_id = $3", "plan.createdByUserId !== actor.userId", "FOR UPDATE OF p",
  "if (!meeting) missing();", "me.recording_allowed", "s.huddle_id = $2",
]) {
  test("meeting adapter fails closed without " + guard, () => {
    assert.ok(checkMeetingBoundary(source.replaceAll(guard, "TRUE"), []).length);
  });
}

test("meeting adapter rejects any additional membership directory read", () => {
  assert.ok(checkMeetingBoundary(source + " SELECT * FROM org_memberships", ["org_memberships"]).length);
});
