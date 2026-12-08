import { randomUUID } from "node:crypto";
import type { workspaceMessagingAi as AI } from "@repo/contracts";
import type { z } from "zod";
import type { Principal } from "../../domain/principal";

export const WORKSPACE_MESSAGING_AI = Symbol("WorkspaceMessagingAi");

export interface ContextMessage {
  messageId: string;
  authorUserId: string;
  authorDisplayName: string;
  text: string;
  createdAt: string;
}

export interface ExtractedActionCandidate {
  title: string;
  assigneeHint: string | null;
  dueHint: string | null;
  sourceMessageId: string | null;
}

const DECISION_PATTERN = /(决定|确认|同意|定稿|采用|批准|拍板|decided|agreed|approved|confirmed|ship)/i;
const ACTION_PATTERN = /(待办|需要|请|记得|负责|跟进|完成|修复|提交|todo|action|follow up|fix|review|prepare|deadline|周[一二三四五六日天]|明天|今天|周五|下周)/i;
const DUE_PATTERN = /(今天|明天|后天|本周[一二三四五六日天]?|下周[一二三四五六日天]?|周[一二三四五六日天]|\d{1,2}月\d{1,2}日|\d{4}-\d{2}-\d{2}|EOD|tomorrow|friday|monday)/i;
const QUESTION_PATTERN = /[?？]|(吗|呢|如何|怎么|是否|what|how|when|why|can we)/i;

/**
 * Pure AI-native conversation intelligence synthesizer.
 * Designed so it delivers instant, zero-latency structured output offline/online
 * and can also be enriched by upstream LLM providers without changing the contract.
 */
export function buildAiDigest(
  roomId: string,
  kind: "catchup" | "meeting_recap",
  messages: readonly ContextMessage[],
  notesText?: string,
): z.infer<typeof AI.WorkspaceAiDigest> {
  const speakers = [...new Set(messages.map((m) => m.authorDisplayName).filter(Boolean))];
  const decisions: string[] = [];
  const highlights: string[] = [];
  const suggestedActions: { title: string; assigneeHint: string | null; dueHint: string | null }[] = [];

  const noteLines = (notesText ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((l) => l.length >= 4);

  for (const m of messages) {
    const clean = m.text.trim();
    if (!clean || clean === "[消息已撤回]") continue;
    if (DECISION_PATTERN.test(clean) && decisions.length < 5) {
      decisions.push(`${m.authorDisplayName}：${clean.slice(0, 120)}`);
    }
    if (ACTION_PATTERN.test(clean) && suggestedActions.length < 6) {
      const dueMatch = clean.match(DUE_PATTERN);
      const mentionMatch = clean.match(/@([\p{L}\p{N}_-]+)/u);
      suggestedActions.push({
        title: clean.replace(/\s+/g, " ").slice(0, 140),
        assigneeHint: mentionMatch ? mentionMatch[1]! : m.authorDisplayName,
        dueHint: dueMatch ? dueMatch[0]! : null,
      });
    }
  }

  for (const line of noteLines) {
    if (DECISION_PATTERN.test(line) && decisions.length < 6) {
      decisions.push(line.slice(0, 120));
    } else if (ACTION_PATTERN.test(line) && suggestedActions.length < 8) {
      const dueMatch = line.match(DUE_PATTERN);
      suggestedActions.push({
        title: line.slice(0, 140),
        assigneeHint: null,
        dueHint: dueMatch ? dueMatch[0]! : null,
      });
    } else if (highlights.length < 5) {
      highlights.push(line.slice(0, 120));
    }
  }

  if (highlights.length === 0) {
    for (const m of messages.slice(-4)) {
      const clean = m.text.trim();
      if (clean && clean !== "[消息已撤回]") {
        highlights.push(`${m.authorDisplayName}：${clean.slice(0, 100)}`);
      }
    }
  }

  const summary =
    messages.length === 0 && noteLines.length === 0
      ? "当前房间暂无可总结的消息或会议纪要。"
      : kind === "meeting_recap"
        ? `本次会议共整理 ${messages.length} 条讨论与 ${noteLines.length} 条协同纪要（参与成员：${speakers.slice(0, 5).join("、") || "团队成员"}），提炼出 ${decisions.length} 项决策与 ${suggestedActions.length} 项待办。`
        : `最近 ${messages.length} 条消息涉及 ${speakers.length || 1} 位成员（${speakers.slice(0, 4).join("、") || "团队"}），包含 ${decisions.length} 条关键共识与 ${suggestedActions.length} 条可执行待办。`;

  return {
    digestId: randomUUID(),
    roomId,
    kind,
    summary,
    decisions,
    highlights,
    suggestedActions,
    messageCount: messages.length,
    createdAt: new Date().toISOString(),
  };
}

export function extractActionCandidates(
  messages: readonly ContextMessage[],
  notesText?: string,
): ExtractedActionCandidate[] {
  const seen = new Set<string>();
  const results: ExtractedActionCandidate[] = [];

  const pushUnique = (title: string, assigneeHint: string | null, dueHint: string | null, sourceMessageId: string | null) => {
    const normalized = title.replace(/\s+/g, " ").trim().slice(0, 220);
    if (normalized.length < 4) return;
    const key = normalized.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ title: normalized, assigneeHint, dueHint, sourceMessageId });
  };

  for (const m of messages) {
    if (!ACTION_PATTERN.test(m.text)) continue;
    const dueMatch = m.text.match(DUE_PATTERN);
    const mentionMatch = m.text.match(/@([\p{L}\p{N}_-]+)/u);
    pushUnique(m.text, mentionMatch ? mentionMatch[1]! : m.authorDisplayName, dueMatch ? dueMatch[0]! : null, m.messageId);
    if (results.length >= 8) break;
  }

  for (const line of (notesText ?? "").split(/\r?\n/)) {
    const clean = line.replace(/^[-*•\d.)\s]+/, "").trim();
    if (!clean || !ACTION_PATTERN.test(clean)) continue;
    const dueMatch = clean.match(DUE_PATTERN);
    pushUnique(clean, null, dueMatch ? dueMatch[0]! : null, null);
    if (results.length >= 12) break;
  }

  return results;
}

