import type * as CIB from "@repo/contracts/consulting-io-board";
import {
  STICKY_COLOR_PRESETS,
  createWhiteboardDocument,
  executeCommands,
  readObjects,
  type WhiteboardCommand,
  type WhiteboardObject,
} from "@repo/whiteboard-core";
import type { BoardFabricObject } from "@/components/whiteboard/fabric/board-fabric-object";
import { toBoardFabricObjects } from "@/components/whiteboard/whiteboard-fabric-projection";
import { saveGuestWhiteboardYDoc } from "@/lib/guest-whiteboard-persistence";
import {
  STICKY_STATUS_LABELS,
  TEAM_TAG_LABELS,
} from "./consulting-stage-meta";

/**
 * Universal fixed 4:3 sticky-note proportion across EVERY consulting lens
 * (Swimlane, 2×2 Impact/Risk Matrix, Evidence/Conflict Graph).
 * Sized at 280×210 (4:3) so full multi-line sticky content renders cleanly
 * without truncating body text or leaving wasted vertical whitespace.
 */
export const CONSULTING_STICKY_W = 280;
export const CONSULTING_STICKY_H = 210;
export const CONSULTING_STICKY_ASPECT_RATIO =
  CONSULTING_STICKY_W / CONSULTING_STICKY_H;

const STICKY_W = CONSULTING_STICKY_W;
const STICKY_H = CONSULTING_STICKY_H;
const STICKY_GAP_Y = 24;
const LANE_W = 336;
const LANE_GUTTER_W = 88;
const LANE_START_X = 76;
const FRAME_TOP_Y = 148;
const FRAME_HEADER_PAD = 62;

const MATRIX_QUAD_W = 620;
const MATRIX_QUAD_H = 490;
const MATRIX_GAP = 28;
const MATRIX_BOUNDS = {
  q1: { x: 48, y: FRAME_TOP_Y, width: MATRIX_QUAD_W, height: MATRIX_QUAD_H },
  q2: {
    x: 48 + MATRIX_QUAD_W + MATRIX_GAP,
    y: FRAME_TOP_Y,
    width: MATRIX_QUAD_W,
    height: MATRIX_QUAD_H,
  },
  q3: {
    x: 48,
    y: FRAME_TOP_Y + MATRIX_QUAD_H + MATRIX_GAP,
    width: MATRIX_QUAD_W,
    height: MATRIX_QUAD_H,
  },
  q4: {
    x: 48 + MATRIX_QUAD_W + MATRIX_GAP,
    y: FRAME_TOP_Y + MATRIX_QUAD_H + MATRIX_GAP,
    width: MATRIX_QUAD_W,
    height: MATRIX_QUAD_H,
  },
} as const;

export interface ConsultingWhiteboardScene {
  readonly canonicalObjects: readonly WhiteboardObject[];
  readonly fabricObjects: readonly BoardFabricObject[];
  readonly stickyObjectIdMap: ReadonlyMap<string, CIB.ConsultingStickyNote>;
  readonly sceneBounds: {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  };
}

export function resolveStickyPresetColor(
  sticky: CIB.ConsultingStickyNote,
  rookieBlindMode: boolean,
): string {
  const hasOpenObjection =
    sticky.blockingObjection !== null && !sticky.blockingObjection.resolved;
  if (hasOpenObjection || sticky.kind === "conflict") {
    return STICKY_COLOR_PRESETS.pink;
  }
  if (sticky.ioRole === "output" && sticky.status === "accepted") {
    return STICKY_COLOR_PRESETS.green;
  }
  if (sticky.teamTag === "ai_candidate") {
    return rookieBlindMode
      ? STICKY_COLOR_PRESETS.yellow
      : STICKY_COLOR_PRESETS.purple;
  }
  if (sticky.teamTag === "client_it") {
    return STICKY_COLOR_PRESETS.blue;
  }
  if (sticky.teamTag === "consulting" || sticky.teamTag === "fde") {
    return STICKY_COLOR_PRESETS.orange;
  }
  if (sticky.teamTag === "client_biz") {
    return STICKY_COLOR_PRESETS.green;
  }
  return STICKY_COLOR_PRESETS.yellow;
}

function charDisplayUnits(ch: string): number {
  return /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/.test(ch)
    ? 1
    : 0.56;
}

