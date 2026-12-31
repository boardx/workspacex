import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MeetingGuest, MeetingPlan, operations, WorkspaceMessagingEvent } from "../src/workspace-messaging";

const roomId = "9e5ab274-fa98-4c35-8a03-d66c505bdb4d";
const boardId = "15b49333-e896-4793-bf6f-3afa4c6c658e";
const requestId = "bea748fc-493b-44d5-86a9-2a055cf5d391";

describe("workspace messaging contract", () => {
  it("binds relay requests to a meeting seat and permits only temporary TURN endpoints", () => {
    const op = operations.meetingIceServers;
    const seat = { huddleId: requestId, joinedAt: new Date().toISOString() };
    expect(op.in.parse(seat)).toEqual(seat);
    for (const input of [{ huddleId: requestId }, { ...seat, userId: "host" }, { ...seat, joinedAt: "now" }]) {
      expect(op.in.safeParse(input).success).toBe(false);
    }
    expect(op.out.parse({ iceServers: [], ttlSeconds: 0 }).iceServers).toEqual([]);
    const response = (urls: string[]) => ({
      iceServers: [{ urls, username: randomUUID(), credential: randomUUID() }], ttlSeconds: 3600,
    });
    const relay = response(["turn:relay.test:3478?transport=udp", "turn:[::1]:3478", "turns:relay.test:443?transport=tcp"]);
    expect(op.out.parse(relay)).toEqual(relay);
    for (const uri of ["turns:relay:0", "turn:example.org:70000", "turn:me@relay", "turn://relay", "turn:[]", "turn:host?a", "stun:host"]) {
      expect(op.out.safeParse(response([uri])).success).toBe(false);
    }
    expect(op.out.safeParse({ ...relay, ttlSeconds: 0 }).success).toBe(false);
    expect(op.out.safeParse({ ...relay, secret: randomUUID() }).success).toBe(false);
  });

  it("accepts optional meeting names only at admission and keeps seat identity server-owned", () => {
    const start = { title: "例会", mode: "video", record: false };
    const join = { ...start, roomId, expectedId: requestId };
    for (const [schema, input] of [
      [operations.startInstantMeeting.in, start],
      [operations.startOrJoinHuddle.in, join],
    ] as const) {
      expect(schema.parse(input)).not.toHaveProperty("meetingDisplayName");
      expect(schema.parse({ ...input, meetingDisplayName: "  小李 (产品)  " }).meetingDisplayName).toBe("小李 (产品)");
      for (const meetingDisplayName of [" ", "x".repeat(33), "a\nb", "a\0b", "\u200b", "a\u202eb"]) {
        expect(schema.safeParse({ ...input, meetingDisplayName }).success).toBe(false);
      }
      expect(schema.safeParse({ ...input, meetingDisplayName: "小李", userId: "host" }).success).toBe(false);
    }
    expect(operations.startOrJoinHuddle.in.safeParse({ roomId, mode: "3d", meetingDisplayName: "小李" }).success).toBe(false);
    expect(operations.updateHuddleParticipant.in.safeParse({ roomId, meetingDisplayName: "小李" }).success).toBe(false);
  });

  it("limits host controls to stopping one device for explicit current seats", () => {
    const joinedAt = "2026-12-30T00:00:00.000Z";
    const target = { userId: "participant", joinedAt, version: 0 };
    const moderate = { hostJoinedAt: joinedAt, device: "mic", targets: [target] };
    const patch = { roomId, expectedId: requestId, moderate };
    const schema = operations.updateHuddleParticipant.in;
    expect(schema.parse(patch)).toEqual(patch);
    expect(schema.safeParse({ ...patch, moderate: { ...moderate, device: "camera" } }).success).toBe(true);
    for (const change of [{ enabled: true }, { device: "unmute" }, { device: "screen" }, { targets: [] },
      { targets: [{ ...target, version: -1 }] }, { targets: [{ ...target, joinedAt: undefined }] },
      { targets: [{ ...target, cameraOn: true }] }, { hostJoinedAt: undefined }]) {
      expect(schema.safeParse({ ...patch, moderate: { ...moderate, ...change } }).success).toBe(false);
    }
    for (const extra of [{ muted: false }, { cameraOn: true }, { record: true }, { expectedId: undefined }]) {
      expect(schema.safeParse({ ...patch, ...extra }).success).toBe(false);
    }
  });

  it("allocates instant meeting identifiers server-side and validates titles and invitation UUIDs", () => {
    const input = { mode: "video", title: " 快速会议 2026-12-30 10:15:23 ", record: false };
    const schema = operations.startInstantMeeting.in;
    expect(schema.parse(input).title).toBe(input.title.trim());
    for (const patch of [{ roomId }, { huddleId: requestId }, { orgId: "other" }, { hostUserId: "other" },
      { planId: "bad" }, { mode: "3d" }, { record: undefined }, { title: " " }, { title: "x".repeat(161) }]) {
      expect(schema.safeParse({ ...input, ...patch }).success).toBe(false);
    }
    expect(operations.resolveInstantMeeting.in.safeParse({ code: "123456789" }).success).toBe(true);
    for (const code of ["012345678", "12345678", "1234567890", "123 456 789", 123456789]) {
      expect(operations.resolveInstantMeeting.in.safeParse({ code }).success).toBe(false);
    }
    expect(operations.previewInstantMeeting.in.safeParse({ huddleId: "123456789" }).success).toBe(false);
    const rename = { huddleId: requestId, title: " 新名称 " };
    expect(operations.renameMeeting.in.parse(rename).title).toBe("新名称");
    for (const patch of [{ huddleId: "bad" }, { title: "" }, { title: "x".repeat(161) }, { userId: "other" }]) {
      expect(operations.renameMeeting.in.safeParse({ ...rename, ...patch }).success).toBe(false);
    }
  });

  it("allows personal reservations and keeps admission secrets out of meeting responses", () => {
    const plan = { title: "例会", startsAt: "2027-01-01T14:30:00+08:00", durationMinutes: 45, note: "" };
    const valid = "例会" + randomUUID().slice(0, 6);
    const start = { title: plan.title, mode: "video", record: false };
    const join = { ...start, roomId, expectedId: requestId };
    for (const [schema, input] of [
      [operations.createMeetingPlan.in, plan],
      [operations.startInstantMeeting.in, start],
      [operations.startOrJoinHuddle.in, join],
    ] as const) {
      expect(schema.parse(input)).not.toHaveProperty("password");
      expect(schema.parse({ ...input, password: `  ${valid}  ` }).password).toBe(valid);
      for (const password of ["", "123", "a".repeat(33), "123\u200b4", "12\n34"]) {
        expect(schema.safeParse({ ...input, password }).success).toBe(false);
      }
      expect(schema.safeParse({ ...input, passwordRequired: false }).success).toBe(false);
    }
    const scheduled = { ...start, planId: requestId };
    expect(operations.startInstantMeeting.in.parse(scheduled).planId).toBe(requestId);
    expect(operations.startInstantMeeting.in.safeParse({ ...scheduled, password: "change" }).success).toBe(false);
    const change = { ...plan, planId: requestId };
    expect(operations.updateMeetingPlan.in.parse({ ...change, password: null }).password).toBeNull();
    const output = { ...change, roomId: requestId, createdByUserId: "host", passwordRequired: true, standalone: true };
    expect(MeetingPlan.parse(output)).toEqual(output);
    expect(MeetingPlan.safeParse({ ...output, password: "1234" }).success).toBe(false);
    const meeting = {
      huddleId: requestId, roomId: requestId, mode: "video", title: "例会", startedAt: plan.startsAt,
      active: true, standalone: true, meeting: true, passwordRequired: true,
    };
    expect(MeetingGuest.shape.meeting.parse(meeting)).toEqual(meeting);
    expect(MeetingGuest.shape.meeting.safeParse({ ...meeting, passwordHash: "secret" }).success).toBe(false);
  });

  it("validates room-scoped meeting reservations and forbids caller-supplied identity", () => {
    const plan = { roomId, title: " 评审 ", startsAt: "2027-01-01T14:30:00+08:00", durationMinutes: 45, note: " 方案一 " };
    const schema = operations.createMeetingPlan.in;
    expect(schema.parse(plan)).toMatchObject({ title: "评审", note: "方案一" });
    for (const patch of [{ title: " " }, { startsAt: "14:30" }, { durationMinutes: 0 }, { durationMinutes: 1.2 },
      { note: "x".repeat(501) }, { planId: requestId }, { createdByUserId: "other" }, { orgId: "other" }, { huddleId: requestId }]) {
      expect(schema.safeParse({ ...plan, ...patch }).success).toBe(false);
    }
    expect(operations.updateMeetingPlan.in.safeParse({ ...plan, planId: requestId }).success).toBe(true);
    expect(operations.cancelMeetingPlan.in.safeParse({ planId: "bad" }).success).toBe(false);
    expect(operations.startOrJoinHuddle.in.parse({ roomId, record: false, mode: "video", planId: requestId, createOnly: true }))
      .toMatchObject({ planId: requestId, createOnly: true });
  });

  it("accepts only final speaker text and meeting-relative timestamps from clients", () => {
    const input = { huddleId: requestId, segmentId: "s1", text: " 确认上线 ", startMs: 40, endMs: 120 };
    const schema = operations.appendMeetingSegment.in;
    expect(schema.parse(input).text).toBe("确认上线");
    for (const spoof of [{ orgId: "org" }, { userId: "other" }, { displayName: "冒名" }, { sequence: 3 },
      { text: "  " }, { startMs: -1 }, { endMs: 39 }, { text: "x".repeat(8001) }]) {
      expect(schema.safeParse({ ...input, ...spoof }).success).toBe(false);
    }
    expect(operations.getMeeting.in.parse({ huddleId: requestId, after: "4" }).after).toBe(4);
    expect(operations.updateHuddleParticipant.in.safeParse({ roomId, record: true, userId: "other" }).success).toBe(false);
  });

  it("keeps the caller and organization out of friend and private room mutations", () => {
    for (const operation of [operations.requestFriend, operations.openDirectRoom]) {
      const request = { peerUserId: "u-colleague" };
      expect(operation.in.safeParse(request).success).toBe(true);
      expect(operation.in.safeParse({ ...request, orgId: "org-other" }).success).toBe(false);
      expect(operation.in.safeParse({ ...request, actorUserId: "u-other" }).success).toBe(false);
    }
  });

  it("separates reconnect replay from history paging and rejects empty messages", () => {
    expect(operations.listMessages.in.parse({ roomId, afterSequence: "0" })).toMatchObject({ afterSequence: 0 });
    expect(operations.listMessages.in.safeParse({ roomId, afterSequence: 1, beforeSequence: 9 }).success).toBe(false);
    expect(operations.sendMessage.in.safeParse({ roomId, clientMessageId: requestId, text: "    " }).success).toBe(false);
    expect(operations.sendMessage.in.parse({ roomId, clientMessageId: requestId, text: " 看白板 " }).text).toBe("看白板");
  });

  it("requires a version to accept, decline or withdraw a friend request", () => {
    const request = { relationId: roomId, decision: "accept", expectedVersion: 1 };
    expect(operations.resolveFriendRequest.in.safeParse(request).success).toBe(true);
    expect(operations.resolveFriendRequest.in.safeParse({ ...request, expectedVersion: 0 }).success).toBe(false);
    expect(operations.resolveFriendRequest.in.safeParse({ ...request, decision: "force-accept" }).success).toBe(false);
  });

  it("requires an explicit project board, or a direct room that lets the service choose its board", () => {
    const project = { requestId, projectId: "prj-demo", boardId };
    expect(operations.createCollaborationRoom.in.safeParse(project).success).toBe(true);
    expect(operations.createCollaborationRoom.in.safeParse({ requestId, directRoomId: roomId }).success).toBe(true);
    expect(operations.createCollaborationRoom.in.safeParse({ ...project, directRoomId: roomId }).success).toBe(false);
    expect(operations.joinCollaborationRoom.out.safeParse({
      roomId, boardId, boardRole: "viewer", connectionToken: "short-lived", expiresAt: "2026-12-06T03:00:00Z",
    }).success).toBe(true);
  });

  it("gives 2D and 3D the same room chat history while keeping it outside the private timeline", () => {
    const roomChat = operations.sendCollaborationMessage;
    const message = { roomId, clientMessageId: requestId, text: "请看这块白板" };
    expect(roomChat.in.parse(message)).toEqual(operations.sendMessage.in.parse(message));
    expect(roomChat.path).not.toBe(operations.sendMessage.path);
    expect(operations.listCollaborationMessages.in.parse({ roomId, afterSequence: 2 })).toMatchObject({ afterSequence: 2 });
    expect(WorkspaceMessagingEvent.safeParse({ type: "collaboration-message-committed", roomId, throughSequence: 3 }).success).toBe(true);
  });

  it("announces a committed cursor through realtime without putting message text in the event", () => {
    const event = { type: "message-committed", roomId, throughSequence: 12 };
    expect(WorkspaceMessagingEvent.safeParse(event).success).toBe(true);
    expect(WorkspaceMessagingEvent.safeParse({ ...event, text: "本地正文" }).success).toBe(false);
  });
});
