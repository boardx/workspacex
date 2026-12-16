import * as projectBrain from "@repo/contracts/project-brain";
import type { z } from "zod";
import { computeDeterministicHexDigest } from "./industry-catalog";
import {
  DEFAULT_BRAIN_ACTOR,
  appendSnapshotEvent,
  applyBoardCommandsLocally,
  loadOrInitializeLocalBrainEnvelope,
  recomputeReadModelProjections,
  saveLocalBrainEnvelope,
  type BrainActorContext,
  type LocalBlindTakeoverState,
  type LocalBrainStoreEnvelope,
  type LocalRegisteredEvidence,
} from "./local-brain-store";

type ExecuteBoardCommandsOut = z.infer<typeof projectBrain.operations.executeBoardCommands.out>;

export function togglePickNoteToCoCreationDesk(
  projectId: string,
  note: z.infer<typeof projectBrain.BoardNote>,
): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  const exists = env.pickedNotes.some((p) => p.noteId === note.id);
  const nextPicked = exists
    ? env.pickedNotes.filter((p) => p.noteId !== note.id)
    : [
        ...env.pickedNotes,
        {
          noteId: note.id,
          frozenRev: note.rev,
          frozenTitle: note.title,
          frozenBody: note.body,
          kind: note.kind,
          pickedAt: new Date().toISOString(),
        },
      ];
  return saveLocalBrainEnvelope(projectId, { ...env, pickedNotes: nextPicked });
}

export function updateCoCreationScratchpad(projectId: string, draft: string): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  return saveLocalBrainEnvelope(projectId, { ...env, scratchpadDraft: draft });
}

export async function publishCoCreationSynthesisToBoard(
  projectId: string,
  input: { title: string; body: string; kind?: z.infer<typeof projectBrain.BoardNoteKind> },
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<LocalBrainStoreEnvelope> {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  const noteId = `note-synth-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const sourceRevLinks = env.pickedNotes.map((p) => ({
    sourceNoteId: p.noteId,
    sourceRev: p.frozenRev,
  }));

  const commands: z.infer<typeof projectBrain.BoardCommand>[] = [
    {
      op: "create_note",
      noteId,
      kind: input.kind ?? "idea",
      title: input.title.trim(),
      preview: input.body.trim().slice(0, 140),
      body: input.body.trim(),
      x: 780,
      y: 520,
      width: projectBrain.A1_NOTE_DEFAULT_WIDTH,
      height: projectBrain.A1_NOTE_DEFAULT_HEIGHT,
      rotationDeg: 0,
      sheetIndex: 0,
      visibility: "joint_room",
      evidenceRefs: [],
      sourceRevLinks,
    },
    ...env.pickedNotes.map((picked, idx) => ({
      op: "create_edge" as const,
      edgeId: `edge-synth-${noteId}-${idx}`,
      kind: "reference" as const,
      fromNoteId: noteId,
      toNoteId: picked.noteId,
      sourceRev: picked.frozenRev,
      label: `rev#${picked.frozenRev}`,
    })),
  ];

  applyBoardCommandsLocally(projectId, env.current.boardId, commands, actor);
  const after = loadOrInitializeLocalBrainEnvelope(projectId);
  return saveLocalBrainEnvelope(projectId, { ...after, scratchpadDraft: "" });
}

export async function quoteHistoricalNoteIntoCurrent(
  projectId: string,
  historicalNote: z.infer<typeof projectBrain.BoardNote>,
  historicalSeq: number,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<ExecuteBoardCommandsOut> {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  const clonedId = `note-quote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return applyBoardCommandsLocally(
    projectId,
    env.current.boardId,
    [
      {
        op: "create_note",
        noteId: clonedId,
        kind: historicalNote.kind,
        title: `${historicalNote.title} [seq#${historicalSeq}]`,
        preview: historicalNote.preview,
        body: historicalNote.body,
        x: Math.min(1320, historicalNote.x + 48),
        y: Math.min(900, historicalNote.y + 48),
        width: historicalNote.width,
        height: historicalNote.height,
        rotationDeg: 0,
        sheetIndex: historicalNote.sheetIndex,
        visibility: historicalNote.visibility === "private_draft" ? "private_draft" : "joint_room",
        evidenceRefs: historicalNote.evidenceRefs,
        sourceRevLinks: [{ sourceNoteId: historicalNote.id, sourceRev: historicalNote.rev }],
      },
    ],
    actor,
  );
}

