"use client";

import * as React from "react";
import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  AlertOctagon,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Hand,
  Link2,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  ThumbsUp,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fitBoardContent } from "@/components/whiteboard/board-chrome-fit";
import { BoardA11yMirror } from "@/components/whiteboard/fabric/board-a11y-mirror";
import {
  clampBoardZoom,
  type BoardFabricGeometry,
  type BoardFabricTool,
  type BoardViewport,
} from "@/components/whiteboard/fabric/board-fabric-object";
import { BoardFabricSurface } from "@/components/whiteboard/fabric/board-fabric-surface";
import { boardDotGridStyle } from "@/components/whiteboard/fabric/board-fabric-visual";
import { cn } from "@/lib/utils";
import {
  STICKY_KIND_LABELS,
  STICKY_STATUS_LABELS,
  TEAM_TAG_LABELS,
} from "./consulting-stage-meta";
import {
  buildConsultingWhiteboardScene,
  deriveImpactRiskFromMatrixPoint,
  type WhiteboardEdgeFilter,
} from "./consulting-whiteboard-projection";
import { ConsultingFabricMarkdownStudio } from "./consulting-fabric-markdown-studio";

export { STICKY_KIND_LABELS, TEAM_TAG_LABELS };

export interface ConsultingVisualBoardProps {
  readonly isZh: boolean;
  readonly projectTitle?: string;
  readonly industryLabel?: string;
  readonly stageOrder?: number;
  readonly stageQuestion?: string;
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly lens: CIB.BoardVisualLens;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
  readonly pickedStickyIds: readonly string[];
  readonly highlightedStickyIds: readonly string[];
  readonly rookieBlindMode?: boolean;
  readonly filtersOpen?: boolean;
  readonly busy: boolean;
  readonly onToggleFilters?: () => void;
  readonly onChangeLens: (lens: CIB.BoardVisualLens) => void;
  readonly onTogglePick: (stickyId: string) => void;
  readonly onSelectStickyOnBoard?: (stickyId: string | null) => void;
  readonly onTriggerQuickAiDraft?: (focusStickyId?: string) => void;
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
  readonly onResolveObjection: (
    stickyId: string,
    resolutionNote: string,
  ) => void;
  readonly onAdoptAiSticky: (
    stickyId: string,
    adoptedByTeam: CIB.ConsultingTeamTag,
  ) => void;
  readonly onMoveStickyOnCanvas?: (
    stickyId: string,
    x: number,
    y: number,
    impactScore: number,
    riskScore: number,
  ) => void;
  readonly onAdjustQuadrant: (
    stickyId: string,
    impactScore: number,
    riskScore: number,
  ) => void;
  readonly onLinkEdge: (
    fromStickyId: string,
    toStickyId: string,
    edgeKind: CIB.BoardEdgeKind,
  ) => void;
  readonly onSubmitHandoff: (
    stickyId: string,
    targetTeam: CIB.ConsultingTeamTag,
  ) => void;
  readonly onAcceptOutput: (
    stickyId: string,
    reviewerTeam: CIB.ConsultingTeamTag,
  ) => void;
  readonly onReturnOutput: (
    stickyId: string,
    reviewerTeam: CIB.ConsultingTeamTag,
    reason: string,
  ) => void;
}

