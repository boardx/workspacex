import { describe, expect, it } from "vitest";
import { consultingIoBoard as CIB } from "@repo/contracts";
import { toOrgId } from "../../src/domain/org-id";
import {
  ConsultingIoBoardService,
  type ConsultingIoBoardPersistedState,
  type ConsultingIoBoardRepositoryPort,
  type ConsultingIoBoardScope,
} from "../../src/application/project/consulting-io-board-service";
import { ConsultingIoDomainError } from "../../src/domain/project/consulting-io-decision-engine";

function createMemoryRepo(projectTitle = "Lakeside Hotel AI Transformation"): ConsultingIoBoardRepositoryPort {
  const store = new Map<string, ConsultingIoBoardPersistedState>();
  return {
    async withLockedBoard<T>(
      scope: ConsultingIoBoardScope,
      _mode: "read" | "write",
      fn: (ctx: {
        projectTitle: string;
        loadState: () => Promise<ConsultingIoBoardPersistedState | null>;
        saveState: (next: ConsultingIoBoardPersistedState) => Promise<void>;
      }) => Promise<T>,
    ): Promise<T> {
      const key = `${scope.orgId}::${scope.projectId}`;
      return fn({
        projectTitle,
        loadState: async () => store.get(key) ?? null,
        saveState: async (next) => {
          store.set(key, next);
        },
      });
    },
  };
}

const TENANT_ID = toOrgId("org-consulting-suite");
const PROJECT_ID = "proj-hotel-h17";

function actor(userId: string, actorName: string): ConsultingIoBoardScope {
  return {
    orgId: TENANT_ID,
    projectId: PROJECT_ID,
    userId,
    actorName,
    nowIso: "2026-12-19T09:00:00.000Z",
  };
}

