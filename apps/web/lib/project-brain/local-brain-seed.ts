import * as projectBrain from "@repo/contracts/project-brain";
import type { z } from "zod";
import { WORKSPACEX_EVIDENCE_MODULES, computeDeterministicHexDigest } from "./industry-catalog";
import type { LocalRegisteredEvidence } from "./local-brain-store";

type BoardNote = z.infer<typeof projectBrain.BoardNote>;
type BoardEdge = z.infer<typeof projectBrain.BoardEdge>;

export function buildSeedEvidenceRegistry(): LocalRegisteredEvidence[] {
  return WORKSPACEX_EVIDENCE_MODULES.slice(0, 4).map((mod, idx) => {
    const assetId = `asset-${mod.key}-${idx + 1}`;
    return {
      id: `ev-${mod.key}-${idx + 1}`,
      moduleKey: mod.key,
      title: mod.sampleTitle,
      linkedStepCodes: idx === 0 ? ["01.1", "01.3"] : idx === 1 ? ["02.1", "02.2"] : ["02.3", "03.1"],
      ref: {
        sourceKind: mod.sourceKind,
        assetId,
        assetRev: 1,
        spanLocator: `sec-${idx + 1}:p1`,
        sha256Checksum: computeDeterministicHexDigest(`${assetId}:${mod.sampleExcerpt.en}`),
        excerptPreview: mod.sampleExcerpt.zh,
        revokedAt: null,
      },
    };
  });
}

export function buildSeedNotes(
  projectId: string,
  boardId: string,
  evidenceRegistry: readonly LocalRegisteredEvidence[],
  nowIso: string,
): { notes: BoardNote[]; edges: BoardEdge[] } {
  const firstRef = evidenceRegistry[0]?.ref;
  const secondRef = evidenceRegistry[1]?.ref;
  const notes: BoardNote[] = [
    {
      id: "note-seed-fact-1",
      boardId,
      projectId,
      kind: "fact",
      title: "渠道政策 P7 与当日锁房表 R3 口径冲突",
      preview: "P7 最高可延至 16:00，而 R3 湖景连住排房锁死 14:00。",
      body: "渠道金卡条款 P7 载明视房态最高延迟至 16:00，但门店当日房态锁房表 R3 连住排房截止为 14:00，早高峰 40 分钟涌入 10 单时极易发生口头误承诺。",
      x: 240,
      y: 220,
      width: projectBrain.A1_NOTE_DEFAULT_WIDTH,
      height: projectBrain.A1_NOTE_DEFAULT_HEIGHT,
      rotationDeg: -1,
      sheetIndex: 0,
      authorId: "user-consultant-lin",
      authorDisplayName: "Lin Zhiyuan",
      visibility: "joint_room",
      rev: 1,
      archivedAt: null,
      evidenceRefs: firstRef ? [firstRef] : [],
      sourceRevLinks: [],
      voteUserIds: [],
      commentCount: 0,
      openBlockingObjectionCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "note-seed-obs-2",
      boardId,
      projectId,
      kind: "observation",
      title: "早高峰 10:20-11:00 主岗槽位溢出 +2 单",
      preview: "40m/5m=8 单主岗容量，店长巡楼离岗时中位等待飙至 18 分钟。",
      body: "跟班实测 10:20-11:00 共 40 分钟窗口，前台跨三屏核对每单 5 分钟仅 8 个槽位；峰值 10 单且店长巡楼离岗无人兜底，中位等待达 18 分钟。",
      x: 680,
      y: 220,
      width: projectBrain.A1_NOTE_DEFAULT_WIDTH,
      height: projectBrain.A1_NOTE_DEFAULT_HEIGHT,
      rotationDeg: 1,
      sheetIndex: 0,
      authorId: "user-deputy-zhou",
      authorDisplayName: "Zhou Min",
      visibility: "joint_room",
      rev: 1,
      archivedAt: null,
      evidenceRefs: secondRef ? [secondRef] : [],
      sourceRevLinks: [],
      voteUserIds: [],
      commentCount: 0,
      openBlockingObjectionCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "note-seed-private-3",
      boardId,
      projectId,
      kind: "idea",
      title: "顾问内部草稿：值班副手 +2 槽位兜底与 5 分钟回拨",
      preview: "仅供咨询团队内部分析推演，导出客户 A1 PDF 时自动剥离。",
      body: "内部预研假设：先将微信群房态截图整顿为每日 09:30 只读 R3 快照，再由值班副手接管峰值 +2 溢出单并在 5 分钟内回拨住客。",
      x: 1120,
      y: 220,
      width: projectBrain.A1_NOTE_DEFAULT_WIDTH,
      height: projectBrain.A1_NOTE_DEFAULT_HEIGHT,
      rotationDeg: 0,
      sheetIndex: 0,
      authorId: "user-consultant-lin",
      authorDisplayName: "Lin Zhiyuan",
      visibility: "private_draft",
      rev: 1,
      archivedAt: null,
      evidenceRefs: [],
      sourceRevLinks: [{ sourceNoteId: "note-seed-fact-1", sourceRev: 1 }],
      voteUserIds: [],
      commentCount: 0,
      openBlockingObjectionCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const edges: BoardEdge[] = [
    {
      id: "edge-seed-conflict-1",
      boardId,
      projectId,
      kind: "conflict",
      fromNoteId: "note-seed-fact-1",
      toNoteId: "note-seed-obs-2",
      label: "P7(16:00) vs R3(14:00)",
      createdBy: "user-consultant-lin",
      createdAt: nowIso,
    },
    {
      id: "edge-seed-ref-2",
      boardId,
      projectId,
      kind: "reference",
      fromNoteId: "note-seed-private-3",
      toNoteId: "note-seed-fact-1",
      sourceRev: 1,
      label: "rev#1",
      createdBy: "user-consultant-lin",
      createdAt: nowIso,
    },
  ];
  return { notes, edges };
}