const FIT_INSETS = { left: 28, right: 28, top: 64, bottom: 28 } as const;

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
    filtersOpen = false,
    busy,
  } = props;

  const canUseHtmlCanvas = React.useMemo(
    () =>
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      !/jsdom/i.test(navigator.userAgent),
    [],
  );

  const canvasWrapRef = React.useRef<HTMLDivElement | null>(null);
  const [canvasTool, setCanvasTool] = React.useState<BoardFabricTool>("select");
  const [viewport, setViewport] = React.useState<BoardViewport>({
    zoom: 0.72,
    panX: 24,
    panY: 44,
    fitRequest: 1,
    fitMode: "board",
  });

  const [selectedStickyId, setSelectedStickyId] = React.useState<string | null>(
    null,
  );
  const [dragPositions, setDragPositions] = React.useState<
    Record<string, { x: number; y: number }>
  >({});
  const [canvasMode, setCanvasMode] = React.useState<
    "whiteboard" | "fabric_markdown"
  >("whiteboard");
  const [edgeFilter, setEdgeFilter] =
    React.useState<WhiteboardEdgeFilter>("all");
  const [canvasExpanded, setCanvasExpanded] = React.useState<boolean>(false);

  React.useEffect(() => {
    setDragPositions({});
  }, [template.templateId, lens]);
  const [expandedStickyId, setExpandedStickyId] = React.useState<string | null>(
    null,
  );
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

  const isStickyOrphanOutput = React.useCallback(
    (sticky: CIB.ConsultingStickyNote) => {
      if (sticky.ioRole !== "output") return false;
      const validInputIds = new Set(
        templateStickies
          .filter((s) => s.ioRole === "input" && s.status !== "returned")
          .map((s) => s.id),
      );
      const hasDeclared = sticky.sourceStickyIds.some((id) =>
        validInputIds.has(id),
      );
      const hasSupportEdge = templateEdges.some(
        (e) =>
          (e.kind === "supports" || e.kind === "derives") &&
          e.toStickyId === sticky.id &&
          validInputIds.has(e.fromStickyId),
      );
      return !hasDeclared && !hasSupportEdge;
    },
    [templateStickies, templateEdges],
  );

  const matchesWorkshopPhase = React.useCallback(
    (
      sticky: CIB.ConsultingStickyNote,
      phase: "all" | "diverge" | "conflict" | "converge",
    ): boolean => {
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

  const scene = React.useMemo(
    () =>
      buildConsultingWhiteboardScene({
        isZh,
        template,
        lens,
        stickies: visibleStickies,
        edges: templateEdges,
        highlightedStickyIds,
        rookieBlindMode,
        selectedStickyId,
        customPositions: dragPositions,
        edgeFilter,
      }),
    [
      isZh,
      template,
      lens,
      visibleStickies,
      templateEdges,
      highlightedStickyIds,
      rookieBlindMode,
      selectedStickyId,
      dragPositions,
      edgeFilter,
    ],
  );

  const sceneBoundsRef = React.useRef(scene.sceneBounds);
  sceneBoundsRef.current = scene.sceneBounds;

  const fitWhiteboardScene = React.useCallback(() => {
    const host = canvasWrapRef.current;
    const width = host?.clientWidth || 1040;
    const height = host?.clientHeight || 640;
    const nextFit = fitBoardContent(
      width,
      height,
      sceneBoundsRef.current,
      FIT_INSETS,
    );
    setViewport((prev) => ({
      ...prev,
      zoom: clampBoardZoom(Math.min(nextFit.zoom, 1.05)),
      panX: nextFit.panX,
      panY: nextFit.panY,
      fitRequest: (prev.fitRequest ?? 0) + 1,
      fitMode: "board",
    }));
  }, []);

  React.useEffect(() => {
    fitWhiteboardScene();
  }, [template.templateId, lens, fitWhiteboardScene]);

  const selectedWbIds = React.useMemo(() => {
    if (!selectedStickyId) return [];
    for (const [wbId, sticky] of scene.stickyObjectIdMap.entries()) {
      if (sticky.id === selectedStickyId) return [wbId];
    }
    return [];
  }, [selectedStickyId, scene.stickyObjectIdMap]);

  const handleCanvasSelection = React.useCallback(
    (objectIds: readonly string[]) => {
      const firstId = objectIds[0];
      if (!firstId) {
        setSelectedStickyId(null);
        props.onSelectStickyOnBoard?.(null);
        return;
      }
      const matched = scene.stickyObjectIdMap.get(firstId);
      if (matched) {
        setSelectedStickyId(matched.id);
        props.onSelectStickyOnBoard?.(matched.id);
      }
    },
    [scene.stickyObjectIdMap, props],
  );

  const selectedSticky = React.useMemo(
    () =>
      selectedStickyId
        ? (templateStickies.find((s) => s.id === selectedStickyId) ?? null)
        : null,
    [selectedStickyId, templateStickies],
  );

  const handleObjectTransform = React.useCallback(
    (objectId: string, geometry: BoardFabricGeometry) => {
      const matched = scene.stickyObjectIdMap.get(objectId);
      if (!matched) return false;
      const nextX = Math.round(geometry.x);
      const nextY = Math.round(geometry.y);
      setDragPositions((prev) => ({
        ...prev,
        [matched.id]: { x: nextX, y: nextY },
      }));
      const nextScores =
        lens === "impact_risk_matrix"
          ? deriveImpactRiskFromMatrixPoint(geometry.x, geometry.y)
          : {
              impactScore: matched.impactScore,
              riskScore: matched.riskScore,
            };

      if (props.onMoveStickyOnCanvas) {
        props.onMoveStickyOnCanvas(
          matched.id,
          nextX,
          nextY,
          nextScores.impactScore,
          nextScores.riskScore,
        );
      } else if (lens === "impact_risk_matrix") {
        props.onAdjustQuadrant(
          matched.id,
          nextScores.impactScore,
          nextScores.riskScore,
        );
      }
      return true;
    },
    [scene.stickyObjectIdMap, lens, props],
  );

  const hasActiveFilter = workshopPhase !== "all" || teamFilter !== null;

  const renderStickyCard = (sticky: CIB.ConsultingStickyNote) => {
    const picked = pickedStickyIds.includes(sticky.id);
    const highlighted = highlightedStickyIds.includes(sticky.id);
    const selectedOnCanvas = selectedStickyId === sticky.id;
    const isExpanded = expandedStickyId === sticky.id;
    const conflictEdges = templateEdges.filter(
      (e) =>
        e.kind === "conflicts" &&
        (e.fromStickyId === sticky.id || e.toStickyId === sticky.id),
    );
    const isOrphanOutput = isStickyOrphanOutput(sticky);
    const hasOpenObjection =
      sticky.blockingObjection !== null && !sticky.blockingObjection.resolved;

    const outputSlotMeta = sticky.slotKey
      ? template.outputSlots.find((s) => s.slotKey === sticky.slotKey)
      : undefined;

    return (
      <article
        key={sticky.id}
        data-testid={`board-sticky-${sticky.id}`}
        onClick={() => setSelectedStickyId(sticky.id)}
        className={cn(
          "flex cursor-pointer flex-col gap-2.5 rounded-card border p-3.5 shadow-sm transition-all duration-base hover:shadow-md",
          sticky.teamTag === "ai_candidate" && !rookieBlindMode
            ? "border-dashed border-border bg-card"
            : hasOpenObjection || conflictEdges.length > 0
              ? "border-destructive bg-card"
              : sticky.isNonAiBaseline
                ? "border-l-4 border-border border-l-primary bg-card"
                : "border-border bg-card",
          (picked || selectedOnCanvas) && "ring-2 ring-primary",
          highlighted && "ring-2 ring-destructive",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-11 font-medium text-muted-foreground">
              {rookieBlindMode && sticky.teamTag === "ai_candidate"
                ? isZh
                  ? "待核实建议"
                  : "Proposal"
                : isZh
                  ? TEAM_TAG_LABELS[sticky.teamTag].zh
                  : TEAM_TAG_LABELS[sticky.teamTag].en}
            </span>
            {sticky.isNonAiBaseline && (
              <Badge tone="primary">
                {isZh ? "非 AI 简单做法" : "Non-AI Baseline"}
              </Badge>
            )}
          </div>

          <Badge
            tone={
              sticky.status === "accepted"
                ? "success"
                : sticky.status === "returned"
                  ? "danger"
                  : sticky.status === "team_handoff"
                    ? "attention"
                    : sticky.status === "ai_suggested" && !rookieBlindMode
                      ? "ai"
                      : "neutral"
            }
          >
            {rookieBlindMode && sticky.status === "ai_suggested"
              ? isZh
                ? "草稿"
                : "Draft"
              : isZh
                ? STICKY_STATUS_LABELS[sticky.status].zh
                : STICKY_STATUS_LABELS[sticky.status].en}
          </Badge>
        </div>

        <div className="flex flex-col gap-1">
          <h4 className="text-13 font-semibold leading-snug text-card-foreground">
            {rookieBlindMode && sticky.teamTag === "ai_candidate"
              ? sticky.title.replace(/^\[AI[^\]]*\]\s*/i, "")
              : sticky.title}
          </h4>
          <p className="text-12 leading-relaxed text-muted-foreground">
            {sticky.body}
          </p>
        </div>

        {hasOpenObjection && sticky.blockingObjection && (
          <div className="flex flex-col gap-2 rounded-control border border-destructive bg-muted p-2.5 text-12">
            {sticky.voteUserIds.length > 0 && (
              <div
                data-testid="objection-freezes-votes-banner"
                className="flex items-center gap-1.5 font-medium text-destructive"
              >
                <ShieldAlert
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {isZh
                    ? `已有 ${sticky.voteUserIds.length} 票赞同，需先解决下方顾虑再确认`
                    : `${sticky.voteUserIds.length} votes paused until concern is resolved`}
                </span>
              </div>
            )}
            <div className="flex items-start gap-1.5 text-destructive">
              <AlertOctagon
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{sticky.blockingObjection.reason}</span>
            </div>
            <div
              className="flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <Input
                aria-label={isZh ? "填写解决方案" : "Resolution note"}
                data-testid={`resolve-objection-input-${sticky.id}`}
                value={resolutionNotes[sticky.id] ?? ""}
                onChange={(e) =>
                  setResolutionNotes((prev) => ({
                    ...prev,
                    [sticky.id]: e.target.value,
                  }))
                }
                placeholder={
                  isZh ? "写明如何解决该顾虑..." : "How was this addressed?"
                }
                className="h-8 text-12"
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
                    (isZh ? "已补充应对措施" : "Addressed with team");
                  props.onResolveObjection(sticky.id, note);
                }}
                className="h-8 shrink-0 text-12"
              >
                {isZh ? "标记已解决" : "Resolve"}
              </Button>
            </div>
          </div>
        )}

        {isOrphanOutput && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-muted px-2.5 py-2 text-12"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-muted-foreground">
              {isZh
                ? "这条结论还未关联白板上的现场依据"
                : "Needs a linked field fact"}
            </span>
            {candidateUpstreamInputs[0] && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                data-testid={`quick-link-evidence-${sticky.id}`}
                onClick={() =>
                  props.onLinkEdge(
                    candidateUpstreamInputs[0]!.id,
                    sticky.id,
                    "supports",
                  )
                }
                className="h-7 gap-1 px-2.5 text-11"
              >
                <Link2 className="h-3 w-3" aria-hidden="true" />
                <span>{isZh ? "一键关联依据" : "Link Fact"}</span>
              </Button>
            )}
          </div>
        )}

        {linkSourceId && linkSourceId !== sticky.id && (
          <div
            className="flex flex-wrap items-center gap-1.5 rounded-control border border-border bg-muted p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              data-testid={`link-supports-to-${sticky.id}`}
              onClick={() => {
                props.onLinkEdge(linkSourceId, sticky.id, "supports");
                setLinkSourceId(null);
              }}
              className="h-7 text-11"
            >
              {isZh ? "设为依据支撑" : "Link as Evidence"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy}
              data-testid={`link-conflicts-to-${sticky.id}`}
              onClick={() => {
                props.onLinkEdge(linkSourceId, sticky.id, "conflicts");
                setLinkSourceId(null);
              }}
              className="h-7 text-11"
            >
              {isZh ? "标记存在冲突" : "Mark Conflict"}
            </Button>
          </div>
        )}

        {lens === "impact_risk_matrix" && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-muted px-2.5 py-1.5 text-11"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground">
                {isZh ? `价值 ${sticky.impactScore}` : `Impact ${sticky.impactScore}`}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || sticky.impactScore <= 1}
                data-testid={`nudge-impact-down-${sticky.id}`}
                onClick={() =>
                  props.onAdjustQuadrant(
                    sticky.id,
                    Math.max(1, sticky.impactScore - 1),
                    sticky.riskScore,
                  )
                }
                className="h-6 w-6 px-0 text-12 transition-colors hover:bg-background"
              >
                -
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || sticky.impactScore >= 5}
                data-testid={`nudge-impact-up-${sticky.id}`}
                onClick={() =>
                  props.onAdjustQuadrant(
                    sticky.id,
                    Math.min(5, sticky.impactScore + 1),
                    sticky.riskScore,
                  )
                }
                className="h-6 w-6 px-0 text-12 transition-colors hover:bg-background"
              >
                +
              </Button>
            </div>

            <div className="flex items-center gap-1">
              <span className="text-muted-foreground">
                {isZh ? `风险 ${sticky.riskScore}` : `Risk ${sticky.riskScore}`}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || sticky.riskScore <= 1}
                data-testid={`nudge-risk-down-${sticky.id}`}
                onClick={() =>
                  props.onAdjustQuadrant(
                    sticky.id,
                    sticky.impactScore,
                    Math.max(1, sticky.riskScore - 1),
                  )
                }
                className="h-6 w-6 px-0 text-12 transition-colors hover:bg-background"
              >
                -
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || sticky.riskScore >= 5}
                data-testid={`nudge-risk-up-${sticky.id}`}
                onClick={() =>
                  props.onAdjustQuadrant(
                    sticky.id,
                    sticky.impactScore,
                    Math.min(5, sticky.riskScore + 1),
                  )
                }
                className="h-6 w-6 px-0 text-12 transition-colors hover:bg-background"
              >
                +
              </Button>
            </div>
          </div>
        )}

        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              data-testid={`vote-sticky-${sticky.id}`}
              onClick={() => props.onVote(sticky.id)}
              className="h-7 gap-1 px-2 text-12 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sticky.voteUserIds.length}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={isExpanded || picked ? "secondary" : "ghost"}
              aria-expanded={isExpanded}
              aria-label={isZh ? "更多操作" : "More actions"}
              data-testid={`more-actions-${sticky.id}`}
              onClick={() =>
                setExpandedStickyId((prev) =>
                  prev === sticky.id ? null : sticky.id,
                )
              }
              className="h-7 px-2 text-12 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {sticky.teamTag === "ai_candidate" && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                data-testid={`adopt-ai-${sticky.id}`}
                onClick={() =>
                  props.onAdoptAiSticky(
                    sticky.id,
                    outputSlotMeta?.ownerTeam ?? "consulting",
                  )
                }
                className="h-7 gap-1 px-2.5 text-12"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isZh ? "采纳草稿" : "Adopt"}</span>
              </Button>
            )}

            {sticky.ioRole === "output" && sticky.teamTag !== "ai_candidate" && (
              <>
                {(sticky.status === "draft" ||
                  sticky.status === "returned") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    data-testid={`handoff-submit-${sticky.id}`}
                    onClick={() =>
                      props.onSubmitHandoff(
                        sticky.id,
                        outputSlotMeta?.reviewerTeam ?? "client_biz",
                      )
                    }
                    className="h-7 gap-1 px-2.5 text-12"
                  >
                    <ArrowRightLeft
                      className="h-3 w-3"
                      aria-hidden="true"
                    />
                    <span>{isZh ? "提交确认" : "Submit"}</span>
                  </Button>
                )}

                {sticky.status === "team_handoff" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      data-testid={`handoff-return-${sticky.id}`}
                      onClick={() =>
                        props.onReturnOutput(
                          sticky.id,
                          outputSlotMeta?.reviewerTeam ?? "client_biz",
                          isZh
                            ? "需补充现场依据或边界细节"
                            : "Please add supporting field evidence",
                        )
                      }
                      className="h-7 gap-1 px-2 text-12 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>{isZh ? "退回" : "Revise"}</span>
                    </Button>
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
                      className="h-7 gap-1 px-2.5 text-12"
                    >
                      <CheckCircle2
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                      <span>{isZh ? "确认通过" : "Approve"}</span>
                    </Button>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {(isExpanded || picked || linkSourceId === sticky.id) && (
          <div
            className="flex flex-wrap items-center gap-1.5 rounded-control bg-muted p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              type="button"
              size="sm"
              variant={picked ? "primary" : "outline"}
              disabled={busy}
              data-testid={`pick-sticky-${sticky.id}`}
              onClick={() => props.onTogglePick(sticky.id)}
              className="h-7 px-2 text-11"
            >
              <Sparkles className="mr-1 h-3 w-3" aria-hidden="true" />
              {picked
                ? isZh
                  ? "已选中供 AI 参考"
                  : "Selected for AI"
                : isZh
                  ? "选作 AI 参考"
                  : "Select for AI"}
            </Button>

            {!hasOpenObjection && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                data-testid={`open-objection-${sticky.id}`}
                onClick={() => {
                  setObjectingId(objectingId === sticky.id ? null : sticky.id);
                  setObjectionText("");
                }}
                className="h-7 px-2 text-11 text-destructive"
              >
                {isZh ? "提出顾虑" : "Raise Concern"}
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              variant={linkSourceId === sticky.id ? "secondary" : "outline"}
              disabled={busy}
              onClick={() =>
                setLinkSourceId((prev) =>
                  prev === sticky.id ? null : sticky.id,
                )
              }
              className="h-7 px-2 text-11"
            >
              {linkSourceId === sticky.id
                ? isZh
                  ? "取消连线"
                  : "Cancel Link"
                : isZh
                  ? "关联其他贴"
                  : "Link Sticky"}
            </Button>
          </div>
        )}

        {objectingId === sticky.id && (
          <div
            className="flex items-center gap-1.5 pt-1"
            onClick={(e) => e.stopPropagation()}
          >
            <Input
              aria-label={isZh ? "填写顾虑原因" : "Concern reason"}
              data-testid={`objection-input-${sticky.id}`}
              value={objectionText}
              onChange={(e) => setObjectionText(e.target.value)}
              placeholder={
                isZh
                  ? "写下需要团队先解决的顾虑..."
                  : "Describe what needs attention first..."
              }
              className="h-8 text-12"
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
              className="h-8 shrink-0 text-12"
            >
              {isZh ? "提交顾虑" : "Flag"}
            </Button>
          </div>
        )}
      </article>
    );
  };

  const inputLaneStickies = visibleStickies.filter((s) => s.ioRole === "input");
  const coCreationLaneStickies = visibleStickies.filter(
    (s) => s.ioRole === "cocreation",
  );
  const outputLaneStickies = visibleStickies.filter(
    (s) => s.ioRole === "output",
  );

  return (
    <div className="flex flex-col gap-4">
      {(filtersOpen || hasActiveFilter) && (
        <div className="flex flex-col gap-2.5 rounded-container border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label={isZh ? "按讨论阶段聚焦" : "Focus by discussion stage"}
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { key: "all", zh: "全部便利贴", en: "All" },
                  { key: "diverge", zh: "现场依据", en: "Field Facts" },
                  { key: "conflict", zh: "待解分歧", en: "Open Concerns" },
                  { key: "converge", zh: "确认结论", en: "Conclusions" },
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
                    className="h-7 gap-1.5 rounded-pill px-3 text-12"
                  >
                    <span>{isZh ? phaseOpt.zh : phaseOpt.en}</span>
                    <span className="text-11 text-muted-foreground">{count}</span>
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
                className="h-7 px-2.5 text-12 text-primary transition-colors hover:bg-muted"
              >
                {isZh ? "恢复全部" : "Reset"}
              </Button>
            )}
          </div>

          <div
            role="group"
            aria-label={isZh ? "按团队角色筛选" : "Filter by team"}
            className="flex flex-wrap items-center gap-1.5"
          >
            <SlidersHorizontal
              className="mr-1 h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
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
                    className="h-7 gap-1 rounded-pill px-2.5 text-12"
                  >
                    <span>
                      {isZh
                        ? TEAM_TAG_LABELS[tKey].zh
                        : TEAM_TAG_LABELS[tKey].en}
                    </span>
                    <span
                      className={
                        active ? "text-11" : "text-11 text-muted-foreground"
                      }
                    >
                      {count}
                    </span>
                  </Button>
                );
              },
            )}
          </div>
        </div>
      )}

      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label={isZh ? "画布渲染模式" : "Canvas Rendering Mode"}
          className="inline-flex items-center gap-1 rounded-pill border border-border bg-muted/60 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={canvasMode === "whiteboard"}
            data-testid="canvas-mode-whiteboard"
            onClick={() => setCanvasMode("whiteboard")}
            className={cn(
              "rounded-pill px-3 py-1 text-12 font-medium transition-all",
              canvasMode === "whiteboard"
                ? "bg-card text-card-foreground shadow-sm"
                : "text-muted-foreground hover:text-card-foreground",
            )}
          >
            {isZh ? "白板连线协作（4:3 便利贴）" : "Interactive Whiteboard"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={canvasMode === "fabric_markdown"}
            data-testid="canvas-mode-fabric-markdown"
            onClick={() => setCanvasMode("fabric_markdown")}
            className={cn(
              "rounded-pill px-3 py-1 text-12 font-medium transition-all",
              canvasMode === "fabric_markdown"
                ? "bg-card text-card-foreground shadow-sm"
                : "text-muted-foreground hover:text-card-foreground",
            )}
          >
            {isZh
              ? "Markdown 模板画布（11 套）"
              : "Markdown Templates (11)"}
          </button>
        </div>

        <span className="text-11 text-muted-foreground">
          {canvasMode === "whiteboard"
            ? isZh
              ? "正交总线防遮挡路由 · 点击便利贴高亮上下游因果"
              : "Orthogonal bus routing · Click any sticky to trace edges"
            : isZh
              ? "基于 @repo/fabric-markdown · 支持文本与画布双向迭代"
              : "Powered by @repo/fabric-markdown · Live bidirectional sync"}
        </span>
      </div>

      {canvasMode === "fabric_markdown" ? (
        <ConsultingFabricMarkdownStudio
          isZh={isZh}
          stageOrder={
            props.stageOrder ??
            (Number(template.templateId.replace(/\D+/g, "")) || 1)
          }
          projectTitle={
            props.projectTitle ?? (isZh ? template.title.zh : template.title.en)
          }
          industryLabel={
            props.industryLabel ??
            (isZh ? "AI 原生转型" : "AI Transformation")
          }
          stageQuestion={
            props.stageQuestion ??
            (isZh ? template.summary.zh : template.summary.en)
          }
          stickies={templateStickies}
          isExpanded={canvasExpanded}
          onToggleExpand={() => setCanvasExpanded((v) => !v)}
        />
      ) : (
      <section
        ref={canvasWrapRef}
        data-testid="consulting-whiteboard-stage"
        aria-label={isZh ? "咨询可视化交互白板" : "Consulting Interactive Whiteboard"}
        className={cn(
          "relative w-full overflow-hidden rounded-container border border-border bg-card shadow-sm transition-all duration-base",
          canvasExpanded
            ? "h-[84vh] min-h-[700px]"
            : "h-[calc(100vh-204px)] min-h-[640px]",
        )}
        style={boardDotGridStyle(viewport)}
      >
        <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-pill border border-border bg-card px-2 py-1 shadow-sm">
            <button
              type="button"
              aria-pressed={canvasTool === "select"}
              data-testid="whiteboard-tool-select"
              onClick={() => setCanvasTool("select")}
              className={cn(
                "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-pill px-2.5 text-12 font-medium transition-colors",
                canvasTool === "select"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-card-foreground",
              )}
            >
              <MousePointer2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "选择" : "Select"}</span>
            </button>
            <button
              type="button"
              aria-pressed={canvasTool === "hand"}
              data-testid="whiteboard-tool-hand"
              onClick={() => setCanvasTool("hand")}
              className={cn(
                "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-pill px-2.5 text-12 font-medium transition-colors",
                canvasTool === "hand"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-card-foreground",
              )}
            >
              <Hand className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isZh ? "平移" : "Pan"}</span>
            </button>

            <span className="mx-0.5 h-4 w-px shrink-0 bg-border" aria-hidden="true" />

            <button
              type="button"
              aria-label={isZh ? "缩小白板" : "Zoom out"}
              data-testid="whiteboard-zoom-out"
              onClick={() =>
                setViewport((prev) => ({
                  ...prev,
                  zoom: clampBoardZoom(prev.zoom - 0.12),
                }))
              }
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-pill text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="min-w-[38px] shrink-0 text-center text-11 font-medium text-muted-foreground">
              {Math.round(viewport.zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label={isZh ? "放大白板" : "Zoom in"}
              data-testid="whiteboard-zoom-in"
              onClick={() =>
                setViewport((prev) => ({
                  ...prev,
                  zoom: clampBoardZoom(prev.zoom + 0.12),
                }))
              }
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-pill text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="whiteboard-fit-btn"
              onClick={fitWhiteboardScene}
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-pill px-2.5 text-11 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>{isZh ? "适应" : "Fit"}</span>
            </button>
            {Object.keys(dragPositions).length > 0 && (
              <button
                type="button"
                data-testid="whiteboard-reset-layout-btn"
                onClick={() => setDragPositions({})}
                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-pill px-2.5 text-11 font-medium text-primary transition-colors hover:bg-muted"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>{isZh ? "整理对齐" : "Auto-Align"}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="whiteboard-expand-btn"
              aria-pressed={canvasExpanded}
              onClick={() => {
                setCanvasExpanded((prev) => !prev);
                setTimeout(() => fitWhiteboardScene(), 60);
              }}
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-pill px-2.5 text-11 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
            >
              {canvasExpanded ? (
                <Minimize2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3 w-3" aria-hidden="true" />
              )}
              <span>
                {canvasExpanded
                  ? isZh
                    ? "收起"
                    : "Compact"
                  : isZh
                    ? "放大画布"
                    : "Expand"}
              </span>
            </button>
          </div>

          <div className="pointer-events-auto hidden items-center gap-1.5 rounded-pill border border-border bg-card px-2.5 py-1 text-11 text-muted-foreground shadow-sm xl:inline-flex">
            {(
              [
                { id: "all", zh: "全部连线", en: "All Links" },
                { id: "supports", zh: "依据支撑", en: "Evidence" },
                { id: "conflicts", zh: "冲突顾虑", en: "Conflicts" },
                { id: "derives", zh: "AI 推演", en: "AI Draft" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`edge-filter-${item.id}`}
                aria-pressed={edgeFilter === item.id}
                onClick={() => setEdgeFilter(item.id)}
                className={cn(
                  "rounded-pill px-2 py-0.5 text-11 font-medium transition-colors",
                  edgeFilter === item.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-card-foreground",
                )}
              >
                {isZh ? item.zh : item.en}
              </button>
            ))}
          </div>
        </div>

        {canUseHtmlCanvas ? (
          <BoardFabricSurface
            objects={scene.fabricObjects}
            selectedObjectIds={selectedWbIds}
            readOnly={busy}
            tool={canvasTool}
            viewport={viewport}
            fitInsets={FIT_INSETS}
            onViewportChange={(nextVp) => setViewport(nextVp)}
            onSelectionChange={handleCanvasSelection}
            onObjectTransform={handleObjectTransform}
            onCanvasDoubleClick={(pt) => {
              if (pt.x >= 1060) {
                const outSlot = template.outputSlots[0];
                if (!outSlot) return;
                const label = (
                  isZh ? outSlot.label.zh : outSlot.label.en
                ).replace(/^输出[①②③④]\s*/, "");
                props.onQuickFillSlot({
                  ioRole: "output",
                  slotKey: outSlot.slotKey,
                  kind: "decision",
                  teamTag: outSlot.ownerTeam,
                  label,
                  hintText: isZh
                    ? outSlot.acceptanceRule.zh
                    : outSlot.acceptanceRule.en,
                  autoNonAiBaseline:
                    outSlot.slotKey.includes("non_ai") ||
                    outSlot.slotKey.includes("three_way"),
                });
                return;
              }
              const inSlot = template.inputSlots[0];
              if (!inSlot) return;
              const label = (
                isZh ? inSlot.label.zh : inSlot.label.en
              ).replace(/^输入[①②③④]\s*/, "");
              props.onQuickFillSlot({
                ioRole: "input",
                slotKey: inSlot.slotKey,
                kind: "fact",
                teamTag: inSlot.recommendedTeam,
                label,
                hintText: isZh ? inSlot.hint.zh : inSlot.hint.en,
                autoNonAiBaseline: false,
              });
            }}
            className="absolute inset-0 overflow-hidden"
          />
        ) : (
          <BoardA11yMirror
            objects={scene.fabricObjects}
            selectedObjectIds={selectedWbIds}
            onSelect={(wbId) => handleCanvasSelection([wbId])}
            readOnly={busy}
          />
        )}

        {selectedSticky && (
          <div
            data-testid="whiteboard-selected-inspector"
            className="absolute inset-x-3 bottom-3 z-20 flex flex-col gap-2 rounded-container border border-border bg-card p-3.5 shadow-lg"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="neutral">
                    {selectedSticky.ioRole === "output"
                      ? isZh
                        ? "输出结论"
                        : "Output"
                      : selectedSticky.ioRole === "input"
                        ? isZh
                          ? "输入依据"
                          : "Input"
                        : isZh
                          ? "讨论推演"
                          : "Synthesis"}
                  </Badge>
                  <span className="text-11 font-medium text-muted-foreground">
                    {rookieBlindMode && selectedSticky.teamTag === "ai_candidate"
                      ? isZh
                        ? "待核实建议"
                        : "Proposal"
                      : isZh
                        ? TEAM_TAG_LABELS[selectedSticky.teamTag].zh
                        : TEAM_TAG_LABELS[selectedSticky.teamTag].en}
                  </span>
                  <Badge
                    tone={
                      selectedSticky.status === "accepted"
                        ? "success"
                        : selectedSticky.status === "team_handoff"
                          ? "attention"
                          : selectedSticky.teamTag === "ai_candidate" &&
                              !rookieBlindMode
                            ? "ai"
                            : "neutral"
                    }
                  >
                    {isZh
                      ? STICKY_STATUS_LABELS[selectedSticky.status].zh
                      : STICKY_STATUS_LABELS[selectedSticky.status].en}
                  </Badge>
                </div>
                <p className="mt-1 text-13 font-semibold text-card-foreground">
                  {rookieBlindMode && selectedSticky.teamTag === "ai_candidate"
                    ? selectedSticky.title.replace(/^\[AI[^\]]*\]\s*/i, "")
                    : selectedSticky.title}
                </p>
                <p className="mt-0.5 text-12 leading-relaxed text-muted-foreground">
                  {selectedSticky.body}
                </p>
              </div>
              <button
                type="button"
                aria-label={isZh ? "关闭卡片预览" : "Close inspector"}
                data-testid="close-whiteboard-inspector-btn"
                onClick={() => {
                  setSelectedStickyId(null);
                  props.onSelectStickyOnBoard?.(null);
                }}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-pill text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  data-testid="inspector-vote-btn"
                  onClick={() => props.onVote(selectedSticky.id)}
                  className="h-7 gap-1 px-2 text-12 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                >
                  <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{selectedSticky.voteUserIds.length}</span>
                </Button>
                {template.aiPermitted &&
                  !rookieBlindMode &&
                  props.onTriggerQuickAiDraft && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      data-testid="inspector-ai-focus-btn"
                      onClick={() =>
                        props.onTriggerQuickAiDraft?.(selectedSticky.id)
                      }
                      className="h-7 gap-1 text-12"
                    >
                      <Sparkles
                        className="h-3.5 w-3.5 text-primary"
                        aria-hidden="true"
                      />
                      <span>
                        {isZh ? "AI 围绕此贴深化推演" : "AI Deepen This Note"}
                      </span>
                    </Button>
                  )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {selectedSticky.teamTag === "ai_candidate" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={busy}
                    data-testid="inspector-adopt-btn"
                    onClick={() =>
                      props.onAdoptAiSticky(selectedSticky.id, "consulting")
                    }
                    className="h-7 gap-1 text-12"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isZh ? "采纳为团队草稿" : "Adopt Draft"}</span>
                  </Button>
                )}
                {selectedSticky.ioRole === "output" &&
                  selectedSticky.teamTag !== "ai_candidate" &&
                  selectedSticky.status === "team_handoff" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={busy}
                      data-testid="inspector-approve-btn"
                      onClick={() =>
                        props.onAcceptOutput(selectedSticky.id, "client_biz")
                      }
                      className="h-7 gap-1 text-12"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isZh ? "确认通过" : "Approve"}</span>
                    </Button>
                  )}
              </div>
            </div>
          </div>
        )}
      </section>
      )}

      {/* Above-the-fold Executive Output Delivery Ribbon: makes the 4 stage outputs crystal-clear without scrolling */}
      <div
        data-testid="executive-output-ribbon"
        className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4"
      >
        {template.outputSlots.map((slot, idx) => {
          const matched = templateStickies.find(
            (s) => s.ioRole === "output" && s.slotKey === slot.slotKey,
          );
          const cleanSlotTitle = (isZh ? slot.label.zh : slot.label.en).replace(
            /^输出[①②③④]\s*/,
            "",
          );
          const isAccepted = matched?.status === "accepted";
          const isSelected = matched && selectedStickyId === matched.id;
          return (
            <button
              key={slot.slotKey}
              type="button"
              data-testid={`output-ribbon-slot-${idx + 1}`}
              onClick={() => {
                if (matched) {
                  setSelectedStickyId(matched.id);
                  props.onSelectStickyOnBoard?.(matched.id);
                } else {
                  props.onQuickFillSlot({
                    ioRole: "output",
                    slotKey: slot.slotKey,
                    kind: "decision",
                    teamTag: slot.ownerTeam,
                    label: cleanSlotTitle,
                    hintText: isZh
                      ? slot.acceptanceRule.zh
                      : slot.acceptanceRule.en,
                    autoNonAiBaseline:
                      slot.slotKey.includes("non_ai") ||
                      slot.slotKey.includes("three_way"),
                  });
                }
              }}
              className={cn(
                "flex flex-col gap-1 rounded-card border p-2.5 text-left transition-colors",
                isSelected
                  ? "border-primary bg-primary/5 shadow-sm"
                  : isAccepted
                    ? "border-border bg-card hover:bg-muted/50"
                    : "border-dashed border-border bg-muted/20 hover:bg-muted/50",
              )}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1 text-11 font-semibold text-card-foreground">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary text-10 text-primary-foreground">
                    {idx + 1}
                  </span>
                  <span className="truncate">{cleanSlotTitle}</span>
                </span>
                <Badge
                  tone={
                    isAccepted
                      ? "success"
                      : matched
                        ? "attention"
                        : "neutral"
                  }
                >
                  {isAccepted
                    ? isZh
                      ? "已签核"
                      : "Signed"
                    : matched
                      ? isZh
                        ? "待确认"
                        : "Draft"
                      : isZh
                        ? "+ 起草"
                        : "+ Draft"}
                </Badge>
              </div>
              <p className="line-clamp-2 text-11 leading-snug text-muted-foreground">
                {matched
                  ? matched.title.replace(/^输出[①②③④]\s*/, "")
                  : isZh
                    ? slot.acceptanceRule.zh
                    : slot.acceptanceRule.en}
              </p>
            </button>
          );
        })}
      </div>

      {hasActiveFilter && visibleStickies.length === 0 && (
        <div
          data-testid="empty"
          className="flex flex-col items-center gap-2 rounded-container border border-dashed border-border bg-card py-8 text-center"
        >
          <p className="text-13 text-muted-foreground">
            {isZh
              ? "当前筛选条件下白板上还没有便利贴。"
              : "No sticky notes match this filter on the whiteboard."}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setWorkshopPhase("all");
              setTeamFilter(null);
            }}
          >
            {isZh ? "查看全部便利贴" : "Show All"}
          </Button>
        </div>
      )}

      {lens === "io_swimlane" && (
        <div
          data-testid="board-view-io-swimlane"
          className="flex flex-col gap-4"
        >
          <section
            data-testid="structured-outputs-panel"
            className="flex flex-col gap-3 rounded-container border border-border bg-card p-4 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge tone="success">{isZh ? "核心输出" : "Outputs"}</Badge>
                <h3 className="text-14 font-semibold text-card-foreground">
                  {isZh
                    ? "本步 4 项结构化输出交付（金字塔结论）"
                    : "4 Structured Executive Outputs"}
                </h3>
              </div>
              <span className="text-12 text-muted-foreground">
                {isZh
                  ? `已起草 ${outputLaneStickies.length} 张 · 需跨角色确认`
                  : `${outputLaneStickies.length} drafted · cross-team sign-off`}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {template.outputSlots.map((slot, slotIdx) => {
                const slotKebab = slot.slotKey.replaceAll("_", "-");
                const matchingOutputs = outputLaneStickies.filter(
                  (s) => s.slotKey === slot.slotKey,
                );
                const isSignedOff = matchingOutputs.some(
                  (s) => s.status === "accepted",
                );
                const autoNonAi =
                  slot.slotKey.includes("non_ai") ||
                  slot.slotKey.includes("three_way");
                const cleanTitle = (
                  isZh ? slot.label.zh : slot.label.en
                ).replace(/^(输出[①②③④]\s*|Output\s*\d+:\s*)/i, "");

                return (
                  <div
                    key={slot.slotKey}
                    className={cn(
                      "flex flex-col gap-2 rounded-card border p-3.5",
                      isSignedOff
                        ? "border-primary bg-muted"
                        : "border-border bg-muted",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-11 font-semibold",
                            isSignedOff
                              ? "bg-primary text-primary-foreground"
                              : "bg-card text-muted-foreground",
                          )}
                        >
                          {slotIdx + 1}
                        </span>
                        <span className="text-13 font-semibold text-card-foreground">
                          {cleanTitle}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        data-testid={`quick-fill-slot-${slotKebab}`}
                        onClick={() =>
                          props.onQuickFillSlot({
                            ioRole: "output",
                            slotKey: slot.slotKey,
                            kind: "decision",
                            teamTag: slot.ownerTeam,
                            label: cleanTitle,
                            hintText: isZh
                              ? slot.acceptanceRule.zh
                              : slot.acceptanceRule.en,
                            autoNonAiBaseline: autoNonAi,
                          })
                        }
                        className="h-7 gap-1 px-2 text-11 text-primary transition-colors hover:bg-card"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        <span>{isZh ? "起草" : "Draft"}</span>
                      </Button>
                    </div>

                    {matchingOutputs.length === 0 && !rookieBlindMode && (
                      <p
                        data-testid={`slot-hint-${slotKebab}`}
                        className="text-11 text-muted-foreground"
                      >
                        {isZh
                          ? `由 ${TEAM_TAG_LABELS[slot.ownerTeam].zh} 起草，${TEAM_TAG_LABELS[slot.reviewerTeam].zh} 确认`
                          : `Drafted by ${TEAM_TAG_LABELS[slot.ownerTeam].en}, confirmed by ${TEAM_TAG_LABELS[slot.reviewerTeam].en}`}
                      </p>
                    )}

                    {matchingOutputs.map((s) => renderStickyCard(s))}
                  </div>
                );
              })}
            </div>
          </section>

          <div
            data-testid="structured-inputs-panel"
            className="grid grid-cols-1 gap-4 xl:grid-cols-2"
          >
            <section className="flex flex-col gap-3 rounded-container border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">{isZh ? "现场输入" : "Inputs"}</Badge>
                  <h3 className="text-13 font-semibold text-card-foreground">
                    {isZh ? "一线事实与边界依据" : "Field Facts & Guardrails"}
                  </h3>
                </div>
                <Badge tone="neutral">{inputLaneStickies.length}</Badge>
              </div>

              <div className="flex flex-col gap-2.5">
                {template.inputSlots.map((slot) => {
                  const slotKebab = slot.slotKey.replaceAll("_", "-");
                  const matchingInputs = inputLaneStickies.filter(
                    (s) => s.slotKey === slot.slotKey,
                  );
                  const cleanTitle = (
                    isZh ? slot.label.zh : slot.label.en
                  ).replace(/^(输入[①②③④]\s*|Input\s*\d+:\s*)/i, "");
                  return (
                    <div
                      key={slot.slotKey}
                      className="flex flex-col gap-2 rounded-card border border-border bg-muted p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {matchingInputs.length > 0 ? (
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0 text-primary"
                              aria-hidden="true"
                            />
                          ) : (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full bg-border"
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-12 font-semibold text-card-foreground">
                            {cleanTitle}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          data-testid={`quick-fill-slot-${slotKebab}`}
                          onClick={() =>
                            props.onQuickFillSlot({
                              ioRole: "input",
                              slotKey: slot.slotKey,
                              kind: slot.slotKey.includes("conflict")
                                ? "conflict"
                                : slot.slotKey.includes("action")
                                  ? "action"
                                  : "fact",
                              teamTag: slot.recommendedTeam,
                              label: cleanTitle,
                              hintText: isZh ? slot.hint.zh : slot.hint.en,
                              autoNonAiBaseline: false,
                            })
                          }
                          className="h-6 gap-1 px-2 text-11 text-primary transition-colors hover:bg-card"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          <span>{isZh ? "贴上白板" : "Add"}</span>
                        </Button>
                      </div>

                      {!rookieBlindMode && matchingInputs.length === 0 && (
                        <p
                          data-testid={`slot-hint-${slotKebab}`}
                          className="text-11 text-muted-foreground"
                        >
                          {isZh ? slot.hint.zh : slot.hint.en}
                        </p>
                      )}

                      {matchingInputs.map((s) => renderStickyCard(s))}
                    </div>
                  );
                })}

                {inputLaneStickies
                  .filter(
                    (s) =>
                      !template.inputSlots.some(
                        (slot) => slot.slotKey === s.slotKey,
                      ),
                  )
                  .map((s) => renderStickyCard(s))}
              </div>
            </section>

            <section className="flex flex-col gap-3 rounded-container border border-border bg-card p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Badge tone="ai">{isZh ? "人机共创" : "AI & Team"}</Badge>
                  <h3 className="text-13 font-semibold text-card-foreground">
                    {isZh ? "冲突诊断与讨论推演" : "Conflicts & AI Synthesis"}
                  </h3>
                </div>
                <Badge tone="ai">{coCreationLaneStickies.length}</Badge>
              </div>

              {coCreationLaneStickies.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-card border border-dashed border-border bg-muted px-4 py-8 text-center">
                  <p className="text-12 text-muted-foreground">
                    {isZh
                      ? "点击白板上的卡片或右侧 AI 按钮，快速生成冲突排查与反例推演便利贴。"
                      : "Select a sticky on the whiteboard or use the AI assistant to spot conflicts and counterexamples."}
                  </p>
                  {template.aiPermitted &&
                    !rookieBlindMode &&
                    props.onTriggerQuickAiDraft && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => props.onTriggerQuickAiDraft?.()}
                        className="h-7 gap-1.5 text-12"
                      >
                        <Sparkles
                          className="h-3.5 w-3.5 text-primary"
                          aria-hidden="true"
                        />
                        <span>
                          {isZh ? "AI 排查潜在冲突" : "AI Spot Conflicts"}
                        </span>
                      </Button>
                    )}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {coCreationLaneStickies.map((s) => renderStickyCard(s))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {lens === "impact_risk_matrix" && (
        <div
          data-testid="board-view-matrix"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          {(
            [
              {
                id: "matrix-q1",
                prescId: "matrix-prescription-q1",
                titleZh: "优先试点（高价值 · 低风险）",
                titleEn: "Pilot First (High Impact / Low Risk)",
                prescZh: "在白板上拖入此象限的方案优先纳入最小闭环试点",
                prescEn: "Drag high-value, low-risk stickies here for MVL pilot",
                tone: "success" as const,
                filter: (s: CIB.ConsultingStickyNote) =>
                  s.impactScore >= 3 && s.riskScore <= 2,
              },
              {
                id: "matrix-q2",
                prescId: "matrix-prescription-q2",
                titleZh: "严格设限（高价值 · 高风险）",
                titleEn: "Fence Strictly (High Impact / High Risk)",
                prescZh: "必须明确人工复核与 5 分钟退回手工机制后再试",
                prescEn: "Requires human sign-off and 5-minute manual fallback",
                tone: "attention" as const,
                filter: (s: CIB.ConsultingStickyNote) =>
                  s.impactScore >= 3 && s.riskScore >= 3,
              },
              {
                id: "matrix-q3",
                prescId: "matrix-prescription-q3",
                titleZh: "暂缓投入（低价值 · 低风险）",
                titleEn: "Defer / Keep Simple (Low Impact / Low Risk)",
                prescZh: "用非 AI 简单流程或速查卡解决即可",
                prescEn: "Handle with a simple non-AI checklist or SOP",
                tone: "neutral" as const,
                filter: (s: CIB.ConsultingStickyNote) =>
                  s.impactScore <= 2 && s.riskScore <= 2,
              },
              {
                id: "matrix-q4",
                prescId: "matrix-prescription-q4",
                titleZh: "明确不做（低价值 · 高风险）",
                titleEn: "Do Not Do (Low Impact / High Risk)",
                prescZh: "直接列入本阶段不做清单，避免无效投入",
                prescEn: "Place directly on the Not-Doing list",
                tone: "danger" as const,
                filter: (s: CIB.ConsultingStickyNote) =>
                  s.impactScore <= 2 && s.riskScore >= 3,
              },
            ] as const
          ).map((quad) => {
            const items = visibleStickies.filter(quad.filter);
            return (
              <section
                key={quad.id}
                data-testid={quad.id}
                className="flex flex-col gap-2.5 rounded-container border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <h4 className="text-13 font-semibold text-card-foreground">
                      {isZh ? quad.titleZh : quad.titleEn}
                    </h4>
                    <span
                      data-testid={quad.prescId}
                      className="text-11 text-muted-foreground"
                    >
                      {isZh ? quad.prescZh : quad.prescEn}
                    </span>
                  </div>
                  <Badge tone={quad.tone}>{items.length}</Badge>
                </div>
                <div className="flex flex-col gap-2">
                  {items.map((s) => renderStickyCard(s))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {lens === "evidence_conflict_graph" && (
        <div
          data-testid="board-view-graph"
          className="flex flex-col gap-4 rounded-container border border-border bg-card p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-14 font-semibold text-card-foreground">
                {isZh ? "白板依据支撑与冲突关系明细" : "Whiteboard Evidence & Conflict Links"}
              </h3>
              <p className="text-12 text-muted-foreground">
                {isZh
                  ? "上方白板已用实线箭头绘出事实支撑与推演路径，红色虚线标出待解冲突。"
                  : "Solid arrows on the whiteboard show supporting facts; dashed red connectors flag conflicts."}
              </p>
            </div>
            <Badge tone="neutral">
              {isZh
                ? `${templateEdges.length} 条白板连线`
                : `${templateEdges.length} Whiteboard Connectors`}
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {visibleStickies.map((s) => renderStickyCard(s))}
          </div>
        </div>
      )}
    </div>
  );
}
