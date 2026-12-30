import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { WorkspaceMessagingError } from "../../application/workspace-messaging/messaging";

const derive = promisify(scrypt);
const keyBytes = 32;

export async function hashMeetingPassword(password: string | null | undefined): Promise<string | null> {
  if (password == null) return null;
  const salt = randomBytes(16);
  const key = await derive(password, salt, keyBytes) as Buffer;
  return `scrypt-v1:${salt.toString("hex")}:${key.toString("hex")}`;
}

// Keep the same budget when a guest requests a fresh preview token. The
// caller supplies a trusted IP key for guests and an account ID for members.
// Like the meeting registry, these counters are scoped to this API process.
const failures = new Map<string, { expires: number; count: number }>();
const maxKeys = 20_000;

export async function requireMeetingPassword(
  hash: string | null,
  password: string | null | undefined,
  meetingId: string,
  userId: string,
): Promise<void> {
  if (hash === null) return;
  if (!password) throw new WorkspaceMessagingError("MEETING_PASSWORD_REQUIRED");
  const id = JSON.stringify([meetingId, userId]);
  const now = Date.now();
  let budget = failures.get(id);
  if (!budget || budget.expires <= now) {
    failures.delete(id);
    if (failures.size >= maxKeys) failures.delete(failures.keys().next().value!);
    budget = { expires: now + 60_000, count: 0 };
    failures.set(id, budget);
  }
  if (budget.count >= 5) throw new WorkspaceMessagingError("MEETING_PASSWORD_THROTTLED");
  // Reserve before awaiting the KDF. Successful admissions refund their slot
  // so multiple attendees on one guest network can join the same meeting.
  budget.count++;
  const parts = /^scrypt-v1:([0-9a-f]{32}):([0-9a-f]{64})$/.exec(hash);
  if (!parts) throw new WorkspaceMessagingError("MEETING_PASSWORD_INVALID");
  const key = await derive(password, Buffer.from(parts[1]!, "hex"), keyBytes) as Buffer;
  if (!timingSafeEqual(key, Buffer.from(parts[2]!, "hex"))) {
    throw new WorkspaceMessagingError("MEETING_PASSWORD_INVALID");
  }
  if (--budget.count === 0 && failures.get(id) === budget) failures.delete(id);
}
