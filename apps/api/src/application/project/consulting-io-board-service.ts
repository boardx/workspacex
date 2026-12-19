import { randomUUID } from "node:crypto";
import { consultingIoBoard as CIB } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import {
  ConsultingIoDomainError,
  analyzeBoardVisualDecisionSupport,
  buildStarterConsultingStickies,
  computeDefaultBoardPosition,
  computeWhiteboardProjectionSummary,
  findTemplateSpec,
  synthesizeAiCandidateStickies,
} from "../../domain/project/consulting-io-decision-engine";

export const CONSULTING_IO_BOARD_REPOSITORY = Symbol("CONSULTING_IO_BOARD_REPOSITORY");
export const CONSULTING_IO_BOARD_SERVICE = Symbol("CONSULTING_IO_BOARD_SERVICE");

export interface ConsultingIoBoardPersistedState {
  readonly projectId: string;
  readonly title: string;
  readonly clientName: string;
  readonly sectorCode: CIB.ConsultingSectorCode;
  readonly scopePreset: CIB.ConsultingScopePreset;
  readonly activeBoundary: CIB.CollaborationBoundary;
  readonly activeTemplateId: CIB.ConsultingTemplateId;
  readonly activeLens: CIB.BoardVisualLens;
  readonly consultantRevoked: boolean;
  readonly linkedWhiteboardId: string | null;
  readonly lastSyncedAt: string | null;
  readonly stickies: CIB.ConsultingStickyNote[];
  readonly edges: CIB.ConsultingBoardEdge[];
}

export interface ConsultingIoBoardScope {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly userId: string;
  readonly actorName?: string;
  readonly nowIso?: string;
}

export interface ConsultingIoBoardRepositoryPort {
  withLockedBoard<T>(
    scope: ConsultingIoBoardScope,
    mode: "read" | "write",
    fn: (ctx: {
      projectTitle: string;
      loadState: () => Promise<ConsultingIoBoardPersistedState | null>;
      saveState: (next: ConsultingIoBoardPersistedState) => Promise<void>;
    }) => Promise<T>,
  ): Promise<T>;
}

const EXTERNAL_CONSULTANT_TEAMS = new Set<CIB.ConsultingTeamTag>([
  "consulting",
  "fde",
]);

function createDefaultState(
  projectId: string,
  projectTitle: string,
  actorId: string,
  nowIso: string,
): ConsultingIoBoardPersistedState {
  const starter = buildStarterConsultingStickies({
    sectorCode: "S01",
    actorId,
    nowIso,
  });
  return {
    projectId,
    title: projectTitle || "AI Transformation Consulting Engagement",
    clientName: "Cloud-Isle Hospitality · Lakeside Store",
    sectorCode: "S01",
    scopePreset: "full_transformation",
    activeBoundary: "joint_project_room",
    activeTemplateId: "TPL-01",
    activeLens: "io_swimlane",
    consultantRevoked: false,
    linkedWhiteboardId: null,
    lastSyncedAt: null,
    stickies: [...starter.stickies],
    edges: [...starter.edges],
  };
}

function filterStickiesByBoundary(
  stickies: readonly CIB.ConsultingStickyNote[],
  activeBoundary: CIB.CollaborationBoundary,
): CIB.ConsultingStickyNote[] {
  if (activeBoundary === "client_operations") {
    return stickies.filter((s) => s.boundary !== "consulting_internal");
  }
  return [...stickies];
}

function buildReadModel(
  state: ConsultingIoBoardPersistedState,
  overrides?: {
    readonly templateId?: CIB.ConsultingTemplateId;
    readonly lens?: CIB.BoardVisualLens;
    readonly boundary?: CIB.CollaborationBoundary;
  },
): CIB.ConsultingIoBoardReadModel {
  const activeBoundary = overrides?.boundary ?? state.activeBoundary;
  const activeTemplateId = overrides?.templateId ?? state.activeTemplateId;
  const activeLens = overrides?.lens ?? state.activeLens;

  const visibleStickies = filterStickiesByBoundary(state.stickies, activeBoundary);
  const visibleIds = new Set(visibleStickies.map((s) => s.id));
  const visibleEdges = state.edges.filter(
    (e) => visibleIds.has(e.fromStickyId) && visibleIds.has(e.toStickyId),
  );

  const templates = [...CIB.STANDARD_IO_TEMPLATES];
  const decisionSummaries = templates.map((template) =>
    analyzeBoardVisualDecisionSupport({
      template,
      stickies: visibleStickies,
      edges: visibleEdges,
    }),
  );

  return CIB.ConsultingIoBoardReadModel.parse({
    projectId: state.projectId,
    title: state.title,
    clientName: state.clientName,
    sectorCode: state.sectorCode,
    scopePreset: state.scopePreset,
    activeBoundary,
    activeTemplateId,
    activeLens,
    consultantRevoked: state.consultantRevoked,
    linkedWhiteboardId: state.linkedWhiteboardId,
    lastSyncedAt: state.lastSyncedAt,
    templates,
    stickies: visibleStickies,
    edges: visibleEdges,
    decisionSummaries,
  });
}

