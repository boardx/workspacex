import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { operations } from "@repo/contracts/workspace-messaging";
import { joinMeeting } from "@/lib/workspace-messaging/meeting-api";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest: request }));

const id = "53775e6a-f4b7-4024-a07e-2fd09ce04058";
const password = "会议" + randomUUID().slice(0, 6);
const start = { title: "产品讨论", mode: "video", record: false, createOnly: true } as const;
const live = {
  title: start.title, mode: start.mode, participants: [], active: true, startedByUserId: "host",
  startedAt: new Date().toISOString(), huddleId: id, roomId: id, roomName: "会议", meeting: true, standalone: true,
};

beforeEach(() => { request.mockReset().mockResolvedValue(live); });

it("starts a personal plan through the independent endpoint without resending its password", async () => {
  request.mockResolvedValueOnce({ ...live, planId: id, passwordRequired: true });
  const meeting = await joinMeeting("signed-in", "", { ...start, planId: id });
  expect(request).toHaveBeenCalledWith(operations.startInstantMeeting.path, {
    sessionToken: "signed-in", method: "POST", body: { title: start.title, mode: start.mode, record: false, planId: id },
  });
  expect(meeting).toMatchObject({ planId: id, passwordRequired: true });
  expect(meeting).not.toHaveProperty("password");
});

it("sends an optional password in the request body for a quick meeting, never in its URL", async () => {
  await joinMeeting("signed-in", "", { ...start, password: `  ${password}  ` });
  expect(request).toHaveBeenCalledWith(operations.startInstantMeeting.path, {
    sessionToken: "signed-in", method: "POST", body: { title: start.title, mode: start.mode, record: false, password },
  });
  await joinMeeting("signed-in", "", start);
  expect(request.mock.calls[1]?.[1].body).not.toHaveProperty("password");
});

it("keeps the exact meeting ID when admitting an attendee with a password", async () => {
  const input = { expectedId: id, mode: "audio", password, record: false } as const;
  await joinMeeting("signed-in", id, input);
  expect(request).toHaveBeenCalledWith(operations.startOrJoinHuddle.path.replace(":roomId", id), {
    sessionToken: "signed-in", method: "POST", body: input,
  });
});

it("opts in to distributed audio only on supported instant meetings", async () => {
  const voice = { ...start, mode: "audio", distributedVoice: true } as const;
  request.mockResolvedValueOnce({ ...live, mode: "audio", distributedVoice: true });
  const result = await joinMeeting("host", "", voice);
  expect(result.distributedVoice).toBe(true);
  expect(request).toHaveBeenCalledWith(operations.startInstantMeeting.path, expect.objectContaining({
    body: { mode: "audio", record: false, distributedVoice: true, title: start.title },
  }));
  for (const conflict of [{ record: true }, { planId: id }, { avatarV2: true }]) {
    await expect(joinMeeting("host", "", { ...voice, ...conflict } as typeof voice)).rejects.toThrow();
  }
  expect(request).toHaveBeenCalledTimes(1);
});

it("keeps distributed video explicit, independent and unrecorded", async () => {
  const video = { ...start, distributedVoice: true } as const;
  request.mockResolvedValueOnce({ ...live, distributedVoice: true });
  expect(await joinMeeting("host", "", video)).toMatchObject({ distributedVoice: true, mode: "video" });
  expect(request.mock.calls[0]?.[1].body).toEqual({
    mode: "video", record: false, distributedVoice: true, title: start.title,
  });
  for (const conflict of [{ record: true }, { planId: id }, { avatarV2: true }]) {
    await expect(joinMeeting("host", "", { ...video, ...conflict } as typeof video)).rejects.toThrow();
    expect(operations.startOrJoinHuddle.in.safeParse({
      roomId: id, expectedId: id, mode: "video", record: false, distributedVoice: true, ...conflict,
    }).success).toBe(false);
  }
  expect(request).toHaveBeenCalledTimes(1);
});
