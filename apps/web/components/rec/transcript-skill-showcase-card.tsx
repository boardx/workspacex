"use client";

import * as React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckSquare,
  Compass,
  Eye,
  FileCheck2,
  FileText,
  MessageSquarePlus,
  Play,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatTranscriptTimestamp,
  type PersonalTranscriptionSynthesisOutput,
} from "@/lib/transcript-local-synthesis";
import type {
  SkillShowcaseArchetype,
  SkillShowcaseCategory,
  SynthesisSkillEntry,
} from "@/lib/transcript-skill-runner";

interface PreviewRowSpec {
  readonly badge: string;
  readonly tone: "neutral" | "success" | "warning" | "danger";
  readonly timestamp?: string;
  readonly text: string;
}

function clipText(raw: string | undefined, fallback: string, maxLen = 46): string {
  const cleaned = (raw ?? "")
    .replace(/^(?:决策|决议|结论|待办|行动项|风险|痛点|Decision|Action|Risk)\s*[:：]\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

function buildLivePreviewExample(params: {
  readonly archetype: SkillShowcaseArchetype;
  readonly skillName: string;
  readonly synthesis: PersonalTranscriptionSynthesisOutput;
  readonly isZh: boolean;
}): {
  readonly formatLabel: string;
  readonly rows: readonly PreviewRowSpec[];
} {
  const { archetype, synthesis, isZh } = params;
  const topDecision = synthesis.decisions[0] ?? synthesis.bullets[0];
  const topAction = synthesis.actionItems[0] ?? synthesis.bullets[1] ?? synthesis.bullets[0];
  const topRisk = synthesis.risks[0] ?? synthesis.openQuestions[0];
  const leadBullet = synthesis.bullets[0];

  const decTs = topDecision ? formatTranscriptTimestamp(topDecision.timestampMs) : "[00:15]";
  const actTs = topAction ? formatTranscriptTimestamp(topAction.timestampMs) : "[01:20]";
  const riskTs = topRisk ? formatTranscriptTimestamp(topRisk.timestampMs) : "[02:05]";

  switch (archetype) {
    case "meeting_minutes":
      return {
        formatLabel: isZh ? "产出预览 · 决议与原话分离纪要" : "Preview · Decision & Action Ledger",
        rows: [
          {
            badge: isZh ? "已拍板" : "Decided",
            tone: "success",
            timestamp: decTs,
            text: clipText(
              topDecision?.text,
              isZh ? "锁定本阶段核心交付范围，区分正式拍板与讨论提议" : "Lock scope & separate approved decisions from proposals",
            ),
          },
          {
            badge: topAction?.owner ? `@${topAction.owner}` : isZh ? "责任项" : "Commitment",
            tone: "warning",
            timestamp: actTs,
            text: clipText(
              topAction?.text,
              isZh ? "逐字提取承诺动作、责任人与时间节点" : "Extract verbatim owner commitments & deadlines",
            ),
          },
        ],
      };

    case "action_tracker":
      return {
        formatLabel: isZh ? "产出预览 · 可执行 RACI 任务清单" : "Preview · Executable RACI Backlog",
        rows: [
          {
            badge: `${topAction?.priority ?? "P0"} · ${topAction?.owner ? `@${topAction.owner}` : isZh ? "责任人" : "Owner"}`,
            tone: "warning",
            timestamp: actTs,
            text: clipText(
              topAction?.text,
              isZh ? "拆解工作项依赖、截止时间窗与完成判据" : "Break down work item dependencies & due window",
            ),
          },
          {
            badge: topAction?.dueWindow ?? (isZh ? "验收门控" : "Gate"),
            tone: "neutral",
            timestamp: decTs,
            text: clipText(
              synthesis.executiveBrief.resolution,
              isZh ? "自动对齐里程碑关键路径与跨团队交接条件" : "Align critical path milestones & handoff gates",
            ),
          },
        ],
      };

    case "risk_diagnosis":
      return {
        formatLabel: isZh ? "产出预览 · 风险触发与根因账本" : "Preview · Risk Trigger & Causal Register",
        rows: [
          {
            badge: (topRisk?.raidCategory ?? "RISK").toUpperCase(),
            tone: "danger",
            timestamp: riskTs,
            text: clipText(
              topRisk?.text,
              isZh ? "识别高影响触发信号、发生概率与连锁阻塞点" : "Surface observable triggers, impact & causal chain",
            ),
          },
          {
            badge: isZh ? "缓解预案" : "Mitigation",
            tone: "success",
            timestamp: actTs,
            text: clipText(
              topAction?.text,
              isZh ? "绑定风控责任人、兜底回退阈值与验证检查点" : "Bind risk owner, fallback threshold & check",
            ),
          },
        ],
      };

    case "product_spec":
      return {
        formatLabel: isZh ? "产出预览 · 需求框定与验收规格" : "Preview · Problem Frame & GWT Spec",
        rows: [
          {
            badge: isZh ? "问题框定" : "Problem",
            tone: "neutral",
            timestamp: riskTs,
            text: clipText(
              topRisk?.text ?? leadBullet?.text,
              isZh ? "从用户原话提炼高频摩擦场景与不作为代价" : "Frame user friction & cost of inaction from quotes",
            ),
          },
          {
            badge: "Given/Then",
            tone: "success",
            timestamp: decTs,
            text: clipText(
              topDecision?.text,
              isZh ? "生成可验证的 Given / When / Then 验收契约" : "Generate testable Given / When / Then criteria",
            ),
          },
        ],
      };

    case "research_matrix":
    default:
      return {
        formatLabel: isZh ? "产出预览 · 证据分级与洞察矩阵" : "Preview · Evidence-Tiered Insight Matrix",
        rows: [
          {
            badge: isZh ? "原话证据" : "Verbatim",
            tone: "neutral",
            timestamp: formatTranscriptTimestamp(leadBullet?.timestampMs ?? 0),
            text: clipText(
              leadBullet?.text,
              isZh ? "按证据强度分层归因，严格区分事实观察与推论" : "Stratify direct observations vs interpretations",
            ),
          },
          {
            badge: isZh ? "覆盖边界" : "Coverage",
            tone: "warning",
            text: clipText(
              synthesis.openQuestions[0]?.text,
              isZh ? "显式标注当前录音未覆盖的信息盲区（零臆测）" : "Explicitly flag uncovered blind spots without guessing",
            ),
          },
        ],
      };
  }
}

function archetypeIcon(archetype: SkillShowcaseArchetype) {
  switch (archetype) {
    case "meeting_minutes":
      return FileCheck2;
    case "action_tracker":
      return CheckSquare;
    case "risk_diagnosis":
      return AlertTriangle;
    case "product_spec":
      return FileText;
    case "research_matrix":
    default:
      return Compass;
  }
}

export function categoryDisplayLabel(category: SkillShowcaseCategory | undefined, isZh: boolean): string {
  switch (category) {
    case "meeting":
      return isZh ? "会议与风险" : "Meeting & Risk";
    case "product":
      return isZh ? "执行与规格" : "Product & Action";
    case "research":
    default:
      return isZh ? "研究与检索" : "Research & Insight";
  }
}

export interface TranscriptSkillShowcaseCardProps {
  readonly skill: SynthesisSkillEntry;
  readonly synthesis: PersonalTranscriptionSynthesisOutput;
  readonly isZh: boolean;
  readonly isRunning: boolean;
  readonly isOpeningChat: boolean;
  readonly isActiveDeliverable: boolean;
  readonly onRun: () => void;
  readonly onOpenInChat?: () => void;
}

export function TranscriptSkillShowcaseCard({
  skill,
  synthesis,
  isZh,
  isRunning,
  isOpeningChat,
  isActiveDeliverable,
  onRun,
  onOpenInChat,
}: TranscriptSkillShowcaseCardProps) {
  const archetype = skill.archetype ?? "meeting_minutes";
  const Icon = archetypeIcon(archetype);
  const preview = React.useMemo(
    () =>
      buildLivePreviewExample({
        archetype,
        skillName: skill.name,
        synthesis,
        isZh,
      }),
    [archetype, skill.name, synthesis, isZh],
  );

  return (
    <li
      data-testid="rec-skill-showcase-card"
      className={cn(
        "group flex flex-col gap-3 rounded-lg border bg-card p-3.5 text-card-foreground shadow-sm transition-all duration-base",
        isActiveDeliverable
          ? "border-primary ring-2 ring-primary/20"
          : "border-border hover:border-primary/40 hover:shadow-md",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/50 text-primary">
            <Icon aria-hidden className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-14 font-semibold text-foreground">{skill.name}</h3>
              {skill.isRecommended && (
                <Badge tone="success">{isZh ? "适合本场录音" : "Best Match"}</Badge>
              )}
              <Badge tone="neutral">{categoryDisplayLabel(skill.category, isZh)}</Badge>
            </div>
            <p className="mt-1 line-clamp-2 text-12 leading-5 text-muted-foreground">
              {skill.description}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="primary"
            data-testid={`run-skill-${skill.skillId}`}
            disabled={isRunning}
            onClick={onRun}
          >
            <Play aria-hidden className="size-3" />
            {isRunning
              ? isZh ? "生成中…" : "Running…"
              : isZh ? "一键生成" : "Generate"}
          </Button>
          {onOpenInChat && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid={`chat-skill-${skill.skillId}`}
              disabled={isOpeningChat}
              onClick={onOpenInChat}
            >
              <MessageSquarePlus aria-hidden className="size-3.5" />
              {isOpeningChat
                ? isZh ? "进入中…" : "Opening…"
                : isZh ? "进入对话深加工" : "Open in Chat"}
              <ArrowUpRight aria-hidden className="size-3" />
            </Button>
          )}
        </div>
      </div>

      {/* Clickable Real-World Preview Example Box — lets user recognize output shape at a glance & click right in */}
      <button
        type="button"
        data-testid="rec-skill-preview-example"
        disabled={isRunning}
        onClick={onRun}
        className="flex w-full flex-col gap-1.5 rounded-md border border-border/80 bg-muted/35 p-2.5 text-left transition-colors hover:border-primary/50 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-center justify-between gap-2 text-11 text-muted-foreground">
          <span className="inline-flex items-center gap-1 font-medium text-foreground/85">
            <Eye aria-hidden className="size-3 text-primary" />
            {preview.formatLabel}
          </span>
          <span className="text-11 font-medium text-muted-foreground transition-colors duration-fast group-hover:text-primary">
            {isZh ? "点击预览直接生成 →" : "Click preview to run →"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {preview.rows.map((row, idx) => (
            <div
              key={idx}
              className="flex items-start gap-1.5 rounded border border-border/70 bg-background/90 px-2 py-1.5 text-11"
            >
              <Badge tone={row.tone} className="shrink-0">
                {row.badge}
              </Badge>
              <span className="min-w-0 flex-1 line-clamp-2 leading-4 text-foreground/90">
                {row.timestamp ? (
                  <span className="mr-1 font-mono text-10 text-muted-foreground">
                    {row.timestamp}
                  </span>
                ) : null}
                {row.text}
              </span>
            </div>
          ))}
        </div>
      </button>
    </li>
  );
}
