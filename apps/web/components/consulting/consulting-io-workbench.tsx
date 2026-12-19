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
  type ConsultingTemplateId,
  type ConsultingTeamTag,
  type StickyIoRole,
  type StickyKind,
} from "@repo/contracts/consulting-io-board";
import {
  AlertOctagon,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Crosshair,
  EyeOff,
  Lock,
  Plus,
  RotateCcw,
  Shield,
  StickyNote,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  aiCoCreateConsultingStickies,
  decideConsultingHandoff,
  getConsultingWorkbench,
  interactConsultingSticky,
  syncConsultingBoardToWhiteboard,
  upsertConsultingSticky,
} from "@/lib/live-consulting-io-board";
import { createBoard } from "@/lib/live-whiteboard";
import { ConsultingDecisionCopilot } from "./consulting-decision-copilot";
import {
  ConsultingVisualBoard,
  STICKY_KIND_LABELS,
  TEAM_TAG_LABELS,
} from "./consulting-visual-board";

const BOUNDARY_LABELS: Record<
  CollaborationBoundary,
  { readonly zh: string; readonly en: string }
> = {
  consulting_internal: { zh: "咨询内部私稿", en: "Consulting Internal" },
  joint_project_room: { zh: "联合项目共创室", en: "Joint Project Room" },
  client_operations: { zh: "客户独立运营域", en: "Client Operations" },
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

  const [composerOpen, setComposerOpen] = React.useState<boolean>(false);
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

  const formatApiFailure = React.useCallback(
    (err: unknown, fallbackZh: string, fallbackEn: string) => {
      if (err instanceof ApiError) {
        if (err.reasonCode === "SELF_REVIEW_FORBIDDEN") {
          return isZh
            ? "职责分离门禁拦截：提交人与独立验收人不能为同一自然人账号。"
            : "Separation of Duties: Submitter cannot self-approve their own output sticky.";
        }
        if (err.reasonCode === "BLOCKING_OBJECTION_OPEN") {
          return isZh
            ? "阻断门禁拦截：该输出贴仍存在未决阻断异议或冲突虚线，高票不能替代异议消解。"
            : "Blocked: Resolve open blocking objections and conflict links before sign-off.";
        }
        if (err.reasonCode === "MISSING_SOURCE_STICKIES") {
          return isZh
            ? "溯源门禁拦截：标准输出贴缺少上游现场事实/观察支撑连线，禁止孤证签认。"
            : "Evidence Gate: Link upstream Fact or Observation stickies before signing off.";
        }
        if (err.reasonCode === "HUMAN_ONLY_AI_FORBIDDEN") {
          return isZh
            ? "零 AI 门禁拦截：客户接管盲演阶段严禁调用 AI 助手。"
            : "Zero-AI Gate: AI synthesis is forbidden during client takeover blind drills.";
        }
        if (err.reasonCode === "CONSULTANT_ACCESS_REVOKED") {
          return isZh
            ? "撤权门禁拦截：外部咨询顾问与 FDE 权限已收回，仅允许客户团队操作。"
            : "Revoked: External consultant and FDE write access has been revoked.";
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
        const seeded = buildInitialDemoWorkbench();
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
            "加载咨询标准化 I/O 决策工作台失败，请检查项目访问权限。",
            "Failed to load consulting I/O decision workbench.",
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
      const payload = {
        templateId: activeTemplateId,
        ioRole: draftIoRole,
        slotKey: draftSlotKey,
        kind: draftKind,
        teamTag: draftTeam,
        boundary: activeBoundary,
        title: draftTitle.trim(),
        body: draftBody.trim(),
        isNonAiBaseline: draftNonAiBaseline,
        sourceStickyIds: pickedStickyIds,
      };
      const next = isDemoMode
        ? applyDemoUpsertSticky(workbench, demoPersona, payload)
        : await upsertConsultingSticky(projectId, payload);
      setWorkbench(next);
      setDraftTitle("");
      setDraftBody("");
      setDraftNonAiBaseline(false);
      setComposerOpen(false);
      setFeedbackMsg(
        isZh
          ? "标准化便利贴已上墙并更新 Board 决策诊断。"
          : "Standardized sticky posted to Board.",
      );
    } catch (err) {
      setErrorMsg(
        formatApiFailure(
          err,
          "新增便利贴失败，请检查输入与权限。",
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
      const payload = {
        templateId: activeTemplateId,
        mode,
        pickedStickyIds,
        promptFocus,
      };
      const res = isDemoMode
        ? applyDemoAiCoCreate(workbench, demoPersona, payload)
        : await aiCoCreateConsultingStickies(projectId, payload);
      setWorkbench(res.workbench);
      setHighlightedStickyIds(res.generatedStickies.map((s) => s.id));
      setFeedbackMsg(
        isZh
          ? `AI 已结合 Board 信号生成 ${res.generatedStickies.length} 张候选便利贴，请责任团队核对认领。`
          : `AI generated ${res.generatedStickies.length} traceable candidate stickies.`,
      );
    } catch (err) {
      setErrorMsg(
        formatApiFailure(
          err,
          "AI 便利贴共创执行被拒绝。",
          "AI sticky co-creation rejected.",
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
      if (isDemoMode) {
        const syncedAt = new Date().toISOString();
        setWorkbench({
          ...workbench,
          linkedWhiteboardId: "wb-demo-hotel-h17",
          lastSyncedAt: syncedAt,
        });
        setFeedbackMsg(
          isZh
            ? `已投射 ${workbench.stickies.length} 张便利贴与 ${workbench.edges.length} 条连线至产品白板。`
            : `Projected ${workbench.stickies.length} stickies and ${workbench.edges.length} links to Whiteboard.`,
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
          // If standalone board creation is restricted in current org context, let service bind deterministic projection ID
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
          ? `已投射 ${res.projectedStickyCount} 张便利贴与 ${res.projectedConnectorCount} 条连线至产品白板。`
          : `Projected ${res.projectedStickyCount} stickies and ${res.projectedConnectorCount} links to Whiteboard.`,
      );
    } catch (err) {
      setErrorMsg(
        formatApiFailure(
          err,
          "同步至产品白板失败。",
          "Failed to sync with Whiteboard.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-6">
        <div data-testid="loading" className="flex flex-col gap-3 animate-pulse">
          <div className="h-16 rounded-xl bg-muted" />
          <div className="h-96 rounded-xl bg-muted" />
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
            className="rounded-lg border border-destructive bg-muted p-4 text-sm text-destructive"
          >
            {errorMsg}
          </p>
        )}
        <div
          data-testid="empty"
          className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-12 text-center"
        >
          <p className="text-sm text-muted-foreground">
            {isZh
              ? "未找到该咨询项目或当前账号无权查看。"
              : "Consulting engagement not found or access denied."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="primary"
              data-testid="retry-load-workbench-btn"
              onClick={() => void loadWorkbench()}
              className="gap-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {isZh ? "重新加载工作台" : "Retry Loading"}
            </Button>
            <Link href="/consulting">
              <Button size="sm" variant="outline">
                {isZh ? "返回咨询中心" : "Back to Consulting Hub"}
              </Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeTemplate =
    workbench.templates.find((t) => t.templateId === activeTemplateId) ??
    workbench.templates[0]!;
  const activeDecisionSummary =
    workbench.decisionSummaries.find((d) => d.templateId === activeTemplateId) ??
    workbench.decisionSummaries[0]!;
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

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/consulting"
              className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "咨询大厅" : "Consulting Hub"}</span>
            </Link>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold text-card-foreground">
                  {workbench.title}
                </h1>
                <Badge tone="neutral">
                  {sectorMeta.code} ·{" "}
                  {isZh ? sectorMeta.name.zh : sectorMeta.name.en}
                </Badge>
                {isDemoMode && (
                  <Badge tone="ai" data-testid="demo-sandbox-badge">
                    {isZh ? "交互样板间沙盒" : "Interactive Demo Sandbox"}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {isZh
                  ? `客户：${workbench.clientName} ｜ 行业红线：${sectorMeta.hardProhibitions.zh}`
                  : `Client: ${workbench.clientName} | Guardrails: ${sectorMeta.hardProhibitions.en}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label={isZh ? "三层协作边界切换" : "Collaboration boundary"}
              className="flex flex-wrap items-center gap-1"
            >
              {(Object.keys(BOUNDARY_LABELS) as CollaborationBoundary[]).map(
                (bKey) => (
                  <Button
                    key={bKey}
                    type="button"
                    size="sm"
                    aria-pressed={activeBoundary === bKey}
                    variant={activeBoundary === bKey ? "secondary" : "ghost"}
                    data-testid={`boundary-${bKey.replaceAll("_", "-")}`}
                    onClick={() => void handleBoundarySwitch(bKey)}
                    className="h-8 gap-1 text-xs transition-colors hover:bg-muted"
                  >
                    <Shield className="h-3 w-3" aria-hidden="true" />
                    {isZh ? BOUNDARY_LABELS[bKey].zh : BOUNDARY_LABELS[bKey].en}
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
              className="h-8 gap-1.5 text-xs"
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              {rookieBlindMode
                ? isZh
                  ? "退出新人盲演"
                  : "Exit Blind Mode"
                : isZh
                  ? "新人反向盲演"
                  : "Rookie Blind Drill"}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="primary"
              data-testid="open-sticky-composer-btn"
              onClick={() => setComposerOpen((prev) => !prev)}
              className="h-8 gap-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {isZh ? "新建标准便利贴" : "New Sticky"}
            </Button>
          </div>
        </div>

        {isDemoMode && (
          <div
            data-testid="demo-persona-switcher"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs"
          >
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>
                {isZh
                  ? "当前模拟自然人角色（用于体验跨团队禁自审与撤权门禁）："
                  : "Active Simulated Persona (test separation-of-duties & revocation):"}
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
                  className="h-7 px-2 text-xs"
                >
                  {isZh ? TEAM_TAG_LABELS[teamKey].zh : TEAM_TAG_LABELS[teamKey].en}
                </Button>
              ))}
            </div>
          </div>
        )}

        <nav
          aria-label={
            isZh ? "6 张标准化 I/O 模板切换" : "6 Standardized I/O Templates"
          }
          className="grid grid-cols-2 gap-1.5 border-t border-border pt-3 sm:grid-cols-3 lg:grid-cols-6"
        >
          {workbench.templates.map((tpl) => {
            const summary = workbench.decisionSummaries.find(
              (d) => d.templateId === tpl.templateId,
            );
            const active = tpl.templateId === activeTemplateId;
            return (
              <Button
                key={tpl.templateId}
                type="button"
                size="sm"
                aria-pressed={active}
                variant={active ? "primary" : "outline"}
                data-testid={`template-tab-${tpl.templateId}`}
                onClick={() => {
                  setActiveTemplateId(tpl.templateId);
                  setDraftSlotKey(tpl.inputSlots[0]?.slotKey ?? null);
                  setPickedStickyIds([]);
                  setHighlightedStickyIds([]);
                }}
                className="h-auto flex-col items-start gap-1 px-2.5 py-2 text-left"
              >
                <div className="flex w-full items-center justify-between gap-1 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1">
                    {tpl.templateId}
                    {!tpl.aiPermitted && (
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    )}
                  </span>
                  <span>
                    {summary
                      ? `${summary.completedOutputSlots}/${summary.totalOutputSlots}`
                      : "0/4"}
                  </span>
                </div>
                <span
                  className={
                    active
                      ? "w-full truncate text-xs"
                      : "w-full truncate text-xs text-muted-foreground"
                  }
                >
                  {isZh
                    ? tpl.title.zh.replace(/^TPL-0\d\s*/, "")
                    : tpl.title.en.replace(/^TPL-0\d\s*/, "")}
                </span>
              </Button>
            );
          })}
        </nav>
      </header>

      <section
        data-testid="executive-answer-first-bar"
        aria-label={
          isZh
            ? "高管金字塔结论先行决策摘要条"
            : "Executive Answer-First Decision Bar"
        }
        className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3.5 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={
                activeDecisionSummary.readinessVerdict === "go"
                  ? "success"
                  : activeDecisionSummary.readinessVerdict ===
                      "return_for_evidence"
                    ? "danger"
                    : "warning"
              }
            >
              {activeDecisionSummary.readinessVerdict === "go" ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  {isZh ? "金字塔结论：准予放行 (GO)" : "Verdict: GO"}
                </span>
              ) : activeDecisionSummary.readinessVerdict ===
                "return_for_evidence" ? (
                <span className="inline-flex items-center gap-1">
                  <AlertOctagon className="h-3 w-3" aria-hidden="true" />
                  {isZh
                    ? "金字塔结论：退回补证 (RETURN)"
                    : "Verdict: RETURN FOR EVIDENCE"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {isZh
                    ? "金字塔结论：有条件保持 (HOLD)"
                    : "Verdict: HOLD WITH CONDITIONS"}
                </span>
              )}
            </Badge>

            <span className="text-xs font-medium text-card-foreground">
              {isZh
                ? activeDecisionSummary.nextRecommendation.zh
                : activeDecisionSummary.nextRecommendation.en}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="outline">
              {isZh
                ? `本卡签认 ${activeDecisionSummary.completedOutputSlots}/${activeDecisionSummary.totalOutputSlots}`
                : `Card ${activeDecisionSummary.completedOutputSlots}/${activeDecisionSummary.totalOutputSlots}`}
            </Badge>
            <Badge tone="neutral">
              {isZh
                ? `全局签认 ${totalSignedOutputs}/${totalRequiredOutputs}`
                : `Total ${totalSignedOutputs}/${totalRequiredOutputs}`}
            </Badge>
            <Badge
              tone={activeDecisionSummary.hasNonAiBaseline ? "primary" : "attention"}
              data-testid="executive-non-ai-baseline-pill"
            >
              {activeDecisionSummary.hasNonAiBaseline
                ? isZh
                  ? "非 AI 基线已对照"
                  : "Non-AI Baseline Ready"
                : isZh
                  ? "缺非 AI 低成本基线"
                  : "Missing Non-AI Baseline"}
            </Badge>
            {!rookieBlindMode && blockerStickyIds.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="executive-locate-blockers-btn"
                onClick={() => setHighlightedStickyIds(blockerStickyIds)}
                className="h-7 gap-1 px-2 text-xs transition-colors hover:bg-muted"
              >
                <Crosshair className="h-3 w-3 text-destructive" aria-hidden="true" />
                {isZh
                  ? `定位 ${blockerStickyIds.length} 张阻塞贴`
                  : `Locate ${blockerStickyIds.length} Blockers`}
              </Button>
            )}
          </div>
        </div>
      </section>

      <section
        role="region"
        aria-label={
          isZh ? "AI 原生人机任务契约四铁律" : "Human-AI Task Contract 4 Pillars"
        }
        data-testid="human-ai-contract-strip"
        className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-card p-3 text-xs sm:grid-cols-2 lg:grid-cols-4"
      >
        <div
          data-testid="contract-pillar-readonly-inputs"
          className="flex flex-col gap-0.5 rounded-lg border border-border bg-muted p-2.5"
        >
          <span className="font-semibold text-card-foreground">
            {isZh ? "① 只读输入取证" : "1. Read-Only Inputs"}
          </span>
          <span className="text-muted-foreground">
            {isZh
              ? `当前已挂载 ${activeDecisionSummary.inputEvidenceCount} 份现场事实/观察贴，严禁读取越权私密库。`
              : `${activeDecisionSummary.inputEvidenceCount} field evidence stickies mounted read-only.`}
          </span>
        </div>

        <div
          data-testid="contract-pillar-candidate-drafts"
          className="flex flex-col gap-0.5 rounded-lg border border-border bg-muted p-2.5"
        >
          <span className="font-semibold text-card-foreground">
            {activeTemplate.aiPermitted
              ? isZh
                ? "② 候选草稿隔离"
                : "2. Candidate-Only Drafts"
              : isZh
                ? "② 零 AI 接管硬锁"
                : "2. Zero-AI Hard Lock"}
          </span>
          <span
            className={
              activeTemplate.aiPermitted
                ? "text-muted-foreground"
                : "font-medium text-destructive"
            }
          >
            {activeTemplate.aiPermitted
              ? isZh
                ? "AI 仅产出待核验候选贴，须由责任团队显式认领后方可移交。"
                : "AI generates draft stickies only; human team must explicitly adopt."
              : isZh
                ? "本阶段已物理阻断模型调用，必须由客户班组零提示独立完成。"
                : "Model synthesis blocked; client staff operate unassisted."}
          </span>
        </div>

        <div
          data-testid="contract-pillar-zero-writeback"
          className="flex flex-col gap-0.5 rounded-lg border border-border bg-muted p-2.5"
        >
          <span className="font-semibold text-card-foreground">
            {isZh ? "③ 零自动写回生产系统" : "3. Zero Auto-Writeback"}
          </span>
          <span className="text-muted-foreground">
            {isZh
              ? sectorMeta.hardProhibitions.zh
              : sectorMeta.hardProhibitions.en}
          </span>
        </div>

        <div
          data-testid="contract-pillar-human-signoff"
          className="flex flex-col gap-0.5 rounded-lg border border-border bg-muted p-2.5"
        >
          <span className="font-semibold text-card-foreground">
            {isZh ? "④ 自然人职责分离签认" : "4. Separation-of-Duties Sign-Off"}
          </span>
          <span className="text-muted-foreground">
            {workbench.consultantRevoked
              ? isZh
                ? "外部顾问写权限已撤销，当前仅客户自营团队可签批。"
                : "External consultants revoked; client-only sign-off active."
              : isZh
                ? "禁同一自然人自审，且未决阻断异议无条件冻结高票通过。"
                : "Self-review forbidden; open objections override vote counts."}
          </span>
        </div>
      </section>

      {rookieBlindMode && (
        <div
          role="status"
          data-testid="rookie-blind-mode-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning bg-warning-tint px-4 py-2.5 text-xs font-medium text-warning-tint-foreground"
        >
          <span>
            {isZh
              ? "新人/替补反向盲演模式已开启：顾问提示语、主责剧透与 AI 候选标签已隐藏，请检验一线人员能否独立识破可疑草稿并切回人工。"
              : "Rookie Blind Rehearsal Mode Active: Consultant hints and AI labels are masked to test frontline error-detection."}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setRookieBlindMode(false)}
            className="h-7 bg-background text-xs text-card-foreground"
          >
            {isZh ? "恢复完整顾问视图" : "Exit Blind Mode"}
          </Button>
        </div>
      )}

      {errorMsg && (
        <p
          role="alert"
          data-testid="err-consulting-action"
          className="rounded-lg border border-destructive bg-muted px-4 py-2.5 text-xs font-medium text-destructive"
        >
          {errorMsg}
        </p>
      )}

      {feedbackMsg && (
        <p
          role="status"
          data-testid="saved"
          className="rounded-lg border border-border bg-muted px-4 py-2.5 text-xs font-medium text-card-foreground transition-opacity duration-base"
        >
          {feedbackMsg}
        </p>
      )}

      {composerOpen && (
        <Card
          data-testid="standardized-sticky-composer"
          className="flex flex-col gap-3 border-border bg-card p-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <StickyNote className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-card-foreground">
                {isZh
                  ? `发布标准化便利贴至 ${activeTemplate.templateId}`
                  : `Post Standardized Sticky to ${activeTemplate.templateId}`}
              </h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setComposerOpen(false)}
              className="h-7 text-xs transition-colors hover:bg-muted"
            >
              {isZh ? "收起" : "Close"}
            </Button>
          </div>

          {draftSlotKey && (
            <div
              data-testid="composer-slot-context"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted px-3 py-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="primary">{draftSlotKey}</Badge>
                <span className="text-muted-foreground">
                  {draftSlotHint ||
                    availableSlotsForRole.find((s) => s.slotKey === draftSlotKey)
                      ?.hint ||
                    ""}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDraftSlotKey(null);
                  setDraftSlotHint("");
                }}
                className="h-6 px-2 text-xs transition-colors hover:bg-background"
              >
                {isZh ? "解除槽位绑定" : "Unbind Slot"}
              </Button>
            </div>
          )}

          <form
            onSubmit={handleCreateSticky}
            className="grid grid-cols-1 gap-3 md:grid-cols-12"
          >
            <div className="flex flex-col gap-1.5 md:col-span-4">
              <Label>{isZh ? "团队身份标签" : "Team Tag"}</Label>
              <div className="flex flex-wrap gap-1">
                {HUMAN_TEAMS.map((tKey) => (
                  <Button
                    key={tKey}
                    type="button"
                    size="sm"
                    variant={draftTeam === tKey ? "primary" : "outline"}
                    onClick={() => setDraftTeam(tKey)}
                    className="h-7 px-2 text-xs"
                  >
                    {isZh ? TEAM_TAG_LABELS[tKey].zh : TEAM_TAG_LABELS[tKey].en}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-4">
              <Label>{isZh ? "I/O 泳道与标准槽位" : "I/O Lane & Slot"}</Label>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { key: "input", zh: "标准输入", en: "Input" },
                    { key: "cocreation", zh: "共创推演", en: "Co-Creation" },
                    { key: "output", zh: "标准输出", en: "Output" },
                  ] as const
                ).map((roleItem) => (
                  <Button
                    key={roleItem.key}
                    type="button"
                    size="sm"
                    variant={draftIoRole === roleItem.key ? "secondary" : "outline"}
                    onClick={() => {
                      setDraftIoRole(roleItem.key);
                      if (roleItem.key === "input") {
                        const first = activeTemplate.inputSlots[0];
                        setDraftSlotKey(first?.slotKey ?? null);
                        setDraftSlotHint(
                          first ? (isZh ? first.hint.zh : first.hint.en) : "",
                        );
                      } else if (roleItem.key === "output") {
                        const first = activeTemplate.outputSlots[0];
                        setDraftSlotKey(first?.slotKey ?? null);
                        setDraftSlotHint(
                          first
                            ? isZh
                              ? first.acceptanceRule.zh
                              : first.acceptanceRule.en
                            : "",
                        );
                        setDraftKind("decision");
                      } else {
                        setDraftSlotKey(null);
                        setDraftSlotHint("");
                      }
                    }}
                    className="h-7 px-2.5 text-xs transition-colors hover:bg-muted"
                  >
                    {isZh ? roleItem.zh : roleItem.en}
                  </Button>
                ))}
              </div>
              {availableSlotsForRole.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {availableSlotsForRole.map((slotOpt) => (
                    <Button
                      key={slotOpt.slotKey}
                      type="button"
                      size="sm"
                      variant={
                        draftSlotKey === slotOpt.slotKey ? "primary" : "outline"
                      }
                      onClick={() => {
                        setDraftSlotKey(slotOpt.slotKey);
                        setDraftSlotHint(slotOpt.hint);
                        if (slotOpt.slotKey.includes("non_ai")) {
                          setDraftNonAiBaseline(true);
                        }
                      }}
                      className="h-6 px-2 text-xs"
                    >
                      {slotOpt.label.slice(0, 14)}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-4">
              <Label>{isZh ? "便利贴语义类型" : "Sticky Kind"}</Label>
              <div className="flex flex-wrap gap-1">
                {STICKY_KINDS.map((kKey) => (
                  <Button
                    key={kKey}
                    type="button"
                    size="sm"
                    variant={draftKind === kKey ? "secondary" : "outline"}
                    onClick={() => setDraftKind(kKey)}
                    className="h-7 px-2 text-xs transition-colors hover:bg-muted"
                  >
                    {isZh ? STICKY_KIND_LABELS[kKey].zh : STICKY_KIND_LABELS[kKey].en}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-5">
              <Label htmlFor="sticky-draft-title">
                {isZh ? "便利贴标题（简明结论/事实）" : "Sticky Title"}
              </Label>
              <Input
                ref={titleInputRef}
                id="sticky-draft-title"
                data-testid="sticky-title-input"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder={
                  isZh
                    ? "例如：值班经理巡楼时授权副理 5 分钟内接手回告"
                    : "Concise sticky title"
                }
              />
            </div>

            <div className="flex flex-col gap-1.5 md:col-span-7">
              <Label htmlFor="sticky-draft-body">
                {isZh
                  ? "标准化正文（含来源依据、分母口径或验收边界）"
                  : "Standardized Body"}
              </Label>
              <Textarea
                id="sticky-draft-body"
                data-testid="sticky-body-input"
                rows={2}
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                placeholder={
                  draftSlotHint ||
                  (isZh
                    ? "写明现场证据、数字口径或禁止动作..."
                    : "Evidence details and acceptance criteria...")
                }
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-12">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  aria-pressed={draftNonAiBaseline}
                  variant={draftNonAiBaseline ? "primary" : "outline"}
                  onClick={() => setDraftNonAiBaseline((v) => !v)}
                  className="h-8 text-xs"
                >
                  {draftNonAiBaseline
                    ? isZh
                      ? "✓ 已标记为「非 AI 对照基线」"
                      : "Marked as Non-AI Baseline"
                    : isZh
                      ? "标记为「非 AI 低成本对照基线」"
                      : "Mark as Non-AI Baseline"}
                </Button>
                {pickedStickyIds.length > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {isZh
                      ? `将自动连线溯源至已拾取的 ${pickedStickyIds.length} 张贴`
                      : `Auto-links to ${pickedStickyIds.length} picked stickies`}
                  </span>
                )}
              </div>

              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={busy || !draftTitle.trim() || !draftBody.trim()}
                data-testid="sticky-submit-btn"
                className="h-8 px-4 text-xs"
              >
                {isZh ? "贴上决策 Board" : "Post to Board"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <ConsultingVisualBoard
            isZh={isZh}
            template={activeTemplate}
            lens={activeLens}
            stickies={workbench.stickies}
            edges={workbench.edges}
            pickedStickyIds={pickedStickyIds}
            highlightedStickyIds={highlightedStickyIds}
            rookieBlindMode={rookieBlindMode}
            busy={busy}
            onChangeLens={setActiveLens}
            onTogglePick={handleTogglePick}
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
              setDraftTeam(teamTag);
              setDraftTitle(isZh ? `${label}：` : `${label}: `);
              setDraftBody("");
              setDraftNonAiBaseline(autoNonAiBaseline);
              setComposerOpen(true);
              setTimeout(() => {
                titleInputRef.current?.focus();
              }, 0);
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
                    "挂接阻断异议失败。",
                    "Failed to raise blocking objection.",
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
                    "消解异议失败。",
                    "Failed to resolve objection.",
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
                  adoptedByTeam,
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
                    "认领 AI 贴失败。",
                    "Failed to adopt AI sticky.",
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
                    "调整矩阵坐标失败。",
                    "Failed to adjust quadrant scores.",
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
                  formatApiFailure(err, "建立连线失败。", "Failed to link edge."),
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
                    "提交跨团队交接失败。",
                    "Handoff failed.",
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
                  reviewerTeam,
                  reason: isZh
                    ? "证据链与护栏核验通过"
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
                    "签认被门禁拦截。",
                    "Sign-off blocked.",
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
                  reviewerTeam,
                  reason,
                };
                const next = isDemoMode
                  ? applyDemoHandoffDecision(workbench, demoPersona, payload)
                  : await decideConsultingHandoff(projectId, payload);
                setWorkbench(next);
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(err, "退回操作失败。", "Return failed."),
                );
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>

        <div className="lg:col-span-4">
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
                  templateId: activeTemplateId,
                  ioRole: "input" as const,
                  slotKey:
                    activeTemplateId === "TPL-05"
                      ? "in_rollback_drill_action"
                      : "in_tool_fence_conflict",
                  kind: passed ? ("action" as const) : ("conflict" as const),
                  teamTag: isDemoMode ? demoPersona : ("fde" as const),
                  boundary: activeBoundary,
                  title: passed
                    ? isZh
                      ? `回退演练达标回执：${seconds}s ≤ 300s（${terminalNote}）`
                      : `Rollback Drill PASS: ${seconds}s <= 300s (${terminalNote})`
                    : isZh
                      ? `回退演练超标阻断：${seconds}s > 300s（${terminalNote}）`
                      : `Rollback Drill FAIL: ${seconds}s > 300s (${terminalNote})`,
                  body: passed
                    ? isZh
                      ? `已在 ${terminalNote} 实测清缓存断开 AI 并在 ${seconds} 秒内恢复纯手工闭环，满足 ≤5 分钟放行红线。`
                      : `Verified manual fallback in ${seconds}s on ${terminalNote}, within 300s SLA.`
                    : isZh
                      ? `在 ${terminalNote} 实测切回纯手工耗时 ${seconds} 秒，超出 300 秒硬上限，触发试点放行阻断。`
                      : `Manual recovery took ${seconds}s (>300s hard cap) on ${terminalNote}; blocking release.`,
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
                      ? "已将 ≤5 分钟回退演练达标回执贴上决策 Board。"
                      : "Logged passing rollback receipt sticky to Board."
                    : isZh
                      ? "已将回退超时记录作为阻断冲突贴挂上决策 Board。"
                      : "Logged rollback SLA breach as blocking conflict sticky.",
                );
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "记录回退演练回执失败。",
                    "Failed to log rollback drill receipt.",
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
                    ? "已执行阶段 09 撤权：外部顾问与 FDE 写权限已失效，已切至客户独立运营域。"
                    : "External consultant access revoked; switched to Client Operations.",
                );
              } catch (err) {
                setErrorMsg(
                  formatApiFailure(
                    err,
                    "执行撤权失败。",
                    "Failed to revoke external consultant access.",
                  ),
                );
              } finally {
                setBusy(false);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
