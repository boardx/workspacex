"use client";

import * as React from "react";
import Link from "next/link";
import {
  CONSULTING_SECTOR_CATALOG,
  type AiCoCreateMode,
  type BoardEdgeKind,
  type BoardVisualLens,
  type CollaborationBoundary,
  type ConsultingIoBoardReadModel,
  type ConsultingTeamTag,
  type ConsultingTemplateId,
  type StickyIoRole,
  type StickyKind,
} from "@repo/contracts/consulting-io-board";
import {
  AlertOctagon,
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns3,
  Crosshair,
  EyeOff,
  GitBranch,
  Grid2x2,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  Settings2,
  Shield,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api-client";
import {
  applyDemoAiCoCreate,
  applyDemoHandoffDecision,
  applyDemoInteractSticky,
  applyDemoUpsertSticky,
  buildInitialDemoWorkbench,
  isDemoConsultingProject,
} from "@/lib/consulting-demo-sandbox";
import { useI18n } from "@/lib/i18n/provider";
import { redactConsultingPii } from "@/lib/consulting-privacy-guard";
import {
  aiCoCreateConsultingStickies,
  decideConsultingHandoff,
  getConsultingWorkbench,
  interactConsultingSticky,
  syncConsultingBoardToWhiteboard,
  upsertConsultingSticky,
} from "@/lib/live-consulting-io-board";
import { createBoard } from "@/lib/live-whiteboard";
import { cn } from "@/lib/utils";
import { ConsultingDecisionCopilot } from "./consulting-decision-copilot";
import { ConsultingAiNativeCopilot } from "./consulting-ai-native-copilot";
import { ConsultingPrintStudio } from "./consulting-print-studio";
import {
  HUMAN_STAGE_META,
  STICKY_KIND_LABELS,
  TEAM_TAG_LABELS,
} from "./consulting-stage-meta";
import { ConsultingVisualBoard } from "./consulting-visual-board";
import {
  buildConsultingWhiteboardScene,
  persistConsultingSceneToLocalWhiteboard,
} from "./consulting-whiteboard-projection";

const BOUNDARY_LABELS: Record<
  CollaborationBoundary,
  { readonly zh: string; readonly en: string }
> = {
  consulting_internal: { zh: "顾问内稿", en: "Consultant Drafts" },
  joint_project_room: { zh: "联合共创室", en: "Joint Room" },
  client_operations: { zh: "客户独立运营", en: "Client Operations" },
};

const HUMAN_TEAMS: readonly ConsultingTeamTag[] = [
  "frontline",
  "client_biz",
  "client_it",
  "consulting",
  "fde",
];

const STICKY_KINDS: readonly StickyKind[] = [
  "fact",
  "observation",
  "idea",
  "conflict",
  "action",
  "decision",
];

const CONTRACT_PILLARS = [
  {
    id: "readonly",
    zh: "只读建议，不自动改业务系统",
    en: "Read-only drafts; never auto-mutates business systems",
  },
  {
    id: "human-signoff",
    zh: "跨角色确认，禁止自写自批",
    en: "Cross-team sign-off; no self-approval",
  },
  {
    id: "manual-fallback",
    zh: "5 分钟内可随时退回纯手工",
    en: "5-minute manual fallback at any time",
  },
  {
    id: "deputy-takeover",
    zh: "替补人员不靠 AI 也能接手",
    en: "Backup staff can take over without AI",
  },
] as const;

export interface ConsultingIoWorkbenchProps {
  readonly projectId: string;
}

export function ConsultingIoWorkbench({ projectId }: ConsultingIoWorkbenchProps) {
  const { locale } = useI18n();
  const isZh = locale !== "en";
  const isDemoMode = isDemoConsultingProject(projectId);

  const [workbench, setWorkbench] =
    React.useState<ConsultingIoBoardReadModel | null>(null);
  const [demoPersona, setDemoPersona] =
    React.useState<ConsultingTeamTag>("consulting");
  const [loading, setLoading] = React.useState<boolean>(true);
  const [busy, setBusy] = React.useState<boolean>(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = React.useState<string | null>(null);

  const [activeTemplateId, setActiveTemplateId] =
    React.useState<ConsultingTemplateId>("TPL-01");
  const [activeLens, setActiveLens] =
    React.useState<BoardVisualLens>("io_swimlane");
  const [activeBoundary, setActiveBoundary] =
    React.useState<CollaborationBoundary>("joint_project_room");

  const [pickedStickyIds, setPickedStickyIds] = React.useState<string[]>([]);
  const [highlightedStickyIds, setHighlightedStickyIds] = React.useState<
    string[]
  >([]);
  const [rookieBlindMode, setRookieBlindMode] = React.useState<boolean>(false);
  const [filtersOpen, setFiltersOpen] = React.useState<boolean>(false);
  const [studioToolsOpen, setStudioToolsOpen] = React.useState<boolean>(false);
  const [printStudioOpen, setPrintStudioOpen] = React.useState<boolean>(false);

  const [composerOpen, setComposerOpen] = React.useState<boolean>(false);
  const [composerAdvancedOpen, setComposerAdvancedOpen] =
    React.useState<boolean>(false);
  const [draftIoRole, setDraftIoRole] = React.useState<StickyIoRole>("input");
  const [draftSlotKey, setDraftSlotKey] = React.useState<string | null>(
    "in_pain_fact",
  );
  const [draftSlotHint, setDraftSlotHint] = React.useState<string>("");
  const [draftKind, setDraftKind] = React.useState<StickyKind>("fact");
  const [draftTeam, setDraftTeam] =
    React.useState<ConsultingTeamTag>("frontline");
  const [draftTitle, setDraftTitle] = React.useState<string>("");
  const [draftBody, setDraftBody] = React.useState<string>("");
  const [draftNonAiBaseline, setDraftNonAiBaseline] =
    React.useState<boolean>(false);

  const titleInputRef = React.useRef<HTMLInputElement | null>(null);
  const [aiDrawerOpen, setAiDrawerOpen] = React.useState<boolean>(true);
  const [aiFocusPrompt, setAiFocusPrompt] = React.useState<string>("");
  const [piiRedactedTotal, setPiiRedactedTotal] = React.useState<number>(0);

  const formatApiFailure = React.useCallback(
    (err: unknown, fallbackZh: string, fallbackEn: string) => {
      if (err instanceof ApiError) {
        if (err.reasonCode === "SELF_REVIEW_FORBIDDEN") {
          return isZh
            ? "需跨角色确认：提交人与确认人不能是同一个人，请切换或邀请对方角色确认。"
            : "Cross-team check: Submitter cannot self-approve their own conclusion.";
        }
        if (err.reasonCode === "BLOCKING_OBJECTION_OPEN") {
          return isZh
            ? "尚有未解顾虑：请先处理卡片上的待解顾虑或冲突连线，再确认通过。"
            : "Open concern: Resolve open concerns or conflict links before approving.";
        }
        if (err.reasonCode === "MISSING_SOURCE_STICKIES") {
          return isZh
            ? "缺少现场依据：请先在左侧补充或关联至少 1 张现场依据便利贴。"
            : "Missing evidence: Add or link at least 1 field evidence sticky first.";
        }
        if (err.reasonCode === "HUMAN_ONLY_AI_FORBIDDEN") {
          return isZh
            ? "独立接管阶段已关闭 AI 辅助，请由客户团队独立完成确认。"
            : "AI assistance is off during solo client takeover.";
        }
        if (err.reasonCode === "CONSULTANT_ACCESS_REVOKED") {
          return isZh
            ? "外部顾问写权限已收回，当前仅支持客户团队成员操作。"
            : "External consultant write access has been revoked; client team only.";
        }
      }
      return isZh ? fallbackZh : fallbackEn;
    },
    [isZh],
  );

  const boundaryRef = React.useRef<CollaborationBoundary>(activeBoundary);
  boundaryRef.current = activeBoundary;

  const loadWorkbench = React.useCallback(
    async (boundaryOverride?: CollaborationBoundary) => {
      if (isDemoMode) {
        setLoading(true);
        setErrorMsg(null);
        const seeded = buildInitialDemoWorkbench(projectId);
        setWorkbench({
          ...seeded,
          activeBoundary: boundaryOverride ?? seeded.activeBoundary,
        });
        setLoading(false);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const data = await getConsultingWorkbench(projectId, {
          boundary: boundaryOverride ?? boundaryRef.current,
        });
        setWorkbench(data);
      } catch (err) {
        setErrorMsg(
          formatApiFailure(
            err,
            "加载咨询工作台失败，请检查项目访问权限。",
            "Failed to load consulting workspace.",
          ),
        );
      } finally {
        setLoading(false);
      }
    },
    [projectId, formatApiFailure, isDemoMode],
  );

  React.useEffect(() => {
    void loadWorkbench();
  }, [loadWorkbench]);

  const handleBoundarySwitch = async (nextBoundary: CollaborationBoundary) => {
    setActiveBoundary(nextBoundary);
    if (isDemoMode && workbench) {
      setWorkbench({ ...workbench, activeBoundary: nextBoundary });
      return;
    }
    await loadWorkbench(nextBoundary);
  };

  const handleTogglePick = (stickyId: string) => {
    setPickedStickyIds((prev) =>
      prev.includes(stickyId)
        ? prev.filter((id) => id !== stickyId)
        : [...prev, stickyId],
    );
  };

  const handleCreateSticky = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !draftTitle.trim() || !draftBody.trim() || !workbench) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const fallbackOutputSources =
        draftIoRole === "output" && pickedStickyIds.length === 0
          ? workbench.stickies
              .filter(
                (s) =>
                  s.templateId === activeTemplateId &&
                  s.ioRole === "input" &&
                  s.status !== "returned",
              )
              .slice(0, 2)
              .map((s) => s.id)
          : pickedStickyIds;

      const payload = {
        templateId: activeTemplateId,
        ioRole: draftIoRole,
        slotKey: draftSlotKey,
        kind: draftKind,
        teamTag: draftTeam,
        boundary: activeBoundary,
        title: redactConsultingPii(draftTitle.trim()).sanitized,
        body: redactConsultingPii(draftBody.trim()).sanitized,
        isNonAiBaseline: draftNonAiBaseline,
        sourceStickyIds: fallbackOutputSources,
      };
      const maskedCount =
        redactConsultingPii(draftTitle.trim()).redactedCount +
        redactConsultingPii(draftBody.trim()).redactedCount;
      if (maskedCount > 0) {
        setPiiRedactedTotal((prev) => prev + maskedCount);
      }
      const next = isDemoMode
        ? applyDemoUpsertSticky(workbench, demoPersona, payload)
        : await upsertConsultingSticky(projectId, payload);
      setWorkbench(next);
      setDraftTitle("");
      setDraftBody("");
      setDraftNonAiBaseline(false);
      setComposerOpen(false);
      setComposerAdvancedOpen(false);
      setFeedbackMsg(
        isZh ? "便利贴已贴上看板。" : "Sticky note added to the board.",
      );
    } catch (err) {
      setErrorMsg(
        formatApiFailure(
          err,
          "添加便利贴失败，请检查输入与权限。",
          "Failed to post sticky note.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRunAiCoCreate = async (
    mode: AiCoCreateMode,
    promptFocus?: string,
  ) => {
    if (busy || !workbench) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const autoEvidenceIds = workbench.stickies
        .filter(
          (s) =>
            s.templateId === activeTemplateId &&
            (s.ioRole === "input" || s.ioRole === "cocreation") &&
            s.status !== "returned",
        )
        .map((s) => s.id);
      const effectivePickedIds =
        pickedStickyIds.length > 0 ? pickedStickyIds : autoEvidenceIds;

      const payload = {
        templateId: activeTemplateId,
        mode,
        pickedStickyIds: effectivePickedIds,
        promptFocus,
      };
      const res = isDemoMode
        ? applyDemoAiCoCreate(workbench, demoPersona, payload)
        : await aiCoCreateConsultingStickies(projectId, payload);
      setWorkbench(res.workbench);
      setHighlightedStickyIds(res.generatedStickies.map((s) => s.id));
      setFeedbackMsg(
        isZh
          ? `AI 已结合本步依据起草 ${res.generatedStickies.length} 张草稿便利贴，请核对后采纳。`
          : `AI drafted ${res.generatedStickies.length} candidate stickies from current evidence.`,
      );
    } catch (err) {
      setErrorMsg(
        formatApiFailure(
          err,
          "AI 起草未能执行。",
          "AI drafting could not complete.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSyncWhiteboard = async () => {
    if (busy || !workbench) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const currentTpl =
        workbench.templates.find((t) => t.templateId === activeTemplateId) ??
        workbench.templates[0]!;
      const tplStickies = workbench.stickies.filter(
        (s) => s.templateId === currentTpl.templateId,
      );
      const tplEdges = workbench.edges.filter(
        (e) => e.templateId === currentTpl.templateId,
      );
      const projectedScene = buildConsultingWhiteboardScene({
        isZh,
        template: currentTpl,
        lens: activeLens,
        stickies: tplStickies,
        edges: tplEdges,
        highlightedStickyIds,
        rookieBlindMode,
      });

      if (isDemoMode) {
        const syncedAt = new Date().toISOString();
        const guestBoardId = persistConsultingSceneToLocalWhiteboard({
          boardId: "guest-wb-demo-hotel-h17",
          title: `${workbench.title} · ${currentTpl.templateId}`,
          canonicalObjects: projectedScene.canonicalObjects,
        });
        setWorkbench({
          ...workbench,
          linkedWhiteboardId: guestBoardId,
          lastSyncedAt: syncedAt,
        });
        setFeedbackMsg(
          isZh
            ? `已将 ${tplStickies.length} 张便利贴与分区框架同步至全屏白板。`
            : `Synced ${tplStickies.length} stickies and frames to Whiteboard.`,
        );
        return;
      }

      let targetBoardId = workbench.linkedWhiteboardId ?? undefined;
      if (!targetBoardId) {
        try {
          const createdBoard = await createBoard({
            name: `${workbench.title} · Consulting Visual Board`,
            requestId: `consulting-board-${projectId}-${Date.now()}`,
          });
          targetBoardId = createdBoard.id;
        } catch {
          targetBoardId = persistConsultingSceneToLocalWhiteboard({
            boardId: `guest-wb-${projectId}`,
            title: `${workbench.title} · ${currentTpl.templateId}`,
            canonicalObjects: projectedScene.canonicalObjects,
          });
        }
      }
      const res = await syncConsultingBoardToWhiteboard(projectId, {
        templateId: activeTemplateId,
        lens: activeLens,
        targetWhiteboardId: targetBoardId,
      });
      setWorkbench(res.workbench);
      setFeedbackMsg(
        isZh
          ? `已同步 ${res.projectedStickyCount} 张便利贴与 ${res.projectedConnectorCount} 条连线至团队白板。`
          : `Synced ${res.projectedStickyCount} stickies and ${res.projectedConnectorCount} links to Whiteboard.`,
      );
    } catch (err) {
      setErrorMsg(
        formatApiFailure(
          err,
          "同步至团队白板失败。",
          "Failed to sync with Whiteboard.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-6">
        <div data-testid="loading" className="flex flex-col gap-4 animate-pulse">
          <div className="h-14 rounded-container bg-muted" />
          <div className="h-24 rounded-container bg-muted" />
          <div className="h-96 rounded-container bg-muted" />
        </div>
      </div>
    );
  }

  if (!workbench) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
        {errorMsg && (
          <p
            role="alert"
            data-testid="err-consulting-workbench"
            className="rounded-card border border-destructive bg-muted p-4 text-13 text-destructive"
          >
            {errorMsg}
          </p>
        )}
        <div
          data-testid="empty"
          className="flex flex-col items-center gap-3 rounded-container border border-dashed border-border py-14 text-center"
        >
          <p className="text-14 text-muted-foreground">
            {isZh
              ? "未找到该咨询项目或当前账号暂无访问权限。"
              : "Consulting project not found or access denied."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              data-testid="retry-load-workbench-btn"
              onClick={() => void loadWorkbench()}
              className="gap-1.5 text-12"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {isZh ? "重试加载" : "Retry"}
            </Button>
            <Link href="/consulting">
              <Button size="sm" variant="outline" className="text-12">
                {isZh ? "返回项目列表" : "Back to Projects"}
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeTemplateIndex = Math.max(
    0,
    workbench.templates.findIndex((t) => t.templateId === activeTemplateId),
  );
  const activeTemplate =
    workbench.templates[activeTemplateIndex] ?? workbench.templates[0]!;
  const nextTemplate =
    activeTemplateIndex + 1 < workbench.templates.length
      ? workbench.templates[activeTemplateIndex + 1]
      : undefined;

  const activeStageMeta = HUMAN_STAGE_META[activeTemplate.templateId];
  const nextStageMeta = nextTemplate
    ? HUMAN_STAGE_META[nextTemplate.templateId]
    : undefined;

  const activeDecisionSummary =
    workbench.decisionSummaries.find(
      (d) => d.templateId === activeTemplate.templateId,
    ) ?? workbench.decisionSummaries[0]!;
  const sectorMeta =
    CONSULTING_SECTOR_CATALOG.find((s) => s.code === workbench.sectorCode) ??
    CONSULTING_SECTOR_CATALOG[0]!;

  const totalSignedOutputs = workbench.decisionSummaries.reduce(
    (sum, item) => sum + item.completedOutputSlots,
    0,
  );
  const totalRequiredOutputs = workbench.decisionSummaries.reduce(
    (sum, item) => sum + item.totalOutputSlots,
    0,
  );
  const stepProgressPct = Math.round(
    (activeDecisionSummary.completedOutputSlots /
      Math.max(activeDecisionSummary.totalOutputSlots, 1)) *
      100,
  );

  const blockerStickyIds = Array.from(
    new Set(
      activeDecisionSummary.signals
        .filter((sig) => sig.severity === "blocker")
        .flatMap((sig) => sig.relatedStickyIds),
    ),
  );

  const availableSlotsForRole =
    draftIoRole === "input"
      ? activeTemplate.inputSlots.map((s) => ({
          slotKey: s.slotKey,
          label: isZh ? s.label.zh : s.label.en,
          hint: isZh ? s.hint.zh : s.hint.en,
        }))
      : draftIoRole === "output"
        ? activeTemplate.outputSlots.map((s) => ({
            slotKey: s.slotKey,
            label: isZh ? s.label.zh : s.label.en,
            hint: isZh ? s.acceptanceRule.zh : s.acceptanceRule.en,
          }))
        : [];

  const activeSlotLabel =
    availableSlotsForRole.find((s) => s.slotKey === draftSlotKey)?.label ??
    (draftIoRole === "cocreation"
      ? isZh
        ? "团队讨论与 AI 推演"
        : "Discussion & Synthesis"
      : isZh
        ? "自由便利贴"
        : "General Note");

  const openDefaultComposer = () => {
    const firstInput = activeTemplate.inputSlots[0];
    setDraftIoRole("input");
    setDraftSlotKey(firstInput?.slotKey ?? null);
    setDraftSlotHint(
      firstInput ? (isZh ? firstInput.hint.zh : firstInput.hint.en) : "",
    );
    setDraftKind("fact");
    setDraftTeam(isDemoMode ? demoPersona : "frontline");
    setDraftTitle("");
    setDraftBody("");
    setDraftNonAiBaseline(false);
    setComposerAdvancedOpen(false);
    setComposerOpen(true);
  };

  const selectTemplate = (tplId: ConsultingTemplateId) => {
    const targetTpl = workbench.templates.find((t) => t.templateId === tplId);
    setActiveTemplateId(tplId);
    setDraftSlotKey(targetTpl?.inputSlots[0]?.slotKey ?? null);
    setPickedStickyIds([]);
    setHighlightedStickyIds([]);
  };

  return (
    <div className="flex w-full flex-col gap-3 px-3 py-3 md:px-4">
      <header className="flex flex-col gap-2.5 rounded-container border border-border bg-card px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 xl:flex-nowrap">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Link
              href="/consulting"
              className="inline-flex shrink-0 items-center gap-1 rounded-control border border-border px-2.5 py-1.5 text-12 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "项目列表" : "Projects"}</span>
            </Link>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-16 font-semibold text-card-foreground">
                  {workbench.title}
                </h1>
                <Badge tone="neutral" className="hidden shrink-0 sm:inline-flex">
                  {isZh
                    ? (sectorMeta.name.zh.split("（")[0] ?? sectorMeta.name.zh)
                    : sectorMeta.name.en}
                </Badge>
                {isDemoMode && (
                  <Badge
                    tone="ai"
                    data-testid="demo-sandbox-badge"
                    className="shrink-0"
                  >
                    {isZh ? "体验样板" : "Sample"}
                  </Badge>
                )}
                <Badge
                  tone="success"
                  data-testid="privacy-guard-badge"
                  className="hidden shrink-0 md:inline-flex"
                >
                  <Shield className="mr-1 h-3 w-3" aria-hidden="true" />
                  {piiRedactedTotal > 0
                    ? isZh
                      ? `隐私脱敏已拦截 ${piiRedactedTotal} 处`
                      : `PII Redacted (${piiRedactedTotal})`
                    : isZh
                      ? "PII 隐私脱敏护航"
                      : "PII Guard Active"}
                </Badge>
              </div>
              <p className="truncate text-12 text-muted-foreground">
                {workbench.clientName} ·{" "}
                {isZh
                  ? `全流程已确认 ${totalSignedOutputs}/${totalRequiredOutputs}`
                  : `${totalSignedOutputs}/${totalRequiredOutputs} conclusions confirmed`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
            <div
              role="group"
              aria-label={isZh ? "看板视图切换" : "Board view switcher"}
              className="inline-flex items-center gap-1 rounded-control bg-muted p-1"
            >
              <button
                type="button"
                aria-pressed={activeLens === "io_swimlane"}
                data-testid="lens-io-swimlane"
                onClick={() => setActiveLens("io_swimlane")}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-control px-2.5 text-12 font-medium transition-colors",
                  activeLens === "io_swimlane"
                    ? "bg-card text-card-foreground shadow-sm"
                    : "text-muted-foreground hover:text-card-foreground",
                )}
              >
                <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isZh ? "看板流程" : "Flow"}</span>
              </button>
              <button
                type="button"
                aria-pressed={activeLens === "impact_risk_matrix"}
                data-testid="lens-impact-risk-matrix"
                onClick={() => setActiveLens("impact_risk_matrix")}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-control px-2.5 text-12 font-medium transition-colors",
                  activeLens === "impact_risk_matrix"
                    ? "bg-card text-card-foreground shadow-sm"
                    : "text-muted-foreground hover:text-card-foreground",
                )}
              >
                <Grid2x2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isZh ? "优先级象限" : "Priority"}</span>
              </button>
              <button
                type="button"
                aria-pressed={activeLens === "evidence_conflict_graph"}
                data-testid="lens-evidence-conflict-graph"
                onClick={() => setActiveLens("evidence_conflict_graph")}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-control px-2.5 text-12 font-medium transition-colors",
                  activeLens === "evidence_conflict_graph"
                    ? "bg-card text-card-foreground shadow-sm"
                    : "text-muted-foreground hover:text-card-foreground",
                )}
              >
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isZh ? "依据关系" : "Lineage"}</span>
              </button>
            </div>

            <Button
              type="button"
              size="sm"
              variant={filtersOpen ? "secondary" : "outline"}
              aria-pressed={filtersOpen}
              data-testid="toggle-board-filters-btn"
              onClick={() => setFiltersOpen((v) => !v)}
              className="h-8 gap-1.5 text-12"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "筛选" : "Filter"}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={
                studioToolsOpen || rookieBlindMode ? "secondary" : "outline"
              }
              aria-pressed={studioToolsOpen}
              data-testid="toggle-studio-tools-btn"
              onClick={() => setStudioToolsOpen((v) => !v)}
              className="h-8 gap-1.5 text-12"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "演练与设置" : "Drill & Settings"}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={aiDrawerOpen ? "primary" : "outline"}
              data-testid="toggle-ai-drawer-btn"
              onClick={() => setAiDrawerOpen((v) => !v)}
              className="h-8 gap-1.5 text-12"
            >
              <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {aiDrawerOpen
                  ? isZh
                    ? "AI 架构师 · 开"
                    : "AI Architect: On"
                  : isZh
                    ? "展开 AI 架构师"
                    : "AI Architect"}
              </span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="open-print-studio-btn"
              onClick={() => setPrintStudioOpen(true)}
              className="h-8 gap-1.5 text-12"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "打印 A4/A3/A1" : "Print A4/A3/A1"}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant="primary"
              data-testid="open-sticky-composer-btn"
              onClick={openDefaultComposer}
              className="h-8 gap-1.5 text-12"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "贴便利贴" : "Add Sticky"}</span>
            </Button>
          </div>
        </div>

        {studioToolsOpen && (
          <div
            data-testid="studio-tools-drawer"
            className="flex flex-col gap-3 border-t border-border pt-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label={isZh ? "协作可见范围" : "Collaboration visibility"}
                className="flex flex-wrap items-center gap-1.5"
              >
                <span className="mr-1 text-12 font-medium text-muted-foreground">
                  {isZh ? "可见范围：" : "Workspace:"}
                </span>
                {(Object.keys(BOUNDARY_LABELS) as CollaborationBoundary[]).map(
                  (bKey) => (
                    <Button
                      key={bKey}
                      type="button"
                      size="sm"
                      aria-pressed={activeBoundary === bKey}
                      variant={
                        activeBoundary === bKey ? "secondary" : "outline"
                      }
                      data-testid={`boundary-${bKey.replaceAll("_", "-")}`}
                      onClick={() => void handleBoundarySwitch(bKey)}
                      className="h-7 gap-1 text-12"
                    >
                      <Shield className="h-3 w-3" aria-hidden="true" />
                      {isZh
                        ? BOUNDARY_LABELS[bKey].zh
                        : BOUNDARY_LABELS[bKey].en}
                    </Button>
                  ),
                )}
              </div>

              <Button
                type="button"
                size="sm"
                aria-pressed={rookieBlindMode}
                variant={rookieBlindMode ? "secondary" : "outline"}
                data-testid="rookie-blind-mode-toggle"
                onClick={() => setRookieBlindMode((v) => !v)}
                className="h-7 gap-1.5 text-12"
              >
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                {rookieBlindMode
                  ? isZh
                    ? "退出新人盲演"
                    : "Exit Blind Drill"
                  : isZh
                    ? "开启新人盲演（隐藏 AI 标签）"
                    : "Rookie Blind Drill (Hide AI Badges)"}
              </Button>
            </div>

            {isDemoMode && (
              <div
                data-testid="demo-persona-switcher"
                className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-muted px-3 py-2 text-12"
              >
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Users
                    className="h-3.5 w-3.5 text-primary"
                    aria-hidden="true"
                  />
                  <span>
                    {isZh
                      ? "样板体验身份（切换不同团队成员体验跨角色确认与接管）："
                      : "Simulated Team Role (test cross-team sign-off & takeover):"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {HUMAN_TEAMS.map((teamKey) => (
                    <Button
                      key={teamKey}
                      type="button"
                      size="sm"
                      aria-pressed={demoPersona === teamKey}
                      variant={demoPersona === teamKey ? "primary" : "outline"}
                      data-testid={`sandbox-persona-${teamKey.replaceAll("_", "-")}`}
                      onClick={() => {
                        setDemoPersona(teamKey);
                        setDraftTeam(teamKey);
                      }}
                      className="h-7 px-2.5 text-12"
                    >
                      {isZh
                        ? TEAM_TAG_LABELS[teamKey].zh
                        : TEAM_TAG_LABELS[teamKey].en}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div
              data-testid="human-ai-contract-strip"
              className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-muted px-3 py-2 text-12"
            >
              <span className="font-medium text-card-foreground">
                {isZh
                  ? `行业安全底线：${sectorMeta.hardProhibitions.zh}`
                  : `Safety Guardrail: ${sectorMeta.hardProhibitions.en}`}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {CONTRACT_PILLARS.map((pillar) => (
                  <span
                    key={pillar.id}
                    data-testid={`contract-pillar-${pillar.id}`}
                    className="inline-flex items-center gap-1 rounded-pill border border-border bg-card px-2.5 py-0.5 text-11 text-muted-foreground"
                  >
                    <Check
                      className="h-3 w-3 text-primary"
                      aria-hidden="true"
                    />
                    {isZh ? pillar.zh : pillar.en}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </header>

      <section
        data-testid="executive-answer-first-bar"
        aria-label={isZh ? "6 步推进导航与当前核心问题" : "6-Step Journey & Guiding Question"}
        className="flex flex-col gap-3.5 rounded-container border border-border bg-card p-4 shadow-sm"
      >
        <nav
          aria-label={isZh ? "6 步咨询推进路径" : "6 Consulting Steps"}
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6"
        >
          {workbench.templates.map((tpl) => {
            const summary = workbench.decisionSummaries.find(
              (d) => d.templateId === tpl.templateId,
            );
            const meta = HUMAN_STAGE_META[tpl.templateId];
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
                onClick={() => selectTemplate(tpl.templateId)}
                className={cn(
                  "flex flex-col gap-1 rounded-card border px-3 py-2 text-left transition-all duration-base",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-sm"
                    : "border-border bg-background text-card-foreground hover:bg-muted",
                )}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 text-11 font-medium",
                      active
                        ? "text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    <span>
                      {isZh ? `第 ${meta.stepNumber} 步` : `Step ${meta.stepNumber}`}
                    </span>
                    {!tpl.aiPermitted && (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    )}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 text-11 font-semibold",
                      active
                        ? "text-primary-foreground"
                        : isStepComplete
                          ? "text-primary"
                          : "text-muted-foreground",
                    )}
                  >
                    {isStepComplete && (
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    )}
                    {summary
                      ? `${summary.completedOutputSlots}/${summary.totalOutputSlots}`
                      : "0/4"}
                  </span>
                </div>
                <span className="truncate text-13 font-semibold">
                  {isZh
                    ? meta.shortName.zh
                    : meta.shortName.en.replace(/^\d+\.\s*/, "")}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex flex-col justify-between gap-3 border-t border-border pt-3 lg:flex-row lg:items-center">
          <div className="flex flex-col gap-1">
            <p className="text-16 font-semibold text-card-foreground">
              {isZh
                ? activeStageMeta.guidingQuestion.zh
                : activeStageMeta.guidingQuestion.en}
            </p>
            <p className="text-12 text-muted-foreground">
              {isZh
                ? activeStageMeta.actionHint.zh
                : activeStageMeta.actionHint.en}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <Progress
                value={stepProgressPct}
                aria-label={isZh ? "本步结论完成度" : "Step progress"}
                className="h-1.5 w-20"
              />
              <span className="text-12 font-medium text-muted-foreground">
                {activeDecisionSummary.completedOutputSlots}/
                {activeDecisionSummary.totalOutputSlots}
              </span>
            </div>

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
                onClick={() => setHighlightedStickyIds(blockerStickyIds)}
                className="h-7 gap-1 border-destructive text-12 text-destructive transition-colors hover:bg-muted"
              >
                <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                {isZh
                  ? `定位 ${blockerStickyIds.length} 项待解顾虑`
                  : `Locate ${blockerStickyIds.length} Concerns`}
              </Button>
            )}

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
                onClick={() => selectTemplate(nextTemplate.templateId)}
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
      </section>

      {rookieBlindMode && (
        <div
          data-testid="rookie-blind-mode-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-muted px-4 py-2.5 text-12 text-card-foreground"
        >
          <div className="flex items-center gap-2">
            <EyeOff className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>
              {isZh
                ? "新人盲演已开启：已隐藏卡片上的 AI 来源标签，请凭业务事实判断并挑出不合理建议。"
                : "Rookie Blind Drill active: AI origin badges are hidden so staff evaluate proposals on factual merit."}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setRookieBlindMode(false)}
            className="h-7 px-2.5 text-12 transition-colors hover:bg-card"
          >
            {isZh ? "退出盲演" : "Exit"}
          </Button>
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          data-testid="err-consulting-action"
          className="flex items-center gap-2 rounded-card border border-destructive bg-muted px-4 py-2.5 text-13 text-destructive"
        >
          <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </p>
      )}

      {feedbackMsg && (
        <p
          role="status"
          data-testid="saved"
          className="flex items-center gap-2 rounded-card border border-border bg-muted px-4 py-2.5 text-13 text-card-foreground"
        >
          <CheckCircle2
            className="h-4 w-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          <span>{feedbackMsg}</span>
        </p>
      )}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <ConsultingVisualBoard
            isZh={isZh}
            projectTitle={workbench.title}
            industryLabel={isZh ? sectorMeta.name.zh : sectorMeta.name.en}
            stageOrder={Number(activeTemplate.templateId.replace(/\D+/g, "")) || 1}
            stageQuestion={
              isZh ? activeTemplate.summary.zh : activeTemplate.summary.en
            }
            template={activeTemplate}
            lens={activeLens}
            stickies={workbench.stickies}
            edges={workbench.edges}
            pickedStickyIds={pickedStickyIds}
            highlightedStickyIds={highlightedStickyIds}
            rookieBlindMode={rookieBlindMode}
            filtersOpen={filtersOpen}
            busy={busy}
            onToggleFilters={() => setFiltersOpen((v) => !v)}
            onChangeLens={setActiveLens}
            onTogglePick={handleTogglePick}
            onTriggerQuickAiDraft={(focusStickyId) => {
              const target = focusStickyId
                ? workbench.stickies.find((s) => s.id === focusStickyId)
                : undefined;
              if (target) {
                setPickedStickyIds([target.id]);
                void handleRunAiCoCreate(
                  "draft_standardized_outputs",
                  target.title,
                );
              } else {
                void handleRunAiCoCreate("detect_conflicts_and_gaps");
              }
            }}
            onQuickFillSlot={({
              ioRole,
              slotKey,
              kind,
              teamTag,
              label,
              hintText,
              autoNonAiBaseline,
            }) => {
              setDraftIoRole(ioRole);
              setDraftSlotKey(slotKey);
              setDraftSlotHint(hintText);
              setDraftKind(kind);
              setDraftTeam(isDemoMode ? demoPersona : teamTag);
              setDraftTitle(isZh ? `${label}：` : `${label}: `);
              setDraftBody("");
              setDraftNonAiBaseline(autoNonAiBaseline);
              setComposerAdvancedOpen(false);
              setComposerOpen(true);
              setTimeout(() => {
                titleInputRef.current?.focus();
              }, 20);
            }}
            onVote={async (stickyId) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const next = isDemoMode
                  ? applyDemoInteractSticky(workbench, demoPersona, stickyId, {
                      action: "toggle_vote",
                    })
                  : await interactConsultingSticky(projectId, stickyId, {
                      action: "toggle_vote",
                    });
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(err, "投票操作失败。", "Vote failed."),
                );
              } finally {
                setBusy(false);
              }
            }}
            onRaiseObjection={async (stickyId, reason) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "raise_objection" as const,
                  reason,
                  teamTag: isDemoMode ? demoPersona : ("client_it" as const),
                };
                const next = isDemoMode
                  ? applyDemoInteractSticky(
                      workbench,
                      demoPersona,
                      stickyId,
                      payload,
                    )
                  : await interactConsultingSticky(projectId, stickyId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "记录顾虑失败。",
                    "Failed to flag concern.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onResolveObjection={async (stickyId, resolutionNote) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "resolve_objection" as const,
                  resolutionNote,
                };
                const next = isDemoMode
                  ? applyDemoInteractSticky(
                      workbench,
                      demoPersona,
                      stickyId,
                      payload,
                    )
                  : await interactConsultingSticky(projectId, stickyId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "标记解决失败。",
                    "Failed to resolve concern.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onAdoptAiSticky={async (stickyId, adoptedByTeam) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "adopt_ai_candidate" as const,
                  adoptedByTeam: isDemoMode ? demoPersona : adoptedByTeam,
                };
                const next = isDemoMode
                  ? applyDemoInteractSticky(
                      workbench,
                      demoPersona,
                      stickyId,
                      payload,
                    )
                  : await interactConsultingSticky(projectId, stickyId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "采纳 AI 草稿失败。",
                    "Failed to adopt AI draft.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onMoveStickyOnCanvas={async (
              stickyId,
              x,
              y,
              impactScore,
              riskScore,
            ) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "move_position" as const,
                  x,
                  y,
                  impactScore,
                  riskScore,
                };
                const next = isDemoMode
                  ? applyDemoInteractSticky(
                      workbench,
                      demoPersona,
                      stickyId,
                      payload,
                    )
                  : await interactConsultingSticky(projectId, stickyId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "移动白板便利贴失败。",
                    "Failed to move sticky on whiteboard.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onAdjustQuadrant={async (stickyId, impactScore, riskScore) => {
              const target = workbench.stickies.find((s) => s.id === stickyId);
              if (!target) return;
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "move_position" as const,
                  x: target.x,
                  y: target.y,
                  impactScore,
                  riskScore,
                };
                const next = isDemoMode
                  ? applyDemoInteractSticky(
                      workbench,
                      demoPersona,
                      stickyId,
                      payload,
                    )
                  : await interactConsultingSticky(projectId, stickyId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "调整优先级坐标失败。",
                    "Failed to adjust priority scores.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onLinkEdge={async (
              fromStickyId: string,
              toStickyId: string,
              edgeKind: BoardEdgeKind,
            ) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "link_edge" as const,
                  targetStickyId: toStickyId,
                  edgeKind,
                };
                const next = isDemoMode
                  ? applyDemoInteractSticky(
                      workbench,
                      demoPersona,
                      fromStickyId,
                      payload,
                    )
                  : await interactConsultingSticky(
                      projectId,
                      fromStickyId,
                      payload,
                    );
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "建立关联连线失败。",
                    "Failed to link sticky notes.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onSubmitHandoff={async (stickyId, targetTeam) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "submit_to_team" as const,
                  stickyId,
                  targetTeam,
                };
                const next = isDemoMode
                  ? applyDemoHandoffDecision(workbench, demoPersona, payload)
                  : await decideConsultingHandoff(projectId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "提交确认失败。",
                    "Failed to submit for sign-off.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onAcceptOutput={async (stickyId, reviewerTeam) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "accept_output" as const,
                  stickyId,
                  reviewerTeam: isDemoMode ? demoPersona : reviewerTeam,
                  reason: isZh
                    ? "依据与风险边界核对通过"
                    : "Verified evidence and guardrails",
                };
                const next = isDemoMode
                  ? applyDemoHandoffDecision(workbench, demoPersona, payload)
                  : await decideConsultingHandoff(projectId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "确认未通过检查。",
                    "Approval check blocked.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onReturnOutput={async (stickyId, reviewerTeam, reason) => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "return_output" as const,
                  stickyId,
                  reviewerTeam: isDemoMode ? demoPersona : reviewerTeam,
                  reason,
                };
                const next = isDemoMode
                  ? applyDemoHandoffDecision(workbench, demoPersona, payload)
                  : await decideConsultingHandoff(projectId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "退回修改失败。",
                    "Failed to return sticky.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>

        {aiDrawerOpen && (
          <div className="w-full shrink-0 space-y-4 lg:w-[372px] xl:w-[396px]">
            <ConsultingAiNativeCopilot
              isZh={isZh}
              projectTitle={workbench.title}
              sectorName={isZh ? sectorMeta.name.zh : sectorMeta.name.en}
              sectorGuardrail={
                isZh
                  ? sectorMeta.hardProhibitions.zh
                  : sectorMeta.hardProhibitions.en
              }
              activeTemplate={activeTemplate}
              stickies={workbench.stickies}
              edges={workbench.edges}
              aiPermitted={activeTemplate.aiPermitted}
              busy={busy}
              aiPrompt={aiFocusPrompt}
              onAiPromptChange={setAiFocusPrompt}
              onRunAiAction={(mode) => {
                const mapped: AiCoCreateMode =
                  mode === "draft_from_board"
                    ? "draft_standardized_outputs"
                    : mode === "challenge_conflict"
                      ? "detect_conflicts_and_gaps"
                      : "challenge_with_counterexample";
                void handleRunAiCoCreate(mapped, aiFocusPrompt || undefined);
              }}
              onApplyProposalToBoard={async (proposal) => {
                setBusy(true);
                setErrorMsg(null);
                setFeedbackMsg(null);
                try {
                  const firstInput = workbench.stickies.find(
                    (s) =>
                      s.templateId === activeTemplate.templateId &&
                      s.ioRole === "input" &&
                      s.status !== "returned",
                  );
                  const payload = {
                    templateId: activeTemplate.templateId,
                    ioRole: proposal.ioRole,
                    slotKey:
                      proposal.ioRole === "output"
                        ? (activeTemplate.outputSlots[0]?.slotKey ?? null)
                        : null,
                    kind: proposal.kind,
                    teamTag: isDemoMode ? demoPersona : proposal.teamTag,
                    boundary: activeBoundary,
                    title: proposal.title,
                    body: proposal.body,
                    isNonAiBaseline: proposal.isNonAiBaseline,
                    sourceStickyIds: firstInput ? [firstInput.id] : [],
                  };
                  const next = isDemoMode
                    ? applyDemoUpsertSticky(workbench, demoPersona, payload)
                    : await upsertConsultingSticky(projectId, payload);
                  setWorkbench(next);
                  setFeedbackMsg(
                    isZh
                      ? `已将 AI 推演「${proposal.title}」贴上白板并自动连接上游依据。`
                      : `Posted AI proposal "${proposal.title}" to whiteboard with upstream link.`,
                  );
                } catch (err) {
                  setErrorMsg(
                    formatApiFailure(
                      err,
                      "将 AI 推演贴上白板失败。",
                      "Failed to post AI proposal to board.",
                    ),
                  );
                } finally {
                  setBusy(false);
                }
              }}
              onFocusStickyIds={(ids) => setHighlightedStickyIds([...ids])}
              onOpenFullWhiteboard={handleSyncWhiteboard}
              onCloseDrawer={() => setAiDrawerOpen(false)}
            />
            <ConsultingDecisionCopilot
            isZh={isZh}
            template={activeTemplate}
            summary={activeDecisionSummary}
            pickedStickyIds={pickedStickyIds}
            consultantRevoked={workbench.consultantRevoked}
            rookieBlindMode={rookieBlindMode}
            linkedWhiteboardId={workbench.linkedWhiteboardId}
            lastSyncedAt={workbench.lastSyncedAt}
            busy={busy}
            onHighlightStickies={(ids) => setHighlightedStickyIds([...ids])}
            onRunAiCoCreate={handleRunAiCoCreate}
            onLogRollbackReceipt={async (seconds, terminalNote) => {
              setBusy(true);
              setErrorMsg(null);
              setFeedbackMsg(null);
              try {
                const passed = seconds <= 300;
                const payload = {
                  templateId: activeTemplate.templateId,
                  ioRole: "input" as const,
                  slotKey:
                    activeTemplate.templateId === "TPL-05"
                      ? "in_rollback_drill_action"
                      : "in_tool_fence_conflict",
                  kind: passed ? ("action" as const) : ("conflict" as const),
                  teamTag: isDemoMode ? demoPersona : ("fde" as const),
                  boundary: activeBoundary,
                  title: passed
                    ? isZh
                      ? `退回人工实测达标：${seconds}s ≤ 300s（${terminalNote}）`
                      : `Manual Fallback PASS: ${seconds}s <= 300s (${terminalNote})`
                    : isZh
                      ? `退回人工超时待整改：${seconds}s > 300s（${terminalNote}）`
                      : `Manual Fallback FAIL: ${seconds}s > 300s (${terminalNote})`,
                  body: passed
                    ? isZh
                      ? `已在 ${terminalNote} 实测断开 AI 并在 ${seconds} 秒内恢复纯手工流程，满足 5 分钟红线。`
                      : `Verified manual fallback in ${seconds}s on ${terminalNote}, within 300s limit.`
                    : isZh
                      ? `在 ${terminalNote} 实测切回手工耗时 ${seconds} 秒，超出 300 秒上限，需先优化应急预案。`
                      : `Manual recovery took ${seconds}s (>300s cap) on ${terminalNote}; requires remediation.`,
                  isNonAiBaseline: passed,
                  sourceStickyIds: pickedStickyIds,
                };
                const next = isDemoMode
                  ? applyDemoUpsertSticky(workbench, demoPersona, payload)
                  : await upsertConsultingSticky(projectId, payload);
                setWorkbench(next);
                setFeedbackMsg(
                  passed
                    ? isZh
                      ? "已将 5 分钟退回人工达标记录贴上看板。"
                      : "Added passing manual fallback record to the board."
                    : isZh
                      ? "已将退回人工超时记录作为待解顾虑贴上看板。"
                      : "Flagged manual fallback timeout on the board.",
                );
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "记录退回人工演练失败。",
                    "Failed to log fallback drill.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
            onSyncWhiteboard={handleSyncWhiteboard}
            onRevokeConsultants={async () => {
              setBusy(true);
              setErrorMsg(null);
              try {
                const payload = {
                  action: "revoke_external_consultants" as const,
                  confirmationNote:
                    "Stage 09 handover complete: external consulting & FDE write access revoked.",
                };
                const next = isDemoMode
                  ? applyDemoHandoffDecision(workbench, demoPersona, payload)
                  : await decideConsultingHandoff(projectId, payload);
                setWorkbench(next);
                setActiveBoundary("client_operations");
                setFeedbackMsg(
                  isZh
                    ? "已完成客户独立接管：外部顾问与驻场工程师已转为只读。"
                    : "Client takeover complete: external consultant write access revoked.",
                );
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "收回外部写权限失败。",
                    "Failed to revoke external write access.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
          />
          </div>
        )}
      </div>

      <Dialog open={composerOpen} onOpenChange={setComposerOpen}>
        <DialogContent
          data-testid="standardized-sticky-composer"
          className="max-h-[90vh] max-w-lg overflow-y-auto rounded-container p-6"
        >
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="text-16 font-semibold text-card-foreground">
                {isZh ? "贴一张便利贴" : "Add Sticky Note"}
              </DialogTitle>
              <Badge tone="primary" data-testid="composer-slot-context">
                {activeSlotLabel}
              </Badge>
            </div>
            <DialogDescription className="text-12 text-muted-foreground">
              {draftSlotHint ||
                (isZh
                  ? "用一句话写清核心事实、顾虑或结论，方便团队与 AI 对齐。"
                  : "Capture one clear fact, concern, or conclusion per sticky note.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSticky} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sticky-title" className="text-12 font-medium">
                {isZh ? "一句话标题" : "Headline"}
              </Label>
              <Input
                ref={titleInputRef}
                id="sticky-title"
                data-testid="sticky-title-input"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder={
                  isZh
                    ? "例如：金卡延退核对平均耗时 19 分钟"
                    : "e.g. Late-checkout check averages 19 min"
                }
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="sticky-body" className="text-12 font-medium">
                {isZh ? "具体依据或说明" : "Supporting Details"}
              </Label>
              <Textarea
                id="sticky-body"
                data-testid="sticky-body-input"
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                rows={3}
                placeholder={
                  isZh
                    ? "补充现场原话、统计口径、边界条件或判断依据..."
                    : "Add field quotes, baseline metrics, or acceptance criteria..."
                }
                required
              />
            </div>

            <div className="flex flex-col gap-2.5 rounded-card border border-border bg-muted p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-12 text-muted-foreground">
                  {isZh
                    ? `${TEAM_TAG_LABELS[draftTeam].zh} · ${STICKY_KIND_LABELS[draftKind].zh}${draftNonAiBaseline ? " · 非 AI 简单做法" : ""}`
                    : `${TEAM_TAG_LABELS[draftTeam].en} · ${STICKY_KIND_LABELS[draftKind].en}${draftNonAiBaseline ? " · Non-AI Baseline" : ""}`}
                </span>
                <button
                  type="button"
                  data-testid="toggle-composer-advanced-btn"
                  onClick={() => setComposerAdvancedOpen((v) => !v)}
                  className="inline-flex items-center gap-1 text-12 font-medium text-primary transition-colors hover:underline"
                >
                  <span>{isZh ? "调整分类与角色" : "Customize"}</span>
                  {composerAdvancedOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              {composerAdvancedOpen && (
                <div className="flex flex-col gap-3 border-t border-border pt-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label
                        htmlFor="sticky-io-role"
                        className="text-11 text-muted-foreground"
                      >
                        {isZh ? "放入哪一栏" : "Board Column"}
                      </Label>
                      <select
                        id="sticky-io-role"
                        data-testid="sticky-io-role-select"
                        value={draftIoRole}
                        onChange={(e) => {
                          const role = e.target.value as StickyIoRole;
                          setDraftIoRole(role);
                          if (role === "input") {
                            setDraftSlotKey(
                              activeTemplate.inputSlots[0]?.slotKey ?? null,
                            );
                          } else if (role === "output") {
                            setDraftSlotKey(
                              activeTemplate.outputSlots[0]?.slotKey ?? null,
                            );
                          } else {
                            setDraftSlotKey(null);
                          }
                        }}
                        className="h-8 rounded-control border border-input bg-background px-2 text-12 text-card-foreground"
                      >
                        <option value="input">
                          {isZh ? "1. 收集现场依据" : "1. Field Evidence"}
                        </option>
                        <option value="cocreation">
                          {isZh ? "2. 团队讨论与推演" : "2. Discussion"}
                        </option>
                        <option value="output">
                          {isZh ? "3. 本步确认结论" : "3. Conclusions"}
                        </option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label
                        htmlFor="sticky-slot"
                        className="text-11 text-muted-foreground"
                      >
                        {isZh ? "对应清单项" : "Checklist Slot"}
                      </Label>
                      <select
                        id="sticky-slot"
                        data-testid="sticky-slot-select"
                        value={draftSlotKey ?? ""}
                        onChange={(e) =>
                          setDraftSlotKey(e.target.value || null)
                        }
                        disabled={availableSlotsForRole.length === 0}
                        className="h-8 rounded-control border border-input bg-background px-2 text-12 text-card-foreground"
                      >
                        {availableSlotsForRole.length === 0 ? (
                          <option value="">
                            {isZh ? "自由讨论贴" : "Freeform Note"}
                          </option>
                        ) : (
                          availableSlotsForRole.map((slot) => (
                            <option key={slot.slotKey} value={slot.slotKey}>
                              {slot.label}
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label
                        htmlFor="sticky-team"
                        className="text-11 text-muted-foreground"
                      >
                        {isZh ? "发言角色" : "Team Role"}
                      </Label>
                      <select
                        id="sticky-team"
                        data-testid="sticky-team-select"
                        value={draftTeam}
                        onChange={(e) =>
                          setDraftTeam(e.target.value as ConsultingTeamTag)
                        }
                        className="h-8 rounded-control border border-input bg-background px-2 text-12 text-card-foreground"
                      >
                        {HUMAN_TEAMS.map((tKey) => (
                          <option key={tKey} value={tKey}>
                            {isZh
                              ? TEAM_TAG_LABELS[tKey].zh
                              : TEAM_TAG_LABELS[tKey].en}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1">
                      <Label
                        htmlFor="sticky-kind"
                        className="text-11 text-muted-foreground"
                      >
                        {isZh ? "卡片性质" : "Note Kind"}
                      </Label>
                      <select
                        id="sticky-kind"
                        data-testid="sticky-kind-select"
                        value={draftKind}
                        onChange={(e) =>
                          setDraftKind(e.target.value as StickyKind)
                        }
                        className="h-8 rounded-control border border-input bg-background px-2 text-12 text-card-foreground"
                      >
                        {STICKY_KINDS.map((kKey) => (
                          <option key={kKey} value={kKey}>
                            {isZh
                              ? STICKY_KIND_LABELS[kKey].zh
                              : STICKY_KIND_LABELS[kKey].en}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-12 text-card-foreground">
                    <input
                      type="checkbox"
                      data-testid="sticky-non-ai-toggle"
                      checked={draftNonAiBaseline}
                      onChange={(e) => setDraftNonAiBaseline(e.target.checked)}
                      className="h-4 w-4 rounded border-border"
                    />
                    <span>
                      {isZh
                        ? "这是一项「不上 AI 也能先做」的低成本改进基线"
                        : "Mark as low-cost Non-AI Baseline improvement"}
                    </span>
                  </label>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setComposerOpen(false)}
              >
                {isZh ? "取消" : "Cancel"}
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={busy || !draftTitle.trim() || !draftBody.trim()}
                data-testid="sticky-submit-btn"
              >
                {isZh ? "贴上看板" : "Post Sticky"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConsultingPrintStudio
        open={printStudioOpen}
        onOpenChange={setPrintStudioOpen}
        isZh={isZh}
        workbench={workbench}
        activeTemplate={activeTemplate}
        activeSummary={activeDecisionSummary}
        sectorName={isZh ? sectorMeta.name.zh : sectorMeta.name.en}
        sectorGuardrail={
          isZh
            ? sectorMeta.hardProhibitions.zh
            : sectorMeta.hardProhibitions.en
        }
      />
    </div>
  );
}