describe("Consulting I/O Sticky Templates & Visual Board Decision Support", () => {
  it("standardizes the lifecycle into 6 concise I/O templates with 4 output slots each and zero-AI gate on TPL-06", () => {
    expect(CIB.STANDARD_IO_TEMPLATES).toHaveLength(6);
    for (const tpl of CIB.STANDARD_IO_TEMPLATES) {
      expect(tpl.inputSlots.length).toBeGreaterThanOrEqual(2);
      expect(tpl.outputSlots).toHaveLength(4);
    }
    const takeoverCard = CIB.STANDARD_IO_TEMPLATES.find((t) => t.templateId === "TPL-06");
    expect(takeoverCard?.aiPermitted).toBe(false);
  });

  it("bootstraps sector S01 with conflict edge and surfaces Board visual decision signals", async () => {
    const service = new ConsultingIoBoardService(createMemoryRepo());
    const board = await service.bootstrapWorkbench(actor("user-fde-1", "Lin FDE"), {
      sectorCode: "S01",
      scopePreset: "full_transformation",
      seedStarterStickies: true,
    });

    expect(board.sectorCode).toBe("S01");
    expect(board.stickies).toHaveLength(3);
    expect(board.edges.some((e) => e.kind === "conflicts")).toBe(true);

    const tpl01Summary = board.decisionSummaries.find((d) => d.templateId === "TPL-01")!;
    expect(tpl01Summary.hasNonAiBaseline).toBe(true);
    expect(tpl01Summary.openConflictCount).toBeGreaterThan(0);
    expect(tpl01Summary.signals.some((s) => s.category === "unresolved_conflict")).toBe(true);
  });

  it("detects orphan output stickies lacking upstream evidence links on the Board", async () => {
    const service = new ConsultingIoBoardService(createMemoryRepo());
    await service.bootstrapWorkbench(actor("user-consultant", "Consultant"), {
      sectorCode: "S03",
      seedStarterStickies: true,
    });

    const afterOrphan = await service.upsertSticky(actor("user-consultant", "Consultant"), {
      templateId: "TPL-01",
      ioRole: "output",
      slotKey: "out_metric_pair",
      kind: "decision",
      teamTag: "consulting",
      title: "Unlinked Output Claim",
      body: "Target 50% speed boost without citing any frontline or IT sticky.",
      sourceStickyIds: [],
    });

    const summary = afterOrphan.decisionSummaries.find((d) => d.templateId === "TPL-01")!;
    expect(summary.orphanOutputCount).toBe(1);
    expect(summary.readinessVerdict).toBe("return_for_evidence");
    expect(summary.signals.some((s) => s.category === "orphan_output")).toBe(true);
  });

  it("co-creates traceable AI candidate stickies from picked input stickies and blocks AI in TPL-06", async () => {
    const service = new ConsultingIoBoardService(createMemoryRepo());
    const initial = await service.bootstrapWorkbench(actor("user-consultant", "Consultant"), {
      sectorCode: "S01",
      seedStarterStickies: true,
    });
    const inputIds = initial.stickies
      .filter((s) => s.ioRole === "input")
      .map((s) => s.id);

    const coCreated = await service.aiCoCreateStickies(
      actor("user-consultant", "Consultant"),
      {
        templateId: "TPL-01",
        mode: "draft_standardized_outputs",
        pickedStickyIds: inputIds,
        promptFocus: "Deputy callback within 5 minutes",
      },
    );

    expect(coCreated.generatedStickies.length).toBeGreaterThan(0);
    for (const aiSticky of coCreated.generatedStickies) {
      expect(aiSticky.teamTag).toBe("ai_candidate");
      expect(aiSticky.status).toBe("ai_suggested");
      expect(aiSticky.sourceStickyIds).toEqual(inputIds);
    }

    await expect(
      service.aiCoCreateStickies(actor("user-consultant", "Consultant"), {
        templateId: "TPL-06",
        mode: "draft_standardized_outputs",
        pickedStickyIds: inputIds,
      }),
    ).rejects.toMatchObject({
      code: "HUMAN_ONLY_AI_FORBIDDEN",
      httpStatus: 403,
    } satisfies Partial<ConsultingIoDomainError>);
  });

  it("enforces separation of duties (no self-review) and prevents high votes from overriding a blocking objection", async () => {
    const service = new ConsultingIoBoardService(createMemoryRepo());
    const initial = await service.bootstrapWorkbench(actor("user-consultant", "Consultant"), {
      sectorCode: "S01",
      seedStarterStickies: true,
    });
    const evidenceId = initial.stickies[0]!.id;

    // Create output sticky linked to frontline evidence
    const withOut = await service.upsertSticky(actor("user-consultant", "Consultant"), {
      templateId: "TPL-01",
      ioRole: "output",
      slotKey: "out_metric_pair",
      kind: "decision",
      teamTag: "consulting",
      title: "Median wait <= 10m & zero unverified promise",
      body: "Paired target and protection metric anchored to P7/R3.",
      sourceStickyIds: [evidenceId],
    });
    const outSticky = withOut.stickies.find((s) => s.slotKey === "out_metric_pair")!;

    // Vote twice from two participants and raise a blocking objection
    await service.interactSticky(actor("user-frontline", "Frontline"), outSticky.id, {
      action: "toggle_vote",
    });
    await service.interactSticky(actor("user-it", "Client IT"), outSticky.id, {
      action: "raise_objection",
      reason: "Missing deputy owner when duty manager is patrolling floors",
      teamTag: "client_it",
    });

    // Submitter hands off to client business
    await service.decideHandoff(actor("user-consultant", "Consultant"), {
      action: "submit_to_team",
      stickyId: outSticky.id,
      targetTeam: "client_biz",
    });

    // 1. Self-review by same natural person must fail with 403 SELF_REVIEW_FORBIDDEN
    await expect(
      service.decideHandoff(actor("user-consultant", "Consultant"), {
        action: "accept_output",
        stickyId: outSticky.id,
        reviewerTeam: "client_biz",
        reason: "Trying to approve my own card",
      }),
    ).rejects.toMatchObject({
      code: "SELF_REVIEW_FORBIDDEN",
      httpStatus: 403,
    });

    // 2. Independent reviewer is still blocked while objection is open despite votes
    await expect(
      service.decideHandoff(actor("user-client-gm", "Brand GM"), {
        action: "accept_output",
        stickyId: outSticky.id,
        reviewerTeam: "client_biz",
        reason: "Has votes, trying to pass",
      }),
    ).rejects.toMatchObject({
      code: "BLOCKING_OBJECTION_OPEN",
      httpStatus: 409,
    });

    // 3. Resolve objection, then independent reviewer accepts cleanly
    await service.interactSticky(actor("user-it", "Client IT"), outSticky.id, {
      action: "resolve_objection",
      resolutionNote: "Added authorized deputy shift rule and 5-min callback",
    });
    const accepted = await service.decideHandoff(actor("user-client-gm", "Brand GM"), {
      action: "accept_output",
      stickyId: outSticky.id,
      reviewerTeam: "client_biz",
      reason: "Evidence and deputy rule verified",
    });
    const updatedOut = accepted.stickies.find((s) => s.id === outSticky.id)!;
    expect(updatedOut.status).toBe("accepted");
    expect(updatedOut.decidedByUserId).toBe("user-client-gm");
  });

  it("hides consulting_internal stickies after Stage 09 consultant revocation and blocks external writes while projecting to Whiteboard", async () => {
    const service = new ConsultingIoBoardService(createMemoryRepo());
    await service.bootstrapWorkbench(actor("user-consultant", "Consultant"), {
      sectorCode: "S10",
      seedStarterStickies: true,
    });

    // Consultant posts an internal working note
    await service.upsertSticky(actor("user-consultant", "Consultant"), {
      templateId: "TPL-01",
      ioRole: "cocreation",
      slotKey: null,
      kind: "idea",
      teamTag: "consulting",
      boundary: "consulting_internal",
      title: "Internal Pricing & Staffing Draft",
      body: "Private firm margin note not shared with client operations.",
    });

    const synced = await service.syncToWhiteboard(actor("user-consultant", "Consultant"), {
      lens: "impact_risk_matrix",
    });
    expect(synced.whiteboardId).toContain("wb_consulting_");
    expect(synced.projectedStickyCount).toBeGreaterThanOrEqual(3);

    // Stage 09 takeover revokes external consultants
    const afterRevoke = await service.decideHandoff(actor("user-client-it", "Client IT"), {
      action: "revoke_external_consultants",
      confirmationNote: "Client blind drills passed 6/6; revoking vendor tokens.",
    });
    expect(afterRevoke.consultantRevoked).toBe(true);
    expect(afterRevoke.activeBoundary).toBe("client_operations");
    expect(
      afterRevoke.stickies.some((s) => s.boundary === "consulting_internal"),
    ).toBe(false);

    // External consultant / FDE can no longer write stickies
    await expect(
      service.upsertSticky(actor("user-fde", "FDE"), {
        templateId: "TPL-06",
        ioRole: "input",
        slotKey: "in_blind_takeover_fact",
        kind: "fact",
        teamTag: "fde",
        title: "Vendor trying to write after revocation",
        body: "Should be rejected.",
      }),
    ).rejects.toMatchObject({
      code: "CONSULTANT_ACCESS_REVOKED",
      httpStatus: 403,
    });

    // Client team continues operating independently
    const clientWrite = await service.upsertSticky(actor("user-client-ops", "Client Ops"), {
      templateId: "TPL-06",
      ioRole: "input",
      slotKey: "in_blind_takeover_fact",
      kind: "fact",
      teamTag: "frontline",
      boundary: "client_operations",
      title: "6/6 Blind Drill Completed by Primary & Deputy",
      body: "Both north and south park shifts passed with zero hints.",
    });
    expect(
      clientWrite.stickies.some((s) => s.title.includes("6/6 Blind Drill")),
    ).toBe(true);
  });
});
