// #8807. A transcript is scoped to attendees who still belong to the original room.
// An artifact ACL or public-channel visibility alone cannot grant access.
export const MEETING_PATH = "src/infrastructure/workspace-messaging/pg-workspace-meetings.ts";

const permitted = new Set([
  "workspace_meetings", "workspace_meeting_participants", "workspace_meeting_segments",
  "workspace_rooms", "workspace_room_members", "credentials",
]);

export function checkMeetingBoundary(source, tenantTables) {
  const sql = source.replace(/\s+/g, " ");
  const errors = [];
  if (tenantTables.some(t => !permitted.has(t))) errors.push("unexpected tenant table in meeting adapter");
  if (sql.includes("withoutTenant") || !sql.includes("this.db.withTenant(")) errors.push("meeting tenant scope required");
  if (!sql.includes("JOIN workspace_meeting_participants me ON me.org_id = m.org_id AND me.huddle_id = m.huddle_id AND me.user_id = $2") ||
      !sql.includes("JOIN workspace_room_members rm ON rm.org_id = m.org_id AND rm.room_id = m.room_id AND rm.user_id = me.user_id WHERE m.org_id = $1")) {
    errors.push("meeting reads require both attendance and current room membership in the caller tenant");
  }
  const selection = sql.slice(sql.indexOf("const selectMeeting ="), sql.indexOf("`;", sql.indexOf("const selectMeeting =")));
  const list = sql.slice(sql.indexOf("async listMeetings("), sql.indexOf("async getMeeting("));
  const detail = sql.slice(sql.indexOf("async getMeeting("), sql.indexOf("async appendMeetingSegment("));
  if (!selection.includes("${meetingScope}") || !list.includes("${selectMeeting}") ||
      !list.includes("[actor.orgId, actor.userId,") || !detail.includes("${selectMeeting} AND m.huddle_id = $3") ||
      !detail.includes("[actor.orgId, actor.userId, huddleId]") ||
      !/if \(!meeting\) missing\(\); .+FROM workspace_meeting_segments s/.test(detail) ||
      !detail.includes("WHERE s.org_id = $1 AND s.huddle_id = $2")) {
    errors.push("check caller's meeting scope before listing meetings or returning transcript segments");
  }
  if (!sql.includes("me.recording_allowed AND me.left_at IS NULL") ||
      !sql.includes("${meetingScope} AND m.huddle_id = $3 FOR UPDATE OF m, me") ||
      !sql.includes("!member.allowed")) errors.push("segment append requires locked attendee consent");
  return errors;
}
