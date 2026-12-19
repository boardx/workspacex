"use client";

import * as React from "react";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  AlertOctagon,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Columns3,
  GitBranch,
  LayoutGrid,
  Link2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  ThumbsUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const TEAM_TAG_LABELS: Record<
  CIB.ConsultingTeamTag,
  { readonly zh: string; readonly en: string }
> = {
  frontline: { zh: "一线团队", en: "Frontline" },
  client_biz: { zh: "客户业务", en: "Client Biz" },
  client_it: { zh: "客户 IT/质检", en: "Client IT/QA" },
  consulting: { zh: "咨询顾问", en: "Consultant" },
  fde: { zh: "驻场 FDE", en: "FDE Engineer" },
  ai_candidate: { zh: "AI 候选贴", en: "AI Candidate" },
};

export const STICKY_KIND_LABELS: Record<
  CIB.StickyKind,
  { readonly zh: string; readonly en: string }
> = {
  fact: { zh: "事实 Fact", en: "Fact" },
  observation: { zh: "观察 Obs", en: "Observation" },
  idea: { zh: "方案 Idea", en: "Idea" },
  conflict: { zh: "冲突 Conflict", en: "Conflict" },
  action: { zh: "行动 Action", en: "Action" },
  decision: { zh: "决定 Decision", en: "Decision" },
};

export const STICKY_STATUS_LABELS: Record<
  CIB.StickyLifecycleStatus,
  { readonly zh: string; readonly en: string }
> = {
  draft: { zh: "草稿", en: "Draft" },
  ai_suggested: { zh: "AI 待核验", en: "AI Suggested" },
  team_handoff: { zh: "待跨团队验收", en: "In Handoff" },
  accepted: { zh: "已签认生效", en: "Accepted" },
  returned: { zh: "已退回修订", en: "Returned" },
};

export interface ConsultingVisualBoardProps {
  readonly isZh: boolean;
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly lens: CIB.BoardVisualLens;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
  readonly pickedStickyIds: readonly string[];
  readonly highlightedStickyIds: readonly string[];
  readonly rookieBlindMode?: boolean;
  readonly busy: boolean;
  readonly onChangeLens: (lens: CIB.BoardVisualLens) => void;
  readonly onTogglePick: (stickyId: string) => void;
  readonly onQuickFillSlot: (params: {
    ioRole: CIB.StickyIoRole;
    slotKey: string;
    kind: CIB.StickyKind;
    teamTag: CIB.ConsultingTeamTag;
    label: string;
    hintText: string;
    autoNonAiBaseline: boolean;
  }) => void;
  readonly onVote: (stickyId: string) => void;
  readonly onRaiseObjection: (stickyId: string, reason: string) => void;
  readonly onResolveObjection: (stickyId: string, resolutionNote: string) => void;
  readonly onAdoptAiSticky: (stickyId: string, adoptedByTeam: CIB.ConsultingTeamTag) => void;
  readonly onAdjustQuadrant: (stickyId: string, impactScore: number, riskScore: number) => void;
  readonly onLinkEdge: (
    fromStickyId: string,
    toStickyId: string,
    edgeKind: CIB.BoardEdgeKind,
  ) => void;
  readonly onSubmitHandoff: (stickyId: string, targetTeam: CIB.ConsultingTeamTag) => void;
  readonly onAcceptOutput: (stickyId: string, reviewerTeam: CIB.ConsultingTeamTag) => void;
  readonly onReturnOutput: (stickyId: string, reviewerTeam: CIB.ConsultingTeamTag, reason: string) => void;
}