export function registerWorkspaceEvidenceItem(
  projectId: string,
  item: {
    moduleKey: string;
    sourceKind: z.infer<typeof projectBrain.ProjectBrainEvidenceSourceKind>;
    title: z.infer<typeof projectBrain.BilingualText>;
    excerpt: string;
    linkedStepCodes: z.infer<typeof projectBrain.BrainStepCode>[];
  },
): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  const idx = env.evidenceRegistry.length + 1;
  const assetId = `asset-${item.moduleKey}-${Date.now().toString(36)}-${idx}`;
  const ref: z.infer<typeof projectBrain.EvidenceRef> = {
    sourceKind: item.sourceKind,
    assetId,
    assetRev: 1,
    spanLocator: `item-${idx}:p1`,
    sha256Checksum: computeDeterministicHexDigest(`${assetId}:${item.excerpt}`),
    excerptPreview: item.excerpt.slice(0, 260),
    revokedAt: null,
  };
  const nextEntry: LocalRegisteredEvidence = {
    id: `ev-${assetId}`,
    moduleKey: item.moduleKey,
    title: item.title,
    linkedStepCodes: item.linkedStepCodes,
    ref,
  };
  const nextStepRuns = env.current.stepRuns.map((s) =>
    item.linkedStepCodes.includes(s.brainStepCode)
      ? { ...s, evidenceRefs: [...s.evidenceRefs, ref] }
      : s,
  );
  const updatedCurrent = recomputeReadModelProjections({ ...env.current, stepRuns: nextStepRuns });
  return saveLocalBrainEnvelope(projectId, {
    ...env,
    current: updatedCurrent,
    evidenceRegistry: [nextEntry, ...env.evidenceRegistry],
  });
}

export function toggleEvidenceSourceRevocation(
  projectId: string,
  assetId: string,
  revoked: boolean,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  const nowIso = new Date().toISOString();
  const revokedAt = revoked ? nowIso : null;

  const nextRegistry = env.evidenceRegistry.map((item) =>
    item.ref.assetId === assetId ? { ...item, ref: { ...item.ref, revokedAt } } : item,
  );

  const citations = env.evidenceRegistry
    .filter((item) => item.ref.assetId === assetId)
    .flatMap((item) => item.linkedStepCodes.map((brainStepCode) => ({ brainStepCode, assetId })));

  const cascaded = revoked
    ? projectBrain.propagateSourceRevocation(env.current.stepRuns, citations, assetId).steps
    : env.current.stepRuns;

  const nextStepRuns = cascaded.map((s) => ({
    ...s,
    evidenceRefs: s.evidenceRefs.map((r) => (r.assetId === assetId ? { ...r, revokedAt } : r)),
    updatedAt: nowIso,
  }));

  const nextNotes = env.current.notes.map((n) => ({
    ...n,
    evidenceRefs: n.evidenceRefs.map((r) => (r.assetId === assetId ? { ...r, revokedAt } : r)),
  }));

  const nextArtifacts = env.artifacts.map((art) => {
    const citesAsset = art.evidenceRefs.some((r) => r.assetId === assetId);
    if (!citesAsset) return art;
    return {
      ...art,
      needsReview: revoked,
      evidenceRefs: art.evidenceRefs.map((r) => (r.assetId === assetId ? { ...r, revokedAt } : r)),
    };
  });

  const res = appendSnapshotEvent(
    { ...env, evidenceRegistry: nextRegistry, artifacts: nextArtifacts },
    { ...env.current, stepRuns: nextStepRuns, notes: nextNotes },
    { kind: "evidence.source_revoked", actorId: actor.userId, entityId: assetId, payload: { revoked } },
  );
  return saveLocalBrainEnvelope(projectId, res.envelope);
}

export function recordRollbackDrillMeasurement(
  projectId: string,
  elapsedSeconds: number,
): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  const clamped = Math.max(1, Math.round(elapsedSeconds));
  return saveLocalBrainEnvelope(projectId, {
    ...env,
    releaseState: {
      ...env.releaseState,
      rollbackElapsedSeconds: clamped,
      rollbackPassedWithinSla: clamped <= 300,
    },
  });
}

