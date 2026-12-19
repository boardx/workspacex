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

const STICKY_W = 288;
const STICKY_H = 128;
const LANE_W = 336;
const FRAME_TOP_Y = 92;

const MATRIX_BOUNDS = {
  q1: { x: 36, y: FRAME_TOP_Y, width: 520, height: 340 },
  q2: { x: 584, y: FRAME_TOP_Y, width: 520, height: 340 },
  q3: { x: 36, y: FRAME_TOP_Y + 368, width: 520, height: 340 },
  q4: { x: 584, y: FRAME_TOP_Y + 368, width: 520, height: 340 },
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

function truncateLine(input: string, maxChars: number): string {
  return input.length > maxChars ? `${input.slice(0, maxChars - 1)}…` : input;
}

function cleanBoilerplateTitle(raw: string, rookieBlindMode: boolean): string {
  let out = raw.trim();
  if (rookieBlindMode) {
    out = out.replace(/^\[AI[^\]]*\]\s*/i, "");
  }
  out = out.replace(/^输出[①②③④]\s*/, "").replace(/^输入[①②③④]\s*/, "");
  return out;
}

function formatWhiteboardStickyText(params: {
  readonly sticky: CIB.ConsultingStickyNote;
  readonly isZh: boolean;
  readonly rookieBlindMode: boolean;
  readonly isOrphanOutput: boolean;
}): string {
  const { sticky, isZh, rookieBlindMode, isOrphanOutput } = params;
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
  const tag = sticky.isNonAiBaseline
    ? isZh
      ? "非AI基线"
      : "Non-AI"
    : sticky.blockingObjection !== null && !sticky.blockingObjection.resolved
      ? isZh
        ? "待解顾虑"
        : "Concern"
      : isOrphanOutput
        ? isZh
          ? "待补依据"
          : "Unlinked"
        : null;

  const headerLine = [roleLabel, statusLabel, tag].filter(Boolean).join(" · ");
  const cleanTitle = truncateLine(
    cleanBoilerplateTitle(sticky.title, rookieBlindMode),
    24,
  );
  const bodyPreview = truncateLine(sticky.body.replace(/\s+/g, " "), 30);

  return `${headerLine}\n${cleanTitle}\n${bodyPreview}`;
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
      fontSize: 16,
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
  const isRightHalf = centerX >= 570;
  const isBottomHalf = centerY >= FRAME_TOP_Y + 354;

  if (!isRightHalf && !isBottomHalf) {
    const relImpact = centerY < FRAME_TOP_Y + 170 ? 5 : 4;
    const relRisk = centerX < 280 ? 1 : 2;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  if (isRightHalf && !isBottomHalf) {
    const relImpact = centerY < FRAME_TOP_Y + 170 ? 5 : 4;
    const relRisk = centerX > 850 ? 5 : 4;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  if (!isRightHalf && isBottomHalf) {
    const relImpact = centerY > FRAME_TOP_Y + 540 ? 1 : 2;
    const relRisk = centerX < 280 ? 1 : 2;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  const relImpact = centerY > FRAME_TOP_Y + 540 ? 1 : 2;
  const relRisk = centerX > 850 ? 5 : 4;
  return { impactScore: relImpact, riskScore: relRisk };
}

export function buildConsultingWhiteboardScene(params: {
  readonly isZh: boolean;
  readonly template: CIB.StandardizedIoTemplateSpec;
  readonly lens: CIB.BoardVisualLens;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
  readonly highlightedStickyIds: readonly string[];
  readonly rookieBlindMode: boolean;
}): ConsultingWhiteboardScene {
  const {
    isZh,
    template,
    lens,
    stickies,
    edges,
    highlightedStickyIds,
    rookieBlindMode,
  } = params;

  const commands: WhiteboardCommand[] = [];
  const stickyObjectIdMap = new Map<string, CIB.ConsultingStickyNote>();
  const wbIdByStickyId = new Map<string, string>();
  const laneIndexByStickyId = new Map<string, number>();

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

  if (lens === "io_swimlane") {
    const inputList = stickies.filter((s) => s.ioRole === "input");
    const midList = stickies.filter((s) => s.ioRole === "cocreation");
    const outList = stickies.filter((s) => s.ioRole === "output");
    const maxItems = Math.max(2, inputList.length, midList.length, outList.length);
    const laneHeight = Math.max(390, 96 + maxItems * (STICKY_H + 18));

    const lanes = [
      {
        id: "frame_lane_input",
        x: 36,
        fill: "#F8FAFC",
        stroke: "#CBD5E1",
        title: isZh ? "1. 输入 · 现场依据" : "1. Inputs · Field Evidence",
        items: inputList,
      },
      {
        id: "frame_lane_cocreation",
        x: 416,
        fill: "#FAF5FF",
        stroke: "#DDD6FE",
        title: isZh ? "2. 共创 · 冲突与 AI 推演" : "2. Synthesis · AI & Conflicts",
        items: midList,
      },
      {
        id: "frame_lane_output",
        x: 796,
        fill: "#F0FDF4",
        stroke: "#86EFAC",
        title: isZh ? "3. 输出 · 本步 4 项结论" : "3. Outputs · 4 Conclusions",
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
        const gridX = lane.x + Math.round((LANE_W - STICKY_W) / 2);
        const gridY = FRAME_TOP_Y + 66 + idx * (STICKY_H + 18);

        const wbId = sanitizeWbId(sticky.id);
        const colorHex = resolveStickyPresetColor(sticky, rookieBlindMode);
        const isHighlighted = highlightedStickyIds.includes(sticky.id);

        stickyObjectIdMap.set(wbId, sticky);
        wbIdByStickyId.set(sticky.id, wbId);
        laneIndexByStickyId.set(sticky.id, laneIdx);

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
            }),
            style: {
              fill: colorHex,
              color: "#1E1B16",
              fontSize: 13,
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
    });
  } else if (lens === "impact_risk_matrix") {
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
        const cardW = 232;
        const cardH = 122;
        const posX = quad.box.x + 20 + col * (cardW + 16);
        const posY = quad.box.y + 62 + row * (cardH + 14);
        const wbId = sanitizeWbId(sticky.id);
        const colorHex = resolveStickyPresetColor(sticky, rookieBlindMode);

        stickyObjectIdMap.set(wbId, sticky);
        wbIdByStickyId.set(sticky.id, wbId);

        commands.push({
          type: "create",
          object: {
            id: wbId,
            schemaVersion: 1,
            kind: "sticky",
            geometry: {
              x: posX,
              y: Math.min(posY, quad.box.y + quad.box.height - cardH - 12),
              width: cardW,
              height: cardH,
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
  } else {
    const colA = stickies.filter((s) => s.ioRole === "input");
    const colB = stickies.filter((s) => s.ioRole === "cocreation");
    const colC = stickies.filter((s) => s.ioRole === "output");
    const maxCount = Math.max(2, colA.length, colB.length, colC.length);
    const graphHeight = Math.max(390, 96 + maxCount * (STICKY_H + 22));

    const tiers = [
      {
        id: "frame_graph_evidence",
        x: 36,
        width: LANE_W,
        fill: "#F8FAFC",
        stroke: "#CBD5E1",
        title: isZh ? "输入 · 现场依据源" : "Inputs · Evidence Source",
        items: colA,
      },
      {
        id: "frame_graph_synthesis",
        x: 428,
        width: LANE_W,
        fill: "#FAF5FF",
        stroke: "#DDD6FE",
        title: isZh ? "推演 · 冲突与校验" : "Synthesis · Conflicts",
        items: colB,
      },
      {
        id: "frame_graph_conclusions",
        x: 820,
        width: LANE_W,
        fill: "#F0FDF4",
        stroke: "#86EFAC",
        title: isZh ? "输出 · 结论与溯源" : "Outputs · Traceable Decisions",
        items: colC,
      },
    ] as const;

    tiers.forEach((tier, tIdx) => {
      commands.push({
        type: "create",
        object: makeFrameObject({
          id: tier.id,
          title: tier.title,
          x: tier.x,
          y: FRAME_TOP_Y,
          width: tier.width,
          height: graphHeight,
          fill: tier.fill,
          stroke: tier.stroke,
          orderIndex: tIdx + 1,
        }),
      });

      tier.items.forEach((sticky, idx) => {
        const wbId = sanitizeWbId(sticky.id);
        const colorHex = resolveStickyPresetColor(sticky, rookieBlindMode);
        stickyObjectIdMap.set(wbId, sticky);
        wbIdByStickyId.set(sticky.id, wbId);
        laneIndexByStickyId.set(sticky.id, tIdx);

        commands.push({
          type: "create",
          object: {
            id: wbId,
            schemaVersion: 1,
            kind: "sticky",
            geometry: {
              x: tier.x + Math.round((tier.width - STICKY_W) / 2),
              y: FRAME_TOP_Y + 66 + idx * (STICKY_H + 22),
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
              fontSize: 13,
            },
            parentId: null,
            orderKey: `10_graph_${String(tIdx)}_${String(idx).padStart(3, "0")}`,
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
              },
            },
          },
        });
      });
    });
  }

  // Project edges as anti-spaghetti curved Whiteboard connectors
  if (lens === "io_swimlane" || lens === "evidence_conflict_graph") {
    edges.forEach((edge, idx) => {
      const fromWbId = wbIdByStickyId.get(edge.fromStickyId);
      const toWbId = wbIdByStickyId.get(edge.toStickyId);
      if (!fromWbId || !toWbId || fromWbId === toWbId) return;

      const fromLane = laneIndexByStickyId.get(edge.fromStickyId) ?? 0;
      const toLane = laneIndexByStickyId.get(edge.toStickyId) ?? 2;
      const skipsMiddleLane = Math.abs(toLane - fromLane) >= 2;
      const sameLane = fromLane === toLane;

      const isConflict = edge.kind === "conflicts";
      const isDerives = edge.kind === "derives";
      const stroke = isConflict
        ? "#DC2626"
        : isDerives
          ? "#7C3AED"
          : "#16A34A";
      const label = isConflict
        ? isZh
          ? "冲突"
          : "Conflict"
        : isDerives
          ? isZh
            ? "AI 推演"
            : "AI Draft"
          : isZh
            ? "支撑"
            : "Supports";

      // Route skip-lane connectors along a smooth arc over the top margin so arrows never slice across middle-lane stickies
      const arcLift = -(110 + (idx % 3) * 28);
      const connectorSpec: WhiteboardObject["connector"] = sameLane
        ? {
            from: fromWbId,
            to: toWbId,
            fromAnchor: "bottom",
            toAnchor: "top",
            type: "straight",
            startStyle: "none",
            endStyle: isConflict ? "diamond" : "arrow",
            lineStyle: isConflict ? "dashed" : "solid",
            label,
            semanticRelation: edge.kind,
            strokeWidth: isConflict ? 2.5 : 2,
          }
        : skipsMiddleLane
          ? {
              from: fromWbId,
              to: toWbId,
              fromAnchor: "top",
              toAnchor: "top",
              type: "curve",
              route: {
                kind: "curve",
                startOffset: { x: 40, y: arcLift },
                endOffset: { x: -40, y: arcLift },
              },
              startStyle: "none",
              endStyle: isConflict ? "diamond" : "arrow",
              lineStyle: isConflict ? "dashed" : "solid",
              label,
              semanticRelation: edge.kind,
              strokeWidth: isConflict ? 2.5 : 2,
            }
          : {
              from: fromWbId,
              to: toWbId,
              fromAnchor: "right",
              toAnchor: "left",
              type: "curve",
              startStyle: "none",
              endStyle: isConflict ? "diamond" : "arrow",
              lineStyle: isConflict ? "dashed" : "solid",
              label,
              semanticRelation: edge.kind,
              strokeWidth: isConflict ? 2.5 : 2,
            };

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
            fontSize: 12,
          },
          parentId: null,
          orderKey: `20_conn_${String(idx).padStart(3, "0")}`,
          locked: true,
          hidden: false,
          zIndex: 6,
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

    let left = 0;
    let top = 0;
    let right = 1160;
    let bottom = 520;
    const frameAndSticky = canonicalObjects.filter(
      (o) => o.kind === "frame" || o.kind === "sticky",
    );
    if (frameAndSticky.length > 0) {
      left = Math.min(...frameAndSticky.map((o) => o.geometry.x));
      top = Math.min(...frameAndSticky.map((o) => o.geometry.y)) - 42;
      right = Math.max(
        ...frameAndSticky.map((o) => o.geometry.x + o.geometry.width),
      );
      bottom = Math.max(
        ...frameAndSticky.map((o) => o.geometry.y + o.geometry.height),
      );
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
