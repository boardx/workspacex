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

const STICKY_W = 228;
const STICKY_H = 172;
const FRAME_TOP_Y = 96;

const MATRIX_BOUNDS = {
  q1: { x: 40, y: FRAME_TOP_Y, width: 580, height: 400 },
  q2: { x: 660, y: FRAME_TOP_Y, width: 580, height: 400 },
  q3: { x: 40, y: FRAME_TOP_Y + 436, width: 580, height: 400 },
  q4: { x: 660, y: FRAME_TOP_Y + 436, width: 580, height: 400 },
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
  const flags: string[] = [];
  if (sticky.isNonAiBaseline) {
    flags.push(isZh ? "非AI基线" : "Non-AI");
  } else if (
    sticky.blockingObjection !== null &&
    !sticky.blockingObjection.resolved
  ) {
    flags.push(isZh ? "待解顾虑" : "Concern");
  } else if (isOrphanOutput) {
    flags.push(isZh ? "待补依据" : "Unlinked");
  }

  const headerLine = [roleLabel, statusLabel, ...flags].join(" · ");
  const rawTitle =
    rookieBlindMode && sticky.teamTag === "ai_candidate"
      ? sticky.title.replace(/^\[AI[^\]]*\]\s*/i, "")
      : sticky.title;
  const cleanTitle = truncateLine(rawTitle, 26);
  const bodyPreview = truncateLine(sticky.body, 32);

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
      color: "#1E293B",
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
        padding: 24,
        gap: 16,
        columns: 2,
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
  const isRightHalf = centerX >= 640;
  const isBottomHalf = centerY >= 514;

  if (!isRightHalf && !isBottomHalf) {
    const relImpact = centerY < 260 ? 5 : 4;
    const relRisk = centerX < 300 ? 1 : 2;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  if (isRightHalf && !isBottomHalf) {
    const relImpact = centerY < 260 ? 5 : 4;
    const relRisk = centerX > 920 ? 5 : 4;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  if (!isRightHalf && isBottomHalf) {
    const relImpact = centerY > 700 ? 1 : 2;
    const relRisk = centerX < 300 ? 1 : 2;
    return { impactScore: relImpact, riskScore: relRisk };
  }
  const relImpact = centerY > 700 ? 1 : 2;
  const relRisk = centerX > 920 ? 5 : 4;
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
    const maxRows = Math.max(
      2,
      Math.ceil(inputList.length / 2),
      Math.ceil(midList.length / 2),
      Math.ceil(outList.length / 2),
    );
    const laneHeight = Math.max(480, 120 + maxRows * (STICKY_H + 24));

    const lanes = [
      {
        id: "frame_lane_input",
        x: 40,
        fill: "#F8FAFC",
        stroke: "#CBD5E1",
        title: isZh
          ? "1. 收集现场依据（一线痛点与系统边界）"
          : "1. Field Evidence & Guardrails",
        items: inputList,
      },
      {
        id: "frame_lane_cocreation",
        x: 600,
        fill: "#FAF5FF",
        stroke: "#DDD6FE",
        title: isZh
          ? "2. 团队讨论与 AI 推演（分歧与想法）"
          : "2. Team Discussion & AI Synthesis",
        items: midList,
      },
      {
        id: "frame_lane_output",
        x: 1160,
        fill: "#F0FDF4",
        stroke: "#BBF7D0",
        title: isZh
          ? "3. 确认本步 4 项结论（跨角色签认）"
          : "3. Confirmed Step Conclusions",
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
          width: 524,
          height: laneHeight,
          fill: lane.fill,
          stroke: lane.stroke,
          orderIndex: laneIdx + 1,
        }),
      });

      lane.items.forEach((sticky, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const gridX = lane.x + 24 + col * (STICKY_W + 20);
        const gridY = FRAME_TOP_Y + 74 + row * (STICKY_H + 22);

        const wbId = sanitizeWbId(sticky.id);
        const colorHex = resolveStickyPresetColor(sticky, rookieBlindMode);
        const isHighlighted = highlightedStickyIds.includes(sticky.id);

        stickyObjectIdMap.set(wbId, sticky);
        wbIdByStickyId.set(sticky.id, wbId);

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
              color: "#29261E",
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
        const posX = quad.box.x + 32 + col * (STICKY_W + 32);
        const posY = quad.box.y + 74 + row * (STICKY_H + 18);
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
              y: Math.min(posY, quad.box.y + quad.box.height - STICKY_H - 12),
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
              color: "#29261E",
              fontSize: 13,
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
    const graphHeight = Math.max(460, 110 + maxCount * (STICKY_H + 28));

    const tiers = [
      {
        id: "frame_graph_evidence",
        x: 40,
        width: 340,
        fill: "#F8FAFC",
        stroke: "#CBD5E1",
        title: isZh ? "现场依据源" : "Field Evidence",
        items: colA,
      },
      {
        id: "frame_graph_synthesis",
        x: 520,
        width: 340,
        fill: "#FAF5FF",
        stroke: "#DDD6FE",
        title: isZh ? "讨论与冲突推演" : "Discussion & Conflicts",
        items: colB,
      },
      {
        id: "frame_graph_conclusions",
        x: 1000,
        width: 340,
        fill: "#F0FDF4",
        stroke: "#BBF7D0",
        title: isZh ? "结论与依据溯源" : "Conclusions & Lineage",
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

        commands.push({
          type: "create",
          object: {
            id: wbId,
            schemaVersion: 1,
            kind: "sticky",
            geometry: {
              x: tier.x + Math.round((tier.width - STICKY_W) / 2),
              y: FRAME_TOP_Y + 72 + idx * (STICKY_H + 26),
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
              color: "#29261E",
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

  // Project edges as canonical Whiteboard connectors in flow and lineage lenses
  if (lens === "io_swimlane" || lens === "evidence_conflict_graph") {
    edges.forEach((edge, idx) => {
      const fromWbId = wbIdByStickyId.get(edge.fromStickyId);
      const toWbId = wbIdByStickyId.get(edge.toStickyId);
      if (!fromWbId || !toWbId || fromWbId === toWbId) return;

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
            ? "推演"
            : "Derives"
          : isZh
            ? "支撑"
            : "Supports";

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
          connector: {
            from: fromWbId,
            to: toWbId,
            fromAnchor: "right",
            toAnchor: "left",
            type: "straight",
            startStyle: "none",
            endStyle: isConflict ? "diamond" : "arrow",
            lineStyle: isConflict ? "dashed" : "solid",
            label,
            semanticRelation: edge.kind,
            strokeWidth: isConflict ? 2.5 : 2,
          },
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
    let right = 1360;
    let bottom = 560;
    const frameAndSticky = canonicalObjects.filter(
      (o) => o.kind === "frame" || o.kind === "sticky",
    );
    if (frameAndSticky.length > 0) {
      left = Math.min(...frameAndSticky.map((o) => o.geometry.x));
      top = Math.min(...frameAndSticky.map((o) => o.geometry.y));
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
  const normalizedBoardId = params.boardId.startsWith("guest-") ||
    params.boardId.startsWith("local-")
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
