import type { ThreadCard } from "@/lib/live-chat";
import { growthCopy, type GrowthStep } from "./growth-worksheet";
import type { Locale } from "@/lib/i18n/locale";

const stageKeys = { customer: "G01", loop: "G02", experiment: "G03", review: "G04" } satisfies Record<GrowthStep, string>;

function stagePrefix(step: GrowthStep) {
  return `[${stageKeys[step]}] `;
}

export function growthHandoffTitle(step: GrowthStep, title: string) {
  return stagePrefix(step) + title.trim().replace(/\s+/g, " ").slice(0, 80);
}

export function growthHandoffCards(cards: readonly ThreadCard[], step: GrowthStep) {
  return cards.filter(card => card.visibilityScope === "plenary" && card.title.startsWith(stagePrefix(step)));
}

export function growthHandoffChatHref(projectId: string, threadId: string, agentId?: string) {
  const query = new URLSearchParams({ projectId, thread: threadId });
  if (agentId) query.set("agent", agentId);
  return `/chat?${query}`;
}

export function growthHandoffPrompt(step: GrowthStep, locale: Locale, task: string, location: string, boardTitle?: string, boardUrl?: string) {
  const template = growthCopy(locale).steps[step];
  if (locale === "en") return [
    "Prepare a shared draft for the project team. Use supplied evidence only. Mark unknowns, preserve metric definitions, and do not approve, publish or execute external actions.",
    `Deliverable: ${template.output}. Template: ${template.fields}.`,
    boardTitle && boardUrl ? `Team board: ${boardTitle} (${boardUrl}). The link is context, not evidence that you have read the board.` : "",
    location ? `Workshop location: ${location}.` : "",
    `Team assignment:\n${task}`,
    "End with what a teammate should verify and the next handoff.",
  ].filter(Boolean).join("\n\n");
  return [
    "这是交给项目组的协作草稿。只引用已提供的证据，标注未知，保持指标口径。无需审批、发布或执行外部动作。",
    `阶段成果为「${template.output}」。请按以下模板组织：${template.fields}。`,
    boardTitle && boardUrl ? `共创白板：${boardTitle}（${boardUrl}）。白板链接仅用于定位，不能视作已读取的证据。` : "",
    location ? `现场位置：${location}。` : "",
    `组员交代的工作：\n${task}`,
    "最后写清楚接手人应该核对什么，以及下一步如何交接。",
  ].filter(Boolean).join("\n\n");
}
