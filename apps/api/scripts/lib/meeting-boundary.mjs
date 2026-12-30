// Transcripts require personal attendance. Only a current member sees the conversation.
// An artifact ACL or public-channel visibility alone cannot grant access.
export const MEETING_PATH = "src/infrastructure/workspace-messaging/pg-workspace-meetings.ts";

const permitted = new Set([
  "workspace_meetings", "workspace_meeting_plans", "workspace_meeting_participants", "workspace_meeting_segments",
  "workspace_rooms", "workspace_room_members", "credentials",
]);

export function checkMeetingBoundary(source, tenantTables) {
  const sql = source.replace(/\s+/g, " ");
  const errors = [];
  if (tenantTables.some(t => !permitted.has(t))) errors.push("unexpected tenant table in meeting adapter");
  if (sql.includes("withoutTenant") || !sql.includes("this.db.withTenant(")) errors.push("meeting tenant scope required");
  if (!sql.includes("JOIN workspace_meeting_participants me ON me.org_id = m.org_id AND me.huddle_id = m.huddle_id AND me.user_id = $2") ||
      !sql.includes("LEFT JOIN workspace_room_members rm ON rm.org_id = m.org_id AND rm.room_id = m.room_id AND rm.user_id = me.user_id WHERE m.org_id = $1") ||
      !sql.includes("rm.user_id IS NOT NULL AS linked") ||
      !sql.includes("!row.linked || orgId !== actor.orgId || this.presence.isMeetingGuest") ||
      !sql.includes("personal ? projectMeeting(live) : live")) {
    errors.push("meeting reads require attendance and must hide chat context from non-members");
  }
  const lookup = sql.slice(sql.indexOf("async resolveInstantMeeting("), sql.indexOf("async previewInstantMeeting("));
  const preview = sql.slice(sql.indexOf("async previewInstantMeeting("), sql.indexOf("private routeMeeting("));
  const route = sql.slice(sql.indexOf("private routeMeeting("), sql.indexOf("startOrJoinHuddle(actor:"));
  const join = sql.slice(sql.indexOf("private async join("), sql.indexOf("async updateHuddleParticipant("));
  if (!lookup.includes("numberLookups.hit(actor.userId)") || !lookup.includes("if (!budget.allowed) throw") ||
      !lookup.includes("s.active && s.meeting && meetingDigits(s.planId ?? s.huddleId) === code") ||
      !lookup.includes("matches.length > 1") || !lookup.includes("if (!live) missing()") ||
      !preview.includes("!live?.active || !live.meeting || live.huddleId !== huddleId") ||
      ![lookup, preview].every(block => block.includes("assertPrincipal(actor)") &&
        block.includes("...projectMeeting(live), participants: []"))) {
    errors.push("require authenticated, rate-limited, unambiguous meeting previews without room or roster");
  }
  if (sql.includes("org_memberships") || sql.split("FROM credentials").length !== 2 ||
      !sql.includes("FROM credentials WHERE user_id = $1") ||
      !route.includes("assertPrincipal(actor)") || !route.includes("expectedId && expectedId === roomId") ||
      !route.includes("this.presence.findMeeting(expectedId)") || !route.includes("!route?.session.meeting || !route.session.active") ||
      !join.includes("if (invited && (!meeting || planId || createOnly)) missing()") ||
      !join.includes("if (expectedId && current?.huddleId !== expectedId) missing()") ||
      !join.includes("if (!standalone && (meeting || room.kind !== \"public_channel\")) missing()") ||
      !join.includes("return invited ? projectMeeting(next) : next")) {
    errors.push("a meeting alias can join only the exact live call and never grant chat membership");
  }
  const partitions = sql.slice(sql.indexOf("private attendancePartitions("), sql.indexOf("private reportFor("));
  if (!partitions.includes("set_config('app.meeting_user_id', $1, true)") ||
      !partitions.includes("WHERE user_id = $1 AND ($2::uuid IS NULL OR huddle_id = $2)") ||
      !partitions.includes("[actor.userId, huddleId ?? null]") || !partitions.includes("partitions.length !== 1") ||
      sql.split("await this.attendancePartition(actor, huddleId)").length !== 5) {
    errors.push("resolve storage with the authenticated user's own attendance only");
  }
  const selection = sql.slice(sql.indexOf("const selectMeeting ="), sql.indexOf("`;", sql.indexOf("const selectMeeting =")));
  const list = sql.slice(sql.indexOf("async listMeetings("), sql.indexOf("async getMeeting("));
  const detail = sql.slice(sql.indexOf("async getMeeting("), sql.indexOf("async appendMeetingSegment("));
  if (!selection.includes("${meetingScope}") || !list.includes("${selectMeeting}") ||
      !list.includes("await this.attendancePartitions(actor)") || !list.includes("[orgId, actor.userId,") || !detail.includes("${selectMeeting} AND m.huddle_id = $3") ||
      !detail.includes("[orgId, actor.userId, huddleId]") ||
      !/if \(!meeting\) missing\(\); .+FROM workspace_meeting_segments s/.test(detail) ||
      !detail.includes("WHERE s.org_id = $1 AND s.huddle_id = $2")) {
    errors.push("check caller's meeting scope before listing meetings or returning transcript segments");
  }
  if (!sql.includes("me.recording_allowed AND me.left_at IS NULL") ||
      !sql.includes("${meetingScope} AND m.huddle_id = $3 FOR UPDATE OF m, me") ||
      !sql.includes("!member.allowed")) errors.push("segment append requires locked attendee consent");
  const plans = sql.slice(sql.indexOf("async listMeetingPlans("), sql.indexOf("createMeetingPlan(actor:"));
  const bookings = sql.slice(sql.indexOf("private savePlan("), sql.indexOf("async cancelMeetingPlan("));
  const scope = sql.slice(sql.indexOf("const planScope ="), sql.indexOf("function projectPlan("));
  if (!scope.includes("p.room_id IS NULL AND p.created_by_user_id = $2") ||
      !scope.includes("p.org_id = $1 AND EXISTS ( SELECT 1 FROM workspace_rooms r") ||
      !scope.includes("JOIN workspace_room_members viewer ON viewer.org_id = r.org_id AND viewer.room_id = r.room_id WHERE r.org_id = p.org_id AND r.room_id = p.room_id AND NOT r.archived AND viewer.user_id = $2") ||
      !sql.includes("set_config('app.meeting_plan_user_id', $1, true)") ||
      !plans.includes("await planViewer(tx, actor)") || !plans.includes("${planScope}") || !plans.includes("[actor.orgId, actor.userId]") ||
      !plans.includes("SELECT p.org_id, p.room_id ${planScope} AND p.plan_id = $3") ||
      !bookings.includes("r.org_id = $1 AND r.room_id = $2 AND viewer.user_id = $3 AND NOT r.archived") ||
      !bookings.includes("planId ? await ownedPlan(tx, actor, planId, roomId) : null") ||
      !bookings.includes("room_id IS NOT DISTINCT FROM $2 AND created_by_user_id = $3 AND plan_id = $9") ||
      !sql.includes("${planScope} AND p.org_id = $1 AND p.plan_id = $3 FOR UPDATE OF p") ||
      !sql.includes("roomId !== plan.roomId") || !sql.includes("plan.createdByUserId !== actor.userId") ||
      !sql.includes("DELETE FROM workspace_meeting_plans WHERE org_id = $1 AND plan_id = $2 AND created_by_user_id = $3")) {
    errors.push("meeting plans require account ownership or current room membership and owner-only mutation");
  }
  const admission = join.slice(0, join.indexOf("this.presence.prepareHuddleJoin("));
  if (!admission.includes("if (current?.passwordRequired)") ||
      !admission.includes("SELECT password_hash FROM workspace_meetings WHERE org_id = $1 AND huddle_id = $2 AND ended_at IS NULL") ||
      !admission.includes("if (hash == null) missing()") ||
      !admission.includes("guest ? this.presence.temporaryGuests.passwordKey(userId) : userId") ||
      !admission.includes("await requireMeetingPassword(hash, password, current.huddleId, key)") ||
      !join.includes("await ownedPlan(tx, actor, planId, createInstant ? null : roomId)") ||
      !join.includes("hash = plan.password_hash") || !join.includes("if (hash !== null) next.passwordRequired = true")) {
    errors.push("all protected meetings require admission before a seat, including invites and guests");
  }
  return errors;
}