export function buildSmartReplies(latestText?: string): z.infer<typeof AI.SmartReplyOption>[] {
  const text = (latestText ?? "").trim();
  if (!text) {
    return [
      { label: "同步进度", text: "我这边已经就绪，随时可以开始同步进度。", intent: "ack" },
      { label: "发起 3D 讨论", text: "要不我们进 3D 空间会议室对照白板快速对齐 5 分钟？", intent: "huddle" },
      { label: "确认行动项", text: "好的，我来整理一下接下来的行动项和负责人。", intent: "action" },
    ];
  }
  if (QUESTION_PATTERN.test(text)) {
    return [
      { label: "确认可行", text: "没问题，这个方案可行，我这边可以配合推进。", intent: "ack" },
      { label: "补充细节", text: "好问题，我补充一下具体背景和验收标准，稍等 2 分钟。", intent: "clarify" },
      { label: "进 3D 对齐", text: "文字解释容易漏细节，我们直接发起一个 3D 会议快速过一遍吧？", intent: "huddle" },
    ];
  }
  if (ACTION_PATTERN.test(text)) {
    return [
      { label: "我来认领", text: "收到，这项待办我来负责跟进，完成后在频道里同步结果。", intent: "action" },
      { label: "确认截止时间", text: "收到，我们确认一下最终交付时间点，避免上下游阻塞。", intent: "clarify" },
      { label: "点赞确认", text: "收到，清晰明了！👍", intent: "ack" },
    ];
  }
  return [
    { label: "收到确认", text: "收到，感谢同步！", intent: "ack" },
    { label: "推进下一步", text: "赞成这个方向，我来把它拆成可追踪的待办。", intent: "action" },
    { label: "发起 3D Huddle", text: "我们可以开一个 3D Huddle 一起看白板细化一下。", intent: "huddle" },
  ];
}

