"use client";

import * as React from "react";
import type * as CIB from "@repo/contracts/consulting-io-board";
import { STICKY_COLOR_PRESETS } from "@repo/whiteboard-core";
import {
  CheckCircle2,
  Download,
  FileText,
  Printer,
  ShieldAlert,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { auditWorkbenchPrivacy } from "@/lib/consulting-privacy-guard";
import {
  HUMAN_STAGE_META,
  STICKY_STATUS_LABELS,
  TEAM_TAG_LABELS,
} from "./consulting-stage-meta";
import { resolveStickyPresetColor } from "./consulting-whiteboard-projection";

export type ConsultingPrintFormat = "A4" | "A3" | "A1";

export const PRINT_FORMAT_SPECS: Record<
  ConsultingPrintFormat,
  {
    readonly widthMm: number;
    readonly heightMm: number;
    readonly orientation: "portrait" | "landscape";
    readonly cssPageSize: string;
    readonly labelZh: string;
    readonly labelEn: string;
    readonly subtitleZh: string;
    readonly subtitleEn: string;
  }
> = {
  A4: {
    widthMm: 210,
    heightMm: 297,
    orientation: "portrait",
    cssPageSize: "A4 portrait",
    labelZh: "A4 高管决策备忘录",
    labelEn: "A4 Executive Brief",
    subtitleZh: "210 × 297 mm 纵向 · 适合日常会议分发与审阅签字",
    subtitleEn: "210 × 297 mm Portrait · Ideal for executive sign-off memos",
  },
  A3: {
    widthMm: 420,
    heightMm: 297,
    orientation: "landscape",
    cssPageSize: "A3 landscape",
    labelZh: "A3 工作坊共创蓝图",
    labelEn: "A3 Workshop Blueprint",
    subtitleZh: "420 × 297 mm 横向 · 左白板可视化 + 右结构化 I/O 交付",
    subtitleEn: "420 × 297 mm Landscape · Visual Whiteboard + Structured I/O",
  },
  A1: {
    widthMm: 841,
    heightMm: 594,
    orientation: "landscape",
    cssPageSize: "841mm 594mm",
    labelZh: "A1 作战室墙面海报",
    labelEn: "A1 War-Room Poster",
    subtitleZh: "841 × 594 mm 横向大幅面 · 含六步路线图、全景白板与多方签认栏",
    subtitleEn: "841 × 594 mm Poster · Full 6-step roadmap, whiteboard & sign-offs",
  },
};

export interface ConsultingPrintStudioProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly isZh: boolean;
  readonly workbench: CIB.ConsultingIoBoardReadModel;
  readonly activeTemplate: CIB.StandardizedIoTemplateSpec;
  readonly activeSummary: CIB.BoardDecisionSummary;
  readonly sectorName: string;
  readonly sectorGuardrail: string;
}

