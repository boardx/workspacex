/**
 * Pure browser-side ISO A1 Landscape (841.0 x 594.0 mm = 2383.94 x 1683.78 pt) PDF 1.4 exporter.
 *
 * Guarantees (UX-05, AT-10):
 * 1. Emits valid %PDF-1.4 binary with exact MediaBox [0 0 2383.94 1683.78] (841x594 mm within 0.01 mm).
 * 2. Excludes ALL UI chrome (top bar, right sidebar, timeline scrubber) and excludes ALL private/internal
 *    draft notes (visibility === "private_draft" or "internal_draft") plus archived notes.
 * 3. Renders A1 title block, active A..G 6-zone workshop facilitator grid, visible edges, and visible
 *    sticky notes in physical A1 paper coordinates (1682 x 1188 units -> 2383.94 x 1683.78 pt).
 * 4. Appends Page 2+ structured overflow appendix whenever any visible sticky note body exceeds 140 chars
 *    so zero text is truncated.
 */
import {
  A1_PAPER_UNITS_HEIGHT,
  A1_PAPER_UNITS_WIDTH,
  BOARD_NOTE_TYPE_SPECS,
  type BoardEdge,
  type BoardNote,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import {
  WORKSHOP_CARDS_BY_ID,
  type WorkshopCardId,
} from "@repo/contracts/project-brain-packs";

export const A1_PDF_WIDTH_PT = 2383.94 as const;
export const A1_PDF_HEIGHT_PT = 1683.78 as const;
export const A1_STICKY_OVERFLOW_CHAR_LIMIT = 140 as const;

export interface ExportA1PdfOptions {
  readonly locale?: "zh-CN" | "en";
  readonly workshopCardId?: "NONE" | WorkshopCardId;
  readonly exportedAtIso?: string;
}

type ExportableNoteLike = Pick<
  BoardNote,
  "id" | "kind" | "title" | "body" | "x" | "y" | "width" | "height" | "rev" | "archivedAt"
> & {
  readonly visibility: BoardNote["visibility"] | "internal_draft" | "project_shared" | "client_deliverable";
};

export interface ExportableA1Snapshot {
  readonly projectId: string;
  readonly boardId: string;
  readonly industryPackCode: string;
  readonly latestSeq: number;
  readonly title: { readonly zh: string; readonly en: string };
  readonly notes: readonly ExportableNoteLike[];
  readonly edges: readonly Pick<BoardEdge, "id" | "kind" | "fromNoteId" | "toNoteId" | "label">[];
}

function isPrivateOrArchivedNote(note: ExportableNoteLike): boolean {
  if (note.archivedAt !== null) return true;
  return note.visibility === "private_draft" || note.visibility === "internal_draft";
}

function hexToPdfRgb(hex: string): string {
  const clean = hex.replace("#", "");
  const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
  const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
  const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
  return `${r} ${g} ${b}`;
}

function escapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/\r/g, " ")
    .replace(/\n/g, " ");
}

function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const normalized = text.replace(/\r?\n/g, " ").trim();
  if (!normalized) return [""];
  const lines: string[] = [];
  for (let i = 0; i < normalized.length; i += maxCharsPerLine) {
    lines.push(normalized.slice(i, i + maxCharsPerLine));
  }
  return lines;
}

function paperXToPdfPt(x: number): number {
  return Number(((x / A1_PAPER_UNITS_WIDTH) * A1_PDF_WIDTH_PT).toFixed(2));
}

function paperYToPdfPt(y: number, height = 0): number {
  const inverted = A1_PAPER_UNITS_HEIGHT - y - height;
  return Number(((inverted / A1_PAPER_UNITS_HEIGHT) * A1_PDF_HEIGHT_PT).toFixed(2));
}

function paperWToPdfPt(w: number): number {
  return Number(((w / A1_PAPER_UNITS_WIDTH) * A1_PDF_WIDTH_PT).toFixed(2));
}

function paperHToPdfPt(h: number): number {
  return Number(((h / A1_PAPER_UNITS_HEIGHT) * A1_PDF_HEIGHT_PT).toFixed(2));
}