function wrapToMaxLines(
  input: string,
  maxUnitsPerLine: number,
  maxLines: number,
): string {
  const clean = input.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  // Tokenize so alphanumeric/time/metric groups like "16:00", "Top-50", "<=5", "88%" never split mid-token
  const tokens = clean.match(/[A-Za-z0-9_.:%<=+\-/]+|./g) ?? [];
  const lines: string[] = [];
  let current = "";
  let units = 0;

  const tokenUnits = (tok: string): number => {
    let sum = 0;
    for (const ch of tok) sum += charDisplayUnits(ch);
    return sum;
  };

  for (const tok of tokens) {
    const w = tokenUnits(tok);
    if (units + w > maxUnitsPerLine && current.length > 0) {
      if (lines.length === maxLines - 1) {
        const trimmed = current.trimEnd();
        lines.push(
          trimmed.length > 1 ? `${trimmed.slice(0, -1)}…` : `${trimmed}…`,
        );
        return lines.join("\n");
      }
      lines.push(current.trimEnd());
      current = tok === " " ? "" : tok;
      units = tok === " " ? 0 : w;
    } else {
      current += tok;
      units += w;
    }
  }
  if (current.trim().length > 0) {
    lines.push(current.trimEnd());
  }
  return lines.slice(0, maxLines).join("\n");
}

function cleanBoilerplateTitle(raw: string, rookieBlindMode: boolean): string {
  let out = raw.trim();
  if (rookieBlindMode) {
    out = out.replace(/^\[AI[^\]]*\]\s*/i, "");
  }
  out = out.replace(/^输出[①②③④]\s*/, "").replace(/^输入[①②③④]\s*/, "");
  return out;
}

/**
 * Formats sticky note text within a strict 5-line CJK display budget so text
 * NEVER clips or overflows inside the fixed 240×180 (4:3) sticky box, while
 * providing clear semantic icon hierarchy and bottom vote/evidence metadata.
 */
export function formatWhiteboardStickyText(params: {
  readonly sticky: CIB.ConsultingStickyNote;
  readonly isZh: boolean;
  readonly rookieBlindMode: boolean;
  readonly isOrphanOutput: boolean;
  readonly outputIndex?: number;
}): string {
  const { sticky, isZh, rookieBlindMode, isOrphanOutput, outputIndex } = params;
  const hasOpenObjection =
    sticky.blockingObjection !== null && !sticky.blockingObjection.resolved;
  const roleLabel =
    rookieBlindMode && sticky.teamTag === "ai_candidate"
      ? isZh
        ? "待核实建议"
        : "Proposal"
      : isZh
        ? TEAM_TAG_LABELS[sticky.teamTag].zh
        : TEAM_TAG_LABELS[sticky.teamTag].en;
  const statusLabel = isZh
    ? STICKY_STATUS_LABELS[sticky.status].zh
    : STICKY_STATUS_LABELS[sticky.status].en;

  const badgePrefix = hasOpenObjection || sticky.kind === "conflict"
    ? "⚠ "
    : sticky.ioRole === "output"
      ? outputIndex !== undefined
        ? `◎ 输出${["①", "②", "③", "④"][outputIndex] ?? ""} · `
        : "◎ "
      : sticky.teamTag === "ai_candidate" && !rookieBlindMode
        ? "✦ "
        : "▪ ";

  const headerLine = wrapToMaxLines(
    `${badgePrefix}${roleLabel} · ${statusLabel}`,
    19,
    1,
  );
  const titleLines = wrapToMaxLines(
    cleanBoilerplateTitle(sticky.title, rookieBlindMode),
    17.5,
    2,
  );
  const bodyLines = wrapToMaxLines(sticky.body, 18.5, 5);

  const footerParts: string[] = [];
  if (sticky.isNonAiBaseline) {
    footerParts.push(isZh ? "✓ 非AI基线" : "✓ Non-AI");
  }
  if (hasOpenObjection) {
    footerParts.push(isZh ? "待解顾虑" : "Open Concern");
  } else if (isOrphanOutput) {
    footerParts.push(isZh ? "待补依据" : "Needs Fact");
  } else if (sticky.sourceStickyIds.length > 0) {
    footerParts.push(
      isZh
        ? `依据×${sticky.sourceStickyIds.length}`
        : `Ref×${sticky.sourceStickyIds.length}`,
    );
  }
  if (sticky.voteUserIds.length > 0) {
    footerParts.push(`👍${sticky.voteUserIds.length}`);
  }
  const footerLine =
    footerParts.length > 0
      ? wrapToMaxLines(footerParts.join(" · "), 19, 1)
      : "";

  return [headerLine, titleLines, bodyLines, footerLine]
    .filter(Boolean)
    .join("\n");
}

