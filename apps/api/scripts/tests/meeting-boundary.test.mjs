import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MEETING_PATH, checkMeetingBoundary } from "../lib/meeting-boundary.mjs";

const source = readFileSync(new URL("../../" + MEETING_PATH, import.meta.url), "utf8");
test("meeting adapter is limited to its reviewed data domain", () => {
  assert.deepEqual(checkMeetingBoundary(source, ["workspace_meetings", "workspace_meeting_plans"]), []);
  assert.ok(checkMeetingBoundary(source, ["artifacts"]).length);
});

for (const guard of [
  "me.user_id = $2", "rm.user_id = me.user_id", "WHERE m.org_id = $1",
  "viewer.user_id = $2", "viewer.user_id = $3", "plan.createdByUserId !== actor.userId", "FOR UPDATE OF p",
  "if (!meeting) missing();", "me.recording_allowed", "s.huddle_id = $2",
]) {
  test("meeting adapter fails closed without " + guard, () => {
    assert.ok(checkMeetingBoundary(source.replace(guard, "TRUE"), []).length);
  });
}