function truncateSvg(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Resolution-independent 600 DPI Vector SVG Whiteboard diagram for A4, A3, and A1 prints.
 * Mirrors the live Fabric.js Whiteboard: fixed-proportion sticky cards, zero-void Lane 2
 * AI Synthesis Bridge, and orthogonal Top-Corridor bus routing (zero header/label collisions).
 */
function VectorWhiteboardDiagram(props: {
  readonly isZh: boolean;
  readonly stickies: readonly CIB.ConsultingStickyNote[];
  readonly edges: readonly CIB.ConsultingBoardEdge[];
}) {
  const { isZh, stickies, edges } = props;
  const inputs = stickies.filter((s) => s.ioRole === "input");
  const mids = stickies.filter((s) => s.ioRole === "cocreation");
  const outputs = stickies.filter((s) => s.ioRole === "output");

  const maxRows = Math.max(2, inputs.length, mids.length || 1, outputs.length);
  const cardW = 248;
  const cardH = 128;
  const gapY = 18;
  const laneW = 284;
  const gutterW = 72;
  const startX = 48;
  const laneTopY = 118;
  const laneH = Math.max(320, 66 + maxRows * (cardH + gapY));
  const svgW = startX * 2 + laneW * 3 + gutterW * 2;
  const svgH = laneTopY + laneH + 28;

  const lanes = [
    {
      x: startX,
      fill: "#F8FAFC",
      stroke: "#CBD5E1",
      title: isZh ? "1. 输入 · 现场事实与边界" : "1. Inputs · Field Evidence",
      items: inputs,
    },
    {
      x: startX + laneW + gutterW,
      fill: "#FAF5FF",
      stroke: "#DDD6FE",
      title: isZh ? "2. 共创 · 冲突与 AI 推演" : "2. Synthesis · AI & Conflicts",
      items: mids,
    },
    {
      x: startX + (laneW + gutterW) * 2,
      fill: "#F0FDF4",
      stroke: "#86EFAC",
      title: isZh ? "3. 输出 · 4 项结构化结论" : "3. Outputs · 4 Conclusions",
      items: outputs,
    },
  ] as const;

  const posMap = new Map<
    string,
    { x: number; y: number; laneIdx: number; laneX: number }
  >();
  lanes.forEach((lane, laneIdx) => {
    lane.items.forEach((sticky, idx) => {
      posMap.set(sticky.id, {
        x: lane.x + Math.round((laneW - cardW) / 2),
        y: laneTopY + 52 + idx * (cardH + gapY),
        laneIdx,
        laneX: lane.x,
      });
    });
  });

  // Deduplicate edges by (from, to) pair so printed diagrams never stack redundant lines
  const dedupedEdges: CIB.ConsultingBoardEdge[] = [];
  const seenPairs = new Set<string>();
  for (const edge of edges) {
    if (!posMap.has(edge.fromStickyId) || !posMap.has(edge.toStickyId)) continue;
    if (edge.fromStickyId === edge.toStickyId) continue;
    const key = `${edge.fromStickyId}::${edge.toStickyId}`;
    if (seenPairs.has(key)) continue;
    seenPairs.add(key);
    dedupedEdges.push(edge);
  }

  let skipTrackIdx = 0;
  let sameLaneIdx = 0;
  let adjIdx = 0;
  const openObjCount = stickies.filter(
    (s) => s.blockingObjection !== null && !s.blockingObjection.resolved,
  ).length;

  return (
    <svg
      viewBox={`0 0 ${svgW} ${svgH}`}
      role="img"
      aria-label={isZh ? "咨询白板矢量全景图" : "Consulting Whiteboard Vector Diagram"}
      className="h-auto w-full rounded-card border border-border bg-background"
    >
      <defs>
        <pattern
          id="wsx-print-dots"
          width="20"
          height="20"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="2" cy="2" r="0.9" fill="#CBD5E1" />
        </pattern>
        <marker
          id="wsx-arrow-green"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0,0 L8,4 L0,8 Z" fill="#15803D" />
        </marker>
        <marker
          id="wsx-arrow-purple"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0,0 L8,4 L0,8 Z" fill="#7C3AED" />
        </marker>
        <marker
          id="wsx-arrow-red"
          markerWidth="8"
          markerHeight="8"
          refX="7"
          refY="4"
          orient="auto"
        >
          <path d="M0,0 L8,4 L0,8 Z" fill="#DC2626" />
        </marker>
      </defs>

      <rect width={svgW} height={svgH} fill="url(#wsx-print-dots)" />

      {lanes.map((lane, laneIdx) => (
        <g key={lane.title}>
          <rect
            x={lane.x}
            y={laneTopY}
            width={laneW}
            height={laneH}
            rx={14}
            fill={lane.fill}
            stroke={lane.stroke}
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
          <text
            x={lane.x + 18}
            y={laneTopY + 30}
            fontSize={13.5}
            fontWeight={700}
            fill="#0F172A"
          >
            {lane.title}
          </text>

          {laneIdx === 1 && lane.items.length === 0 && (
            <g>
              <rect
                x={lane.x + Math.round((laneW - cardW) / 2)}
                y={laneTopY + 52}
                width={cardW}
                height={cardH}
                rx={10}
                fill="#F3E8FF"
                stroke="#7C3AED"
                strokeWidth={1.2}
                strokeDasharray="5 3"
              />
              <text
                x={lane.x + Math.round((laneW - cardW) / 2) + 14}
                y={laneTopY + 76}
                fontSize={10.5}
                fontWeight={700}
                fill="#6D28D9"
              >
                {isZh ? "✦ AI 实时推演桥 · 持续感知" : "✦ AI Live Synthesis Bridge"}
              </text>
              <text
                x={lane.x + Math.round((laneW - cardW) / 2) + 14}
                y={laneTopY + 100}
                fontSize={11.5}
                fontWeight={600}
                fill="#1E1B4B"
              >
                {isZh
                  ? `已接入 ${inputs.length} 条现场依据 → ${outputs.length}/4 输出`
                  : `${inputs.length} inputs → ${outputs.length}/4 outputs`}
              </text>
              <text
                x={lane.x + Math.round((laneW - cardW) / 2) + 14}
                y={laneTopY + 124}
                fontSize={10.5}
                fill="#4C1D95"
              >
                {openObjCount > 0
                  ? isZh
                    ? `⚠ 已定位 ${openObjCount} 项红线顾虑待优先化解`
                    : `⚠ ${openObjCount} redline concern(s) flagged`
                  : isZh
                    ? "✓ 证据链路完备 · 已就绪可签核交付"
                    : "✓ Evidence grounded & ready for sign-off"}
              </text>
            </g>
          )}

          {lane.items.map((sticky, idx) => {
            const pos = posMap.get(sticky.id)!;
            const fillHex = resolveStickyPresetColor(sticky, false);
            const roleLabel = isZh
              ? TEAM_TAG_LABELS[sticky.teamTag].zh
              : TEAM_TAG_LABELS[sticky.teamTag].en;
            const statusLabel = isZh
              ? STICKY_STATUS_LABELS[sticky.status].zh
              : STICKY_STATUS_LABELS[sticky.status].en;
            const cleanTitle = sticky.title
              .replace(/^\[AI[^\]]*\]\s*/i, "")
              .replace(/^输出[①②③④]\s*/, "")
              .replace(/^输入[①②③④]\s*/, "");
            const outputNum =
              laneIdx === 2 ? `输出${["①", "②", "③", "④"][idx] ?? ""} · ` : "";
            return (
              <g key={`${laneIdx}-${sticky.id}-${idx}`}>
                <rect
                  x={pos.x}
                  y={pos.y}
                  width={cardW}
                  height={cardH}
                  rx={10}
                  fill={fillHex}
                  stroke="#94A3B8"
                  strokeWidth={0.9}
                />
                <text
                  x={pos.x + 12}
                  y={pos.y + 22}
                  fontSize={10}
                  fontWeight={700}
                  fill="#475569"
                >
                  {truncateSvg(`${outputNum}${roleLabel} · ${statusLabel}`, 28)}
                </text>
                <text
                  x={pos.x + 12}
                  y={pos.y + 46}
                  fontSize={12}
                  fontWeight={700}
                  fill="#0F172A"
                >
                  {truncateSvg(cleanTitle, 20)}
                </text>
                <text
                  x={pos.x + 12}
                  y={pos.y + 70}
                  fontSize={10.5}
                  fill="#334155"
                >
                  {truncateSvg(sticky.body, 22)}
                </text>
                <text
                  x={pos.x + 12}
                  y={pos.y + 92}
                  fontSize={10.5}
                  fill="#334155"
                >
                  {sticky.body.length > 22
                    ? truncateSvg(sticky.body.slice(21), 22)
                    : ""}
                </text>
                <text
                  x={pos.x + 12}
                  y={pos.y + 114}
                  fontSize={9.5}
                  fontWeight={600}
                  fill="#64748B"
                >
                  {[
                    sticky.isNonAiBaseline
                      ? isZh
                        ? "✓ 非AI基线"
                        : "✓ Non-AI"
                      : null,
                    sticky.sourceStickyIds.length > 0
                      ? isZh
                        ? `依据×${sticky.sourceStickyIds.length}`
                        : `Ref×${sticky.sourceStickyIds.length}`
                      : null,
                    sticky.voteUserIds.length > 0
                      ? `👍 ${sticky.voteUserIds.length}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join("  ·  ")}
                </text>
              </g>
            );
          })}
        </g>
      ))}

      {dedupedEdges.map((edge) => {
        const from = posMap.get(edge.fromStickyId)!;
        const to = posMap.get(edge.toStickyId)!;

        const isConflict = edge.kind === "conflicts";
        const isDerives = edge.kind === "derives";
        const stroke = isConflict
          ? "#DC2626"
          : isDerives
            ? "#7C3AED"
            : "#15803D";
        const marker = isConflict
          ? "url(#wsx-arrow-red)"
          : isDerives
            ? "url(#wsx-arrow-purple)"
            : "url(#wsx-arrow-green)";

        const skipsMid = Math.abs(to.laneIdx - from.laneIdx) >= 2;
        const sameLane = from.laneIdx === to.laneIdx;
        let pathD: string;
        let labelX: number;
        let labelY: number;

        if (skipsMid) {
          const track = skipTrackIdx;
          skipTrackIdx += 1;
          const goingRight = to.laneIdx > from.laneIdx;
          const sy = from.y + cardH / 2 + ((track % 3) - 1) * 18;
          const ey = to.y + cardH / 2 + ((track % 3) - 1) * 18;
          const sx = goingRight ? from.x + cardW : from.x;
          const ex = goingRight ? to.x : to.x + cardW;
          const exitX = goingRight
            ? from.laneX + laneW + 16 + (track % 3) * 16
            : from.laneX - 16 - (track % 3) * 16;
          const entryX = goingRight
            ? to.laneX - 16 - (track % 3) * 16
            : to.laneX + laneW + 16 + (track % 3) * 16;
          const trackY = Math.max(16, laneTopY - 26 - track * 24);
          pathD = `M ${sx} ${sy} L ${exitX} ${sy} L ${exitX} ${trackY} L ${entryX} ${trackY} L ${entryX} ${ey} L ${ex} ${ey}`;
          labelX =
            Math.round((exitX + entryX) / 2) + ((track % 3) - 1) * 96;
          labelY = trackY;
        } else if (sameLane) {
          const slot = sameLaneIdx;
          sameLaneIdx += 1;
          const busX = Math.max(14, from.laneX - 18 - slot * 14);
          const sy = from.y + cardH / 2;
          const ey = to.y + cardH / 2;
          pathD = `M ${from.x} ${sy} L ${busX} ${sy} L ${busX} ${ey} L ${to.x} ${ey}`;
          labelX = busX + 26;
          labelY = Math.round((sy + ey) / 2);
        } else {
          const slot = adjIdx;
          adjIdx += 1;
          const goingRight = to.laneIdx > from.laneIdx;
          const sx = goingRight ? from.x + cardW : from.x;
          const ex = goingRight ? to.x : to.x + cardW;
          const sy = from.y + cardH / 2;
          const ey = to.y + cardH / 2;
          const midX = Math.round((sx + ex) / 2) + ((slot % 3) - 1) * 12;
          pathD = `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ey} L ${ex} ${ey}`;
          labelX = midX;
          labelY = Math.round((sy + ey) / 2) - 8;
        }

        const edgeLabel = isConflict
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

        return (
          <g key={edge.id}>
            <path
              d={pathD}
              fill="none"
              stroke={stroke}
              strokeWidth={isConflict ? 2.2 : 1.9}
              strokeDasharray={isConflict ? "6 4" : undefined}
              markerEnd={marker}
            />
            <rect
              x={labelX - 28}
              y={labelY - 9}
              width={56}
              height={18}
              rx={9}
              fill="#FFFFFF"
              stroke={stroke}
              strokeWidth={0.9}
            />
            <text
              x={labelX}
              y={labelY + 3}
              textAnchor="middle"
              fontSize={9.5}
              fontWeight={700}
              fill={stroke}
            >
              {edgeLabel}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ConsultingPrintStudio(props: ConsultingPrintStudioProps) {
  const {
    open,
    onOpenChange,
    isZh,
    workbench,
    activeTemplate,
    activeSummary,
    sectorName,
    sectorGuardrail,
  } = props;

  const [format, setFormat] = React.useState<ConsultingPrintFormat>("A3");
  const [exportingPdf, setExportingPdf] = React.useState<boolean>(false);
  const [pdfFeedback, setPdfFeedback] = React.useState<string | null>(null);
  const sheetRef = React.useRef<HTMLDivElement | null>(null);

  const spec = PRINT_FORMAT_SPECS[format];
  const stageMeta = HUMAN_STAGE_META[activeTemplate.templateId];

  const tplStickies = React.useMemo(
    () =>
      workbench.stickies.filter(
        (s) => s.templateId === activeTemplate.templateId,
      ),
    [workbench.stickies, activeTemplate.templateId],
  );
  const tplEdges = React.useMemo(
    () =>
      workbench.edges.filter(
        (e) => e.templateId === activeTemplate.templateId,
      ),
    [workbench.edges, activeTemplate.templateId],
  );
  const inputStickies = tplStickies.filter((s) => s.ioRole === "input");
  const outputStickies = tplStickies.filter((s) => s.ioRole === "output");
  const privacyAudit = React.useMemo(
    () =>
      auditWorkbenchPrivacy(
        workbench.stickies.flatMap((s) => [s.title, s.body]),
      ),
    [workbench.stickies],
  );
  const fullStageRows = React.useMemo(
    () =>
      workbench.templates.map((tpl, idx) => {
        const list = workbench.stickies.filter(
          (s) => s.templateId === tpl.templateId,
        );
        const ins = list.filter((s) => s.ioRole === "input");
        const outs = list.filter((s) => s.ioRole === "output");
        const signed = outs.filter((s) => s.status === "accepted").length;
        return {
          step: idx + 1,
          templateId: tpl.templateId,
          title: isZh ? tpl.title.zh : tpl.title.en,
          keyInput: ins[0]?.title ?? (isZh ? "待补充现场输入" : "Pending input"),
          keyOutput:
            outs[0]?.title ?? (isZh ? "待起草核心输出" : "Pending output"),
          signed,
          totalOut: outs.length,
        };
      }),
    [workbench.templates, workbench.stickies, isZh],
  );

  const handleNativePrint = () => {
    if (typeof window === "undefined") return;
    const styleId = "wsx-consulting-print-page-rules";
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
      @page {
        size: ${spec.cssPageSize};
        margin: ${format === "A1" ? "14mm" : "10mm"};
      }
      @media print {
        body * { visibility: hidden !important; }
        #consulting-print-sheet,
        #consulting-print-sheet * {
          visibility: visible !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        #consulting-print-sheet {
          position: fixed !important;
          inset: 0 !important;
          width: 100% !important;
          max-width: none !important;
          margin: 0 !important;
          box-shadow: none !important;
          border: none !important;
          background: #FFFFFF !important;
        }
      }
    `;
    window.print();
  };

  const handleExportPdf = async () => {
    if (exportingPdf || !sheetRef.current) return;
    setExportingPdf(true);
    setPdfFeedback(null);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import("html2canvas"),
        import("jspdf"),
      ]);
      const canvas = await html2canvas(sheetRef.current, {
        scale: 2,
        backgroundColor: "#FFFFFF",
        useCORS: true,
      });
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({
        orientation: spec.orientation,
        unit: "mm",
        format: [spec.widthMm, spec.heightMm],
      });
      const margin = format === "A1" ? 12 : 8;
      const availW = spec.widthMm - margin * 2;
      const availH = spec.heightMm - margin * 2;
      const ratio = Math.min(availW / canvas.width, availH / canvas.height);
      const drawW = canvas.width * ratio;
      const drawH = canvas.height * ratio;
      pdf.addImage(imgData, "PNG", margin, margin, drawW, drawH);
      const safeName = workbench.projectId.replace(/[^a-zA-Z0-9_-]/g, "_");
      pdf.save(`WorkspaceX-${safeName}-${activeTemplate.templateId}-${format}.pdf`);
      setPdfFeedback(
        isZh
          ? `已生成 ${format}（${spec.widthMm}×${spec.heightMm}mm）高清打印 PDF。`
          : `Exported ${format} (${spec.widthMm}x${spec.heightMm}mm) print-ready PDF.`,
      );
    } catch {
      setPdfFeedback(
        isZh
          ? "PDF 导出异常，请直接点击「系统打印」另存为 PDF。"
          : "PDF export fallback: use Print dialog to Save as PDF.",
      );
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="consulting-print-studio"
        className="flex max-h-[94vh] max-w-6xl flex-col gap-4 overflow-y-auto rounded-container p-6"
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" aria-hidden="true" />
              <DialogTitle className="text-18 font-semibold text-card-foreground">
                {isZh
                  ? "A4 / A3 / A1 打印级咨询交付工作室"
                  : "A4 / A3 / A1 Print-Ready Deliverable Studio"}
              </DialogTitle>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label={isZh ? "选择打印纸张幅面" : "Select print paper size"}
                className="inline-flex items-center gap-1 rounded-control bg-muted p-1"
              >
                {(["A4", "A3", "A1"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    aria-pressed={format === fmt}
                    data-testid={`print-format-${fmt.toLowerCase()}`}
                    onClick={() => setFormat(fmt)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-control px-3 text-12 font-semibold transition-colors",
                      format === fmt
                        ? "bg-card text-card-foreground shadow-sm"
                        : "text-muted-foreground hover:text-card-foreground",
                    )}
                  >
                    <span>{fmt}</span>
                    <span className="hidden text-11 font-normal text-muted-foreground sm:inline">
                      {fmt === "A4"
                        ? isZh
                          ? "高管备忘"
                          : "Brief"
                        : fmt === "A3"
                          ? isZh
                            ? "工作坊蓝图"
                            : "Blueprint"
                          : isZh
                            ? "作战室海报"
                            : "Poster"}
                    </span>
                  </button>
                ))}
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={exportingPdf}
                data-testid="export-pdf-btn"
                onClick={() => void handleExportPdf()}
                className="h-9 gap-1.5 text-12"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {exportingPdf
                    ? isZh
                      ? "生成中…"
                      : "Exporting…"
                    : isZh
                      ? `导出 ${format} PDF`
                      : `Export ${format} PDF`}
                </span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="primary"
                data-testid="print-sheet-now-btn"
                onClick={handleNativePrint}
                className="h-9 gap-1.5 text-12"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isZh ? `打印 ${format}` : `Print ${format}`}
                </span>
              </Button>
            </div>
          </div>
          <DialogDescription className="text-12 text-muted-foreground">
            {isZh
              ? `${spec.labelZh}（${spec.subtitleZh}）— 白板矢量渲染，600 DPI 清晰打印不糊字。`
              : `${spec.labelEn} (${spec.subtitleEn}) — Vector whiteboard rendering for crisp 600 DPI printing.`}
          </DialogDescription>
        </DialogHeader>

        {pdfFeedback && (
          <div
            role="status"
            data-testid="print-studio-feedback"
            className="flex items-center justify-between rounded-card border border-border bg-muted px-3.5 py-2 text-12 text-card-foreground"
          >
            <span>{pdfFeedback}</span>
            <button
              type="button"
              onClick={() => setPdfFeedback(null)}
              className="text-muted-foreground transition-colors hover:text-card-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-container border border-border bg-muted p-4 md:p-6">
          <article
            id="consulting-print-sheet"
            ref={sheetRef}
            data-testid="consulting-print-sheet"
            data-print-format={format}
            data-paper-dimensions={`${spec.widthMm}x${spec.heightMm}mm`}
            className={cn(
              "mx-auto flex flex-col gap-5 rounded-card border border-border bg-card p-6 text-card-foreground shadow-md",
              format === "A4"
                ? "max-w-[780px]"
                : format === "A3"
                  ? "max-w-[1040px]"
                  : "max-w-full",
            )}
          >
            <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-border pb-4">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="primary">WorkspaceX Consulting</Badge>
                  <Badge tone="neutral">{`${format} · ${spec.widthMm}×${spec.heightMm}mm`}</Badge>
                  <Badge tone="neutral">{sectorName}</Badge>
                </div>
                <h2 className="text-20 font-semibold tracking-tight text-card-foreground">
                  {workbench.title}
                </h2>
                <p className="text-12 text-muted-foreground">
                  {isZh
                    ? `客户：${workbench.clientName} ｜ 当前阶段：第 ${stageMeta.stepNumber} 步 · ${stageMeta.shortName.zh}`
                    : `Client: ${workbench.clientName} | Step ${stageMeta.stepNumber}: ${stageMeta.shortName.en}`}
                </p>
              </div>

              <div className="flex flex-col items-end gap-1 text-right">
                <Badge
                  tone={
                    activeSummary.readinessVerdict === "go"
                      ? "success"
                      : activeSummary.readinessVerdict === "return_for_evidence"
                        ? "danger"
                        : "attention"
                  }
                >
                  {activeSummary.readinessVerdict === "go"
                    ? isZh
                      ? "本步结论已就绪"
                      : "Ready to Advance"
                    : activeSummary.readinessVerdict === "return_for_evidence"
                      ? isZh
                        ? "待补依据 / 消解顾虑"
                        : "Needs Evidence"
                      : isZh
                        ? "共创确认中"
                        : "In Review"}
                </Badge>
                <span className="text-12 font-semibold text-card-foreground">
                  {isZh
                    ? `已确认输出：${activeSummary.completedOutputSlots} / ${activeSummary.totalOutputSlots}`
                    : `Confirmed Outputs: ${activeSummary.completedOutputSlots} / ${activeSummary.totalOutputSlots}`}
                </span>
                <span className="text-11 text-muted-foreground">
                  {new Date().toISOString().slice(0, 10)}
                </span>
              </div>
            </header>

            {format === "A1" && (
              <section
                data-testid="print-a1-roadmap"
                className="grid grid-cols-6 gap-2 rounded-card border border-border bg-muted p-3"
              >
                {workbench.templates.map((tpl) => {
                  const meta = HUMAN_STAGE_META[tpl.templateId];
                  const sum = workbench.decisionSummaries.find(
                    (d) => d.templateId === tpl.templateId,
                  );
                  const isCur = tpl.templateId === activeTemplate.templateId;
                  return (
                    <div
                      key={tpl.templateId}
                      className={cn(
                        "flex flex-col gap-0.5 rounded-control border p-2",
                        isCur
                          ? "border-primary bg-card"
                          : "border-border bg-background",
                      )}
                    >
                      <div className="flex items-center justify-between text-11 text-muted-foreground">
                        <span>{isZh ? `第 ${meta.stepNumber} 步` : `Step ${meta.stepNumber}`}</span>
                        <span className="font-semibold">
                          {sum
                            ? `${sum.completedOutputSlots}/${sum.totalOutputSlots}`
                            : "0/4"}
                        </span>
                      </div>
                      <span className="text-12 font-semibold text-card-foreground">
                        {isZh ? meta.shortName.zh : meta.shortName.en}
                      </span>
                    </div>
                  );
                })}
              </section>
            )}

            <section className="rounded-card border border-border bg-muted p-4">
              <p className="text-11 font-semibold uppercase tracking-wide text-primary">
                {isZh ? "金字塔核心议题与执行结论（Answer-First）" : "Executive Question & Verdict"}
              </p>
              <p className="mt-1 text-14 font-semibold text-card-foreground">
                {isZh ? stageMeta.guidingQuestion.zh : stageMeta.guidingQuestion.en}
              </p>
              <p className="mt-1 text-12 text-muted-foreground">
                {isZh
                  ? activeSummary.nextRecommendation.zh
                  : activeSummary.nextRecommendation.en}
              </p>
            </section>

            <div
              className={cn(
                "grid gap-5",
                format === "A3"
                  ? "grid-cols-1 lg:grid-cols-12"
                  : "grid-cols-1",
              )}
            >
              <section
                className={cn(
                  "flex flex-col gap-2",
                  format === "A3" && "lg:col-span-7",
                )}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-13 font-semibold text-card-foreground">
                    {isZh
                      ? "可视化白板全貌（输入依据 → 共创推演 → 确认输出）"
                      : "Visual Whiteboard Overview (Inputs → Synthesis → Outputs)"}
                  </h3>
                  <div className="flex items-center gap-2 text-11 text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-border"
                        style={{ backgroundColor: STICKY_COLOR_PRESETS.yellow }}
                      />
                      {isZh ? "一线事实" : "Frontline"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-border"
                        style={{ backgroundColor: STICKY_COLOR_PRESETS.purple }}
                      />
                      {isZh ? "AI 推演" : "AI Draft"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-border"
                        style={{ backgroundColor: STICKY_COLOR_PRESETS.green }}
                      />
                      {isZh ? "已确认输出" : "Confirmed"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-border"
                        style={{ backgroundColor: STICKY_COLOR_PRESETS.pink }}
                      />
                      {isZh ? "冲突顾虑" : "Concern"}
                    </span>
                  </div>
                </div>

                <VectorWhiteboardDiagram
                  isZh={isZh}
                  stickies={tplStickies}
                  edges={tplEdges}
                />
              </section>

              <section
                data-testid="print-structured-outputs"
                className={cn(
                  "flex flex-col gap-3",
                  format === "A3" && "lg:col-span-5",
                )}
              >
                <h3 className="text-13 font-semibold text-card-foreground">
                  {isZh
                    ? "本步 4 项结构化输出交付清单（Executive Outputs）"
                    : "4 Structured Executive Output Deliverables"}
                </h3>

                <div
                  className={cn(
                    "grid gap-2.5",
                    format === "A3" ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2",
                  )}
                >
                  {activeTemplate.outputSlots.map((slot, idx) => {
                    const matched = outputStickies.filter(
                      (s) => s.slotKey === slot.slotKey,
                    );
                    const signed = matched.some((s) => s.status === "accepted");
                    const cleanTitle = (
                      isZh ? slot.label.zh : slot.label.en
                    ).replace(/^(输出[①②③④]\s*|Output\s*\d+:\s*)/i, "");
                    return (
                      <div
                        key={slot.slotKey}
                        className={cn(
                          "flex flex-col gap-1.5 rounded-card border p-3",
                          signed
                            ? "border-primary bg-muted"
                            : "border-border bg-background",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-12 font-semibold text-card-foreground">
                            {`0${idx + 1}. ${cleanTitle}`}
                          </span>
                          <Badge tone={signed ? "success" : "neutral"}>
                            {signed
                              ? isZh
                                ? "已确认"
                                : "Confirmed"
                              : matched.length > 0
                                ? isZh
                                  ? "待确认"
                                  : "Draft"
                                : isZh
                                  ? "待补充"
                                  : "Open"}
                          </Badge>
                        </div>
                        {matched.length > 0 ? (
                          matched.map((item) => (
                            <div
                              key={item.id}
                              className="flex flex-col gap-0.5 text-12"
                            >
                              <p className="font-medium text-card-foreground">
                                {item.title}
                              </p>
                              <p className="text-11 leading-relaxed text-muted-foreground">
                                {item.body}
                              </p>
                            </div>
                          ))
                        ) : (
                          <p className="text-11 text-muted-foreground">
                            {isZh
                              ? `验收标准：${slot.acceptanceRule.zh}`
                              : `Acceptance: ${slot.acceptanceRule.en}`}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            <section className="flex flex-col gap-2 border-t border-border pt-4">
              <h3 className="text-13 font-semibold text-card-foreground">
                {isZh
                  ? `现场输入依据摘要（共 ${inputStickies.length} 条）`
                  : `Field Input Evidence Summary (${inputStickies.length} items)`}
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {inputStickies.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start gap-2 rounded-control border border-border bg-background p-2.5 text-12"
                  >
                    {item.blockingObjection &&
                    !item.blockingObjection.resolved ? (
                      <ShieldAlert
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive"
                        aria-hidden="true"
                      />
                    ) : (
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium text-card-foreground">
                        {item.title}
                      </p>
                      <p className="text-11 text-muted-foreground">
                        {item.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section
              data-testid="print-full-6stage-report"
              className="flex flex-col gap-2.5 border-t border-border pt-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-13 font-semibold text-card-foreground">
                  {isZh
                    ? "全流程 6 步端到端咨询总报告（输入 → 决策输出总览）"
                    : "End-to-End 6-Stage Consulting Final Report"}
                </h3>
                <Badge tone={privacyAudit.clean ? "success" : "attention"}>
                  {privacyAudit.clean
                    ? isZh
                      ? "🛡️ PII 隐私零泄漏核验通过"
                      : "PII Privacy Clean"
                    : isZh
                      ? `⚠ 发现 ${privacyAudit.totalRedacted} 处待脱敏字段`
                      : `${privacyAudit.totalRedacted} PII item(s)`}
                </Badge>
              </div>
              <div className="overflow-x-auto rounded-card border border-border">
                <table className="w-full border-collapse text-left text-11">
                  <thead>
                    <tr className="border-b border-border bg-muted/60 text-muted-foreground">
                      <th className="px-2.5 py-1.5 font-semibold">
                        {isZh ? "阶段" : "Stage"}
                      </th>
                      <th className="px-2.5 py-1.5 font-semibold">
                        {isZh ? "核心现场输入" : "Key Input"}
                      </th>
                      <th className="px-2.5 py-1.5 font-semibold">
                        {isZh ? "核心结构化输出与决策" : "Key Output & Decision"}
                      </th>
                      <th className="px-2.5 py-1.5 font-semibold">
                        {isZh ? "签核进度" : "Sign-Off"}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {fullStageRows.map((row) => (
                      <tr
                        key={row.templateId}
                        className="border-b border-border last:border-b-0"
                      >
                        <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-card-foreground">
                          {isZh ? `第 ${row.step} 步 · ${row.title}` : `Step ${row.step} · ${row.title}`}
                        </td>
                        <td className="px-2.5 py-1.5 text-muted-foreground">
                          {row.keyInput}
                        </td>
                        <td className="px-2.5 py-1.5 font-medium text-card-foreground">
                          {row.keyOutput}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5">
                          <Badge tone={row.signed > 0 ? "success" : "neutral"}>
                            {row.signed}/{Math.max(1, row.totalOut)}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-3 text-11 text-muted-foreground">
              <span>
                {isZh
                  ? `行业安全红线：${sectorGuardrail}`
                  : `Industry Guardrail: ${sectorGuardrail}`}
              </span>
              <div className="flex flex-wrap items-center gap-6">
                <span>{isZh ? "业务负责人签认：____________" : "Business Sign-off: ____________"}</span>
                <span>{isZh ? "技术与风控复核：____________" : "IT & Risk Review: ____________"}</span>
                <span>{isZh ? "日期：____/____/____" : "Date: ____/____/____"}</span>
              </div>
            </footer>
          </article>
        </div>
      </DialogContent>
    </Dialog>
  );
}
