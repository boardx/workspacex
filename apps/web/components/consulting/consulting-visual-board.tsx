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
  readonly busy: boolean;
  readonly onChangeLens: (lens: CIB.BoardVisualLens) => void;
  readonly onTogglePick: (stickyId: string) => void;
  readonly onQuickFillSlot: (params: {
    ioRole: CIB.StickyIoRole;
    slotKey: string;
    kind: CIB.StickyKind;
    teamTag: CIB.ConsultingTeamTag;
    label: string;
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
    busy,
  } = props;

  const [objectingId, setObjectingId] = React.useState<string | null>(null);
  const [objectionText, setObjectionText] = React.useState<string>("");
  const [linkSourceId, setLinkSourceId] = React.useState<string | null>(null);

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

  const renderStickyCard = (sticky: CIB.ConsultingStickyNote) => {
    const picked = pickedStickyIds.includes(sticky.id);
    const highlighted = highlightedStickyIds.includes(sticky.id);
    const incomingEdges = templateEdges.filter((e) => e.toStickyId === sticky.id);
    const conflictEdges = templateEdges.filter(
      (e) =>
        e.kind === "conflicts" &&
        (e.fromStickyId === sticky.id || e.toStickyId === sticky.id),
    );
    const isOrphanOutput =
      sticky.ioRole === "output" &&
      sticky.status !== "returned" &&
      incomingEdges.length === 0 &&
      sticky.sourceStickyIds.length === 0;
    const hasOpenObjection =
      sticky.blockingObjection !== null && !sticky.blockingObjection.resolved;

    const outputSlotMeta = sticky.slotKey
      ? template.outputSlots.find((s) => s.slotKey === sticky.slotKey)
      : undefined;

    return (
      <div
        key={sticky.id}
        data-testid={`board-sticky-${sticky.id}`}
        className={cn(
          "flex flex-col gap-2 rounded-lg border p-3 shadow-sm transition-all",
          sticky.teamTag === "ai_candidate"
            ? "border-dashed border-border bg-muted"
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
              {isZh
                ? TEAM_TAG_LABELS[sticky.teamTag].zh
                : TEAM_TAG_LABELS[sticky.teamTag].en}
            </Badge>
            {sticky.isNonAiBaseline && (
              <Badge tone="primary">
                {isZh ? "非 AI 基线" : "Non-AI Baseline"}
              </Badge>
            )}
          </div>
          <Badge
            tone={
              sticky.status === "accepted"
                ? "success"
                : sticky.status === "returned"
                  ? "danger"
                  : sticky.status === "ai_suggested"
                    ? "ai"
                    : "outline"
            }
          >
            {isZh
              ? STICKY_STATUS_LABELS[sticky.status].zh
              : STICKY_STATUS_LABELS[sticky.status].en}
          </Badge>
        </div>

        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold text-card-foreground">{sticky.title}</h4>
          <p className="whitespace-pre-line text-xs text-muted-foreground">
            {sticky.body}
          </p>
        </div>

        {(isOrphanOutput || conflictEdges.length > 0 || hasOpenObjection) && (
          <div className="flex flex-col gap-1 rounded-md border border-destructive bg-muted p-2 text-xs text-destructive">
            {isOrphanOutput && (
              <div className="flex items-center gap-1 font-medium">
                <AlertOctagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isZh
                    ? "悬空输出警告：尚未关联任何输入证据贴"
                    : "Orphan Output: missing upstream evidence sticky link"}
                </span>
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
              <div className="flex flex-col gap-1">
                <span className="font-medium">
                  {isZh ? "阻断异议：" : "Blocking Objection: "}
                  {sticky.blockingObjection.reason}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  data-testid={`resolve-objection-${sticky.id}`}
                  onClick={() =>
                    props.onResolveObjection(
                      sticky.id,
                      isZh ? "已补充替补与回告证据解除异议" : "Resolved with updated evidence",
                    )
                  }
                  className="h-7 self-start text-xs transition-colors hover:bg-background"
                >
                  {isZh ? "确认解除阻断异议" : "Mark Objection Resolved"}
                </Button>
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
              {isZh ? "AI 候选贴须由责任团队认领后生效：" : "Claim AI draft as team sticky:"}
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

  const inputLaneStickies = templateStickies.filter((s) => s.ioRole === "input");
  const coCreationLaneStickies = templateStickies.filter((s) => s.ioRole === "cocreation");
  const outputLaneStickies = templateStickies.filter((s) => s.ioRole === "output");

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
            <div className="flex flex-col gap-2">
              {template.inputSlots.map((slot) => (
                <div
                  key={slot.slotKey}
                  className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-background p-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-card-foreground">
                      {isZh ? slot.label.zh : slot.label.en}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {isZh ? slot.hint.zh : slot.hint.en}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      props.onQuickFillSlot({
                        ioRole: "input",
                        slotKey: slot.slotKey,
                        kind: slot.expectedKind,
                        teamTag: slot.recommendedTeam,
                        label: isZh ? slot.label.zh : slot.label.en,
                      })
                    }
                    className="h-7 shrink-0 text-xs transition-colors hover:bg-muted"
                  >
                    {isZh ? "+贴输入" : "+Post"}
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2.5">
              {inputLaneStickies.map(renderStickyCard)}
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
                const matching = outputLaneStickies.filter(
                  (s) => s.slotKey === slot.slotKey,
                );
                return (
                  <div
                    key={slot.slotKey}
                    data-testid={`output-slot-${slot.slotKey}`}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-background p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-card-foreground">
                          {isZh ? slot.label.zh : slot.label.en}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {isZh ? slot.acceptanceRule.zh : slot.acceptanceRule.en}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {isZh
                            ? `主责：${TEAM_TAG_LABELS[slot.ownerTeam].zh} → 验收：${TEAM_TAG_LABELS[slot.reviewerTeam].zh}`
                            : `Owner: ${slot.ownerTeam} -> Reviewer: ${slot.reviewerTeam}`}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          props.onQuickFillSlot({
                            ioRole: "output",
                            slotKey: slot.slotKey,
                            kind: "decision",
                            teamTag: slot.ownerTeam,
                            label: isZh ? slot.label.zh : slot.label.en,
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
                ? "象限 I：高价值 · 低风险（MVL 首选与非 AI 速赢）"
                : "Q1: High Impact · Low Risk (MVL & Quick Wins)",
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore >= 3 && s.riskScore <= 2,
              nextScores: { impact: 5, risk: 1 },
            },
            {
              key: "q2",
              title: isZh
                ? "象限 II：高价值 · 高风险（需沙箱隔离与双签护栏）"
                : "Q2: High Impact · High Risk (Sandbox & Guardrails)",
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore >= 3 && s.riskScore >= 3,
              nextScores: { impact: 5, risk: 4 },
            },
            {
              key: "q3",
              title: isZh
                ? "象限 III：常规基础 · 低风险（流程/目录整理）"
                : "Q3: Baseline · Low Risk (Routine Hygiene)",
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore < 3 && s.riskScore <= 2,
              nextScores: { impact: 2, risk: 1 },
            },
            {
              key: "q4",
              title: isZh
                ? "象限 IV：低价值 · 高风险（归入明确不做清单）"
                : "Q4: Low Impact · High Risk (Explicit Not-Doing List)",
              filter: (s: CIB.ConsultingStickyNote) =>
                s.impactScore < 3 && s.riskScore >= 3,
              nextScores: { impact: 1, risk: 5 },
            },
          ].map((quad) => {
            const quadStickies = templateStickies.filter(quad.filter);
            return (
              <div
                key={quad.key}
                data-testid={`matrix-${quad.key}`}
                className="flex flex-col gap-3 rounded-xl border border-border bg-muted p-3.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-card-foreground">
                    {quad.title}
                  </span>
                  <Badge tone="neutral">{quadStickies.length}</Badge>
                </div>
                <div className="flex flex-col gap-2.5">
                  {quadStickies.map((s) => (
                    <div key={s.id} className="flex flex-col gap-1">
                      {renderStickyCard(s)}
                      <div className="flex flex-wrap gap-1 pl-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => props.onAdjustQuadrant(s.id, 5, 1)}
                          className="h-6 px-2 text-xs transition-colors hover:bg-muted"
                        >
                          {isZh ? "移至速赢象限" : "-> Quick Win"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => props.onAdjustQuadrant(s.id, 1, 5)}
                          className="h-6 px-2 text-xs transition-colors hover:bg-muted"
                        >
                          {isZh ? "移至不做象限" : "-> Not-Doing"}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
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
            {templateStickies.map(renderStickyCard)}
          </div>
        </div>
      )}
    </Card>
  );
}