function buildPage1Stream(
  snapshot: ExportableA1Snapshot,
  visibleNotes: readonly ExportableNoteLike[],
  visibleEdges: readonly Pick<BoardEdge, "id" | "kind" | "fromNoteId" | "toNoteId" | "label">[],
  options?: ExportA1PdfOptions,
): string {
  const isEn = options?.locale === "en";
  const cmds: string[] = [];

  // 1. Deep Navy A1 physical paper background (#090D1B) and outer frame (#78F1DC)
  cmds.push(`${hexToPdfRgb("#090D1B")} rg 0 0 ${A1_PDF_WIDTH_PT} ${A1_PDF_HEIGHT_PT} re f`);
  cmds.push(`${hexToPdfRgb("#78F1DC")} RG 2 w 20 20 ${(A1_PDF_WIDTH_PT - 40).toFixed(2)} ${(A1_PDF_HEIGHT_PT - 40).toFixed(2)} re S`);

  // 2. A1 Title Block (strictly board metadata, zero UI chrome)
  const boardTitle = isEn ? snapshot.title.en : snapshot.title.zh;
  cmds.push("BT");
  cmds.push(`/F1 20 Tf ${hexToPdfRgb("#78F1DC")} rg 44 ${(A1_PDF_HEIGHT_PT - 48).toFixed(2)} Td`);
  cmds.push(`(${escapePdfLiteral(`ISO A1 LANDSCAPE 841x594mm | ${snapshot.industryPackCode} | seq#${snapshot.latestSeq}`)}) Tj`);
  cmds.push("ET");

  cmds.push("BT");
  cmds.push(`/F1 14 Tf ${hexToPdfRgb("#E2E8F0")} rg 44 ${(A1_PDF_HEIGHT_PT - 70).toFixed(2)} Td`);
  cmds.push(
    `(${escapePdfLiteral(
      `Project: ${boardTitle} (${snapshot.projectId}) | Shared Notes: ${visibleNotes.length} | Edges: ${visibleEdges.length}`,
    )}) Tj`,
  );
  cmds.push("ET");

  // 3. Optional Appendix A (A..G) 6-Zone Workshop Facilitator Template Grid
  const cardId = options?.workshopCardId;
  if (cardId && cardId !== "NONE" && cardId in WORKSHOP_CARDS_BY_ID) {
    const card = WORKSHOP_CARDS_BY_ID[cardId];
    for (const zone of card.zones) {
      const zx = paperXToPdfPt(zone.x);
      const zy = paperYToPdfPt(zone.y, zone.height);
      const zw = paperWToPdfPt(zone.width);
      const zh = paperHToPdfPt(zone.height);
      cmds.push(`q [6 4] 0 d 1.2 w ${hexToPdfRgb("#334155")} RG ${zx} ${zy} ${zw} ${zh} re S Q`);
      cmds.push("BT");
      cmds.push(`/F1 12 Tf ${hexToPdfRgb("#9ACEFF")} rg ${(zx + 10).toFixed(2)} ${(zy + zh - 20).toFixed(2)} Td`);
      const zoneTitle = isEn ? zone.title.en : zone.title.zh;
      cmds.push(`(${escapePdfLiteral(`${zone.zoneId}: ${zoneTitle}`)}) Tj`);
      cmds.push("ET");
    }
  }

  // 4. Visible Edges
  const noteById = new Map(visibleNotes.map((n) => [n.id, n]));
  for (const edge of visibleEdges) {
    const from = noteById.get(edge.fromNoteId);
    const to = noteById.get(edge.toNoteId);
    if (!from || !to) continue;
    const x1 = paperXToPdfPt(from.x + from.width / 2);
    const y1 = paperYToPdfPt(from.y + from.height / 2, 0);
    const x2 = paperXToPdfPt(to.x + to.width / 2);
    const y2 = paperYToPdfPt(to.y + to.height / 2, 0);
    const strokeHex =
      edge.kind === "conflict" ? "#FF7A90" : edge.kind === "reference" ? "#9ACEFF" : "#78F1DC";
    cmds.push("q");
    if (edge.kind === "conflict") cmds.push("[8 5] 0 d");
    cmds.push(`2 w ${hexToPdfRgb(strokeHex)} RG ${x1} ${y1} m ${x2} ${y2} l S`);
    cmds.push("Q");
  }

  // 5. Visible Sticky Notes (6 typed paper fills + #0F172A ink)
  for (const note of visibleNotes) {
    const spec = BOARD_NOTE_TYPE_SPECS[note.kind];
    const nx = paperXToPdfPt(note.x);
    const ny = paperYToPdfPt(note.y, note.height);
    const nw = paperWToPdfPt(note.width);
    const nh = paperHToPdfPt(note.height);
    cmds.push(`${hexToPdfRgb(spec.hex)} rg ${nx} ${ny} ${nw} ${nh} re f`);
    cmds.push(`${hexToPdfRgb("#0F172A")} RG 1 w ${nx} ${ny} ${nw} ${nh} re S`);

    const typeLabel = isEn ? spec.label.en : spec.label.zh;
    const isOverflow = note.body.length > A1_STICKY_OVERFLOW_CHAR_LIMIT;
    const cardSnippet = isOverflow
      ? `${note.body.slice(0, A1_STICKY_OVERFLOW_CHAR_LIMIT)}... [SEE APPENDIX P.2+]`
      : note.body;

    cmds.push("BT");
    cmds.push(`/F1 11 Tf ${hexToPdfRgb("#0F172A")} rg ${(nx + 10).toFixed(2)} ${(ny + nh - 20).toFixed(2)} Td`);
    cmds.push(`(${escapePdfLiteral(`[${typeLabel.toUpperCase()} | rev#${note.rev}] ${note.id}`)}) Tj`);
    cmds.push("ET");

    cmds.push("BT");
    cmds.push(`/F1 12 Tf ${hexToPdfRgb("#0F172A")} rg ${(nx + 10).toFixed(2)} ${(ny + nh - 40).toFixed(2)} Td`);
    cmds.push(`(${escapePdfLiteral(note.title)}) Tj`);
    cmds.push("ET");

    const lines = wrapTextLines(cardSnippet, 38).slice(0, 5);
    lines.forEach((line, idx) => {
      cmds.push("BT");
      cmds.push(`/F1 10 Tf ${hexToPdfRgb("#0F172A")} rg ${(nx + 10).toFixed(2)} ${(ny + nh - 60 - idx * 15).toFixed(2)} Td`);
      cmds.push(`(${escapePdfLiteral(line)}) Tj`);
      cmds.push("ET");
    });
  }

  return cmds.join("\n");
}

function buildOverflowAppendixStreams(
  snapshot: ExportableA1Snapshot,
  overflowNotes: readonly ExportableNoteLike[],
  options?: ExportA1PdfOptions,
): string[] {
  if (overflowNotes.length === 0) return [];
  const isEn = options?.locale === "en";
  const pages: string[] = [];
  let cmds: string[] = [];
  let cursorY = A1_PDF_HEIGHT_PT - 90;

  const startAppendixPage = (pageNum: number) => {
    cmds = [];
    cmds.push(`${hexToPdfRgb("#FFFFFF")} rg 0 0 ${A1_PDF_WIDTH_PT} ${A1_PDF_HEIGHT_PT} re f`);
    cmds.push("BT");
    cmds.push(`/F1 18 Tf ${hexToPdfRgb("#0F172A")} rg 48 ${(A1_PDF_HEIGHT_PT - 52).toFixed(2)} Td`);
    cmds.push(
      `(${escapePdfLiteral(
        `A1 STICKY NOTE OVERFLOW APPENDIX (PAGE ${pageNum}) - ${isEn ? snapshot.title.en : snapshot.title.zh}`,
      )}) Tj`,
    );
    cmds.push("ET");
    cursorY = A1_PDF_HEIGHT_PT - 92;
  };

  startAppendixPage(2);

  for (const note of overflowNotes) {
    const spec = BOARD_NOTE_TYPE_SPECS[note.kind];
    const wrappedLines = wrapTextLines(note.body, 120);
    const neededHeight = 46 + wrappedLines.length * 16;
    if (cursorY - neededHeight < 60) {
      pages.push(cmds.join("\n"));
      startAppendixPage(pages.length + 2);
    }

    cmds.push("BT");
    cmds.push(`/F1 13 Tf ${hexToPdfRgb("#0F172A")} rg 48 ${cursorY.toFixed(2)} Td`);
    cmds.push(
      `(${escapePdfLiteral(
        `Note ${note.id} [${spec.label.en} / ${spec.label.zh} | rev#${note.rev}] - ${note.title}`,
      )}) Tj`,
    );
    cmds.push("ET");
    cursorY -= 20;

    for (const line of wrappedLines) {
      cmds.push("BT");
      cmds.push(`/F1 11 Tf ${hexToPdfRgb("#1E293B")} rg 64 ${cursorY.toFixed(2)} Td`);
      cmds.push(`(${escapePdfLiteral(line)}) Tj`);
      cmds.push("ET");
      cursorY -= 16;
    }
    cursorY -= 18;
  }

  if (cmds.length > 0) {
    pages.push(cmds.join("\n"));
  }
  return pages;
}

const A1_CANVAS_WIDTH_PX = 2384;
const A1_CANVAS_HEIGHT_PX = 1684;
const CJK_FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif';

function pxX(x: number): number {
  return (x / A1_PAPER_UNITS_WIDTH) * A1_CANVAS_WIDTH_PX;
}

function pxY(y: number): number {
  return (y / A1_PAPER_UNITS_HEIGHT) * A1_CANVAS_HEIGHT_PX;
}

function pxW(w: number): number {
  return (w / A1_PAPER_UNITS_WIDTH) * A1_CANVAS_WIDTH_PX;
}

function pxH(h: number): number {
  return (h / A1_PAPER_UNITS_HEIGHT) * A1_CANVAS_HEIGHT_PX;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines?: number,
): string[] {
  const normalized = text.replace(/\r?\n/g, " ").trim();
  if (!normalized) return [""];
  const lines: string[] = [];
  let current = "";
  for (const ch of normalized) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (maxLines && lines.length >= maxLines) {
        return lines;
      }
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return maxLines ? lines.slice(0, maxLines) : lines;
}

function canvasToJpegBytes(canvas: HTMLCanvasElement): Uint8Array | null {
  try {
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    const prefix = "data:image/jpeg;base64,";
    if (!dataUrl.startsWith(prefix)) return null;
    const binary = atob(dataUrl.slice(prefix.length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.byteLength > 256 ? bytes : null;
  } catch {
    return null;
  }
}

function renderA1PagesToJpegs(
  snapshot: ExportableA1Snapshot,
  visibleNotes: readonly ExportableNoteLike[],
  visibleEdges: readonly Pick<BoardEdge, "id" | "kind" | "fromNoteId" | "toNoteId" | "label">[],
  overflowNotes: readonly ExportableNoteLike[],
  options?: ExportA1PdfOptions,
): Uint8Array[] | null {
  if (typeof document === "undefined") return null;
  const makeCanvas = (): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = A1_CANVAS_WIDTH_PX;
      canvas.height = A1_CANVAS_HEIGHT_PX;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      return { canvas, ctx };
    } catch {
      return null;
    }
  };

  const page1 = makeCanvas();
  if (!page1) return null;
  const { canvas: c1, ctx } = page1;
  const isEn = options?.locale === "en";

  // 1. Deep Navy A1 paper background (#090D1B) & outer frame (#78F1DC)
  ctx.fillStyle = "#090D1B";
  ctx.fillRect(0, 0, A1_CANVAS_WIDTH_PX, A1_CANVAS_HEIGHT_PX);
  ctx.strokeStyle = "#78F1DC";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(20, 20, A1_CANVAS_WIDTH_PX - 40, A1_CANVAS_HEIGHT_PX - 40);

  // 2. Title block (crisp CJK + English)
  const boardTitle = isEn ? snapshot.title.en : snapshot.title.zh;
  ctx.fillStyle = "#78F1DC";
  ctx.font = `700 22px ${CJK_FONT_STACK}`;
  ctx.fillText(
    `ISO A1 LANDSCAPE 841×594mm  |  ${snapshot.industryPackCode}  |  seq#${snapshot.latestSeq}`,
    44,
    56,
  );
  ctx.fillStyle = "#E2E8F0";
  ctx.font = `500 16px ${CJK_FONT_STACK}`;
  ctx.fillText(
    isEn
      ? `Project: ${boardTitle} (${snapshot.projectId})  |  Shared Notes: ${visibleNotes.length}  |  Edges: ${visibleEdges.length}`
      : `项目大脑：${boardTitle} (${snapshot.projectId})  |  共享便签：${visibleNotes.length}  |  关系连线：${visibleEdges.length}`,
    44,
    84,
  );

  // 3. Optional 6-zone workshop template grid
  const cardId = options?.workshopCardId;
  if (cardId && cardId !== "NONE" && cardId in WORKSHOP_CARDS_BY_ID) {
    const card = WORKSHOP_CARDS_BY_ID[cardId];
    for (const zone of card.zones) {
      const zx = pxX(zone.x);
      const zy = pxY(zone.y);
      const zw = pxW(zone.width);
      const zh = pxH(zone.height);
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(zx, zy, zw, zh);
      ctx.restore();
      ctx.fillStyle = "#9ACEFF";
      ctx.font = `600 14px ${CJK_FONT_STACK}`;
      const zoneTitle = isEn ? zone.title.en : zone.title.zh;
      ctx.fillText(`${zone.zoneId}: ${zoneTitle}`, zx + 12, zy + 24);
    }
  }

  // 4. Visible edges
  const noteById = new Map(visibleNotes.map((n) => [n.id, n]));
  for (const edge of visibleEdges) {
    const from = noteById.get(edge.fromNoteId);
    const to = noteById.get(edge.toNoteId);
    if (!from || !to) continue;
    const x1 = pxX(from.x + from.width / 2);
    const y1 = pxY(from.y + from.height / 2);
    const x2 = pxX(to.x + to.width / 2);
    const y2 = pxY(to.y + to.height / 2);
    ctx.save();
    if (edge.kind === "conflict") ctx.setLineDash([10, 6]);
    ctx.strokeStyle =
      edge.kind === "conflict" ? "#FF7A90" : edge.kind === "reference" ? "#9ACEFF" : "#78F1DC";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  // 5. Visible sticky notes with full native CJK rendering
  for (const note of visibleNotes) {
    const spec = BOARD_NOTE_TYPE_SPECS[note.kind];
    const nx = pxX(note.x);
    const ny = pxY(note.y);
    const nw = pxW(note.width);
    const nh = pxH(note.height);

    ctx.fillStyle = spec.hex;
    ctx.fillRect(nx, ny, nw, nh);
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(nx, ny, nw, nh);

    const typeLabel = isEn ? spec.label.en : spec.label.zh;
    const isOverflow = note.body.length > A1_STICKY_OVERFLOW_CHAR_LIMIT;
    const cardSnippet = isOverflow
      ? `${note.body.slice(0, A1_STICKY_OVERFLOW_CHAR_LIMIT)}… ${isEn ? "[SEE APPENDIX P.2+]" : "[全文见第 2 页附录]"}`
      : note.body;

    ctx.fillStyle = "#334155";
    ctx.font = `600 12px ${CJK_FONT_STACK}`;
    ctx.fillText(`[${typeLabel} | rev#${note.rev}] ${note.id}`, nx + 12, ny + 22, Math.max(40, nw - 24));

    ctx.fillStyle = "#0F172A";
    ctx.font = `700 15px ${CJK_FONT_STACK}`;
    const titleLines = wrapCanvasText(ctx, note.title, Math.max(40, nw - 24), 2);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, nx + 12, ny + 44 + idx * 20);
    });

    ctx.fillStyle = "#1E293B";
    ctx.font = `400 13px ${CJK_FONT_STACK}`;
    const bodyStartY = ny + 48 + titleLines.length * 20;
    const maxBodyLines = Math.max(2, Math.floor((ny + nh - 14 - bodyStartY) / 18));
    const bodyLines = wrapCanvasText(ctx, cardSnippet, Math.max(40, nw - 24), maxBodyLines);
    bodyLines.forEach((line, idx) => {
      ctx.fillText(line, nx + 12, bodyStartY + idx * 18);
    });
  }

  const jpeg1 = canvasToJpegBytes(c1);
  if (!jpeg1) return null;
  const jpegs: Uint8Array[] = [jpeg1];

  // 6. Page 2+ Overflow Appendix with full native CJK text
  if (overflowNotes.length > 0) {
    let pageNum = 2;
    let current = makeCanvas();
    if (!current) return null;
    let cursorY = 110;

    const initAppendixCanvas = (cCtx: CanvasRenderingContext2D, num: number) => {
      cCtx.fillStyle = "#FFFFFF";
      cCtx.fillRect(0, 0, A1_CANVAS_WIDTH_PX, A1_CANVAS_HEIGHT_PX);
      cCtx.fillStyle = "#0F172A";
      cCtx.font = `700 22px ${CJK_FONT_STACK}`;
      cCtx.fillText(
        isEn
          ? `A1 STICKY NOTE OVERFLOW APPENDIX (PAGE ${num}) — ${boardTitle}`
          : `A1 画布便签全文附录（第 ${num} 页）— ${boardTitle}`,
        48,
        58,
      );
      cCtx.strokeStyle = "#CBD5E1";
      cCtx.lineWidth = 1.5;
      cCtx.beginPath();
      cCtx.moveTo(48, 76);
      cCtx.lineTo(A1_CANVAS_WIDTH_PX - 48, 76);
      cCtx.stroke();
      cursorY = 114;
    };

    initAppendixCanvas(current.ctx, pageNum);

    for (const note of overflowNotes) {
      const spec = BOARD_NOTE_TYPE_SPECS[note.kind];
      current.ctx.font = `400 16px ${CJK_FONT_STACK}`;
      const wrapped = wrapCanvasText(current.ctx, note.body, A1_CANVAS_WIDTH_PX - 128);
      const neededHeight = 42 + wrapped.length * 24 + 22;
      if (cursorY + neededHeight > A1_CANVAS_HEIGHT_PX - 60) {
        const pageBytes = canvasToJpegBytes(current.canvas);
        if (!pageBytes) return null;
        jpegs.push(pageBytes);
        pageNum += 1;
        current = makeCanvas();
        if (!current) return null;
        initAppendixCanvas(current.ctx, pageNum);
      }

      current.ctx.fillStyle = "#0F172A";
      current.ctx.font = `700 18px ${CJK_FONT_STACK}`;
      current.ctx.fillText(
        `${note.id}  [${spec.label.zh} / ${spec.label.en} | rev#${note.rev}] — ${note.title}`,
        48,
        cursorY,
      );
      cursorY += 28;

      current.ctx.fillStyle = "#1E293B";
      current.ctx.font = `400 16px ${CJK_FONT_STACK}`;
      for (const line of wrapped) {
        current.ctx.fillText(line, 64, cursorY);
        cursorY += 24;
      }
      cursorY += 22;
    }

    const lastBytes = canvasToJpegBytes(current.canvas);
    if (!lastBytes) return null;
    jpegs.push(lastBytes);
  }

  return jpegs;
}

