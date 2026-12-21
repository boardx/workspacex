"use client";

import * as React from "react";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  KeyRound,
  Lock,
  Plus,
  Scale,
  SearchCheck,
  ShieldCheck,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { HUMAN_STAGE_META } from "./consulting-stage-meta";

type HumanStageMeta = (typeof HUMAN_STAGE_META)[CIB.ConsultingTemplateId];

interface StageVisualAsset {
  readonly imageSrc: string;
  readonly icon: React.ComponentType<{ className?: string }>;
  readonly microStepsZh: readonly [string, string, string];
  readonly microStepsEn: readonly [string, string, string];
  readonly captionZh: string;
  readonly captionEn: string;
}

export const CONSULTING_STAGE_VISUALS: Record<
  CIB.ConsultingTemplateId,
  StageVisualAsset
> = {
  "TPL-01": {
    imageSrc: "/images/consulting/stage-1-charter.jpg",
    icon: Compass,
    microStepsZh: ["贴入痛点与红线", "对比非 AI 基线", "确认 4 项立项结论"],
    microStepsEn: ["Pin Pain & Redlines", "Compare Non-AI", "Confirm 4 Outputs"],
    captionZh: "先框定真实痛点与禁区，再决定是否值得用 AI",
    captionEn: "Frame real pain and redlines before committing to AI",
  },
  "TPL-02": {
    imageSrc: "/images/consulting/stage-2-diagnosis.jpg",
    icon: SearchCheck,
    microStepsZh: ["收集一线原话", "定位返工断点", "锁定核心症结"],
    microStepsEn: ["Collect Field Voice", "Pinpoint Rework", "Lock Root Cause"],
    captionZh: "用真实工单与一线原话，把模糊抱怨拆成可验证症结",
    captionEn: "Turn vague complaints into verifiable bottlenecks with field voice",
  },
  "TPL-03": {
    imageSrc: "/images/consulting/stage-3-tradeoff.jpg",
    icon: Scale,
    microStepsZh: ["列出候选方案", "落入价值风险象限", "选定低风险试点"],
    microStepsEn: ["List Candidates", "Plot Value × Risk", "Pick Low-Risk Pilot"],
    captionZh: "高价值低风险优先试点，明确列出「哪些坚决不做」",
    captionEn: "Pilot high-value low-risk wins first and list explicit non-goals",
  },
  "TPL-04": {
    imageSrc: "/images/consulting/stage-4-raci.jpg",
    icon: UsersRound,
    microStepsZh: ["划定 AI 建议范围", "锁定人类签核关口", "写死零写回红线"],
    microStepsEn: ["Define AI Scope", "Lock Human Gates", "Enforce Zero-Write"],
    captionZh: "AI 负责检索与草稿，人类掌握最终拍板与责任签核",
    captionEn: "AI drafts with citations; humans hold final sign-off and accountability",
  },
  "TPL-05": {
    imageSrc: "/images/consulting/stage-5-pilot.jpg",
    icon: ShieldCheck,
    microStepsZh: ["设定对照基线指标", "实测 300s 人工回滚", "三方联合签核放行"],
    microStepsEn: ["Set Baseline KPIs", "Drill 300s Rollback", "Cross-Role Sign-off"],
    captionZh: "小范围灰度影子运行，确保 5 分钟内可一键退回人工",
    captionEn: "Canary shadow pilot with a verified 300-second manual fallback",
  },
  "TPL-06": {
    imageSrc: "/images/consulting/stage-6-handover.jpg",
    icon: KeyRound,
    microStepsZh: ["纯人工 7 天自运维", "移交资产与手册", "100% 回收顾问权限"],
    microStepsEn: ["7-Day Solo Ops", "Transfer Playbooks", "Revoke Advisor Access"],
    captionZh: "关闭 AI 依赖与外部顾问权限，验证客户团队独立运转",
    captionEn: "Verify client self-sufficiency with AI locked and advisor access revoked",
  },
};

type ConsultingStageTemplate = CIB.ConsultingIoBoardReadModel["templates"][number];
type ConsultingStageDecisionSummary =
  CIB.ConsultingIoBoardReadModel["decisionSummaries"][number];