export function updateBlindTakeoverDrillState(
  projectId: string,
  patch: Partial<Pick<LocalBlindTakeoverState, "hintsProvided" | "routinePassedCount" | "exceptionPassedCount">>,
): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  return saveLocalBrainEnvelope(projectId, {
    ...env,
    handoverState: {
      ...env.handoverState,
      ...patch,
    },
  });
}

export function setActiveWorkshopTemplateCard(
  projectId: string,
  cardId: "NONE" | "A" | "B" | "C" | "D" | "E" | "F" | "G",
): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  return saveLocalBrainEnvelope(projectId, { ...env, activeWorkshopCardId: cardId });
}

export function buildStressBenchmarkDataset(
  projectId: string,
  boardId: string,
  noteCount = 500,
  edgeCount = 800,
): {
  notes: z.infer<typeof projectBrain.BoardNote>[];
  edges: z.infer<typeof projectBrain.BoardEdge>[];
} {
  const kinds = projectBrain.BoardNoteKind.options;
  const edgeKinds = projectBrain.BoardEdgeKind.options;
  const nowIso = new Date().toISOString();
  const cols = 25;
  const rows = Math.max(1, Math.ceil(noteCount / cols));
  const cellW = Math.floor(1560 / cols);
  const cellH = Math.floor(1060 / rows);

  const notes: z.infer<typeof projectBrain.BoardNote>[] = Array.from({ length: noteCount }, (_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const kind = kinds[i % kinds.length]!;
    return {
      id: `stress-note-${i + 1}`,
      boardId,
      projectId,
      kind,
      title: `Bench Note #${i + 1} (${kind})`,
      preview: `High-density A1 benchmark note ${i + 1}`,
      body: `Benchmark verification note #${i + 1} placed on physical A1 landscape sheet.`,
      x: 50 + col * cellW,
      y: 50 + row * cellH,
      width: 180,
      height: 120,
      rotationDeg: 0,
      sheetIndex: 0,
      authorId: DEFAULT_BRAIN_ACTOR.userId,
      authorDisplayName: DEFAULT_BRAIN_ACTOR.displayName,
      visibility: i % 10 === 0 ? "private_draft" : "joint_room",
      rev: 1,
      archivedAt: null,
      evidenceRefs: [],
      sourceRevLinks: [],
      voteUserIds: [],
      commentCount: 0,
      openBlockingObjectionCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  const edges: z.infer<typeof projectBrain.BoardEdge>[] = Array.from({ length: edgeCount }, (_, i) => {
    const fromIdx = i % noteCount;
    const toIdx = (i * 7 + 3) % noteCount === fromIdx ? (fromIdx + 1) % noteCount : (i * 7 + 3) % noteCount;
    const kind = edgeKinds[i % edgeKinds.length]!;
    const fromNoteId = notes[fromIdx]!.id;
    const toNoteId = notes[toIdx]!.id;
    if (kind === "reference") {
      return {
        id: `stress-edge-${i + 1}`,
        boardId,
        projectId,
        kind: "reference",
        fromNoteId,
        toNoteId,
        sourceRev: 1,
        label: "rev#1",
        createdBy: DEFAULT_BRAIN_ACTOR.userId,
        createdAt: nowIso,
      };
    }
    return {
      id: `stress-edge-${i + 1}`,
      boardId,
      projectId,
      kind,
      fromNoteId,
      toNoteId,
      label: null,
      createdBy: DEFAULT_BRAIN_ACTOR.userId,
      createdAt: nowIso,
    };
  });

  return { notes, edges };
}

export function seedStressBenchmarkBoard(
  projectId: string,
  noteCount = 500,
  edgeCount = 800,
): LocalBrainStoreEnvelope {
  const env = loadOrInitializeLocalBrainEnvelope(projectId);
  const { notes, edges } = buildStressBenchmarkDataset(projectId, env.current.boardId, noteCount, edgeCount);
  const res = appendSnapshotEvent(
    env,
    { ...env.current, notes, edges },
    { kind: "board.note_created", actorId: DEFAULT_BRAIN_ACTOR.userId, entityId: env.current.boardId, payload: { noteCount, edgeCount } },
  );
  return saveLocalBrainEnvelope(projectId, res.envelope);
}
