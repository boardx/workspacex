/** Only the full workspace link can invite a new attendee to an independent meeting. */
export function meetingLink(roomId: string, huddleId: string, standalone = false): string {
  const url = new URL(standalone ? "/workspace/meetings" : "/workspace/messages", window.location.origin);
  url.searchParams.set("room", roomId);
  url.searchParams.set("meeting", huddleId);
  return url.href;
}

export const instantAccess = "仅本组织成员可凭邀请链接加入";
