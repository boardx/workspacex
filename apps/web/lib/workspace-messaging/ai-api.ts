import { workspaceMessagingAi as AI } from "@repo/contracts";
import type { z } from "zod";
import { apiRequest } from "@/lib/api-client";

const ops = AI.aiOperations;

export type AiRewriteTone = z.infer<typeof AI.AiRewriteTone>;
export type WorkspaceActionItem = z.infer<typeof AI.WorkspaceActionItem>;
export type WorkspaceAiDigest = z.infer<typeof AI.WorkspaceAiDigest>;
export type WorkspaceScheduledMessage = z.infer<typeof AI.WorkspaceScheduledMessage>;
export type WorkspacePoll = z.infer<typeof AI.WorkspacePoll>;
export type SmartReplyOption = z.infer<typeof AI.SmartReplyOption>;

function bindPath(template: string, params: Record<string, string>): string {
  let out = template;
  for (const [key, val] of Object.entries(params)) {
    out = out.replace(`:${key}`, encodeURIComponent(val));
  }
  return out;
}

export async function summarizeRoomWithAi(
  sessionToken: string,
  roomId: string,
  options?: { kind?: "catchup" | "meeting_recap"; notesText?: string; limit?: number },
) {
  const res = await apiRequest<unknown>(bindPath(ops.summarizeRoom.path, { roomId }), {
    method: "POST",
    sessionToken,
    body: { kind: options?.kind ?? "catchup", notesText: options?.notesText, limit: options?.limit },
  });
  return ops.summarizeRoom.out.parse(res);
}

export async function extractRoomActionsWithAi(
  sessionToken: string,
  roomId: string,
  options?: { notesText?: string; persist?: boolean },
) {
  const res = await apiRequest<unknown>(bindPath(ops.extractActions.path, { roomId }), {
    method: "POST",
    sessionToken,
    body: { notesText: options?.notesText, persist: options?.persist ?? true },
  });
  return ops.extractActions.out.parse(res);
}

export async function suggestSmartReplies(sessionToken: string, roomId: string, latestText?: string) {
  const res = await apiRequest<unknown>(bindPath(ops.suggestReplies.path, { roomId }), {
    method: "POST",
    sessionToken,
    body: { latestText },
  });
  return ops.suggestReplies.out.parse(res);
}

export async function rewriteDraftWithAi(sessionToken: string, text: string, tone: AiRewriteTone) {
  const res = await apiRequest<unknown>(ops.rewriteDraft.path, {
    method: "POST",
    sessionToken,
    body: { text, tone },
  });
  return ops.rewriteDraft.out.parse(res);
}

export async function translateMessageWithAi(sessionToken: string, text: string, targetLang: "zh" | "en") {
  const res = await apiRequest<unknown>(ops.translateText.path, {
    method: "POST",
    sessionToken,
    body: { text, targetLang },
  });
  return ops.translateText.out.parse(res);
}

export async function askRoomAiAgent(sessionToken: string, roomId: string, prompt: string) {
  const res = await apiRequest<unknown>(bindPath(ops.askRoomAgent.path, { roomId }), {
    method: "POST",
    sessionToken,
    body: { prompt },
  });
  return ops.askRoomAgent.out.parse(res);
}

export async function listRoomActionItems(sessionToken: string, roomId: string) {
  const res = await apiRequest<unknown>(bindPath(ops.listActionItems.path, { roomId }), { sessionToken });
  return ops.listActionItems.out.parse(res);
}

export async function createRoomActionItem(
  sessionToken: string,
  roomId: string,
  input: { title: string; assigneeUserId?: string | null; dueDate?: string | null; sourceMessageId?: string | null },
) {
  const res = await apiRequest<unknown>(bindPath(ops.createActionItem.path, { roomId }), {
    method: "POST",
    sessionToken,
    body: input,
  });
  return ops.createActionItem.out.parse(res);
}

export async function updateRoomActionItem(
  sessionToken: string,
  roomId: string,
  actionId: string,
  patch: { status?: "open" | "done"; title?: string; assigneeUserId?: string | null; dueDate?: string | null },
) {
  const res = await apiRequest<unknown>(bindPath(ops.updateActionItem.path, { roomId, actionId }), {
    method: "PATCH",
    sessionToken,
    body: patch,
  });
  return ops.updateActionItem.out.parse(res);
}

export async function listScheduledMessages(sessionToken: string, roomId: string) {
  const res = await apiRequest<unknown>(bindPath(ops.listScheduledMessages.path, { roomId }), { sessionToken });
  return ops.listScheduledMessages.out.parse(res);
}

export async function scheduleRoomMessage(sessionToken: string, roomId: string, text: string, sendAt: string) {
  const res = await apiRequest<unknown>(bindPath(ops.scheduleMessage.path, { roomId }), {
    method: "POST",
    sessionToken,
    body: { text, sendAt },
  });
  return ops.scheduleMessage.out.parse(res);
}

export async function cancelScheduledRoomMessage(sessionToken: string, roomId: string, scheduledId: string) {
  const res = await apiRequest<unknown>(bindPath(ops.cancelScheduledMessage.path, { roomId, scheduledId }), {
    method: "DELETE",
    sessionToken,
  });
  return ops.cancelScheduledMessage.out.parse(res);
}

export async function listRoomPolls(sessionToken: string, roomId: string) {
  const res = await apiRequest<unknown>(bindPath(ops.listPolls.path, { roomId }), { sessionToken });
  return ops.listPolls.out.parse(res);
}

export async function createRoomPoll(sessionToken: string, roomId: string, question: string, options: string[]) {
  const res = await apiRequest<unknown>(bindPath(ops.createPoll.path, { roomId }), {
    method: "POST",
    sessionToken,
    body: { question, options },
  });
  return ops.createPoll.out.parse(res);
}

export async function voteInRoomPoll(sessionToken: string, roomId: string, pollId: string, optionId: string) {
  const res = await apiRequest<unknown>(bindPath(ops.votePoll.path, { roomId, pollId }), {
    method: "POST",
    sessionToken,
    body: { optionId },
  });
  return ops.votePoll.out.parse(res);
}

/** Per-room composer draft persistence (seamless Slack parity). */
const DRAFT_KEY_PREFIX = "wsx:msg:draft:";
const STARRED_KEY = "wsx:msg:starred-rooms";

export function readRoomDraft(roomId: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(`${DRAFT_KEY_PREFIX}${roomId}`) ?? "";
  } catch {
    return "";
  }
}

export function writeRoomDraft(roomId: string, text: string): void {
  if (typeof window === "undefined") return;
  try {
    if (!text) window.localStorage.removeItem(`${DRAFT_KEY_PREFIX}${roomId}`);
    else window.localStorage.setItem(`${DRAFT_KEY_PREFIX}${roomId}`, text);
  } catch {
    // ignore quota errors
  }
}

export function readStarredRooms(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STARRED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function writeStarredRooms(roomIds: readonly string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STARRED_KEY, JSON.stringify([...new Set(roomIds)]));
  } catch {
    // ignore quota errors
  }
}

export const STARTER_CHANNEL_TEMPLATES = [
  { name: "general", topic: "全员公告与重要同步", kind: "public_channel" as const },
  { name: "product-design", topic: "产品需求、设计与 3D 白板评审", kind: "public_channel" as const },
  { name: "engineering", topic: "研发协作、发布与技术讨论", kind: "public_channel" as const },
  { name: "ai-agents", topic: "AI Agent 协作与自动化进展", kind: "public_channel" as const },
] as const;
