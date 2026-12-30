import { randomBytes, randomUUID } from "node:crypto";
import { MEETING_GUEST_USER_PREFIX, MeetingGuest, type HuddleSession } from "@repo/contracts/workspace-messaging";
import { toOrgId } from "../../domain/org-id";
import type { Principal } from "../../domain/principal";
import { WorkspaceMessagingError } from "./messaging";

// Guest credentials are opaque, process-local capabilities. They are never
// account sessions, and a meeting ending on this process invalidates them.
const PREFIX = "mg_guest_";
const PREVIEW_MS = 10 * 60_000;
const preview = MeetingGuest.shape.meeting.strip();
export const isMeetingGuestToken = (token: string) => token.startsWith(PREFIX);
export type GuestSeat = Principal & { readonly guestMeetingId: string; readonly displayName: string };
export function guestSeat(actor: Principal): GuestSeat | undefined {
  return "guestMeetingId" in actor ? actor as GuestSeat : undefined;
}

interface Pass {
  readonly principal: GuestSeat;
  readonly peer: string;
  readonly expires: number;
  readonly timer: NodeJS.Timeout;
  state: "preview" | "joining" | "active";
}

export class MeetingGuests {
  private readonly passes = new Map<string, Pass>();
  private readonly byUser = new Map<string, string>();

  issue(meeting: HuddleSession, peer: string): MeetingGuest {
    if (!meeting.active || !meeting.meeting || !meeting.standalone || meeting.roomId !== meeting.huddleId) {
      throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
    }
    if (this.passes.size >= 20_000) throw new WorkspaceMessagingError("MEETING_LOOKUP_LIMIT");
    const token = PREFIX + randomBytes(32).toString("base64url");
    const id = randomUUID();
    const userId = MEETING_GUEST_USER_PREFIX + id;
    const displayName = "访客 " + id.slice(0, 4).toUpperCase();
    // An isolated signaling namespace. No organization or membership is created.
    const principal = { userId, displayName, guestMeetingId: meeting.huddleId, orgId: toOrgId("guest-" + meeting.huddleId) };
    this.passes.set(token, {
      principal, peer, state: "preview", expires: Date.now() + PREVIEW_MS,
      timer: setTimeout(() => this.revoke(userId), PREVIEW_MS).unref(),
    });
    this.byUser.set(userId, token);
    return { token, userId, displayName, meeting: preview.parse(meeting) };
  }

  // Claim synchronously, before dispatch. Concurrent requests cannot redeem
  // the same invitation preview twice. A failed join never grants seat access.
  resolve(token: string, action: "join" | "seat", id?: string): GuestSeat | undefined {
    const pass = this.passes.get(token);
    if (!pass || (id !== undefined && id !== pass.principal.guestMeetingId)) return;
    if (action === "join") {
      if (pass.state !== "preview" || Date.now() >= pass.expires) return;
      pass.state = "joining";
    } else if (pass.state !== "active") return;
    return pass.principal;
  }

  // Reissuing a preview must not reset the password budget. The source address
  // is set by the trusted ingress and never becomes part of the guest identity.
  passwordKey(userId: string) {
    const token = this.byUser.get(userId);
    const pass = token && this.passes.get(token);
    if (!pass || pass.state !== "joining" || Date.now() >= pass.expires) {
      throw new WorkspaceMessagingError("ROOM_NOT_FOUND");
    }
    return "guest-ip:" + pass.peer;
  }

  retryPassword(userId: string) {
    const token = this.byUser.get(userId);
    const pass = token && this.passes.get(token);
    if (pass && pass.state === "joining") pass.state = "preview";
  }

  admitted(userId: string) {
    const token = this.byUser.get(userId);
    const pass = token && this.passes.get(token);
    if (!pass || pass.state !== "joining") return;
    clearTimeout(pass.timer);
    pass.state = "active";
  }

  revoke(userId: string) {
    const token = this.byUser.get(userId);
    if (!token) return;
    clearTimeout(this.passes.get(token)?.timer);
    this.passes.delete(token);
    this.byUser.delete(userId);
  }
}
