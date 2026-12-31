import { createHmac } from "node:crypto";
import { MeetingTurnUrls, type MeetingIceServers } from "@repo/contracts/workspace-messaging";

/** Issue coturn REST credentials only after verifying the current meeting seat.
 * Retries within a minute reuse credentials, without a per-participant cache.
 * Keep the opaque suffix independent of names and raw user / meeting IDs. */
export function issueMeetingIceServers(
  huddleId: string, userId: string, joinedAt: string, env = process.env, now = Date.now(),
): MeetingIceServers {
  const secret = env.MEETING_TURN_SECRET;
  const urls = MeetingTurnUrls.safeParse(env.MEETING_TURN_URLS?.split(",").map(url => url.trim()));
  if (!secret?.trim() || !urls.success) return { iceServers: [], ttlSeconds: 0 };

  const seconds = Math.floor(now / 1000);
  const expiry = seconds - (seconds % 60) + 3600;
  const seat = createHmac("sha256", secret)
    .update(JSON.stringify([huddleId, userId, joinedAt])).digest("base64url").slice(0, 22);
  const username = `${expiry}:${seat}`;
  // coturn's shared-secret protocol specifies base64(HMAC-SHA1(username)).
  const credential = createHmac("sha1", secret).update(username).digest("base64");
  return { iceServers: [{ urls: urls.data, username, credential }], ttlSeconds: expiry - seconds };
}