function makeFrameObject(params: {
  readonly id: string;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fill: string;
  readonly stroke: string;
  readonly orderIndex: number;
}): WhiteboardObject {
  return {
    id: params.id,
    schemaVersion: 1,
    kind: "frame",
    geometry: {
      x: params.x,
      y: params.y,
      width: params.width,
      height: params.height,
      rotation: 0,
    },
    text: params.title,
    style: {
      fill: params.fill,
      stroke: params.stroke,
      color: "#0F172A",
      fontSize: 15,
    },
    parentId: null,
    orderKey: `00_frame_${String(params.orderIndex).padStart(3, "0")}`,
    locked: true,
    hidden: false,
    zIndex: -10,
    extensionData: {
      spatial: {
        version: 1,
        mode: "freeform",
        autoExpand: false,
        clipContent: false,
        padding: 20,
        gap: 16,
        columns: 1,
        flowDirection: "vertical",
        shape: "rounded",
        template: "section",
      },
    },
  };
}

function sanitizeWbId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 110);
}

export function deriveImpactRiskFromMatrixPoint(
  x: number,
  y: number,
): { readonly impactScore: number; readonly riskScore: number } {
  const centerX = x + STICKY_W / 2;
  const centerY = y + STICKY_H / 2;
  const splitX = 48 + MATRIX_QUAD_W + MATRIX_GAP / 2;
  const splitY = FRAME_TOP_Y + MATRIX_QUAD_H + MATRIX_GAP / 2;
  const isRightHalf = centerX >= splitX;
  const isBottomHalf = centerY >= splitY;

  if (!isRightHalf && !isBottomHalf) {
    const relImpact = centerY < FRAME_TOP_Y + MATRIX_QUAD_H / 2 ? 5 : 4;
    const relRisk = centerX < 48 + MATRIX_QUAD_W / 2 ? 1 : 2;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  if (isRightHalf && !isBottomHalf) {
    const relImpact = centerY < FRAME_TOP_Y + MATRIX_QUAD_H / 2 ? 5 : 4;
    const relRisk = centerX > splitX + MATRIX_QUAD_W / 2 ? 5 : 4;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  if (!isRightHalf && isBottomHalf) {
    const relImpact = centerY > FRAME_TOP_Y + 580 ? 1 : 2;
    const relRisk = centerX < 48 + MATRIX_QUAD_W / 2 ? 1 : 2;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  const relImpact = centerY > FRAME_TOP_Y + 580 ? 1 : 2;
  const relRisk = centerX > splitX + MATRIX_QUAD_W / 2 ? 5 : 4;
  return { impactScore: relImpact, riskScore: relRisk };
}

interface PlacedStickyMeta {
  readonly wbId: string;
  readonly laneIdx: number;
  readonly laneX: number;
  readonly laneW: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type WhiteboardEdgeFilter = "all" | "supports" | "conflicts" | "derives";

export function buildConsultingWhiteboardScene(params: {
  readonly isZh: boolean;
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly lens: CIB.BoardVisualLens;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
  readonly highlightedStickyIds: readonly string[];
  readonly rookieBlindMode: boolean;
  readonly selectedStickyId?: string | null;
  readonly customPositions?: Readonly<Record<string, { x: number; y: number }>>;
  readonly edgeFilter?: WhiteboardEdgeFilter;
}): ConsultingWhiteboardScene {
  const {
    isZh,
    template,
    lens,
    stickies,
    edges,
    highlightedStickyIds,
    rookieBlindMode,
    selectedStickyId = null,
    customPositions,
    edgeFilter = "all",
  } = params;

  const commands: WhiteboardCommand[] = [];
  const stickyObjectIdMap = new Map<string, CIB.ConsultingStickyNote>();
  const placedByStickyId = new Map<string, PlacedStickyMeta>();

  const validInputIds = new Set(
    stickies
      .filter((s) => s.ioRole === "input" && s.status !== "returned")
      .map((s) => s.id),
  );

  const checkOrphan = (sticky: CIB.ConsultingStickyNote): boolean => {
    if (sticky.ioRole !== "output") return false;
    const hasDeclared = sticky.sourceStickyIds.some((id) =>
      validInputIds.has(id),
    );
    const hasSupportEdge = edges.some(
      (e) =>
        (e.kind === "supports" || e.kind === "derives") &&
        e.toStickyId === sticky.id &&
        validInputIds.has(e.fromStickyId),
    );
    return !hasDeclared && !hasSupportEdge;
  };

  if (lens === "io_swimlane" || lens === "evidence_conflict_graph") {
    const inputList = stickies.filter((s) => s.ioRole === "input");
    const midList = stickies.filter((s) => s.ioRole === "cocreation");
    const outList = stickies.filter((s) => s.ioRole === "output");
    const maxItems = Math.max(
      2,
      inputList.length,
      midList.length,
      outList.length,
    );
    const laneHeight = Math.max(
      468,
      FRAME_HEADER_PAD + 24 + maxItems * (STICKY_H + STICKY_GAP_Y),
    );

    const isGraph = lens === "evidence_conflict_graph";
    const lanes = [
      {
        id: isGraph ? "frame_graph_evidence" : "frame_lane_input",
        x: LANE_START_X,
        fill: "#F8FAFC",
        stroke: "#CBD5E1",
        title: isGraph
          ? isZh
            ? "输入 · 现场依据源"
            : "Inputs · Evidence Source"
          : isZh
            ? "1. 输入 · 现场依据"
            : "1. Inputs · Field Evidence",
        items: inputList,
      },
      {
        id: isGraph ? "frame_graph_synthesis" : "frame_lane_cocreation",
        x: LANE_START_X + LANE_W + LANE_GUTTER_W,
        fill: "#FAF5FF",
        stroke: "#DDD6FE",
        title: isGraph
          ? isZh
            ? "推演 · 冲突与校验"
            : "Synthesis · Conflicts"
          : isZh
            ? "2. 共创 · 冲突与 AI 推演"
            : "2. Synthesis · AI & Conflicts",
        items: midList,
      },
      {
        id: isGraph ? "frame_graph_conclusions" : "frame_lane_output",
        x: LANE_START_X + (LANE_W + LANE_GUTTER_W) * 2,
        fill: "#F0FDF4",
        stroke: "#86EFAC",
        title: isGraph
          ? isZh
            ? "输出 · 结论与溯源"
            : "Outputs · Traceable Decisions"
          : isZh
            ? "3. 输出 · 本步 4 项结论"
            : "3. Outputs · 4 Conclusions",
        items: outList,
      },
    ] as const;

    lanes.forEach((lane, laneIdx) => {
      commands.push({
        type: "create",
        object: makeFrameObject({
          id: lane.id,
          title: lane.title,
          x: lane.x,
          y: FRAME_TOP_Y,
          width: LANE_W,
          height: laneHeight,
          fill: lane.fill,
          stroke: lane.stroke,
          orderIndex: laneIdx + 1,
        }),
      });

      lane.items.forEach((sticky, idx) => {
        const override = customPositions?.[sticky.id];
        const gridX =
          override?.x ?? lane.x + Math.round((LANE_W - STICKY_W) / 2);
        const gridY =
          override?.y ??
          FRAME_TOP_Y + FRAME_HEADER_PAD + idx * (STICKY_H + STICKY_GAP_Y);

        const wbId = sanitizeWbId(sticky.id);
        const colorHex = resolveStickyPresetColor(sticky, rookieBlindMode);
        const isHighlighted =
          highlightedStickyIds.includes(sticky.id) ||
          selectedStickyId === sticky.id;

        stickyObjectIdMap.set(wbId, sticky);
        placedByStickyId.set(sticky.id, {
          wbId,
          laneIdx,
          laneX: lane.x,
          laneW: LANE_W,
          x: gridX,
          y: gridY,
          w: STICKY_W,
          h: STICKY_H,
        });

        commands.push({
          type: "create",
          object: {
            id: wbId,
            schemaVersion: 1,
            kind: "sticky",
            geometry: {
              x: gridX,
              y: gridY,
              width: STICKY_W,
              height: STICKY_H,
              rotation: 0,
            },
            text: formatWhiteboardStickyText({
              sticky,
              isZh,
              rookieBlindMode,
              isOrphanOutput: checkOrphan(sticky),
              outputIndex: laneIdx === 2 ? idx : undefined,
            }),
            style: {
              fill: colorHex,
              color: "#1E1B16",
              fontSize: 12,
              ...(isHighlighted ? { stroke: "#DC2626" } : {}),
            },
            parentId: null,
            orderKey: `10_sticky_${String(laneIdx)}_${String(idx).padStart(3, "0")}`,
            locked: false,
            hidden: false,
            zIndex: 10 + idx,
            extensionData: {
              thinkingInput: {
                sticky: {
                  variant: "rectangle",
                  sizing: "fixed",
                  color: colorHex,
                },
              },
              consulting: {
                stickyId: sticky.id,
                templateId: template.templateId,
                ioRole: sticky.ioRole,
                slotKey: sticky.slotKey,
                teamTag: sticky.teamTag,
                status: sticky.status,
              },
            },
          },
        });
      });
      // Eliminate empty middle-lane void: project a live AI Reasoning Bridge card in Lane 2
      // whenever there are no manual cocreation stickies yet so Human <-> AI synthesis is visible on canvas.
      if (laneIdx === 1 && lane.items.length === 0 && (inputList.length > 0 || outList.length > 0)) {
        const openObjCount = stickies.filter(
          (s) => s.blockingObjection !== null && !s.blockingObjection.resolved,
        ).length;
        const hasNonAi = stickies.some((s) => s.isNonAiBaseline);
        const bridgeX = lane.x + Math.round((LANE_W - STICKY_W) / 2);
        const bridgeY = FRAME_TOP_Y + FRAME_HEADER_PAD;
        const bridgeText = isZh
          ? [
              "✦ AI 实时推演桥 · 持续感知",
              `已接入 ${inputList.length} 条依据 → ${outList.length}/4 输出`,
              openObjCount > 0
                ? `发现 ${openObjCount} 处红线顾虑待优先化解`
                : hasNonAi
                  ? "非 AI 基线已备 · 可深化 4 项结论"
                  : "建议先立非 AI 基线再推演 AI",
              "点击右侧「AI 架构师」一键落板",
            ].join("\n")
          : [
              "✦ AI Live Synthesis Bridge",
              `${inputList.length} inputs → ${outList.length}/4 outputs`,
              openObjCount > 0
                ? `${openObjCount} redline concern(s) open`
                : "Ready to synthesize 4 outputs",
              "Use AI Architect to post cards",
            ].join("\n");

        commands.push({
          type: "create",
          object: {
            id: "ai_live_synthesis_bridge",
            schemaVersion: 1,
            kind: "rectangle",
            geometry: {
              x: bridgeX,
              y: bridgeY,
              width: STICKY_W,
              height: STICKY_H,
              rotation: 0,
            },
            text: bridgeText,
            style: {
              fill: "#F3E8FF",
              stroke: "#7C3AED",
              color: "#1E1B4B",
              fontSize: 12,
            },
            parentId: null,
            orderKey: "10_bridge_1",
            locked: true,
            hidden: false,
            zIndex: 8,
          },
        });
      }
    });
  } else {
    const quadrants = [
      {
        id: "frame_matrix_q1",
        box: MATRIX_BOUNDS.q1,
        fill: "#F0FDF4",
        stroke: "#86EFAC",
        title: isZh
          ? "优先试点（高价值 · 低风险）"
          : "Pilot First (High Value / Low Risk)",
        match: (s: CIB.ConsultingStickyNote) =>
          s.impactScore >= 3 && s.riskScore <= 2,
      },
      {
        id: "frame_matrix_q2",
        box: MATRIX_BOUNDS.q2,
        fill: "#FFFBEB",
        stroke: "#FDE68A",
        title: isZh
          ? "严格设限（高价值 · 高风险）"
          : "Fence Strictly (High Value / High Risk)",
        match: (s: CIB.ConsultingStickyNote) =>
          s.impactScore >= 3 && s.riskScore >= 3,
      },
      {
        id: "frame_matrix_q3",
        box: MATRIX_BOUNDS.q3,
        fill: "#F8FAFC",
        stroke: "#CBD5E1",
        title: isZh
          ? "暂缓投入（低价值 · 低风险）"
          : "Defer / Non-AI SOP (Low Value / Low Risk)",
        match: (s: CIB.ConsultingStickyNote) =>
          s.impactScore <= 2 && s.riskScore <= 2,
      },
      {
        id: "frame_matrix_q4",
        box: MATRIX_BOUNDS.q4,
        fill: "#FEF2F2",
        stroke: "#FECACA",
        title: isZh
          ? "明确不做（低价值 · 高风险）"
          : "Explicitly Do Not Do (Low Value / High Risk)",
        match: (s: CIB.ConsultingStickyNote) =>
          s.impactScore <= 2 && s.riskScore >= 3,
      },
    ] as const;

    quadrants.forEach((quad, qIdx) => {
      commands.push({
        type: "create",
        object: makeFrameObject({
          id: quad.id,
          title: quad.title,
          x: quad.box.x,
          y: quad.box.y,
          width: quad.box.width,
          height: quad.box.height,
          fill: quad.fill,
          stroke: quad.stroke,
          orderIndex: qIdx + 1,
        }),
      });

      const items = stickies.filter(quad.match);
      items.forEach((sticky, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const override = customPositions?.[sticky.id];
        const posX = override?.x ?? quad.box.x + 20 + col * (STICKY_W + 20);
        const posY =
          override?.y ??
          Math.min(
            quad.box.y + FRAME_HEADER_PAD + row * (STICKY_H + 18),
            quad.box.y + quad.box.height - STICKY_H - 12,
          );
        const wbId = sanitizeWbId(sticky.id);
        const colorHex = resolveStickyPresetColor(sticky, rookieBlindMode);

        stickyObjectIdMap.set(wbId, sticky);

        commands.push({
          type: "create",
          object: {
            id: wbId,
            schemaVersion: 1,
            kind: "sticky",
            geometry: {
              x: posX,
              y: posY,
              width: STICKY_W,
              height: STICKY_H,
              rotation: 0,
            },
            text: formatWhiteboardStickyText({
              sticky,
              isZh,
              rookieBlindMode,
              isOrphanOutput: checkOrphan(sticky),
            }),
            style: {
              fill: colorHex,
              color: "#1E1B16",
              fontSize: 12,
            },
            parentId: null,
            orderKey: `10_matrix_${String(qIdx)}_${String(idx).padStart(3, "0")}`,
            locked: false,
            hidden: false,
            zIndex: 10 + idx,
            extensionData: {
              thinkingInput: {
                sticky: {
                  variant: "rectangle",
                  sizing: "fixed",
                  color: colorHex,
                },
              },
              consulting: {
                stickyId: sticky.id,
                impactScore: sticky.impactScore,
                riskScore: sticky.riskScore,
              },
            },
          },
        });
      });
    });
  }

  // Orthogonal Corridor Bus Router:
  // 1. Deduplicate redundant parallel edges between identical (from, to) pairs.
  // 2. Stagger port offsets along sticky edges so lines never stack at the same anchor.
  // 3. Route skip-lane edges along dedicated tracks in the Top Corridor (y < FRAME_TOP_Y - 22)
  //    so zero connectors or labels ever intersect lane titles or middle-lane stickies.
  // 4. Route adjacent-lane edges through dedicated vertical gutter channels (88px wide).
  // 5. Route same-lane conflict edges via an exterior left margin bus.
  if (lens === "io_swimlane" || lens === "evidence_conflict_graph") {
    const dedupedEdges: CIB.ConsultingBoardEdge[] = [];
    const seenPairs = new Set<string>();
    for (const edge of edges) {
      if (edgeFilter !== "all" && edge.kind !== edgeFilter) continue;
      const fromMeta = placedByStickyId.get(edge.fromStickyId);
      const toMeta = placedByStickyId.get(edge.toStickyId);
      if (!fromMeta || !toMeta || fromMeta.wbId === toMeta.wbId) continue;
      const pairKey = `${edge.fromStickyId}::${edge.toStickyId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      dedupedEdges.push(edge);
    }

    const outCounts = new Map<string, number>();
    const inCounts = new Map<string, number>();
    for (const edge of dedupedEdges) {
      outCounts.set(
        edge.fromStickyId,
        (outCounts.get(edge.fromStickyId) ?? 0) + 1,
      );
      inCounts.set(edge.toStickyId, (inCounts.get(edge.toStickyId) ?? 0) + 1);
    }
    const outUsed = new Map<string, number>();
    const inUsed = new Map<string, number>();

    let skipTrackCounter = 0;
    let sameLaneCounter = 0;
    const gutterCounters = new Map<number, number>();

    const computeStaggerY = (slot: number, total: number): number => {
      if (total <= 1) return 0;
      const step = Math.min(28, 108 / Math.max(1, total - 1));
      return Math.round((slot - (total - 1) / 2) * step);
    };

    dedupedEdges.forEach((edge, idx) => {
      const fromMeta = placedByStickyId.get(edge.fromStickyId)!;
      const toMeta = placedByStickyId.get(edge.toStickyId)!;

      const outSlot = outUsed.get(edge.fromStickyId) ?? 0;
      outUsed.set(edge.fromStickyId, outSlot + 1);
      const inSlot = inUsed.get(edge.toStickyId) ?? 0;
      inUsed.set(edge.toStickyId, inSlot + 1);

      const fromOffsetY = computeStaggerY(
        outSlot,
        outCounts.get(edge.fromStickyId) ?? 1,
      );
      const toOffsetY = computeStaggerY(
        inSlot,
        inCounts.get(edge.toStickyId) ?? 1,
      );

      const startCenterY = fromMeta.y + fromMeta.h / 2 + fromOffsetY;
      const endCenterY = toMeta.y + toMeta.h / 2 + toOffsetY;

      const isConflict = edge.kind === "conflicts";
      const isDerives = edge.kind === "derives";
      const isFocused =
        selectedStickyId !== null &&
        (edge.fromStickyId === selectedStickyId ||
          edge.toStickyId === selectedStickyId);
      const isDimmed = selectedStickyId !== null && !isFocused;

      const baseStroke = isConflict
        ? "#DC2626"
        : isDerives
          ? "#7C3AED"
          : "#15803D";
      const stroke = isDimmed ? "#CBD5E1" : baseStroke;
      const strokeWidth = isFocused ? 3 : isDimmed ? 1.5 : isConflict ? 2.2 : 2;
      const label = isConflict
        ? isZh
          ? "冲突"
          : "Conflict"
        : isDerives
          ? isZh
            ? "AI 推演"
            : "AI Draft"
          : isZh
            ? "依据支撑"
            : "Supports";

      const sameLane = fromMeta.laneIdx === toMeta.laneIdx;
      const skipsMiddleLane = Math.abs(toMeta.laneIdx - fromMeta.laneIdx) >= 2;

      let connectorSpec: WhiteboardObject["connector"];

      if (sameLane) {
        const busX = fromMeta.laneX - 24 - sameLaneCounter * 18;
        sameLaneCounter += 1;
        connectorSpec = {
          from: fromMeta.wbId,
          to: toMeta.wbId,
          fromAnchor: "left",
          toAnchor: "left",
          fromOffset: { x: 0, y: fromOffsetY },
          toOffset: { x: 0, y: toOffsetY },
          type: "elbow",
          route: {
            kind: "elbow",
            waypoints: [
              { x: busX, y: startCenterY },
              { x: busX, y: endCenterY },
            ],
          },
          labelPosition: { t: 0.5, normalOffset: -14 },
          startStyle: "none",
          endStyle: isConflict ? "diamond" : "arrow",
          lineStyle: isConflict ? "dashed" : "solid",
          label,
          semanticRelation: edge.kind,
          strokeWidth,
        };
      } else if (skipsMiddleLane) {
        const trackIdx = skipTrackCounter;
        skipTrackCounter += 1;
        // Dynamically stay strictly above both FRAME_TOP_Y and any user-dragged sticky
        const topCeiling = Math.min(FRAME_TOP_Y, fromMeta.y, toMeta.y);
        const trackY = topCeiling - 34 - trackIdx * 26;
        const goingRight = toMeta.x >= fromMeta.x;
        const exitGutterX = goingRight
          ? fromMeta.x + fromMeta.w + 26 + (trackIdx % 3) * 18
          : fromMeta.x - 26 - (trackIdx % 3) * 18;
        const entryGutterX = goingRight
          ? toMeta.x - 26 - (trackIdx % 3) * 18
          : toMeta.x + toMeta.w + 26 + (trackIdx % 3) * 18;

        connectorSpec = {
          from: fromMeta.wbId,
          to: toMeta.wbId,
          fromAnchor: goingRight ? "right" : "left",
          toAnchor: goingRight ? "left" : "right",
          fromOffset: { x: 0, y: fromOffsetY },
          toOffset: { x: 0, y: toOffsetY },
          type: "elbow",
          route: {
            kind: "elbow",
            waypoints: [
              { x: exitGutterX, y: startCenterY },
              { x: exitGutterX, y: trackY },
              { x: entryGutterX, y: trackY },
              { x: entryGutterX, y: endCenterY },
            ],
          },
          labelPosition: {
            t: Math.min(0.72, Math.max(0.28, 0.42 + (trackIdx % 3) * 0.14)),
            normalOffset: -11,
          },
          startStyle: "none",
          endStyle: isConflict ? "diamond" : "arrow",
          lineStyle: isConflict ? "dashed" : "solid",
          label,
          semanticRelation: edge.kind,
          strokeWidth,
        };
      } else {
        const goingRight = toMeta.x >= fromMeta.x;
        const gutterKey = Math.min(fromMeta.laneIdx, toMeta.laneIdx);
        const gutterSlot = gutterCounters.get(gutterKey) ?? 0;
        gutterCounters.set(gutterKey, gutterSlot + 1);
        const midX = goingRight
          ? Math.round((fromMeta.x + fromMeta.w + toMeta.x) / 2)
          : Math.round((toMeta.x + toMeta.w + fromMeta.x) / 2);
        const channelX = midX + ((gutterSlot % 4) - 1.5) * 14;

        connectorSpec = {
          from: fromMeta.wbId,
          to: toMeta.wbId,
          fromAnchor: goingRight ? "right" : "left",
          toAnchor: goingRight ? "left" : "right",
          fromOffset: { x: 0, y: fromOffsetY },
          toOffset: { x: 0, y: toOffsetY },
          type: "elbow",
          route: {
            kind: "elbow",
            waypoints: [
              { x: channelX, y: startCenterY },
              { x: channelX, y: endCenterY },
            ],
          },
          labelPosition: {
            t: 0.28 + (gutterSlot % 3) * 0.22,
            normalOffset: -12,
          },
          startStyle: "none",
          endStyle: isConflict ? "diamond" : "arrow",
          lineStyle: isConflict ? "dashed" : "solid",
          label,
          semanticRelation: edge.kind,
          strokeWidth,
        };
      }

      commands.push({
        type: "create",
        object: {
          id: sanitizeWbId(`conn_${edge.id}_${idx}`),
          schemaVersion: 1,
          kind: "connector",
          geometry: { x: 0, y: 0, width: 1, height: 1, rotation: 0 },
          text: label,
          style: {
            stroke,
            color: stroke,
            fontSize: 11,
          },
          parentId: null,
          orderKey: `20_conn_${String(idx).padStart(3, "0")}`,
          locked: true,
          hidden: false,
          zIndex: isFocused ? 22 : 6,
          connector: connectorSpec,
        },
      });
    });
  }

  const doc = createWhiteboardDocument();
  try {
    if (commands.length > 0) {
      executeCommands(doc, commands, "consulting-whiteboard-projection");
    }
    const canonicalObjects = readObjects(doc);
    const fabricObjects = toBoardFabricObjects(canonicalObjects);

    let left = 12;
    let top = 12;
    let right = 1180;
    let bottom = 640;
    const bounded = canonicalObjects.filter(
      (o) =>
        o.kind === "frame" || o.kind === "sticky" || o.kind === "connector",
    );
    if (bounded.length > 0) {
      left = Math.min(...bounded.map((o) => o.geometry.x)) - 20;
      top = Math.min(...bounded.map((o) => o.geometry.y)) - 20;
      right =
        Math.max(...bounded.map((o) => o.geometry.x + o.geometry.width)) + 20;
      bottom =
        Math.max(...bounded.map((o) => o.geometry.y + o.geometry.height)) + 20;
    }

    return {
      canonicalObjects,
      fabricObjects,
      stickyObjectIdMap,
      sceneBounds: { left, top, right, bottom },
    };
  } finally {
    doc.destroy();
  }
}

export function persistConsultingSceneToLocalWhiteboard(params: {
  readonly boardId: string;
  readonly title: string;
  readonly canonicalObjects: readonly WhiteboardObject[];
}): string {
  const normalizedBoardId =
    params.boardId.startsWith("guest-") || params.boardId.startsWith("local-")
      ? params.boardId
      : `guest-${sanitizeWbId(params.boardId)}`;

  if (typeof window === "undefined" || !window.localStorage) {
    return normalizedBoardId;
  }

  const doc = createWhiteboardDocument();
  try {
    const createBatch: WhiteboardCommand[] = params.canonicalObjects.map(
      (obj) => ({
        type: "create",
        object: obj,
      }),
    );
    if (createBatch.length > 0) {
      executeCommands(doc, createBatch, "consulting-whiteboard-export");
    }
    saveGuestWhiteboardYDoc(
      window.localStorage,
      normalizedBoardId,
      doc,
      params.title,
    );
    return normalizedBoardId;
  } finally {
    doc.destroy();
  }
}