export function ConsultingVisualBoard(props: ConsultingVisualBoardProps) {
  const {
    isZh,
    template,
    lens,
    stickies,
    edges,
    pickedStickyIds,
    highlightedStickyIds,
    rookieBlindMode = false,
    busy,
  } = props;

  const [objectingId, setObjectingId] = React.useState<string | null>(null);
  const [objectionText, setObjectionText] = React.useState<string>("");
  const [resolutionNotes, setResolutionNotes] = React.useState<
    Record<string, string>
  >({});
  const [linkSourceId, setLinkSourceId] = React.useState<string | null>(null);
  const [workshopPhase, setWorkshopPhase] = React.useState<
    "all" | "diverge" | "conflict" | "converge"
  >("all");
  const [teamFilter, setTeamFilter] =
    React.useState<CIB.ConsultingTeamTag | null>(null);

  const templateStickies = React.useMemo(
    () => stickies.filter((s) => s.templateId === template.templateId),
    [stickies, template.templateId],
  );
  const templateEdges = React.useMemo(
    () => edges.filter((e) => e.templateId === template.templateId),
    [edges, template.templateId],
  );
  const stickyById = React.useMemo(
    () => new Map(templateStickies.map((s) => [s.id, s])),
    [templateStickies],
  );

  const isStickyOrphanOutput = React.useCallback(
    (sticky: CIB.ConsultingStickyNote) => {
      if (sticky.ioRole !== "output" || sticky.status === "returned") {
        return false;
      }
      const hasEvidence = templateEdges.some(
        (e) =>
          e.toStickyId === sticky.id &&
          (e.kind === "supports" || e.kind === "derives"),
      );
      return !hasEvidence && sticky.sourceStickyIds.length === 0;
    },
    [templateEdges],
  );

  const matchesWorkshopPhase = React.useCallback(
    (
      sticky: CIB.ConsultingStickyNote,
      phase: "all" | "diverge" | "conflict" | "converge",
    ) => {
      if (phase === "all") return true;
      if (phase === "diverge") {
        return (
          sticky.ioRole === "input" ||
          sticky.kind === "fact" ||
          sticky.kind === "observation" ||
          sticky.kind === "idea"
        );
      }
      if (phase === "conflict") {
        const hasOpenObj =
          sticky.blockingObjection !== null &&
          !sticky.blockingObjection.resolved;
        const hasConflictEdge = templateEdges.some(
          (e) =>
            e.kind === "conflicts" &&
            (e.fromStickyId === sticky.id || e.toStickyId === sticky.id),
        );
        return (
          sticky.kind === "conflict" ||
          hasOpenObj ||
          hasConflictEdge ||
          isStickyOrphanOutput(sticky)
        );
      }
      return (
        sticky.ioRole === "output" ||
        sticky.kind === "action" ||
        sticky.kind === "decision" ||
        sticky.status === "team_handoff" ||
        sticky.status === "accepted"
      );
    },
    [templateEdges, isStickyOrphanOutput],
  );

  const phaseFilteredStickies = React.useMemo(
    () =>
      templateStickies.filter((s) => matchesWorkshopPhase(s, workshopPhase)),
    [templateStickies, matchesWorkshopPhase, workshopPhase],
  );

  const visibleStickies = React.useMemo(
    () =>
      teamFilter
        ? phaseFilteredStickies.filter((s) => s.teamTag === teamFilter)
        : phaseFilteredStickies,
    [phaseFilteredStickies, teamFilter],
  );

  const candidateUpstreamInputs = React.useMemo(
    () =>
      templateStickies.filter(
        (s) => s.ioRole === "input" && s.status !== "returned",
      ),
    [templateStickies],
  );

  const renderStickyCard = (sticky: CIB.ConsultingStickyNote) => {
    const picked = pickedStickyIds.includes(sticky.id);
    const highlighted = highlightedStickyIds.includes(sticky.id);
    const evidenceEdges = templateEdges.filter(
      (e) =>
        e.toStickyId === sticky.id &&
        (e.kind === "supports" || e.kind === "derives"),
    );
    const conflictEdges = templateEdges.filter(
      (e) =>
        e.kind === "conflicts" &&
        (e.fromStickyId === sticky.id || e.toStickyId === sticky.id),
    );
    const isOrphanOutput =
      sticky.ioRole === "output" &&
      sticky.status !== "returned" &&
      evidenceEdges.length === 0 &&
      sticky.sourceStickyIds.length === 0;
    const hasOpenObjection =
      sticky.blockingObjection !== null && !sticky.blockingObjection.resolved;

    const inputSlotMeta = sticky.slotKey
      ? template.inputSlots.find((s) => s.slotKey === sticky.slotKey)
      : undefined;
    const outputSlotMeta = sticky.slotKey
      ? template.outputSlots.find((s) => s.slotKey === sticky.slotKey)
      : undefined;
    const slotLabelMeta = inputSlotMeta?.label ?? outputSlotMeta?.label;

    return (
      <div
        key={sticky.id}
        data-testid={`board-sticky-${sticky.id}`}
        className={cn(
          "flex flex-col gap-2 rounded-lg border p-3 shadow-sm transition-all duration-base hover:shadow-md",
          sticky.teamTag === "ai_candidate" && !rookieBlindMode
            ? "border-dashed border-border bg-muted"
            : hasOpenObjection || conflictEdges.length > 0
              ? "border-2 border-destructive bg-card"
              : sticky.isNonAiBaseline
                ? "border-l-4 border-border border-l-primary bg-card"
                : "border-border bg-card",
          picked && "ring-2 ring-primary",
          highlighted && "ring-2 ring-destructive",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <Badge tone={sticky.kind === "conflict" ? "danger" : "neutral"}>
              {isZh
                ? STICKY_KIND_LABELS[sticky.kind].zh
                : STICKY_KIND_LABELS[sticky.kind].en}
            </Badge>
            <Badge tone="outline">
              {rookieBlindMode && sticky.teamTag === "ai_candidate"
                ? isZh
                  ? "待核验提案"
                  : "Proposal to Verify"
                : isZh
                  ? TEAM_TAG_LABELS[sticky.teamTag].zh
                  : TEAM_TAG_LABELS[sticky.teamTag].en}
            </Badge>
            {sticky.isNonAiBaseline && (
              <Badge tone="primary">
                {isZh ? "非 AI 基线" : "Non-AI Baseline"}
              </Badge>
            )}
            {slotLabelMeta && (
              <Badge tone="neutral">
                {isZh ? slotLabelMeta.zh.slice(0, 12) : slotLabelMeta.en.slice(0, 18)}
              </Badge>
            )}
          </div>
          <Badge
            tone={
              sticky.status === "accepted"
                ? "success"
                : sticky.status === "returned"
                  ? "danger"
                  : sticky.status === "ai_suggested" && !rookieBlindMode
                    ? "ai"
                    : "outline"
            }
          >
            {rookieBlindMode && sticky.status === "ai_suggested"
              ? isZh
                ? "待核验"
                : "Pending Verification"
              : isZh
                ? STICKY_STATUS_LABELS[sticky.status].zh
                : STICKY_STATUS_LABELS[sticky.status].en}
          </Badge>
        </div>

        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold text-card-foreground">
            {rookieBlindMode
              ? sticky.title.replace(/^\[AI 候选\]\s*/, "")
              : sticky.title}
          </h4>
          <p className="whitespace-pre-line text-xs text-muted-foreground">
            {sticky.body}
          </p>
        </div>

        {(isOrphanOutput || conflictEdges.length > 0 || hasOpenObjection) && (
          <div className="flex flex-col gap-1.5 rounded-md border border-destructive bg-muted p-2.5 text-xs text-destructive">
            {sticky.voteUserIds.length > 0 && hasOpenObjection && (
              <div
                role="status"
                data-testid="objection-freezes-votes-banner"
                className="rounded border border-warning bg-warning-tint px-2 py-1 font-semibold text-warning-tint-foreground"
              >
                {isZh
                  ? `高票已被阻断异议冻结：当前 ${sticky.voteUserIds.length} 票无法覆盖未决异议推进签认`
                  : `Votes Frozen by Open Objection: ${sticky.voteUserIds.length} vote(s) cannot override open objection`}
              </div>
            )}
            {isOrphanOutput && (
              <div className="flex flex-wrap items-center justify-between gap-1.5 font-medium">
                <div className="flex items-center gap-1">
                  <AlertOctagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {isZh
                      ? "悬空输出警告：尚未关联任何输入证据贴"
                      : "Orphan Output: missing upstream evidence sticky link"}
                  </span>
                </div>
                {candidateUpstreamInputs.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    data-testid={`quick-link-evidence-${sticky.id}`}
                    onClick={() => {
                      const pickedInput = candidateUpstreamInputs.find((inp) =>
                        pickedStickyIds.includes(inp.id),
                      );
                      const chosen = pickedInput ?? candidateUpstreamInputs[0]!;
                      props.onLinkEdge(chosen.id, sticky.id, "supports");
                    }}
                    className="h-6 px-2 text-xs transition-colors hover:bg-background"
                  >
                    {isZh ? "一键补连输入证据" : "Quick-Link Input Evidence"}
                  </Button>
                ) : (
                  <span className="text-muted-foreground">
                    {isZh ? "请先在左侧贴入现场输入证据" : "Post upstream input evidence first"}
                  </span>
                )}
              </div>
            )}
            {conflictEdges.length > 0 && (
              <div className="flex items-center gap-1">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isZh
                    ? `关联 ${conflictEdges.length} 条冲突虚线，须先澄清矛盾`
                    : `${conflictEdges.length} unresolved conflict links on Board`}
                </span>
              </div>
            )}
            {hasOpenObjection && sticky.blockingObjection && (
              <div className="flex flex-col gap-1.5 pt-0.5">
                <span className="font-medium">
                  {isZh ? "阻断异议：" : "Blocking Objection: "}
                  {sticky.blockingObjection.reason}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Input
                    aria-label={isZh ? "异议消解依据说明" : "Objection resolution note"}
                    data-testid={`resolve-objection-input-${sticky.id}`}
                    value={resolutionNotes[sticky.id] ?? ""}
                    onChange={(e) =>
                      setResolutionNotes((prev) => ({
                        ...prev,
                        [sticky.id]: e.target.value,
                      }))
                    }
                    placeholder={
                      isZh
                        ? "输入消解证据说明（或直接点击右侧确认消解）"
                        : "Enter resolution note..."
                    }
                    className="h-7 flex-1 bg-background text-xs text-card-foreground"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    data-testid={`resolve-objection-${sticky.id}`}
                    onClick={() => {
                      const note =
                        (resolutionNotes[sticky.id] ?? "").trim() ||
                        (isZh
                          ? "已补充替补与回告证据解除异议"
                          : "Resolved with updated evidence");
                      props.onResolveObjection(sticky.id, note);
                      setResolutionNotes((prev) => ({
                        ...prev,
                        [sticky.id]: "",
                      }));
                    }}
                    className="h-7 shrink-0 text-xs transition-colors hover:bg-background"
                  >
                    {isZh ? "确认解除异议" : "Resolve Objection"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {sticky.sourceStickyIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <Link2 className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{isZh ? "溯源贴：" : "Sources:"}</span>
            {sticky.sourceStickyIds.map((srcId) => {
              const src = stickyById.get(srcId);
              return (
                <span
                  key={srcId}
                  className="rounded bg-muted px-1.5 py-0.5 text-xs text-card-foreground"
                >
                  {src ? src.title.slice(0, 14) : srcId.slice(0, 8)}
                </span>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border pt-2">
          <div className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={picked ? "primary" : "outline"}
              disabled={busy}
              data-testid={`pick-sticky-${sticky.id}`}
              onClick={() => props.onTogglePick(sticky.id)}
              className="h-7 px-2 text-xs"
            >
              <Sparkles className="mr-1 h-3 w-3" aria-hidden="true" />
              {picked
                ? isZh
                  ? "已拾取"
                  : "Picked"
                : isZh
                  ? "拾取共创"
                  : "Pick"}
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              data-testid={`vote-sticky-${sticky.id}`}
              onClick={() => props.onVote(sticky.id)}
              className="h-7 px-2 text-xs transition-colors hover:bg-muted"
            >
              <ThumbsUp className="mr-1 h-3 w-3" aria-hidden="true" />
              {sticky.voteUserIds.length}
            </Button>

            {!hasOpenObjection && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                data-testid={`open-objection-${sticky.id}`}
                onClick={() => {
                  setObjectingId(objectingId === sticky.id ? null : sticky.id);
                  setObjectionText("");
                }}
                className="h-7 px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-destructive"
              >
                {isZh ? "提异议" : "Object"}
              </Button>
            )}

            {linkSourceId === null ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setLinkSourceId(sticky.id)}
                className="h-7 px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
              >
                {isZh ? "连线" : "Link"}
              </Button>
            ) : linkSourceId === sticky.id ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setLinkSourceId(null)}
                className="h-7 px-2 text-xs"
              >
                {isZh ? "取消起点" : "Cancel"}
              </Button>
            ) : (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    props.onLinkEdge(linkSourceId, sticky.id, "supports");
                    setLinkSourceId(null);
                  }}
                  className="h-7 px-2 text-xs"
                >
                  {isZh ? "连为支撑" : "+Support"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => {
                    props.onLinkEdge(linkSourceId, sticky.id, "conflicts");
                    setLinkSourceId(null);
                  }}
                  className="h-7 px-2 text-xs"
                >
                  {isZh ? "连为冲突" : "+Conflict"}
                </Button>
              </div>
            )}
          </div>

          <span className="text-xs text-muted-foreground">
            {isZh
              ? `价值 ${sticky.impactScore} / 风险 ${sticky.riskScore}`
              : `Impact ${sticky.impactScore} / Risk ${sticky.riskScore}`}
          </span>
        </div>

        {objectingId === sticky.id && (
          <div className="flex items-center gap-1.5 pt-1">
            <Input
              aria-label={isZh ? "阻断异议理由" : "Blocking objection reason"}
              data-testid={`objection-input-${sticky.id}`}
              value={objectionText}
              onChange={(e) => setObjectionText(e.target.value)}
              placeholder={isZh ? "写明阻断原因（高票不能覆盖未决异议）" : "Reason for blocking objection"}
              className="h-8 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy || objectionText.trim().length === 0}
              data-testid={`submit-objection-${sticky.id}`}
              onClick={() => {
                props.onRaiseObjection(sticky.id, objectionText.trim());
                setObjectingId(null);
                setObjectionText("");
              }}
              className="h-8 shrink-0 text-xs"
            >
              {isZh ? "挂接阻断" : "Block"}
            </Button>
          </div>
        )}

        {sticky.teamTag === "ai_candidate" && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md bg-muted p-2">
            <span className="text-xs text-muted-foreground">
              {rookieBlindMode
                ? isZh
                  ? "提案须由责任团队核实认领后生效："
                  : "Verify and claim proposal as team sticky:"
                : isZh
                  ? "AI 候选贴须由责任团队认领后生效："
                  : "Claim AI draft as team sticky:"}
            </span>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busy}
              data-testid={`adopt-ai-${sticky.id}`}
              onClick={() =>
                props.onAdoptAiSticky(
                  sticky.id,
                  outputSlotMeta?.ownerTeam ?? "consulting",
                )
              }
              className="h-7 gap-1 text-xs"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              {isZh ? "采纳为团队贴" : "Adopt Draft"}
            </Button>
          </div>
        )}

        {sticky.ioRole === "output" && sticky.teamTag !== "ai_candidate" && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-muted p-2">
            {sticky.status === "draft" || sticky.status === "returned" ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                data-testid={`handoff-submit-${sticky.id}`}
                onClick={() =>
                  props.onSubmitHandoff(
                    sticky.id,
                    outputSlotMeta?.reviewerTeam ?? "client_biz",
                  )
                }
                className="h-7 gap-1 text-xs"
              >
                <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                {isZh
                  ? `移交 ${TEAM_TAG_LABELS[outputSlotMeta?.reviewerTeam ?? "client_biz"].zh} 验收`
                  : "Handoff for Review"}
              </Button>
            ) : null}

            {sticky.status === "team_handoff" && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={busy}
                  data-testid={`handoff-accept-${sticky.id}`}
                  onClick={() =>
                    props.onAcceptOutput(
                      sticky.id,
                      outputSlotMeta?.reviewerTeam ?? "client_biz",
                    )
                  }
                  className="h-7 gap-1 text-xs"
                >
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  {isZh ? "独立签认通过" : "Sign Off"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  data-testid={`handoff-return-${sticky.id}`}
                  onClick={() =>
                    props.onReturnOutput(
                      sticky.id,
                      outputSlotMeta?.reviewerTeam ?? "client_biz",
                      isZh ? "需补充替补接手与回告时限证据" : "Missing fallback SLA evidence",
                    )
                  }
                  className="h-7 gap-1 text-xs transition-colors hover:bg-muted"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  {isZh ? "退回补充" : "Return"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const inputLaneStickies = visibleStickies.filter((s) => s.ioRole === "input");
  const coCreationLaneStickies = visibleStickies.filter(
    (s) => s.ioRole === "cocreation",
  );
  const outputLaneStickies = visibleStickies.filter(
    (s) => s.ioRole === "output",
  );
  const hasActiveFilter = workshopPhase !== "all" || teamFilter !== null;

  return (
    <Card className="flex flex-col gap-4 border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div>
          <h3 className="text-sm font-semibold text-card-foreground">
            {isZh
              ? `${template.title.zh} · 可视化决策 Board`
              : `${template.title.en} · Visual Decision Board`}
          </h3>
          <p className="text-xs text-muted-foreground">
            {isZh ? template.summary.zh : template.summary.en}
          </p>
        </div>

        <div
          role="group"
          aria-label={isZh ? "切换 Board 决策透镜" : "Switch Board visual lens"}
          className="flex flex-wrap items-center gap-1.5"
        >
          <Button
            type="button"
            size="sm"
            aria-pressed={lens === "io_swimlane"}
            variant={lens === "io_swimlane" ? "primary" : "outline"}
            data-testid="lens-io-swimlane"
            onClick={() => props.onChangeLens("io_swimlane")}
            className="h-8 gap-1.5 text-xs"
          >
            <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
            {isZh ? "I/O 标准泳道板" : "I/O Swimlanes"}
          </Button>
          <Button
            type="button"
            size="sm"
            aria-pressed={lens === "impact_risk_matrix"}
            variant={lens === "impact_risk_matrix" ? "primary" : "outline"}
            data-testid="lens-impact-risk-matrix"
            onClick={() => props.onChangeLens("impact_risk_matrix")}
            className="h-8 gap-1.5 text-xs"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            {isZh ? "2×2 价值×风险矩阵" : "2x2 Impact/Risk"}
          </Button>
          <Button
            type="button"
            size="sm"
            aria-pressed={lens === "evidence_conflict_graph"}
            variant={lens === "evidence_conflict_graph" ? "primary" : "outline"}
            data-testid="lens-evidence-conflict-graph"
            onClick={() => props.onChangeLens("evidence_conflict_graph")}
            className="h-8 gap-1.5 text-xs"
          >
            <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
            {isZh ? "证据→冲突→决定图谱" : "Evidence Graph"}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-muted p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label={isZh ? "设计思维工作坊三拍引导节奏" : "Design Thinking workshop facilitation phases"}
            className="flex flex-wrap items-center gap-1"
          >
            {(
              [
                {
                  key: "all",
                  zh: "全盘总览",
                  en: "All Stickies",
                },
                {
                  key: "diverge",
                  zh: "① 发散取证 (Diverge)",
                  en: "1. Diverge Inputs",
                },
                {
                  key: "conflict",
                  zh: "② 冲突碰撞 (Conflict)",
                  en: "2. Conflict & Gaps",
                },
                {
                  key: "converge",
                  zh: "③ 收敛签认 (Converge)",
                  en: "3. Converge Outputs",
                },
              ] as const
            ).map((phaseOpt) => {
              const active = workshopPhase === phaseOpt.key;
              const count = templateStickies.filter((s) =>
                matchesWorkshopPhase(s, phaseOpt.key),
              ).length;
              return (
                <Button
                  key={phaseOpt.key}
                  type="button"
                  size="sm"
                  aria-pressed={active}
                  variant={active ? "secondary" : "outline"}
                  data-testid={`workshop-phase-${phaseOpt.key}`}
                  onClick={() => setWorkshopPhase(phaseOpt.key)}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <span>{isZh ? phaseOpt.zh : phaseOpt.en}</span>
                  <Badge tone="neutral">{count}</Badge>
                </Button>
              );
            })}
          </div>

          {hasActiveFilter && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-testid="workshop-filter-reset"
              onClick={() => {
                setWorkshopPhase("all");
                setTeamFilter(null);
              }}
              className="h-7 px-2 text-xs transition-colors hover:bg-background"
            >
              {isZh ? "重置工作坊筛选" : "Reset Filters"}
            </Button>
          )}
        </div>

        <div
          role="group"
          aria-label={isZh ? "六方团队视角筛选芯片" : "6-Team perspective filter chips"}
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="text-xs text-muted-foreground">
            {isZh ? "团队视角聚焦：" : "Team Lens:"}
          </span>
          {(Object.keys(TEAM_TAG_LABELS) as CIB.ConsultingTeamTag[]).map(
            (tKey) => {
              const active = teamFilter === tKey;
              const count = phaseFilteredStickies.filter(
                (s) => s.teamTag === tKey,
              ).length;
              const kebab = tKey.replaceAll("_", "-");
              return (
                <Button
                  key={tKey}
                  type="button"
                  size="sm"
                  aria-pressed={active}
                  variant={active ? "primary" : "outline"}
                  data-testid={`team-filter-${kebab}`}
                  onClick={() =>
                    setTeamFilter((prev) => (prev === tKey ? null : tKey))
                  }
                  className="h-7 gap-1 rounded-pill px-2.5 text-xs"
                >
                  <span>
                    {isZh ? TEAM_TAG_LABELS[tKey].zh : TEAM_TAG_LABELS[tKey].en}
                  </span>
                  <Badge tone={count === 0 ? "attention" : "outline"}>
                    {count}
                  </Badge>
                </Button>
              );
            },
          )}
        </div>
      </div>

      {hasActiveFilter && visibleStickies.length === 0 && (
        <div
          data-testid="empty"
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-6 text-center"
        >
          <p className="text-xs text-muted-foreground">
            {isZh
              ? "当前工作坊筛选条件下暂无便利贴，可直接点击下方标准槽位贴入或重置筛选。"
              : "No stickies match the active workshop filter. Quick-fill a slot below or reset filters."}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setWorkshopPhase("all");
              setTeamFilter(null);
            }}
            className="h-7 text-xs"
          >
            {isZh ? "显示全部便利贴" : "Show All Stickies"}
          </Button>
        </div>
      )}

      {lens === "io_swimlane" && (
        <div
          data-testid="board-view-io-swimlane"
          className="grid grid-cols-1 gap-4 xl:grid-cols-3"
        >
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-card-foreground">
                {isZh ? "① 标准输入贴（多团队取证）" : "1. Standardized Inputs"}
              </span>
              <Badge tone="outline">{inputLaneStickies.length}</Badge>
            </div>
            <div className="flex flex-col gap-3">
              {template.inputSlots.map((slot) => {
                const slotKebab = slot.slotKey.replaceAll("_", "-");
                const matchingInputs = inputLaneStickies.filter(
                  (s) => s.slotKey === slot.slotKey,
                );
                return (
                  <div
                    key={slot.slotKey}
                    data-testid={`input-slot-${slotKebab}`}
                    className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-background p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-medium text-card-foreground">
                            {isZh ? slot.label.zh : slot.label.en}
                          </p>
                          <Badge
                            tone={
                              matchingInputs.length > 0 ? "success" : "attention"
                            }
                          >
                            {matchingInputs.length > 0
                              ? isZh
                                ? `已贴 ${matchingInputs.length}`
                                : `Filled ${matchingInputs.length}`
                              : isZh
                                ? "待取证"
                                : "Missing"}
                          </Badge>
                        </div>
                        {!rookieBlindMode && (
                          <>
                            <p
                              data-testid={`slot-hint-${slotKebab}`}
                              className="mt-0.5 text-xs text-muted-foreground"
                            >
                              {isZh ? slot.hint.zh : slot.hint.en}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {isZh
                                ? `建议提供方：${TEAM_TAG_LABELS[slot.recommendedTeam].zh}`
                                : `Recommended: ${TEAM_TAG_LABELS[slot.recommendedTeam].en}`}
                            </p>
                          </>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        data-testid={`quick-fill-slot-${slotKebab}`}
                        aria-label={
                          isZh
                            ? `按槽位填贴：${slot.label.zh}`
                            : `Quick fill slot: ${slot.label.en}`
                        }
                        onClick={() =>
                          props.onQuickFillSlot({
                            ioRole: "input",
                            slotKey: slot.slotKey,
                            kind: slot.expectedKind,
                            teamTag: slot.recommendedTeam,
                            label: isZh ? slot.label.zh : slot.label.en,
                            hintText: isZh ? slot.hint.zh : slot.hint.en,
                            autoNonAiBaseline:
                              slot.slotKey.includes("non_ai"),
                          })
                        }
                        className="h-7 shrink-0 text-xs transition-colors hover:bg-muted"
                      >
                        {isZh ? "+贴输入" : "+Post"}
                      </Button>
                    </div>
                    {matchingInputs.map(renderStickyCard)}
                  </div>
                );
              })}
              {inputLaneStickies
                .filter(
                  (s) =>
                    !s.slotKey ||
                    !template.inputSlots.some((slot) => slot.slotKey === s.slotKey),
                )
                .map(renderStickyCard)}
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-card-foreground">
                {isZh ? "② 人×AI×跨团队共创区" : "2. Human-AI Co-Creation"}
              </span>
              <Badge tone="outline">{coCreationLaneStickies.length}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {isZh
                ? "点选左侧输入贴，在右侧调用 AI 生成冲突诊断或非 AI 对照贴；也可由不同团队补充反例贴。"
                : "Pick input stickies to co-create AI conflict diagnostics, counterexamples, or non-AI baselines."}
            </p>
            <div className="flex flex-col gap-2.5">
              {coCreationLaneStickies.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                  {isZh
                    ? "尚无共创过程贴，拾取输入贴后可一键召唤 AI 共创"
                    : "Pick input stickies and trigger AI Co-Creation"}
                </div>
              ) : (
                coCreationLaneStickies.map(renderStickyCard)
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-card-foreground">
                {isZh ? "③ 4 个标准化输出签认槽" : "3. 4 Standardized Output Slots"}
              </span>
              <Badge tone="outline">{outputLaneStickies.length}</Badge>
            </div>
            <div className="flex flex-col gap-3">
              {template.outputSlots.map((slot) => {
                const slotKebab = slot.slotKey.replaceAll("_", "-");
                const matching = outputLaneStickies.filter(
                  (s) => s.slotKey === slot.slotKey,
                );
                const isSigned = matching.some((s) => s.status === "accepted");
                return (
                  <div
                    key={slot.slotKey}
                    data-testid={`output-slot-${slotKebab}`}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-background p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-semibold text-card-foreground">
                            {isZh ? slot.label.zh : slot.label.en}
                          </p>
                          <Badge
                            tone={
                              isSigned
                                ? "success"
                                : matching.length > 0
                                  ? "primary"
                                  : "outline"
                            }
                          >
                            {isSigned
                              ? isZh
                                ? "已签认"
                                : "Signed"
                              : matching.length > 0
                                ? isZh
                                  ? "待核验"
                                  : "In Progress"
                                : isZh
                                  ? "空槽"
                                  : "Empty"}
                          </Badge>
                        </div>
                        {!rookieBlindMode && (
                          <>
                            <p className="text-xs text-muted-foreground">
                              {isZh
                                ? slot.acceptanceRule.zh
                                : slot.acceptanceRule.en}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {isZh
                                ? `主责：${TEAM_TAG_LABELS[slot.ownerTeam].zh} → 验收：${TEAM_TAG_LABELS[slot.reviewerTeam].zh}`
                                : `Owner: ${TEAM_TAG_LABELS[slot.ownerTeam].en} -> Reviewer: ${TEAM_TAG_LABELS[slot.reviewerTeam].en}`}
                            </p>
                          </>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        data-testid={`quick-fill-slot-${slotKebab}`}
                        aria-label={
                          isZh
                            ? `按输出槽起草：${slot.label.zh}`
                            : `Quick draft output slot: ${slot.label.en}`
                        }
                        onClick={() =>
                          props.onQuickFillSlot({
                            ioRole: "output",
                            slotKey: slot.slotKey,
                            kind: "decision",
                            teamTag: slot.ownerTeam,
                            label: isZh ? slot.label.zh : slot.label.en,
                            hintText: isZh
                              ? slot.acceptanceRule.zh
                              : slot.acceptanceRule.en,
                            autoNonAiBaseline:
                              slot.slotKey.includes("non_ai"),
                          })
                        }
                        className="h-7 shrink-0 text-xs transition-colors hover:bg-muted"
                      >
                        {isZh ? "+填输出" : "+Draft"}
                      </Button>
                    </div>
                    {matching.map(renderStickyCard)}
                  </div>
                );
              })}
              {outputLaneStickies
                .filter(
                  (s) =>
                    !s.slotKey ||
                    !template.outputSlots.some((slot) => slot.slotKey === s.slotKey),
                )
                .map(renderStickyCard)}
            </div>
          </div>
        </div>
      )}

      {lens === "impact_risk_matrix" && (
        <div
          data-testid="board-view-matrix"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          {[
            {
              key: "q1",
              title: isZh
                ? "象限 I：高价值 · 低风险（MVL 首选与速赢）"
                : "Q1: High Impact · Low Risk (MVL & Quick Wins)",
              prescription: isZh
                ? "麦肯锡处方：对比非 AI 基线后优先排入本阶段最小自治闭环（MVL）"
                : "Prescription: Prioritize into current sprint MVL against Non-AI baseline",
              badgeTone: "success" as const,
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore >= 3 && s.riskScore <= 2,
            },
            {
              key: "q2",
              title: isZh
                ? "象限 II：高价值 · 高风险（先设护栏再沙盒试点）"
                : "Q2: High Impact · High Risk (Guardrail-First Sandbox)",
              prescription: isZh
                ? "麦肯锡处方：消解阻断异议、补齐 ≤5 分钟切回人工通道前严禁直接放行"
                : "Prescription: Lock read-only guardrails & <=5m fallback before pilot",
              badgeTone: "warning" as const,
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore >= 3 && s.riskScore >= 3,
            },
            {
              key: "q3",
              title: isZh
                ? "象限 III：常规价值 · 低风险（零成本非 AI 简化）"
                : "Q3: Baseline · Low Risk (Zero-Cost Non-AI Hygiene)",
              prescription: isZh
                ? "麦肯锡处方：用一页式速查卡/SOP 清单直接解决，严禁浪费模型预算"
                : "Prescription: Solve with 1-page SOP/checklist; forbid LLM spend",
              badgeTone: "primary" as const,
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore < 3 && s.riskScore <= 2,
            },
            {
              key: "q4",
              title: isZh
                ? "象限 IV：低价值 · 高风险（坚决纳入不做清单）"
                : "Q4: Low Impact · High Risk (Explicit Not-Doing List)",
              prescription: isZh
                ? "麦肯锡处方：典型伪 AI 作秀区，立即砍除范围并写入明确不做清单"
                : "Prescription: Classic AI-theater zone; cut immediately into Not-Doing list",
              badgeTone: "danger" as const,
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore < 3 && s.riskScore >= 3,
            },
          ].map((quad) => {
            const quadStickies = visibleStickies.filter(quad.filter);
            return (
              <div
                key={quad.key}
                data-testid={`matrix-${quad.key}`}
                className="flex flex-col gap-3 rounded-xl border border-border bg-muted p-3.5"
              >
                <div className="flex flex-col gap-1 border-b border-border pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-card-foreground">
                      {quad.title}
                    </span>
                    <Badge tone={quad.badgeTone}>{quadStickies.length}</Badge>
                  </div>
                  <p
                    data-testid={`matrix-prescription-${quad.key}`}
                    className="text-xs text-muted-foreground"
                  >
                    {quad.prescription}
                  </p>
                </div>

                {quadStickies.length === 0 ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    {isZh ? "该象限当前无便利贴" : "No stickies in this quadrant"}
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {quadStickies.map((s) => (
                      <div key={s.id} className="flex flex-col gap-1.5">
                        {renderStickyCard(s)}
                        <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs">
                          <span className="text-muted-foreground">
                            {isZh
                              ? `坐标微调（价值 ${s.impactScore}/5 · 风险 ${s.riskScore}/5）`
                              : `Score (${s.impactScore}/5 · ${s.riskScore}/5)`}
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || s.impactScore >= 5}
                              data-testid={`nudge-impact-up-${s.id}`}
                              onClick={() =>
                                props.onAdjustQuadrant(
                                  s.id,
                                  Math.min(5, s.impactScore + 1),
                                  s.riskScore,
                                )
                              }
                              className="h-6 px-1.5 text-xs"
                            >
                              {isZh ? "价值+" : "Imp+"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || s.impactScore <= 1}
                              data-testid={`nudge-impact-down-${s.id}`}
                              onClick={() =>
                                props.onAdjustQuadrant(
                                  s.id,
                                  Math.max(1, s.impactScore - 1),
                                  s.riskScore,
                                )
                              }
                              className="h-6 px-1.5 text-xs"
                            >
                              {isZh ? "价值-" : "Imp-"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || s.riskScore >= 5}
                              data-testid={`nudge-risk-up-${s.id}`}
                              onClick={() =>
                                props.onAdjustQuadrant(
                                  s.id,
                                  s.impactScore,
                                  Math.min(5, s.riskScore + 1),
                                )
                              }
                              className="h-6 px-1.5 text-xs"
                            >
                              {isZh ? "风险+" : "Risk+"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || s.riskScore <= 1}
                              data-testid={`nudge-risk-down-${s.id}`}
                              onClick={() =>
                                props.onAdjustQuadrant(
                                  s.id,
                                  s.impactScore,
                                  Math.max(1, s.riskScore - 1),
                                )
                              }
                              className="h-6 px-1.5 text-xs"
                            >
                              {isZh ? "风险-" : "Risk-"}
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {lens === "evidence_conflict_graph" && (
        <div
          data-testid="board-view-graph"
          className="flex flex-col gap-4 rounded-xl border border-border bg-muted p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-card-foreground">
              {isZh
                ? `Board 关系图谱：${templateStickies.length} 个便利贴节点 · ${templateEdges.length} 条有向证据/冲突连线`
                : `Board Topology: ${templateStickies.length} sticky nodes · ${templateEdges.length} directed edges`}
            </span>
            <span className="text-xs text-muted-foreground">
              {isZh
                ? "点击任意贴的「连线」可建立支撑实线或冲突虚线，AI 与团队据此识别悬空结论"
                : "Click Link on any sticky to add support or conflict edges"}
            </span>
          </div>

          {templateEdges.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {templateEdges.map((edge) => {
                const from = stickyById.get(edge.fromStickyId);
                const to = stickyById.get(edge.toStickyId);
                return (
                  <div
                    key={edge.id}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                      edge.kind === "conflicts"
                        ? "border-dashed border-destructive bg-background text-destructive"
                        : "border-border bg-background text-card-foreground",
                    )}
                  >
                    <span className="truncate font-medium">
                      {from?.title ?? edge.fromStickyId}
                    </span>
                    <Badge
                      tone={edge.kind === "conflicts" ? "danger" : "neutral"}
                    >
                      {edge.kind === "conflicts"
                        ? isZh
                          ? "冲突虚线"
                          : "Conflicts"
                        : edge.kind === "derives"
                          ? isZh
                            ? "AI 派生"
                            : "Derives"
                          : isZh
                            ? "证据支撑"
                            : "Supports"}
                    </Badge>
                    <span className="truncate font-medium">
                      {to?.title ?? edge.toStickyId}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[...visibleStickies]
              .sort(
                (a, b) =>
                  Number(isStickyOrphanOutput(b)) -
                  Number(isStickyOrphanOutput(a)),
              )
              .map(renderStickyCard)}
          </div>
        </div>
      )}
    </Card>
  );
}