export function generateA1LandscapePdfBytes(
  snapshot: ProjectBrainReadModel | ExportableA1Snapshot,
  options?: ExportA1PdfOptions,
): Uint8Array {
  const visibleNotes = snapshot.notes.filter((n) => !isPrivateOrArchivedNote(n));
  const visibleNoteIds = new Set(visibleNotes.map((n) => n.id));
  const visibleEdges = snapshot.edges.filter(
    (e) => visibleNoteIds.has(e.fromNoteId) && visibleNoteIds.has(e.toNoteId),
  );
  const overflowNotes = visibleNotes.filter((n) => n.body.length > A1_STICKY_OVERFLOW_CHAR_LIMIT);

  const pageStreams = [
    buildPage1Stream(snapshot, visibleNotes, visibleEdges, options),
    ...buildOverflowAppendixStreams(snapshot, overflowNotes, options),
  ];

  // In real browsers, render crisp native-CJK JPEG pages so Chinese/English/Emoji never garble
  // under PDF Type1 Helvetica, while preserving an invisible (3 Tr) searchable text layer.
  const renderedJpegs = renderA1PagesToJpegs(
    snapshot,
    visibleNotes,
    visibleEdges,
    overflowNotes,
    options,
  );
  const useRasterVisualLayer =
    renderedJpegs !== null && renderedJpegs.length === pageStreams.length;

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // index 0 is free object
  let byteLength = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    byteLength += bytes.byteLength;
  };

  const beginObj = (id: number) => {
    offsets[id] = byteLength;
    pushStr(`${id} 0 obj\n`);
  };

  const endObj = () => {
    pushStr("endobj\n");
  };

  pushStr("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n");

  const objsPerPage = useRasterVisualLayer ? 3 : 2;
  const pageObjIds = pageStreams.map((_, idx) => 4 + idx * objsPerPage);

  beginObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\n");
  endObj();

  beginObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjIds.length} >>\n`);
  endObj();

  beginObj(3);
  pushStr("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\n");
  endObj();

  pageStreams.forEach((streamContent, idx) => {
    const pageObjId = 4 + idx * objsPerPage;
    const contentObjId = pageObjId + 1;

    if (useRasterVisualLayer && renderedJpegs) {
      const imageObjId = pageObjId + 2;
      const jpegBytes = renderedJpegs[idx]!;
      // Put invisible (3 Tr) searchable text layer first, then paint crisp CJK-rendered raster page on top.
      const combinedStream = [
        "q 3 Tr",
        streamContent,
        "Q",
        `q ${A1_PDF_WIDTH_PT} 0 0 ${A1_PDF_HEIGHT_PT} 0 0 cm /Im1 Do Q`,
      ].join("\n");
      const streamBytes = encoder.encode(combinedStream);

      beginObj(pageObjId);
      pushStr(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A1_PDF_WIDTH_PT} ${A1_PDF_HEIGHT_PT}] /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 ${imageObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\n`,
      );
      endObj();

      beginObj(contentObjId);
      pushStr(`<< /Length ${streamBytes.byteLength} >>\nstream\n`);
      chunks.push(streamBytes);
      byteLength += streamBytes.byteLength;
      pushStr("\nendstream\n");
      endObj();

      beginObj(imageObjId);
      pushStr(
        `<< /Type /XObject /Subtype /Image /Width ${A1_CANVAS_WIDTH_PX} /Height ${A1_CANVAS_HEIGHT_PX} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`,
      );
      chunks.push(jpegBytes);
      byteLength += jpegBytes.byteLength;
      pushStr("\nendstream\n");
      endObj();
    } else {
      const streamBytes = encoder.encode(streamContent);

      beginObj(pageObjId);
      pushStr(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A1_PDF_WIDTH_PT} ${A1_PDF_HEIGHT_PT}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\n`,
      );
      endObj();

      beginObj(contentObjId);
      pushStr(`<< /Length ${streamBytes.byteLength} >>\nstream\n`);
      chunks.push(streamBytes);
      byteLength += streamBytes.byteLength;
      pushStr("\nendstream\n");
      endObj();
    }
  });

  const totalObjects = 3 + pageStreams.length * objsPerPage;
  const xrefOffset = byteLength;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id <= totalObjects; id += 1) {
    const off = String(offsets[id] ?? 0).padStart(10, "0");
    pushStr(`${off} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const merged = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    merged.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return merged;
}

export function downloadA1LandscapePdf(
  snapshot: ProjectBrainReadModel | ExportableA1Snapshot,
  options?: ExportA1PdfOptions,
): Uint8Array {
  const bytes = generateA1LandscapePdfBytes(snapshot, options);
  if (typeof window !== "undefined" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: "application/pdf" });
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `${snapshot.projectId}-a1-landscape-seq${snapshot.latestSeq}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(href);
    } catch {
      // Ignore DOM download side-effects inside headless test environments.
    }
  }
  return bytes;
}
