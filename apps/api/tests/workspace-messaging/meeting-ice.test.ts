import { createHmac, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { issueMeetingIceServers } from "../../src/infrastructure/workspace-messaging/meeting-ice";

describe("meeting TURN credentials", () => {
  const huddleId = randomUUID();
  const userId = randomUUID();
  const now = Date.UTC(2026, 11, 31, 12, 0, 0);
  const joinedAt = new Date(now).toISOString();
  const env = { MEETING_TURN_SECRET: randomUUID(), MEETING_TURN_URLS: "turn:relay.test:3478?transport=udp" };

  it("uses coturn expiry and HMAC, reuses within the minute and rotates on refresh or seat change", () => {
    const issue = (offset: number, seat = joinedAt) => issueMeetingIceServers(huddleId, userId, seat, env, now + offset);
    const initial = issue(0);
    const relay = initial.iceServers[0]!;
    expect(initial.ttlSeconds).toBe(3600);
    expect(relay.username.split(":")[0]).toBe(String(now / 1000 + initial.ttlSeconds));
    expect(relay.credential).toBe(createHmac("sha1", env.MEETING_TURN_SECRET).update(relay.username).digest("base64"));
    expect(issue(59_000)).toEqual({ ...initial, ttlSeconds: 3541 });
    expect(issue(60_000).iceServers).not.toEqual(initial.iceServers);
    expect(issue(0, new Date(now + 1).toISOString()).iceServers).not.toEqual(initial.iceServers);
    expect(JSON.stringify(initial)).not.toContain(userId);
    expect(JSON.stringify(initial)).not.toContain(huddleId);
  });

  it("preserves direct connectivity when the relay settings are incomplete or invalid", () => {
    for (const config of [{}, { ...env, MEETING_TURN_SECRET: " " }, { ...env, MEETING_TURN_URLS: "https://relay.test" }]) {
      expect(issueMeetingIceServers(huddleId, userId, joinedAt, config)).toEqual({ iceServers: [], ttlSeconds: 0 });
    }
  });
});
