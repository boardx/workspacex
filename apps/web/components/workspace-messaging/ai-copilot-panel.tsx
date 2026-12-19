"use client";

import * as React from "react";
import { BarChart3, BrainCircuit, CheckCircle2, Circle, Keyboard, ListTodo, Plus, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/provider";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";
import type {
  WorkspaceActionItem,
  WorkspaceAiDigest,
  WorkspacePoll,
} from "@/lib/workspace-messaging/ai-api";

export type AiPanelTab = "digest" | "actions" | "polls" | "shortcuts";

export const AiCopilotPanel = React.memo(function AiCopilotPanel({
  activeTab,
  onTabChange,
  digest,
  digestLoading,
  actionItems,
  polls,
  selfUserId,
  onGenerateDigest,
  onExtractActions,
  onCreateAction,
  onToggleAction,
  onJumpToMessage,
  onCreatePoll,
  onVotePoll,
  onClose,
}: {
  activeTab: AiPanelTab;
  onTabChange: (tab: AiPanelTab) => void;
  digest: WorkspaceAiDigest | null;
  digestLoading: boolean;
  actionItems: readonly WorkspaceActionItem[];
  polls: readonly WorkspacePoll[];
  selfUserId: string;
  onGenerateDigest: () => Promise<void>;
  onExtractActions: () => Promise<void>;
  onCreateAction: (title: string, dueDate?: string) => Promise<void>;
  onToggleAction: (actionId: string, nextStatus: "open" | "done") => Promise<void>;
  onJumpToMessage: (messageId: string) => void;
  onCreatePoll: (question: string, options: string[]) => Promise<void>;
  onVotePoll: (pollId: string, optionId: string) => Promise<void>;
  onClose: () => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [newTaskTitle, setNewTaskTitle] = React.useState("");
  const [newTaskDue, setNewTaskDue] = React.useState("");
  const [taskFilter, setTaskFilter] = React.useState<"all" | "open" | "done">("open");
  const [pollQuestion, setPollQuestion] = React.useState("");
  const [pollOptionsText, setPollOptionsText] = React.useState(() => (isZh ? "方案 A\n方案 B" : "Option A\nOption B"));
  const [showPollForm, setShowPollForm] = React.useState(false);
  const [distilling, setDistilling] = React.useState(false);
  const [distilledCount, setDistilledCount] = React.useState<number | null>(null);

  const visibleActions = React.useMemo(
    () => actionItems.filter((a) => (taskFilter === "all" ? true : a.status === taskFilter)),
    [actionItems, taskFilter],
  );

  return (
    <aside
      aria-label={isZh ? "WorkspaceX AI 协作副驾" : "WorkspaceX AI Copilot"}
      data-testid="messaging-ai-copilot-panel"
      className="flex h-full w-full flex-col border-l border-border bg-panel md:w-80 lg:w-96"
    >
      <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Sparkles className="h-4 w-4 text-primary" aria-hidden />
          <span>{isZh ? "AI 协作副驾" : "AI Copilot"}</span>
        </div>
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onClose} aria-label={isZh ? "关闭 AI 副驾" : "Close AI Copilot"}>
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="flex shrink-0 gap-1 border-b border-border px-3 py-2">
        {([
          { id: "digest", label: isZh ? "摘要" : "Digest", icon: Sparkles },
          { id: "actions", label: isZh ? `待办 (${actionItems.filter((a) => a.status === "open").length})` : `Tasks (${actionItems.filter((a) => a.status === "open").length})`, icon: ListTodo },
          { id: "polls", label: isZh ? `投票 (${polls.length})` : `Polls (${polls.length})`, icon: BarChart3 },
          { id: "shortcuts", label: isZh ? "快捷键" : "Keys", icon: Keyboard },
        ] as const).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors",
                activeTab === t.id
                  ? "bg-primary font-medium text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {activeTab === "digest" && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                className="flex-1 gap-1.5 text-xs"
                disabled={digestLoading}
                onClick={() => void onGenerateDigest()}
                data-testid="ai-generate-digest-btn"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {digestLoading ? (isZh ? "AI 分析中…" : "Analyzing…") : (isZh ? "一键总结本频道" : "Summarize Channel")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs"
                disabled={digestLoading}
                onClick={() => void onExtractActions()}
              >
                {isZh ? "提取待办" : "Extract Tasks"}
              </Button>
            </div>

            {digest ? (
              <div className="space-y-3 rounded-xl border border-border bg-card p-3.5 text-xs">
                <div>
                  <p className="font-semibold text-foreground">{isZh ? "核心摘要" : "Executive Summary"}</p>
                  <p className="mt-1 leading-relaxed text-muted-foreground">{digest.summary}</p>
                </div>

                {digest.decisions.length > 0 && (
                  <div>
                    <p className="font-semibold text-foreground">{isZh ? `已达成共识 (${digest.decisions.length})` : `Consensus (${digest.decisions.length})`}</p>
                    <ul className="mt-1 space-y-1 text-muted-foreground">
                      {digest.decisions.map((d, i) => (
                        <li key={i} className="rounded bg-muted/50 px-2 py-1">• {d}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {digest.highlights.length > 0 && (
                  <div>
                    <p className="font-semibold text-foreground">{isZh ? "讨论要点" : "Highlights"}</p>
                    <ul className="mt-1 space-y-1 text-muted-foreground">
                      {digest.highlights.map((h, i) => (
                        <li key={i}>• {h}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {digest.suggestedActions.length > 0 && (
                  <div>
                    <p className="font-semibold text-foreground">{isZh ? `识别到的行动项 (${digest.suggestedActions.length})` : `Suggested Actions (${digest.suggestedActions.length})`}</p>
                    <ul className="mt-1 space-y-1.5">
                      {digest.suggestedActions.map((a, i) => (
                        <li key={i} className="flex items-start justify-between gap-2 rounded-md border border-border px-2 py-1.5">
                          <span className="min-w-0 flex-1 text-foreground">{a.title}</span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 shrink-0 px-2 text-[11px]"
                            onClick={() => void onCreateAction(a.title, a.dueHint ?? undefined)}
                          >
                            {isZh ? "+ 入库" : "+ Add"}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="messaging-digest-distill-brain"
                  disabled={distilling}
                  onClick={() => {
                    setDistilling(true);
                    const combined = [digest.summary, ...digest.decisions, ...digest.highlights].filter(Boolean).join("\n");
                    void distillModuleInsightsToBrain({
                      sourceKind: "chat_message",
                      sourceRef: `channel-digest-${Date.now()}`,
                      sourceTitle: isZh ? "团队频道共识摘要" : "Channel Consensus Digest",
                      text: combined,
                    })
                      .then((res) => {
                        if (res.ok) setDistilledCount(res.claimsWritten);
                      })
                      .finally(() => setDistilling(false));
                  }}
                  className="w-full gap-1.5 text-xs"
                >
                  <BrainCircuit className="h-3.5 w-3.5" aria-hidden />
                  {distilling
                    ? (isZh ? "沉淀中…" : "Saving…")
                    : distilledCount !== null
                      ? (isZh ? `已沉淀 ${distilledCount} 条共识至大脑` : `Saved ${distilledCount} to Brain`)
                      : (isZh ? "沉淀频道共识至知识大脑" : "Save Consensus to Brain")}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {isZh
                  ? "点击「一键总结本频道」，AI 会自动提炼未读讨论的核心结论、决策与行动项，帮你 10 秒快速跟上进度。"
                  : "Click Summarize Channel to distill unread discussions into key decisions, highlights, and action items."}
              </p>
            )}
          </div>
        )}

        {activeTab === "actions" && (
          <div className="space-y-3">
            <form
              className="space-y-2 rounded-lg border border-border bg-card p-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTaskTitle.trim()) return;
                void onCreateAction(newTaskTitle.trim(), newTaskDue.trim() || undefined).then(() => {
                  setNewTaskTitle("");
                  setNewTaskDue("");
                });
              }}
            >
              <Input
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder={isZh ? "新增频道待办事项…" : "Add channel action item…"}
                className="h-8 text-xs"
              />
              <div className="flex gap-1.5">
                <Input
                  value={newTaskDue}
                  onChange={(e) => setNewTaskDue(e.target.value)}
                  placeholder={isZh ? "截止时间（如：周五 / 12-15）" : "Due date (e.g. Friday / 12-15)"}
                  className="h-7 flex-1 text-xs"
                />
                <Button type="submit" size="sm" className="h-7 gap-1 text-xs" disabled={!newTaskTitle.trim()}>
                  <Plus className="h-3 w-3" />{isZh ? "添加" : "Add"}
                </Button>
              </div>
            </form>

            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1">
                {(["open", "done", "all"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTaskFilter(f)}
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] transition-colors",
                      taskFilter === f ? "bg-secondary font-medium text-foreground" : "text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {f === "open" ? (isZh ? "进行中" : "Open") : f === "done" ? (isZh ? "已完成" : "Done") : (isZh ? "全部" : "All")}
                  </button>
                ))}
              </div>
              <Button type="button" size="sm" variant="ghost" className="h-6 gap-1 px-2 text-[11px]" onClick={() => void onExtractActions()}>
                <Sparkles className="h-3 w-3" />{isZh ? "AI 提取" : "AI Extract"}
              </Button>
            </div>

            {visibleActions.length === 0 ? (
              <p className="text-xs text-muted-foreground">{isZh ? "暂无匹配待办。可手动添加，或让 AI 从聊天记录中自动提取。" : "No matching action items. Add manually or extract with AI."}</p>
            ) : (
              <ul className="space-y-1.5">
                {visibleActions.map((item) => (
                  <li key={item.actionId} className="flex items-start gap-2 rounded-lg border border-border bg-card p-2.5 text-xs">
                    <button
                      type="button"
                      aria-label={item.status === "done" ? (isZh ? "标记为未完成" : "Mark open") : (isZh ? "标记为已完成" : "Mark done")}
                      onClick={() => void onToggleAction(item.actionId, item.status === "done" ? "open" : "done")}
                      className="mt-0.5 shrink-0 text-primary transition-colors hover:text-primary/80"
                    >
                      {item.status === "done" ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Circle className="h-4 w-4" />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={cn("break-words font-medium", item.status === "done" && "line-through text-muted-foreground")}>
                        {item.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground">
                        {item.aiGenerated && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">{isZh ? "AI 提取" : "AI Extracted"}</span>}
                        {item.dueDate && <span>{isZh ? `截止：${item.dueDate}` : `Due: ${item.dueDate}`}</span>}
                        {item.sourceMessageId && (
                          <button
                            type="button"
                            className="text-primary transition-colors hover:underline"
                            onClick={() => onJumpToMessage(item.sourceMessageId!)}
                          >
                            {isZh ? "定位原消息" : "Jump to message"}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeTab === "polls" && (
          <div className="space-y-3">
            <Button type="button" size="sm" variant="outline" className="w-full gap-1.5 text-xs" onClick={() => setShowPollForm((v) => !v)}>
              <Plus className="h-3.5 w-3.5" />{showPollForm ? (isZh ? "收起新建投票" : "Close Poll Form") : (isZh ? "发起快速决策投票" : "New Quick Poll")}
            </Button>

            {showPollForm && (
              <form
                className="space-y-2 rounded-lg border border-border bg-card p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const opts = pollOptionsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
                  if (!pollQuestion.trim() || opts.length < 2) return;
                  void onCreatePoll(pollQuestion.trim(), opts).then(() => {
                    setPollQuestion("");
                    setPollOptionsText(isZh ? "方案 A\n方案 B" : "Option A\nOption B");
                    setShowPollForm(false);
                  });
                }}
              >
                <Input value={pollQuestion} onChange={(e) => setPollQuestion(e.target.value)} placeholder={isZh ? "投票问题（如：本周评审时间？）" : "Poll question…"} className="h-8 text-xs" />
                <textarea
                  rows={3}
                  value={pollOptionsText}
                  onChange={(e) => setPollOptionsText(e.target.value)}
                  placeholder={isZh ? "每行一个选项（至少 2 项）" : "One option per line (at least 2)"}
                  className="w-full rounded-md border border-border bg-background p-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <Button type="submit" size="sm" className="h-7 w-full text-xs">{isZh ? "发布投票" : "Publish Poll"}</Button>
              </form>
            )}

            {polls.length === 0 ? (
              <p className="text-xs text-muted-foreground">{isZh ? "暂无投票。也可在输入框输入 `/poll 问题 | 选项1 | 选项2` 快速发起。" : "No polls yet. Use `/poll Question | A | B` in the composer to create one quickly."}</p>
            ) : (
              polls.map((poll) => (
                <div key={poll.pollId} className="space-y-2 rounded-xl border border-border bg-card p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-foreground">{poll.question}</p>
                    <span className="text-[10px] text-muted-foreground">{isZh ? `${poll.totalVotes} 票` : `${poll.totalVotes} votes`}</span>
                  </div>
                  <div className="space-y-1.5">
                    {poll.options.map((opt) => {
                      const pct = poll.totalVotes > 0 ? Math.round((opt.votes / poll.totalVotes) * 100) : 0;
                      const voted = opt.voterUserIds.includes(selfUserId);
                      return (
                        <button
                          key={opt.optionId}
                          type="button"
                          onClick={() => void onVotePoll(poll.pollId, opt.optionId)}
                          className={cn(
                            "relative w-full overflow-hidden rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                            voted ? "border-primary bg-primary/10 font-medium" : "border-border hover:bg-muted",
                          )}
                        >
                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <span className="truncate">{opt.label}</span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">{pct}% ({opt.votes})</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "shortcuts" && (
          <div className="space-y-2 text-xs">
            <p className="text-muted-foreground">{isZh ? "与 Slack 一致的键盘肌肉记忆，零成本无缝切换：" : "Keyboard shortcuts for instant team collaboration:"}</p>
            {[
              { key: "Cmd / Ctrl + K", desc: isZh ? "快速跳转频道、私聊、同事与全局消息搜索" : "Quick switcher & global search" },
              { key: isZh ? "↑（空输入框）" : "↑ (empty input)", desc: isZh ? "快速编辑自己发送的最后一条消息" : "Edit your last sent message" },
              { key: "Enter / Shift+Enter", desc: isZh ? "发送消息 / 换行" : "Send message / New line" },
              { key: isZh ? "/ai <问题>" : "/ai <prompt>", desc: isZh ? "在当前房间直接召唤 WorkspaceX AI 回答" : "Ask WorkspaceX AI in this room" },
              { key: "/summary", desc: isZh ? "一键生成当前频道 AI 未读摘要" : "Summarize unread channel messages" },
              { key: "/actions", desc: isZh ? "自动提取频道待办事项" : "Extract channel action items" },
              { key: isZh ? "/poll 题目 | A | B" : "/poll Q | A | B", desc: isZh ? "快速发起团队投票" : "Create a quick team poll" },
              { key: "/3d / /huddle", desc: isZh ? "立即启动 3D 空间会议室或语音 Huddle" : "Start 3D Spatial Room or voice huddle" },
              { key: isZh ? "/status <文字>" : "/status <text>", desc: isZh ? "更新 Yjs 实时在线自定义状态" : "Update live presence status" },
              { key: "/dnd", desc: isZh ? "一键切换勿扰模式" : "Toggle Do Not Disturb" },
            ].map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5">
                <kbd className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-card-foreground">{row.key}</kbd>
                <span className="text-right text-muted-foreground">{row.desc}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
});