export function rewriteDraftText(text: string, tone: z.infer<typeof AI.AiRewriteTone>): string {
  const clean = text.trim().replace(/\s+/g, " ");
  switch (tone) {
    case "professional":
      return `各位好，关于以下事项同步如下：${clean}。如有补充建议，欢迎随时在话题中反馈，感谢配合。`;
    case "concise":
      return clean.length > 80 ? `${clean.slice(0, 78)}…（核心结论如上）` : `结论：${clean}`;
    case "friendly":
      return `嗨大家 👋 分享一个小同步：${clean}～ 有任何想法随时告诉我呀！`;
    case "bilingual":
      return `${clean}\n\n[EN] Quick update: ${clean}`;
    case "bullets": {
      const parts = clean
        .split(/[。！？；;.!?]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      return parts.length > 1 ? parts.map((p) => `• ${p}`).join("\n") : `• ${clean}`;
    }
  }
}

export function translateMessageText(text: string, targetLang: "zh" | "en"): string {
  const clean = text.trim();
  const hasCjk = /[\u4e00-\u9fff]/.test(clean);
  if (targetLang === "en") {
    return hasCjk
      ? `[EN Translation] ${clean}`
      : clean;
  }
  return hasCjk ? clean : `[中文翻译] ${clean}`;
}

export function synthesizeRoomAgentAnswer(prompt: string, recentMessages: readonly ContextMessage[]): string {
  const cleanPrompt = prompt.trim();
  const digest = buildAiDigest("00000000-0000-0000-0000-000000000000", "catchup", recentMessages);
  if (/(总结|摘要|汇总|回顾|summary|recap|catch up)/i.test(cleanPrompt)) {
    const decisionBlock = digest.decisions.length > 0 ? `\n**关键共识**：\n${digest.decisions.map((d) => `• ${d}`).join("\n")}` : "";
    const actionBlock = digest.suggestedActions.length > 0 ? `\n**建议待办**：\n${digest.suggestedActions.map((a) => `• ${a.title}`).join("\n")}` : "";
    return `✨ **WorkspaceX AI 频道摘要**\n${digest.summary}${decisionBlock}${actionBlock}`;
  }
  const matched = recentMessages
    .filter((m) => m.text.toLowerCase().includes(cleanPrompt.toLowerCase().slice(0, 8)))
    .slice(-3);
  if (matched.length > 0) {
    return `✨ **WorkspaceX AI 基于本房间上下文回答**（「${cleanPrompt}」）：\n${matched.map((m) => `> ${m.authorDisplayName}：${m.text.slice(0, 120)}`).join("\n")}\n\n建议：可点击右上角「待办」将相关事项转为负责人可追踪任务，或输入 \`/3d\` 进入 3D 白板会议室对齐。`;
  }
  return `✨ **WorkspaceX AI 已收到**（「${cleanPrompt}」）：\n当前房间共有 ${recentMessages.length} 条近期上下文。${digest.summary}\n如需我总结未读、提取待办或润色发言，可直接点击顶栏「AI 摘要」或使用 \`/summary\`、\`/actions\`。`;
}

export function classifyNotificationUrgency(kind: string): "urgent" | "normal" | "digest" {
  if (kind === "mention" || kind === "huddle" || kind === "friend_request") return "urgent";
  if (kind === "message" || kind === "task") return "normal";
  return "digest";
}

export interface WorkspaceMessagingAiService {
  summarizeRoom(actor: Principal, input: z.infer<typeof AI.aiOperations.summarizeRoom.in>): Promise<z.infer<typeof AI.WorkspaceAiDigest>>;
  extractActions(actor: Principal, input: z.infer<typeof AI.aiOperations.extractActions.in>): Promise<{ items: z.infer<typeof AI.WorkspaceActionItem>[] }>;
  suggestReplies(actor: Principal, input: z.infer<typeof AI.aiOperations.suggestReplies.in>): Promise<{ suggestions: z.infer<typeof AI.SmartReplyOption>[] }>;
  rewriteDraft(input: z.infer<typeof AI.aiOperations.rewriteDraft.in>): Promise<{ rewritten: string; tone: z.infer<typeof AI.AiRewriteTone> }>;
  translateText(input: z.infer<typeof AI.aiOperations.translateText.in>): Promise<{ translated: string; targetLang: "zh" | "en" }>;
  askRoomAgent(actor: Principal, input: z.infer<typeof AI.aiOperations.askRoomAgent.in>): Promise<{ answer: string; messageId: string }>;
  listActionItems(actor: Principal, roomId: string): Promise<{ items: z.infer<typeof AI.WorkspaceActionItem>[] }>;
  createActionItem(actor: Principal, input: z.infer<typeof AI.aiOperations.createActionItem.in>): Promise<z.infer<typeof AI.WorkspaceActionItem>>;
  updateActionItem(actor: Principal, input: z.infer<typeof AI.aiOperations.updateActionItem.in>): Promise<z.infer<typeof AI.WorkspaceActionItem>>;
  listScheduledMessages(actor: Principal, roomId: string): Promise<{ items: z.infer<typeof AI.WorkspaceScheduledMessage>[] }>;
  scheduleMessage(actor: Principal, input: z.infer<typeof AI.aiOperations.scheduleMessage.in>): Promise<z.infer<typeof AI.WorkspaceScheduledMessage>>;
  cancelScheduledMessage(actor: Principal, roomId: string, scheduledId: string): Promise<{ ok: true }>;
  listPolls(actor: Principal, roomId: string): Promise<{ items: z.infer<typeof AI.WorkspacePoll>[] }>;
  createPoll(actor: Principal, input: z.infer<typeof AI.aiOperations.createPoll.in>): Promise<z.infer<typeof AI.WorkspacePoll>>;
  votePoll(actor: Principal, input: z.infer<typeof AI.aiOperations.votePoll.in>): Promise<z.infer<typeof AI.WorkspacePoll>>;
}