export class ConsultingIoBoardService {
  constructor(private readonly repo: ConsultingIoBoardRepositoryPort) {}

  async getWorkbench(
    scope: ConsultingIoBoardScope,
    query?: {
      readonly templateId?: CIB.ConsultingTemplateId;
      readonly lens?: CIB.BoardVisualLens;
      readonly boundary?: CIB.CollaborationBoundary;
    },
  ): Promise<CIB.ConsultingIoBoardReadModel> {
    const nowIso = scope.nowIso ?? new Date().toISOString();
    return this.repo.withLockedBoard(scope, "read", async ({ projectTitle, loadState }) => {
      const existing = await loadState();
      const state = existing ?? createDefaultState(scope.projectId, projectTitle, scope.userId, nowIso);
      return buildReadModel(state, query);
    });
  }

  async bootstrapWorkbench(
    scope: ConsultingIoBoardScope,
    rawInput: unknown,
  ): Promise<CIB.ConsultingIoBoardReadModel> {
    const input = CIB.BootstrapConsultingBoardIn.parse(rawInput);
    const nowIso = scope.nowIso ?? new Date().toISOString();

    return this.repo.withLockedBoard(scope, "write", async ({ projectTitle, saveState }) => {
      const starter = input.seedStarterStickies
        ? buildStarterConsultingStickies({
            sectorCode: input.sectorCode,
            actorId: scope.userId,
            nowIso,
          })
        : { stickies: [], edges: [] };

      const nextState: ConsultingIoBoardPersistedState = {
        projectId: scope.projectId,
        title: input.title ?? (projectTitle || "AI Transformation Engagement"),
        clientName: input.clientName ?? "Enterprise Client Org",
        sectorCode: input.sectorCode,
        scopePreset: input.scopePreset,
        activeBoundary: "joint_project_room",
        activeTemplateId: "TPL-01",
        activeLens: "io_swimlane",
        consultantRevoked: false,
        linkedWhiteboardId: null,
        lastSyncedAt: null,
        stickies: [...starter.stickies],
        edges: [...starter.edges],
      };

      await saveState(nextState);
      return buildReadModel(nextState);
    });
  }

