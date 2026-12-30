import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { hashMeetingPassword, requireMeetingPassword } from "../../src/infrastructure/workspace-messaging/meeting-password";

describe("meeting admission password", () => {
  it("treats only an absent hash as open and rejects malformed records", async () => {
    expect(await hashMeetingPassword(undefined)).toBeNull();
    expect(await hashMeetingPassword(null)).toBeNull();
    await requireMeetingPassword(null, undefined, "open", "member");
    await expect(requireMeetingPassword("", "abcd", "bad", "member")).rejects.toMatchObject({
      reasonCode: "MEETING_PASSWORD_INVALID",
    });
    const password = "春季评审 " + randomUUID().slice(0, 8);
    const hash = await hashMeetingPassword(password);
    expect(hash).toBeTruthy();
    expect(hash).not.toContain(password);
    expect(await hashMeetingPassword(password)).not.toBe(hash);
    await expect(requireMeetingPassword(hash, undefined, "room", "member")).rejects.toMatchObject({
      reasonCode: "MEETING_PASSWORD_REQUIRED",
    });
    await requireMeetingPassword(hash, password, "room", "member");
  });

  it("limits failed entries per meeting and principal, including simultaneous requests", async () => {
    const valid = randomUUID().slice(0, 16);
    const hash = await hashMeetingPassword(valid);
    const join = (id = "private", user = "guest-ip:test", password = valid) =>
      requireMeetingPassword(hash, password, id, user);
    for (let i = 0; i < 6; i++) await join();
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => join("private", "guest-ip:test", "wrong")));
    expect(results.filter(r => r.status === "rejected" && r.reason.reasonCode === "MEETING_PASSWORD_INVALID")).toHaveLength(5);
    await expect(join()).rejects.toMatchObject({ reasonCode: "MEETING_PASSWORD_THROTTLED" });
    await join("other");
    await join("private", "another-user");
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 60_001);
    try {
      await join();
    } finally {
      clock.mockRestore();
    }
  });
});