export interface ConsultingStageVisualHeroProps {
  readonly isZh: boolean;
  readonly templates: readonly ConsultingStageTemplate[];
  readonly decisionSummaries: readonly ConsultingStageDecisionSummary[];
  readonly activeTemplate: ConsultingStageTemplate;
  readonly activeStageMeta: HumanStageMeta;
  readonly activeDecisionSummary: ConsultingStageDecisionSummary;
  readonly stageInputCount: number;
  readonly stageCocreationCount: number;
  readonly stepProgressPct: number;
  readonly blockerStickyIds: readonly string[];
  readonly nextTemplate: ConsultingStageTemplate | undefined;
  readonly nextStageMeta: HumanStageMeta | undefined;
  readonly onSelectTemplate: (templateId: CIB.ConsultingTemplateId) => void;
  readonly onLocateBlockers: () => void;
  readonly onOpenComposer: () => void;
  readonly onTriggerAiDraft: () => void;
}

export function ConsultingStageVisualHero({
  isZh,
  templates,
  decisionSummaries,
  activeTemplate,
  activeStageMeta,
  activeDecisionSummary,
  stageInputCount,
  stageCocreationCount,
  stepProgressPct,
  blockerStickyIds,
  nextTemplate,
  nextStageMeta,
  onSelectTemplate,
  onLocateBlockers,
  onOpenComposer,
  onTriggerAiDraft,
}: ConsultingStageVisualHeroProps) {
  const [heroExpanded, setHeroExpanded] = React.useState(true);
  const visual = CONSULTING_STAGE_VISUALS[activeTemplate.templateId];
  const microSteps = isZh ? visual.microStepsZh : visual.microStepsEn;

  const step1Done = stageInputCount > 0;
  const step2Done =
    !activeTemplate.aiPermitted ||
    activeDecisionSummary.hasNonAiBaseline ||
    stageCocreationCount > 0;
  const step3Done =
    activeDecisionSummary.completedOutputSlots >=
    activeDecisionSummary.totalOutputSlots;
  const microDone = [step1Done, step2Done, step3Done] as const;
  const activeMicroIdx = microDone.findIndex((d) => !d);

  const completedStagesCount = decisionSummaries.filter(
    (d) =>
      d.completedOutputSlots === d.totalOutputSlots &&
      d.readinessVerdict === "go",
  ).length;
  const overallJourneyPct = Math.round(
    (completedStagesCount / Math.max(1, templates.length)) * 100,
  );

  const handleMicroStepClick = (idx: number) => {
    if (idx === 0) {
      onOpenComposer();
    } else if (idx === 1 && activeTemplate.aiPermitted) {
      onTriggerAiDraft();
    } else if (blockerStickyIds.length > 0) {
      onLocateBlockers();
    } else if (nextTemplate) {
      onSelectTemplate(nextTemplate.templateId);
    }
  };

  return (
    <section
      data-testid="executive-answer-first-bar"
      aria-label={
        isZh
          ? "6 步可视化引导与当前核心问题"
          : "6-Step Visual Journey & Guiding Question"
      }
      className="flex flex-col gap-3 rounded-container border border-border bg-card p-3.5 shadow-sm transition-all duration-base"
    >
      {/* Row 1: Apple-Grade 6-Step Visual Journey Stepper */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-2 text-11 font-medium text-muted-foreground">
            <span>
              {isZh ? "AI 原生转型 6 步旅程" : "6-Step AI-Native Journey"}
            </span>
            <span className="text-border">·</span>
            <span className="tabular-nums text-card-foreground">
              {completedStagesCount}/{templates.length}{" "}
              {isZh ? "步已就绪" : "steps ready"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden h-1 w-24 overflow-hidden rounded-pill bg-muted sm:block">
              <div
                className="h-full rounded-pill bg-primary transition-all duration-slow"
                style={{ width: `${Math.max(8, overallJourneyPct)}%` }}
              />
            </div>
            <button
              type="button"
              data-testid="toggle-stage-visual-hero-btn"
              onClick={() => setHeroExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-pill px-2 py-0.5 text-11 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              {heroExpanded ? (
                <>
                  <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  <span>{isZh ? "收起图解" : "Compact"}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  <span>{isZh ? "展开图解引导" : "Visual Guide"}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <nav
          aria-label={isZh ? "6 步咨询推进路径" : "6 Consulting Steps"}
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6"
        >
          {templates.map((tpl) => {
            const summary = decisionSummaries.find(
              (d) => d.templateId === tpl.templateId,
            );
            const meta = HUMAN_STAGE_META[tpl.templateId];
            const stageVis = CONSULTING_STAGE_VISUALS[tpl.templateId];
            const StageIcon = stageVis.icon;
            const active = tpl.templateId === activeTemplate.templateId;
            const isStepComplete =
              summary !== undefined &&
              summary.completedOutputSlots === summary.totalOutputSlots &&
              summary.readinessVerdict === "go";

            return (
              <button
                key={tpl.templateId}
                type="button"
                aria-pressed={active}
                data-testid={`template-tab-${tpl.templateId}`}
                onClick={() => onSelectTemplate(tpl.templateId)}
                className={cn(
                  "group relative flex items-center gap-2.5 rounded-card border px-2.5 py-2 text-left transition-all duration-base hover:-translate-y-0.5",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-sm ring-2 ring-primary/15"
                    : "border-border bg-background text-card-foreground hover:border-primary/40 hover:bg-muted/60",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-control transition-transform duration-base group-hover:scale-105",
                    active
                      ? "bg-primary-foreground/15 text-primary-foreground"
                      : isStepComplete
                        ? "bg-primary/10 text-primary"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {isStepComplete ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : !tpl.aiPermitted ? (
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <StageIcon className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={cn(
                        "text-11 font-medium",
                        active
                          ? "text-primary-foreground/80"
                          : "text-muted-foreground",
                      )}
                    >
                      {isZh ? `第 ${meta.stepNumber} 步` : `0${meta.stepNumber}`}
                    </span>
                    <span
                      className={cn(
                        "tabular-nums text-11 font-semibold",
                        active
                          ? "text-primary-foreground"
                          : isStepComplete
                            ? "text-primary"
                            : "text-muted-foreground",
                      )}
                    >
                      {summary
                        ? `${summary.completedOutputSlots}/${summary.totalOutputSlots}`
                        : "0/4"}
                    </span>
                  </div>
                  <span className="block truncate text-12 font-semibold">
                    {isZh
                      ? meta.shortName.zh
                      : meta.shortName.en.replace(/^\d+\.\s*/, "")}
                  </span>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Row 2: Illustrated Stage Studio Card (Gemini Artwork + Animated 3-Step Visual Micro-Flow) */}
      {heroExpanded ? (
        <div
          data-testid="stage-visual-hero-card"
          className="grid grid-cols-1 items-center gap-4 rounded-card border border-border bg-background/70 p-3 transition-all duration-base lg:grid-cols-[220px_1fr]"
        >
          {/* Left: Gemini-Generated Apple Keynote Stage Illustration */}
          <div className="group relative overflow-hidden rounded-card border border-border bg-muted/40">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={visual.imageSrc}
              alt={
                isZh
                  ? `第 ${activeStageMeta.stepNumber} 步 · ${activeStageMeta.shortName.zh} 视觉图解`
                  : `Step ${activeStageMeta.stepNumber} · ${activeStageMeta.shortName.en} visual guide`
              }
              data-testid={`stage-illustration-${activeTemplate.templateId}`}
              className="aspect-[16/10] w-full object-cover transition-transform duration-slow group-hover:scale-105"
            />
          </div>

          {/* Right: 1-Sentence Guiding Question + Animated 3-Step Visual Flow + Single Action Bar */}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
              <div className="min-w-0 space-y-0.5">
                <p className="text-16 font-semibold tracking-tight text-card-foreground">
                  {isZh
                    ? activeStageMeta.guidingQuestion.zh
                    : activeStageMeta.guidingQuestion.en}
                </p>
                <p className="text-12 text-muted-foreground">
                  {isZh ? visual.captionZh : visual.captionEn}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Progress
                  value={stepProgressPct}
                  aria-label={isZh ? "本步结论完成度" : "Step progress"}
                  className="h-1.5 w-16"
                />
                <span className="tabular-nums text-12 font-semibold text-card-foreground">
                  {activeDecisionSummary.completedOutputSlots}/
                  {activeDecisionSummary.totalOutputSlots}
                </span>
              </div>
            </div>

            {/* Animated 3-Step Visual Action Flow */}
            <div
              data-testid="stage-animated-microflow"
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              {microSteps.map((label, idx) => {
                const done = microDone[idx];
                const isCurrent = activeMicroIdx === idx;
                return (
                  <button
                    key={label}
                    type="button"
                    data-testid={`stage-microstep-${idx + 1}`}
                    onClick={() => handleMicroStepClick(idx)}
                    className={cn(
                      "flex items-center gap-2.5 rounded-card border px-3 py-2 text-left transition-all duration-base hover:-translate-y-0.5",
                      done
                        ? "border-border bg-card text-card-foreground hover:border-primary/40"
                        : isCurrent
                          ? "border-primary bg-primary/5 text-card-foreground shadow-sm"
                          : "border-border/70 bg-muted/30 text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                      {isCurrent && (
                        <span
                          aria-hidden="true"
                          className="absolute inline-flex h-full w-full animate-ping rounded-pill bg-primary/35"
                        />
                      )}
                      <span
                        className={cn(
                          "relative inline-flex h-5 w-5 items-center justify-center rounded-pill text-11 font-semibold",
                          done
                            ? "bg-primary text-primary-foreground"
                            : isCurrent
                              ? "bg-primary text-primary-foreground"
                              : "border border-border bg-card text-muted-foreground",
                        )}
                      >
                        {done ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          idx + 1
                        )}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-12 font-medium">
                      {label}
                    </span>
                    {isCurrent && idx === 0 && (
                      <Plus
                        className="h-3.5 w-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                    {isCurrent && idx === 1 && activeTemplate.aiPermitted && (
                      <Sparkles
                        className="h-3.5 w-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Bottom Status & Next-Stage Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  data-testid="executive-non-ai-baseline-pill"
                  tone={
                    !activeTemplate.aiPermitted
                      ? "neutral"
                      : activeDecisionSummary.hasNonAiBaseline
                        ? "success"
                        : "attention"
                  }
                >
                  {!activeTemplate.aiPermitted
                    ? isZh
                      ? "独立接管（无 AI）"
                      : "Solo Takeover (No AI)"
                    : activeDecisionSummary.hasNonAiBaseline
                      ? isZh
                        ? "非 AI 基线已备"
                        : "Non-AI Baseline Ready"
                      : isZh
                        ? "待补非 AI 基线"
                        : "Needs Non-AI Baseline"}
                </Badge>

                {blockerStickyIds.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="executive-locate-blockers-btn"
                    onClick={onLocateBlockers}
                    className="h-7 gap-1 border-destructive text-12 text-destructive transition-colors hover:bg-muted"
                  >
                    <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                    {isZh
                      ? `定位 ${blockerStickyIds.length} 项待解顾虑`
                      : `Locate ${blockerStickyIds.length} Concerns`}
                  </Button>
                )}
              </div>

              {nextTemplate && nextStageMeta && (
                <Button
                  type="button"
                  size="sm"
                  variant={
                    activeDecisionSummary.readinessVerdict === "go"
                      ? "primary"
                      : "outline"
                  }
                  data-testid="advance-next-stage-btn"
                  onClick={() => onSelectTemplate(nextTemplate.templateId)}
                  className="h-7 gap-1 text-12 transition-transform duration-base hover:translate-x-0.5"
                >
                  <span>
                    {isZh
                      ? `下一步：${nextStageMeta.shortName.zh}`
                      : `Next: ${nextStageMeta.shortName.en.replace(/^\d+\.\s*/, "")}`}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
          <p className="text-13 font-semibold text-card-foreground">
            {isZh
              ? activeStageMeta.guidingQuestion.zh
              : activeStageMeta.guidingQuestion.en}
          </p>
          <div className="flex items-center gap-2">
            <Badge
              data-testid="executive-non-ai-baseline-pill"
              tone={
                !activeTemplate.aiPermitted
                  ? "neutral"
                  : activeDecisionSummary.hasNonAiBaseline
                    ? "success"
                    : "attention"
              }
            >
              {!activeTemplate.aiPermitted
                ? isZh
                  ? "独立接管（无 AI）"
                  : "Solo Takeover (No AI)"
                : activeDecisionSummary.hasNonAiBaseline
                  ? isZh
                    ? "非 AI 基线已备"
                    : "Non-AI Baseline Ready"
                  : isZh
                    ? "待补非 AI 基线"
                    : "Needs Non-AI Baseline"}
            </Badge>
            {nextTemplate && nextStageMeta && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="advance-next-stage-btn"
                onClick={() => onSelectTemplate(nextTemplate.templateId)}
                className="h-7 gap-1 text-12"
              >
                <span>
                  {isZh
                    ? `下一步：${nextStageMeta.shortName.zh}`
                    : `Next: ${nextStageMeta.shortName.en.replace(/^\d+\.\s*/, "")}`}
                </span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
