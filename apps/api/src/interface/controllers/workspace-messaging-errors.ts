import type { WorkspaceMessagingErrorCode } from "../../application/workspace-messaging/messaging";

export const statusByError: Record<WorkspaceMessagingErrorCode, number> = {
  NO_ORGANIZATION_ACCESS: 403,
  COLLEAGUE_NOT_FOUND: 404,
  SELF_TARGET: 400,
  ROOM_NOT_FOUND: 404,
  MEETING_LOOKUP_LIMIT: 429,
  MEETING_ALREADY_JOINED: 409,
  MEETING_PLAN_PAST: 400,
  MEETING_PLAN_CONFLICT: 409,
  MESSAGE_NOT_FOUND: 404,
  MESSAGE_ID_CONFLICT: 409,
  SEQUENCE_OUT_OF_RANGE: 400,
  CHANNEL_NAME_CONFLICT: 409,
  FORBIDDEN: 403,
};