  async upsertSticky(
    scope: ConsultingIoBoardScope,
    rawInput: unknown,
  ): Promise<CIB.ConsultingIoBoardReadModel> {
    const input = CIB.UpsertConsultingStickyIn.parse(rawInput);
    const nowIso = scope.nowIso ?? new Date().toISOString();

    return this.repo.withLockedBoard(scope, "write", async ({ projectTitle, loadState, saveState }) => {
      const base =
        (await loadState()) ??
        createDefaultState(scope.projectId, projectTitle, scope.userId, nowIso);

      if (base.consultantRevoked && EXTERNAL_CONSULTANT_TEAMS.has(input.teamTag)) {
        throw new ConsultingIoDomainError(
          "CONSULTANT_ACCESS_REVOKED",
          "External consulting and FDE write access has been revoked after client takeover.",
        );
      }

      const laneCount = base.stickies.filter(
        (s) => s.templateId === input.templateId && s.ioRole === input.ioRole,
      ).length;
      const defaultPos = computeDefaultBoardPosition(input.ioRole, laneCount);

      const stickyId = input.stickyId ?? `stk_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
      const existingIdx = base.stickies.findIndex((s) => s.id === stickyId);
      const prev = existingIdx >= 0 ? base.stickies[existingIdx] : undefined;

      const updatedSticky: CIB.ConsultingStickyNote = {
        id: stickyId,
        templateId: input.templateId,
        ioRole: input.ioRole,
        slotKey: input.slotKey,
        kind: input.kind,
        teamTag: input.teamTag,
        boundary: input.boundary,
        title: input.title,
        body: input.body,
        authorId: prev?.authorId ?? scope.userId,
        authorName: prev?.authorName ?? (scope.actorName || `${input.teamTag} Member`),
        impactScore: input.impactScore,
        riskScore: input.riskScore,
        isNonAiBaseline: input.isNonAiBaseline,
        sourceStickyIds: [...new Set(input.sourceStickyIds)],
        voteUserIds: prev?.voteUserIds ?? [],
        blockingObjection: prev?.blockingObjection ?? null,
        status: prev?.status === "returned" ? "draft" : (prev?.status ?? "draft"),
        handoffToTeam: prev?.handoffToTeam ?? null,
        submittedByUserId: prev?.submittedByUserId ?? null,
        decidedByUserId: prev?.decidedByUserId ?? null,
        decisionReason: prev?.decisionReason ?? null,
        x: input.x ?? prev?.x ?? defaultPos.x,
        y: input.y ?? prev?.y ?? defaultPos.y,
        updatedAt: nowIso,
      };

      const nextStickies = [...base.stickies];
      if (existingIdx >= 0) {
        nextStickies[existingIdx] = updatedSticky;
      } else {
        nextStickies.push(updatedSticky);
      }

      // Automatically ensure support/derives edges exist for declared sourceStickyIds
      const nextEdges = [...base.edges];
      const stickyIdSet = new Set(nextStickies.map((s) => s.id));
      for (const srcId of updatedSticky.sourceStickyIds) {
        if (!stickyIdSet.has(srcId) || srcId === stickyId) continue;
        const alreadyLinked = nextEdges.some(
          (e) => e.fromStickyId === srcId && e.toStickyId === stickyId,
        );
        if (!alreadyLinked) {
          nextEdges.push({
            id: `edg_${srcId}_${stickyId}`,
            templateId: input.templateId,
            fromStickyId: srcId,
            toStickyId: stickyId,
            kind: input.kind === "conflict" ? "conflicts" : "supports",
          });
        }
      }

      const nextState: ConsultingIoBoardPersistedState = {
        ...base,
        activeTemplateId: input.templateId,
        stickies: nextStickies,
        edges: nextEdges,
      };
      await saveState(nextState);
      return buildReadModel(nextState);
    });
  }

  async interactSticky(
    scope: ConsultingIoBoardScope,
    stickyId: string,
    rawInput: unknown,
  ): Promise<CIB.ConsultingIoBoardReadModel> {
    const input = CIB.InteractConsultingStickyIn.parse(rawInput);
    const nowIso = scope.nowIso ?? new Date().toISOString();

    return this.repo.withLockedBoard(scope, "write", async ({ projectTitle, loadState, saveState }) => {
      const base =
        (await loadState()) ??
        createDefaultState(scope.projectId, projectTitle, scope.userId, nowIso);
      const idx = base.stickies.findIndex((s) => s.id === stickyId);
      if (idx < 0) {
        throw new ConsultingIoDomainError("CONSULTING_NOT_FOUND");
      }

      const target = base.stickies[idx]!;
      let nextSticky: CIB.ConsultingStickyNote = { ...target, updatedAt: nowIso };
      const nextEdges = [...base.edges];

      switch (input.action) {
        case "toggle_vote": {
          const hasVoted = target.voteUserIds.includes(scope.userId);
          nextSticky = {
            ...nextSticky,
            voteUserIds: hasVoted
              ? target.voteUserIds.filter((id) => id !== scope.userId)
              : [...target.voteUserIds, scope.userId],
          };
          break;
        }
        case "raise_objection": {
          nextSticky = {
            ...nextSticky,
            blockingObjection: {
              reason: input.reason,
              raisedByUserId: scope.userId,
              raisedByTeam: input.teamTag,
              resolved: false,
              resolutionNote: null,
            },
          };
          break;
        }
        case "resolve_objection": {
          if (!target.blockingObjection) {
            throw new ConsultingIoDomainError("INVALID_HANDOFF_STATE");
          }
          nextSticky = {
            ...nextSticky,
            blockingObjection: {
              ...target.blockingObjection,
              resolved: true,
              resolutionNote: input.resolutionNote,
            },
          };
          break;
        }
        case "move_position": {
          nextSticky = {
            ...nextSticky,
            x: input.x,
            y: input.y,
            impactScore: input.impactScore ?? target.impactScore,
            riskScore: input.riskScore ?? target.riskScore,
          };
          break;
        }
        case "link_edge": {
          if (
            input.targetStickyId !== stickyId &&
            base.stickies.some((s) => s.id === input.targetStickyId)
          ) {
            const exists = nextEdges.some(
              (e) =>
                e.fromStickyId === stickyId &&
                e.toStickyId === input.targetStickyId &&
                e.kind === input.edgeKind,
            );
            if (!exists) {
              nextEdges.push({
                id: `edg_${randomUUID().replace(/-/g, "").slice(0, 10)}`,
                templateId: target.templateId,
                fromStickyId: stickyId,
                toStickyId: input.targetStickyId,
                kind: input.edgeKind,
              });
            }
          }
          break;
        }
        case "adopt_ai_candidate": {
          if (base.consultantRevoked && EXTERNAL_CONSULTANT_TEAMS.has(input.adoptedByTeam)) {
            throw new ConsultingIoDomainError("CONSULTANT_ACCESS_REVOKED");
          }
          nextSticky = {
            ...nextSticky,
            teamTag: input.adoptedByTeam,
            title: input.editedTitle ?? target.title.replace(/^\[AI [^\]]+\]\s*/, ""),
            body: input.editedBody ?? target.body,
            authorId: scope.userId,
            authorName: scope.actorName || `${input.adoptedByTeam} Owner`,
            status: "draft",
          };
          break;
        }
      }

      const nextStickies = [...base.stickies];
      nextStickies[idx] = nextSticky;
      const nextState: ConsultingIoBoardPersistedState = {
        ...base,
        activeTemplateId: target.templateId,
        stickies: nextStickies,
        edges: nextEdges,
      };
      await saveState(nextState);
      return buildReadModel(nextState);
    });
  }

  async aiCoCreateStickies(
    scope: ConsultingIoBoardScope,
    rawInput: unknown,
  ): Promise<CIB.AiCoCreateStickiesOut> {
    const input = CIB.AiCoCreateStickiesIn.parse(rawInput);
    const nowIso = scope.nowIso ?? new Date().toISOString();

    return this.repo.withLockedBoard(scope, "write", async ({ projectTitle, loadState, saveState }) => {
      const base =
        (await loadState()) ??
        createDefaultState(scope.projectId, projectTitle, scope.userId, nowIso);
      const template = findTemplateSpec(input.templateId);

      // Enforce zero-LLM gate first before inspecting stickies
      if (!template.aiPermitted) {
        throw new ConsultingIoDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      }

      const picked = base.stickies.filter((s) => input.pickedStickyIds.includes(s.id));
      const decisionSummary = analyzeBoardVisualDecisionSupport({
        template,
        stickies: base.stickies,
        edges: base.edges,
      });

      const synthesis = synthesizeAiCandidateStickies({
        template,
        sectorCode: base.sectorCode,
        mode: input.mode,
        pickedStickies: picked,
        existingStickies: base.stickies,
        decisionSummary,
        actorId: scope.userId,
        nowIso,
        promptFocus: input.promptFocus,
      });

      const nextState: ConsultingIoBoardPersistedState = {
        ...base,
        activeTemplateId: input.templateId,
        stickies: [...base.stickies, ...synthesis.generatedStickies],
        edges: [...base.edges, ...synthesis.generatedEdges],
      };
      await saveState(nextState);

      return CIB.AiCoCreateStickiesOut.parse({
        generatedStickies: synthesis.generatedStickies,
        generatedEdges: synthesis.generatedEdges,
        boardSignalsUsed: decisionSummary.signals,
        workbench: buildReadModel(nextState),
      });
    });
  }

  async decideHandoff(
    scope: ConsultingIoBoardScope,
    rawInput: unknown,
  ): Promise<CIB.ConsultingIoBoardReadModel> {
    const input = CIB.HandoffDecisionIn.parse(rawInput);
    const nowIso = scope.nowIso ?? new Date().toISOString();

    return this.repo.withLockedBoard(scope, "write", async ({ projectTitle, loadState, saveState }) => {
      const base =
        (await loadState()) ??
        createDefaultState(scope.projectId, projectTitle, scope.userId, nowIso);

      if (input.action === "revoke_external_consultants") {
        const nextState: ConsultingIoBoardPersistedState = {
          ...base,
          consultantRevoked: true,
          activeBoundary: "client_operations",
        };
        await saveState(nextState);
        return buildReadModel(nextState);
      }

      const idx = base.stickies.findIndex((s) => s.id === input.stickyId);
      if (idx < 0) {
        throw new ConsultingIoDomainError("CONSULTING_NOT_FOUND");
      }
      const target = base.stickies[idx]!;
      let nextSticky: CIB.ConsultingStickyNote = { ...target, updatedAt: nowIso };

      if (input.action === "submit_to_team") {
        if (base.consultantRevoked && EXTERNAL_CONSULTANT_TEAMS.has(target.teamTag)) {
          throw new ConsultingIoDomainError("CONSULTANT_ACCESS_REVOKED");
        }
        nextSticky = {
          ...nextSticky,
          status: "team_handoff",
          handoffToTeam: input.targetTeam,
          submittedByUserId: scope.userId,
        };
      } else if (input.action === "accept_output") {
        const submitter = target.submittedByUserId ?? target.authorId;
        if (submitter === scope.userId) {
          throw new ConsultingIoDomainError(
            "SELF_REVIEW_FORBIDDEN",
            "Submitter and independent reviewer cannot be the same natural person.",
          );
        }
        if (target.blockingObjection !== null && !target.blockingObjection.resolved) {
          throw new ConsultingIoDomainError(
            "BLOCKING_OBJECTION_OPEN",
            "Cannot accept an output sticky while a blocking objection remains unresolved.",
          );
        }
        const hasConflictEdge = base.edges.some(
          (e) =>
            e.kind === "conflicts" &&
            (e.fromStickyId === target.id || e.toStickyId === target.id),
        );
        if (hasConflictEdge) {
          throw new ConsultingIoDomainError(
            "BLOCKING_OBJECTION_OPEN",
            "Cannot accept an output sticky with unresolved board conflict edges.",
          );
        }
        nextSticky = {
          ...nextSticky,
          status: "accepted",
          decidedByUserId: scope.userId,
          decisionReason: input.reason,
        };
      } else if (input.action === "return_output") {
        nextSticky = {
          ...nextSticky,
          status: "returned",
          decidedByUserId: scope.userId,
          decisionReason: input.reason,
        };
      }

      const nextStickies = [...base.stickies];
      nextStickies[idx] = nextSticky;
      const nextState: ConsultingIoBoardPersistedState = {
        ...base,
        activeTemplateId: target.templateId,
        stickies: nextStickies,
      };
      await saveState(nextState);
      return buildReadModel(nextState);
    });
  }

  async syncToWhiteboard(
    scope: ConsultingIoBoardScope,
    rawInput: unknown,
  ): Promise<CIB.SyncToWhiteboardOut> {
    const input = CIB.SyncToWhiteboardIn.parse(rawInput);
    const nowIso = scope.nowIso ?? new Date().toISOString();

    return this.repo.withLockedBoard(scope, "write", async ({ projectTitle, loadState, saveState }) => {
      const base =
        (await loadState()) ??
        createDefaultState(scope.projectId, projectTitle, scope.userId, nowIso);

      const summary = computeWhiteboardProjectionSummary({
        stickies: base.stickies,
        edges: base.edges,
        templateId: input.templateId,
      });
      const whiteboardId =
        input.targetWhiteboardId ??
        base.linkedWhiteboardId ??
        `wb_consulting_${scope.projectId.slice(0, 16)}`;

      const nextState: ConsultingIoBoardPersistedState = {
        ...base,
        activeLens: input.lens,
        linkedWhiteboardId: whiteboardId,
        lastSyncedAt: nowIso,
      };
      await saveState(nextState);

      return CIB.SyncToWhiteboardOut.parse({
        whiteboardId,
        projectedStickyCount: summary.projectedStickyCount,
        projectedConnectorCount: summary.projectedConnectorCount,
        syncedAt: nowIso,
        workbench: buildReadModel(nextState),
      });
    });
  }
}
