import { describe, expect, it } from "vitest";
import { z } from "zod";
import * as contractsIndex from "../src/index";
import * as projectBrain from "../src/project-brain";
import * as projectBrainS00 from "../src/project-brain-s00";

/** Walk every ZodObject reachable inside a schema tree to assert `.strict()`. */
function collectZodObjects(
  schema: z.ZodTypeAny,
  path: string,
  acc: [string, z.ZodObject<z.ZodRawShape>][] = [],
  seen = new Set<unknown>(),
): [string, z.ZodObject<z.ZodRawShape>][] {
  if (!schema || typeof schema !== "object" || seen.has(schema)) return acc;
  seen.add(schema);
  if (schema instanceof z.ZodObject) {
    acc.push([path, schema]);
    for (const [key, child] of Object.entries(schema.shape)) {
      collectZodObjects(child as z.ZodTypeAny, `${path}.${key}`, acc, seen);
    }
    return acc;
  }
  const def = (
    schema as {
      _def?: {
        type?: z.ZodTypeAny;
        innerType?: z.ZodTypeAny;
        schema?: z.ZodTypeAny;
        options?: z.ZodTypeAny[];
        valueType?: z.ZodTypeAny;
      };
    }
  )._def;
  if (def?.type) collectZodObjects(def.type, `${path}[]`, acc, seen);
  if (def?.innerType) collectZodObjects(def.innerType, path, acc, seen);
  if (def?.schema) collectZodObjects(def.schema, path, acc, seen);
  if (def?.valueType) collectZodObjects(def.valueType, `${path}{}`, acc, seen);
  for (const [idx, opt] of (def?.options ?? []).entries()) {
    collectZodObjects(opt, `${path}|${idx}`, acc, seen);
  }
  return acc;
}

describe("Project Brain v1.0 & S00 Method Library — Single-Source Contracts", () => {
  describe("Repository contract gates (strictness, forbidden routes, path-param isolation, barrel exports)", () => {
    it("exports projectBrain and projectBrainS00 from root @repo/contracts barrel", () => {
      expect(contractsIndex.projectBrain).toBe(projectBrain);
      expect(projectBrainS00.S00_STEP_CONTRACTS).toHaveLength(30);
    });

    it("enforces .strict() on every exported ZodObject and every operation params/in/out schema", () => {
      const loosePaths: string[] = [];
      let scannedCount = 0;

      for (const [modName, mod] of [
        ["projectBrain", projectBrain],
        ["projectBrainS00", projectBrainS00],
      ] as const) {
        for (const [exportName, value] of Object.entries(mod)) {
          if (value && typeof value === "object" && "_def" in value) {
            for (const [p, obj] of collectZodObjects(value as z.ZodTypeAny, `${modName}.${exportName}`)) {
              scannedCount += 1;
              if (obj._def.unknownKeys !== "strict") loosePaths.push(p);
            }
          }
        }
      }

      for (const [opName, op] of Object.entries(projectBrain.operations)) {
        for (const slot of ["params", "in", "out"] as const) {
          for (const [p, obj] of collectZodObjects(op[slot], `operations.${opName}.${slot}`)) {
            scannedCount += 1;
            if (obj._def.unknownKeys !== "strict") loosePaths.push(p);
          }
        }
      }

      expect(scannedCount).toBeGreaterThan(40);
      expect(loosePaths).toEqual([]);
    });

    it("defines all 11 HTTP operations without forbidden routes, ZodEffects outputs, or body path-param leaks", () => {
      const opEntries = Object.entries(projectBrain.operations);
      expect(opEntries.map(([name]) => name)).toEqual([
        "bootstrapEngagement",
        "publishPlanRevision",
        "getBrain",
        "listEvents",
        "executeBoardCommands",
        "createAiRun",
        "createArtifact",
        "submitBrainStep",
        "decideSubmission",
        "executeRelease",
        "completeHandover",
      ]);

      const seenMethodPaths = new Set<string>();
      for (const [opName, op] of opEntries) {
        const routeKey = `${op.method} ${op.path}`;
        expect(seenMethodPaths.has(routeKey), `Duplicate route ${routeKey}`).toBe(false);
        seenMethodPaths.add(routeKey);

        // Forbidden routes checks: never DELETE /projects(/:id) and never duplicate POST /projects
        expect(/^DELETE\s+\/projects(\/:?[^/]+)?$/i.test(routeKey)).toBe(false);
        expect(/^POST\s+\/projects$/i.test(routeKey)).toBe(false);

        // No ZodEffects on out schema
        const outTypeName = (op.out as unknown as { _def: { typeName: string } })._def.typeName;
        expect(outTypeName, `${opName}.out must not be ZodEffects`).not.toBe("ZodEffects");

        // Path params must live in op.params and NEVER leak into op.in
        const urlParamNames = [...op.path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!);
        const paramShapeKeys = Object.keys(op.params.shape);
        const inShapeKeys = Object.keys(op.in.shape);
        expect(paramShapeKeys.sort()).toEqual([...urlParamNames].sort());
        for (const urlParam of urlParamNames) {
          expect(
            inShapeKeys.includes(urlParam),
            `${opName}.in must not repeat path param "${urlParam}"`,
          ).toBe(false);
        }

        // Error codes must be SCREAMING_SNAKE_CASE, deduplicated, and valid ProjectBrainErrorCode members
        expect(new Set(op.err).size).toBe(op.err.length);
        for (const code of op.err) {
          expect(code).toMatch(/^[A-Z][A-Z0-9_]*$/);
          expect(projectBrain.ProjectBrainErrorCode.safeParse(code).success).toBe(true);
        }
      }

      // Verify coercive positive integer path param on publishPlanRevision
      expect(
        projectBrain.operations.publishPlanRevision.params.parse({
          projectId: "proj-1",
          planRev: "3",
        }),
      ).toEqual({ projectId: "proj-1", planRev: 3 });
      expect(
        projectBrain.operations.publishPlanRevision.params.safeParse({
          projectId: "proj-1",
          planRev: "",
        }).success,
      ).toBe(false);
    });
  });

  describe("Bilingual primitives, 3 boundaries, 7 roles & A1 canvas geometry (UX-02, FR-01..02, FR-12)", () => {
    it("resolves bilingual text for zh-CN and en while rejecting missing translations or extra keys", () => {
      const label = projectBrain.BilingualText.parse({ zh: "明确委托", en: "Clarify Mandate" });
      expect(projectBrain.resolveBilingualText(label, "zh-CN")).toBe("明确委托");
      expect(projectBrain.resolveBilingualText(label, "zh")).toBe("明确委托");
      expect(projectBrain.resolveBilingualText(label, "en")).toBe("Clarify Mandate");
      expect(projectBrain.BilingualText.safeParse({ zh: "", en: "Valid" }).success).toBe(false);
      expect(
        projectBrain.BilingualText.safeParse({ zh: "中文", en: "English", extra: true }).success,
      ).toBe(false);
    });

    it("enforces role ownership guard: ai_assistant can never own or review", () => {
      expect(projectBrain.CollaborationBoundary.options).toEqual([
        "consulting_internal",
        "joint_project_room",
        "client_operations",
      ]);
      expect(projectBrain.ProjectBrainRole.options).toHaveLength(7);
      for (const role of projectBrain.ProjectBrainRole.options) {
        if (role === "ai_assistant") {
          expect(projectBrain.canRoleOwnOrReview(role)).toBe(false);
          expect(projectBrain.PROJECT_BRAIN_ROLE_SPECS[role].canOwnOrReview).toBe(false);
        } else {
          expect(projectBrain.canRoleOwnOrReview(role)).toBe(true);
          expect(projectBrain.PROJECT_BRAIN_ROLE_SPECS[role].canOwnOrReview).toBe(true);
        }
      }
    });

    it("preserves exact A1 constants and roundtrips paperToScreen <-> screenToPaper across zoom and pan", () => {
      expect(projectBrain.A1_PAPER_WIDTH_MM).toBe(841);
      expect(projectBrain.A1_PAPER_HEIGHT_MM).toBe(594);
      expect(projectBrain.A1_PAPER_UNITS_WIDTH).toBe(1682);
      expect(projectBrain.A1_PAPER_UNITS_HEIGHT).toBe(1188);
      expect(projectBrain.A1_ZOOM_MIN).toBe(0.45);
      expect(projectBrain.A1_ZOOM_MAX).toBe(5);
      expect(projectBrain.A1_NOTE_DEFAULT_WIDTH).toBe(309);
      expect(projectBrain.A1_NOTE_DEFAULT_HEIGHT).toBe(231);

      const viewports: projectBrain.A1ViewportGeometry[] = [
        { viewportWidth: 1682, viewportHeight: 1188, zoom: 1, panX: 0, panY: 0 },
        { viewportWidth: 1920, viewportHeight: 1080, zoom: 0.45, panX: -120.5, panY: 84.25 },
        { viewportWidth: 1280, viewportHeight: 1440, zoom: 2.75, pan: { x: 310, y: -195 } },
        { viewportWidth: 2560, viewportHeight: 1600, zoom: 5, panX: 42.125, panY: -77.875 },
      ];
      const samplePoints: projectBrain.CanvasPoint[] = [
        { x: 0, y: 0 },
        { x: 841, y: 594 },
        { x: 1682, y: 1188 },
        { x: 309.5, y: 912.25 },
      ];

      // Center of A1 paper maps to viewport center + pan
      const centered = projectBrain.paperToScreen(
        { x: 841, y: 594 },
        { viewportWidth: 1400, viewportHeight: 900, zoom: 1.8, panX: 50, panY: -30 },
      );
      expect(centered).toEqual({ x: 750, y: 420 });

      for (const vp of viewports) {
        for (const pt of samplePoints) {
          const screen = projectBrain.paperToScreen(pt, vp);
          const restored = projectBrain.screenToPaper(screen, vp);
          expect(restored.x).toBeCloseTo(pt.x, 9);
          expect(restored.y).toBeCloseTo(pt.y, 9);
        }
      }
    });

    it("validates 6 sticky note specs, BoardNote rotation bounds, EvidenceRef, and 3 BoardEdge types", () => {
      expect(projectBrain.BOARD_NOTE_TYPE_SPECS.fact.hex).toBe("#A0F3E2");
      expect(projectBrain.BOARD_NOTE_TYPE_SPECS.observation.hex).toBe("#FFE58D");
      expect(projectBrain.BOARD_NOTE_TYPE_SPECS.idea.hex).toBe("#C4B4FF");
      expect(projectBrain.BOARD_NOTE_TYPE_SPECS.conflict.hex).toBe("#FFB9A4");
      expect(projectBrain.BOARD_NOTE_TYPE_SPECS.action.hex).toBe("#9ACEFF");
      expect(projectBrain.BOARD_NOTE_TYPE_SPECS.decision.hex).toBe("#F6BBE0");

      const validEvidence = projectBrain.EvidenceRef.parse({
        sourceKind: "interview_segment",
        assetId: "ev_interview_01",
        assetRev: 2,
        spanLocator: "seg:12@00:04:15-00:04:52",
        sha256Checksum: "a".repeat(64),
        excerptPreview: "大客户续约准备平均耗时 80 分钟，难以证明季度成效。",
        revokedAt: null,
      });

      const validNote = projectBrain.BoardNote.parse({
        id: "note_1",
        boardId: "board_1",
        projectId: "proj_1",
        kind: "fact",
        title: "续约准备耗时基线",
        preview: "平均 80 分钟",
        body: "12 份访谈中 7 份提到成效难证明。",
        x: 420,
        y: 300,
        width: projectBrain.A1_NOTE_DEFAULT_WIDTH,
        height: projectBrain.A1_NOTE_DEFAULT_HEIGHT,
        rotationDeg: -2.5,
        sheetIndex: 0,
        authorId: "user_consultant",
        authorDisplayName: "Lead Consultant",
        visibility: "joint_room",
        rev: 1,
        archivedAt: null,
        evidenceRefs: [validEvidence],
        sourceRevLinks: [{ sourceNoteId: "note_0", sourceRev: 3 }],
        voteUserIds: ["user_sponsor"],
        commentCount: 1,
        openBlockingObjectionCount: 0,
        createdAt: "2026-12-16T10:00:00.000Z",
        updatedAt: "2026-12-16T10:05:00.000Z",
      });
      expect(validNote.kind).toBe("fact");

      // Rotation outside [-3, 3] must fail
      expect(
        projectBrain.BoardNote.safeParse({ ...validNote, rotationDeg: 3.5 }).success,
      ).toBe(false);

      // Edge validation: self-loops, missing reference sourceRev, and duplicates rejected
      expect(
        projectBrain.validateBoardEdge({
          kind: "related",
          fromNoteId: "note_1",
          toNoteId: "note_1",
        }),
      ).toEqual({ valid: false, reason: "SELF_LOOP" });

      expect(
        projectBrain.validateBoardEdge({
          kind: "reference",
          fromNoteId: "note_1",
          toNoteId: "note_2",
        }),
      ).toEqual({ valid: false, reason: "MISSING_SOURCE_REV" });

      const refEdge = {
        kind: "reference" as const,
        fromNoteId: "note_1",
        toNoteId: "note_2",
        sourceRev: 4,
      };
      expect(projectBrain.validateBoardEdge(refEdge, [])).toEqual({ valid: true });
      expect(projectBrain.validateBoardEdge(refEdge, [refEdge])).toEqual({
        valid: false,
        reason: "DUPLICATE_EDGE",
      });
    });
  });

  describe("AT-13 Anti-self-review, AT-14 Blocking objections, Step transitions & AT-15 Revocation cascade", () => {
    it("AT-13: rejects self-review when submitter and reviewer share the same natural person ID", () => {
      const same = projectBrain.assertNaturalPersonIndependentReview("person_alice", " person_alice ");
      expect(same.ok).toBe(false);
      if (!same.ok) {
        expect(same.errorCode).toBe("SELF_REVIEW");
      }

      const distinct = projectBrain.assertNaturalPersonIndependentReview("person_alice", "person_bob");
      expect(distinct).toEqual({
        ok: true,
        submitterNaturalPersonId: "person_alice",
        reviewerNaturalPersonId: "person_bob",
      });
    });

    it("AT-14: prevents owner self-dismissal, missing owner response, AI resolution, or unanimous-vote override on blocking objections", () => {
      const baseVote = {
        noteId: "note_1",
        boardId: "board_1",
        projectId: "proj_1",
        userId: "user_1",
        createdAt: "2026-12-16T11:00:00.000Z",
      };
      const firstVote = projectBrain.recordNoteVote([], baseVote);
      expect(firstVote.added).toBe(true);
      expect(firstVote.autoPromotesDecision).toBe(false);
      const duplicateVote = projectBrain.recordNoteVote(firstVote.votes, baseVote);
      expect(duplicateVote.added).toBe(false);
      expect(duplicateVote.votes).toHaveLength(1);

      const openObjection = {
        status: "open" as const,
        raisedByUserId: "user_it",
        backupApproverUserId: "user_qa_backup",
        ownerUserId: "user_owner",
        ownerResponse: null,
      };

      // Cannot resolve before owner responds, even by the original raiser
      expect(
        projectBrain.canResolveBlockingObjection({
          objection: openObjection,
          actorUserId: "user_it",
          unanimousVoteCount: 12,
        }),
      ).toEqual({
        allowed: false,
        errorCode: "BLOCKING_OBJECTION_OPEN",
        reason: "MISSING_OWNER_RESPONSE",
      });

      const respondedObjection = {
        ...openObjection,
        status: "owner_responded" as const,
        ownerResponse: "已补充回滚预案与样本隔离证明。",
      };

      // Owner can NEVER self-dismiss, even after responding and with unanimous votes
      expect(
        projectBrain.canResolveBlockingObjection({
          objection: respondedObjection,
          actorUserId: "user_owner",
          unanimousVoteCount: 99,
        }),
      ).toEqual({
        allowed: false,
        errorCode: "BLOCKING_OBJECTION_OPEN",
        reason: "OWNER_SELF_DISMISS_FORBIDDEN",
      });

      // Unrelated voter cannot override even with unanimous votes
      expect(
        projectBrain.canResolveBlockingObjection({
          objection: respondedObjection,
          actorUserId: "user_bystander",
          unanimousVoteCount: 99,
        }),
      ).toEqual({
        allowed: false,
        errorCode: "BLOCKING_OBJECTION_OPEN",
        reason: "ACTOR_NOT_RAISER_OR_BACKUP",
      });

      // AI assistant can never resolve
      expect(
        projectBrain.canResolveBlockingObjection({
          objection: respondedObjection,
          actorUserId: "user_it",
          actorRole: "ai_assistant",
        }),
      ).toEqual({
        allowed: false,
        errorCode: "HUMAN_ONLY_AI_FORBIDDEN",
        reason: "AI_CANNOT_RESOLVE",
      });

      // Raiser and designated backup approver CAN resolve once owner has responded
      expect(
        projectBrain.canResolveBlockingObjection({
          objection: respondedObjection,
          actorUserId: "user_it",
        }),
      ).toEqual({ allowed: true });

      expect(
        projectBrain.canResolveBlockingObjection({
          objection: respondedObjection,
          actorUserId: "user_qa_backup",
        }),
      ).toEqual({ allowed: true });
    });

    it("enforces step state machine transitions, attempt increments on return/needs_review, and review gates", () => {
      const s0 = { brainStepCode: "02.1" as const, state: "blocked" as const, attempt: 0 };
      const r1 = projectBrain.transitionBrainStepState({ current: s0, to: "ready", upstreamAccepted: true });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;

      const r2 = projectBrain.transitionBrainStepState({ current: r1, to: "drafting" });
      expect(r2.ok && r2.attempt).toBe(1);
      if (!r2.ok) return;

      const r3 = projectBrain.transitionBrainStepState({
        current: { ...r2, evidenceCount: 2 },
        to: "submitted",
        actorNaturalPersonId: "person_consultant",
        requireEvidenceOnSubmit: true,
      });
      expect(r3.ok && r3.submitterNaturalPersonId).toBe("person_consultant");
      if (!r3.ok) return;

      // Self-review on acceptance must fail with SELF_REVIEW
      const selfAccept = projectBrain.transitionBrainStepState({
        current: r3,
        to: "accepted",
        actorNaturalPersonId: "person_consultant",
      });
      expect(selfAccept).toMatchObject({ ok: false, errorCode: "SELF_REVIEW" });

      // Open blocking objection blocks acceptance
      const blockedAccept = projectBrain.transitionBrainStepState({
        current: { ...r3, openBlockingObjectionCount: 1 },
        to: "accepted",
        actorNaturalPersonId: "person_reviewer",
      });
      expect(blockedAccept).toMatchObject({ ok: false, errorCode: "BLOCKING_OBJECTION_OPEN" });

      // Return -> drafting increments attempt from 1 to 2
      const returned = projectBrain.transitionBrainStepState({
        current: r3,
        to: "returned",
        actorNaturalPersonId: "person_reviewer",
      });
      expect(returned.ok && returned.state).toBe("returned");
      if (!returned.ok) return;

      const redraft = projectBrain.transitionBrainStepState({
        current: returned,
        to: "drafting",
      });
      expect(redraft.ok && redraft.attempt).toBe(2);
      if (!redraft.ok) return;

      const resubmitted = projectBrain.transitionBrainStepState({
        current: { ...redraft, evidenceCount: 2 },
        to: "submitted",
        actorNaturalPersonId: "person_consultant",
      });
      if (!resubmitted.ok) return;

      const accepted = projectBrain.transitionBrainStepState({
        current: resubmitted,
        to: "accepted",
        actorNaturalPersonId: "person_reviewer",
      });
      expect(accepted).toMatchObject({
        ok: true,
        state: "accepted",
        attempt: 2,
        acceptedByNaturalPersonId: "person_reviewer",
      });
      if (!accepted.ok) return;

      // accepted -> needs_review -> drafting increments attempt to 3
      const needsReview = projectBrain.transitionBrainStepState({
        current: accepted,
        to: "needs_review",
      });
      if (!needsReview.ok) return;
      const postRevokeDraft = projectBrain.transitionBrainStepState({
        current: needsReview,
        to: "drafting",
      });
      expect(postRevokeDraft.ok && postRevokeDraft.attempt).toBe(3);
    });

    it("AT-15: cascades source revocation across citing accepted steps and their downstream DAG dependents without touching unrelated branches", () => {
      const initialSteps = [
        { brainStepCode: "01.1" as const, state: "accepted" as const },
        { brainStepCode: "01.2" as const, state: "accepted" as const },
        { brainStepCode: "01.3" as const, state: "accepted" as const },
        { brainStepCode: "02.1" as const, state: "accepted" as const },
        { brainStepCode: "02.2" as const, state: "accepted" as const },
        { brainStepCode: "02.3" as const, state: "accepted" as const },
        { brainStepCode: "03.1" as const, state: "accepted" as const },
        { brainStepCode: "03.2" as const, state: "accepted" as const },
        { brainStepCode: "03.3" as const, state: "accepted" as const },
        { brainStepCode: "04.1" as const, state: "accepted" as const },
        { brainStepCode: "05.1" as const, state: "drafting" as const },
      ];

      const cascade = projectBrain.propagateSourceRevocation(
        initialSteps,
        [{ brainStepCode: "02.1", assetId: "asset_revoked_interview" }],
        "asset_revoked_interview",
      );

      expect(cascade.directlyCitedStepCodes).toEqual(["02.1"]);
      // 02.1 -> 02.2 -> 02.3 -> 04.1 all were accepted and must become needs_review;
      // 05.1 is in drafting (not accepted, so stays drafting);
      // 01.* (upstream) and 03.* (parallel branch) stay accepted!
      expect(cascade.transitionedStepCodes).toEqual(["02.1", "02.2", "02.3", "04.1"]);
      const stateByCode = Object.fromEntries(cascade.steps.map((s) => [s.brainStepCode, s.state]));
      expect(stateByCode["01.3"]).toBe("accepted");
      expect(stateByCode["03.1"]).toBe("accepted");
      expect(stateByCode["03.3"]).toBe("accepted");
      expect(stateByCode["02.1"]).toBe("needs_review");
      expect(stateByCode["04.1"]).toBe("needs_review");
      expect(stateByCode["05.1"]).toBe("drafting");
    });
  });

  describe("10-Phase x 3-Step DAG presets (AT-11), Human-only 09.2/09.3 guard (AT-16), 8 actions, 6 records & AT-20 sanitizer", () => {
    it("validates all 4 presets (9, 21, 27, 30 steps) and blocks removing 04.* while keeping 05.* (AT-11)", () => {
      expect(projectBrain.METHOD_PLAN_PRESETS.diagnostic_selection.brainStepCodes).toHaveLength(9);
      expect(projectBrain.METHOD_PLAN_PRESETS.controlled_pilot.brainStepCodes).toHaveLength(21);
      expect(projectBrain.METHOD_PLAN_PRESETS.client_handover.brainStepCodes).toHaveLength(27);
      expect(projectBrain.METHOD_PLAN_PRESETS.full_transformation.brainStepCodes).toHaveLength(30);

      for (const preset of Object.values(projectBrain.METHOD_PLAN_PRESETS)) {
        const result = projectBrain.validateMethodPlanDag(preset.brainStepCodes);
        expect(result.valid, `Preset ${preset.presetKey} must be a valid closed DAG`).toBe(true);
        expect(result.missingUpstreamStepCodes).toEqual([]);
      }

      // AT-11: Remove Phase 04 (04.1, 04.2, 04.3) from controlled_pilot while keeping Phase 05
      const withoutPhase04 = projectBrain.METHOD_PLAN_PRESETS.controlled_pilot.brainStepCodes.filter(
        (code) => !code.startsWith("04."),
      );
      const brokenResult = projectBrain.validateMethodPlanDag(withoutPhase04);
      expect(brokenResult.valid).toBe(false);
      expect(brokenResult.primaryErrorCode).toBe("INVALID_DAG_DEPENDENCY");
      expect(brokenResult.missingUpstreamStepCodes).toEqual(["04.1", "04.2", "04.3"]);
      expect(brokenResult.missingPrerequisitesByStep["05.1"]).toEqual(["04.1", "04.2", "04.3"]);

      // Out-of-order topological input fails validation
      const outOfOrder = projectBrain.validateMethodPlanDag(["01.2", "01.1"]);
      expect(outOfOrder.valid).toBe(false);
      expect(outOfOrder.issues.some((i) => i.kind === "TOPOLOGICAL_ORDER_VIOLATION")).toBe(true);

      // Assignment checks: self-review, missing backup, and ai_assistant role
      const selfReviewPlan = projectBrain.validateMethodPlanDag(
        ["01.1"],
        [
          {
            brainStepCode: "01.1",
            ownerUserId: "u_alice",
            ownerNaturalPersonId: "np_alice",
            ownerRole: "partner_consultant",
            reviewerUserId: "u_alice_alias",
            reviewerNaturalPersonId: "np_alice",
            reviewerRole: "sponsor_business_lead",
            backupOwnerUserId: "u_bob",
            backupRole: "fde",
          },
        ],
      );
      expect(selfReviewPlan.valid).toBe(false);
      expect(selfReviewPlan.primaryErrorCode).toBe("SELF_REVIEW");

      const aiOwnerPlan = projectBrain.validateMethodPlanDag(
        ["01.1"],
        [
          {
            brainStepCode: "01.1",
            ownerUserId: "ai_bot",
            ownerRole: "ai_assistant",
            reviewerUserId: "u_sponsor",
            reviewerRole: "sponsor_business_lead",
            backupOwnerUserId: "u_bob",
            backupRole: "fde",
          },
        ],
      );
      expect(aiOwnerPlan.valid).toBe(false);
      expect(aiOwnerPlan.primaryErrorCode).toBe("HUMAN_ONLY_AI_FORBIDDEN");

      const missingBackupPlan = projectBrain.validateMethodPlanDag(
        ["01.1"],
        [
          {
            brainStepCode: "01.1",
            ownerUserId: "u_alice",
            ownerRole: "partner_consultant",
            reviewerUserId: "u_sponsor",
            reviewerRole: "sponsor_business_lead",
            backupOwnerUserId: null,
          },
        ],
      );
      expect(missingBackupPlan.valid).toBe(false);
      expect(missingBackupPlan.issues.some((i) => i.kind === "MISSING_BACKUP")).toBe(true);
    });

    it("AT-16: enforces strict zero-AI guard on 09.2 and 09.3", () => {
      expect(projectBrain.HUMAN_ONLY_BRAIN_STEP_CODES).toEqual(["09.2", "09.3"]);
      for (const code of projectBrain.BRAIN_STEP_CODES) {
        if (code === "09.2" || code === "09.3") {
          expect(projectBrain.isAiAllowedForBrainStep(code)).toBe(false);
          expect(projectBrain.assertAiPermittedForBrainStep(code)).toMatchObject({
            ok: false,
            errorCode: "HUMAN_ONLY_AI_FORBIDDEN",
            brainStepCode: code,
          });
        } else {
          expect(projectBrain.isAiAllowedForBrainStep(code)).toBe(true);
          expect(projectBrain.assertAiPermittedForBrainStep(code)).toEqual({ ok: true });
        }
      }
    });

    it("derives 8 working actions and 6 client summary records with exact factual received/missing step codes and zero fake percentages", () => {
      const acceptedSet = new Set<projectBrain.BrainStepCode>([
        "01.1", "01.2", "01.3",
        "05.1", "05.2", "05.3",
        "06.1",
        "07.3",
        "09.1", "09.2", "09.3",
      ]);
      const runs = projectBrain.BRAIN_STEP_CODES.map((brainStepCode) => ({
        brainStepCode,
        state: acceptedSet.has(brainStepCode)
          ? ("accepted" as const)
          : brainStepCode === "08.3"
            ? ("needs_review" as const)
            : ("ready" as const),
      }));

      const actions = projectBrain.deriveEightWorkingActions(runs);
      expect(actions).toHaveLength(8);
      expect(actions.find((a) => a.actionKey === "clarify_mandate")?.status).toBe("complete");
      expect(actions.find((a) => a.actionKey === "co_design_human_ai_blueprint")?.status).toBe("complete");

      const records = projectBrain.deriveSixClientSummaryRecords(runs);
      expect(records).toHaveLength(6);
      const byKey = Object.fromEntries(records.map((r) => [r.recordKey, r]));

      // 1. Problem Statement: 01-04 (12 steps; 01.1..01.3 received, 02..04 missing)
      expect(byKey.problem_statement?.receivedStepCodes).toEqual(["01.1", "01.2", "01.3"]);
      expect(byKey.problem_statement?.missingStepCodes).toEqual([
        "02.1", "02.2", "02.3",
        "03.1", "03.2", "03.3",
        "04.1", "04.2", "04.3",
      ]);
      expect(byKey.problem_statement?.status).toBe("partial");

      // 2. Human-AI Service Blueprint: 05 (complete)
      expect(byKey.human_ai_service_blueprint?.receivedStepCodes).toEqual(["05.1", "05.2", "05.3"]);
      expect(byKey.human_ai_service_blueprint?.missingStepCodes).toEqual([]);
      expect(byKey.human_ai_service_blueprint?.status).toBe("complete");

      // 3. Authorization Record: 01.2, 06.1, 08.1-08.2
      expect(byKey.authorization_record?.sourceStepCodes).toEqual(["01.2", "06.1", "08.1", "08.2"]);
      expect(byKey.authorization_record?.receivedStepCodes).toEqual(["01.2", "06.1"]);
      expect(byKey.authorization_record?.missingStepCodes).toEqual(["08.1", "08.2"]);

      // 4. Controlled Trial Record: 06.2-06.3, 07.1-07.2
      expect(byKey.controlled_trial_record?.sourceStepCodes).toEqual(["06.2", "06.3", "07.1", "07.2"]);
      expect(byKey.controlled_trial_record?.receivedStepCodes).toEqual([]);
      expect(byKey.controlled_trial_record?.missingStepCodes).toEqual(["06.2", "06.3", "07.1", "07.2"]);
      expect(byKey.controlled_trial_record?.status).toBe("not_started");

      // 5. Pilot Conclusion: 07.3, 08.3 (08.3 is needs_review)
      expect(byKey.pilot_conclusion?.sourceStepCodes).toEqual(["07.3", "08.3"]);
      expect(byKey.pilot_conclusion?.receivedStepCodes).toEqual(["07.3"]);
      expect(byKey.pilot_conclusion?.missingStepCodes).toEqual(["08.3"]);
      expect(byKey.pilot_conclusion?.needsReviewStepCodes).toEqual(["08.3"]);
      expect(byKey.pilot_conclusion?.status).toBe("needs_review");

      // 6. Client Handover Sheet: 09 + 10 post-handover observation
      expect(byKey.client_handover_sheet?.sourceStepCodes).toEqual([
        "09.1", "09.2", "09.3",
        "10.1", "10.2", "10.3",
      ]);
      expect(byKey.client_handover_sheet?.receivedStepCodes).toEqual(["09.1", "09.2", "09.3"]);
      expect(byKey.client_handover_sheet?.postHandoverObservationMissingStepCodes).toEqual([
        "10.1", "10.2", "10.3",
      ]);

      // Zero fake readiness percentages anywhere on actions or summary records
      for (const obj of [...actions, ...records]) {
        for (const key of Object.keys(obj)) {
          expect(key).not.toMatch(/percent|percentage|ratio|readinessScore/i);
        }
      }
    });

    it("AT-20: strips all members, accounts, private drafts, evidence, approvals, and progress when exporting a blank method template", () => {
      const secretMarkers = [
        "secret_org_beichen",
        "secret_client_account_8899",
        "user_secret_alice",
        "user_secret_sponsor",
        "private_draft_salary_note",
        "confidential_customer_excerpt",
        "approval_receipt_9911",
      ];

      const blank = projectBrain.exportBlankMethodTemplate({
        projectId: "proj_secret_001",
        orgId: "secret_org_beichen",
        clientAccountId: "secret_client_account_8899",
        industryPackCode: "S00",
        presetKey: "diagnostic_selection",
        title: { zh: "通用诊断模板", en: "Universal Diagnostic Template" },
        defaultBoundary: "joint_project_room",
        selectedStepCodes: ["04.1", "01.1", "02.1"],
        boardSheetCount: 2,
        assignments: [
          {
            brainStepCode: "01.1",
            ownerRole: "partner_consultant",
            reviewerRole: "sponsor_business_lead",
            backupRole: "fde",
            ownerUserId: "user_secret_alice",
            reviewerUserId: "user_secret_sponsor",
            backupOwnerUserId: "user_secret_alice",
          },
        ],
        members: [{ userId: "user_secret_alice", email: "alice@secret.example" }],
        accounts: [{ accountId: "secret_client_account_8899" }],
        approvals: [{ receipt: "approval_receipt_9911" }],
        evidenceRefs: [
          {
            sourceKind: "chat_message",
            assetId: "asset_secret",
            assetRev: 1,
            spanLocator: "msg:1",
            sha256Checksum: "b".repeat(64),
            excerptPreview: "confidential_customer_excerpt",
            revokedAt: null,
          },
        ],
        notes: [
          {
            id: "n1",
            boardId: "b1",
            projectId: "proj_secret_001",
            kind: "idea",
            title: "private_draft_salary_note",
            preview: "private_draft_salary_note",
            body: "private_draft_salary_note",
            x: 100,
            y: 100,
            width: 309,
            height: 231,
            rotationDeg: 0,
            sheetIndex: 0,
            authorId: "user_secret_alice",
            authorDisplayName: "Alice Secret",
            visibility: "private_draft",
            rev: 1,
            archivedAt: null,
            evidenceRefs: [],
            sourceRevLinks: [],
            voteUserIds: ["user_secret_sponsor"],
            commentCount: 0,
            openBlockingObjectionCount: 0,
            createdAt: "2026-12-16T10:00:00.000Z",
            updatedAt: "2026-12-16T10:00:00.000Z",
          },
        ],
      });

      expect(blank.selectedStepCodes).toEqual(["01.1", "02.1", "04.1"]);
      expect(blank.roleSlots).toHaveLength(3);
      const serialized = JSON.stringify(blank);
      for (const secret of secretMarkers) {
        expect(serialized).not.toContain(secret);
      }
    });
  });

  describe("Universal 30-Step Method Library S00 (S00-01.1 through S00-10.3)", () => {
    it("contains all 30 universal bilingual steps with symmetric DAG wiring and zero-AI hard gates on 09.2 & 09.3", () => {
      expect(projectBrainS00.S00_STEP_CONTRACTS).toHaveLength(30);
      const report = projectBrainS00.verifyIndustryMethodPackIntegrity(projectBrainS00.S00_METHOD_PACK);
      expect(report).toEqual({
        valid: true,
        stepCount: 30,
        humanOnlyZeroAiVerified: true,
        violations: [],
      });

      // Verify Phase 01 title = 明确委托 and Phase 10 title = 复盘价值
      expect(projectBrainS00.getS00StepContract("01.1").phaseTitle.zh).toBe("明确委托");
      expect(projectBrainS00.getS00StepContract("10.3").phaseTitle.zh).toBe("复盘价值");

      // Verify 05.1 requires both 03.3 and 04.3, and 07.1 requires both 02.3 and 06.3
      expect(projectBrainS00.getS00StepContract("05.1").requiredUpstreamStepCodes).toEqual([
        "03.3",
        "04.3",
      ]);
      expect(projectBrainS00.getS00StepContract("07.1").requiredUpstreamStepCodes).toEqual([
        "02.3",
        "06.3",
      ]);

      // Verify 09.2 and 09.3 forbid all AI modes
      for (const humanOnlyCode of ["09.2", "09.3"] as const) {
        const contract = projectBrainS00.getS00StepContract(humanOnlyCode);
        expect(contract.aiPermittedMode).toBe("none");
        expect(contract.collaboratorRoles).not.toContain("ai_assistant");
        for (const mode of projectBrain.AiRunMode.options) {
          expect(projectBrainS00.canExecuteAiModeOnStepContract(contract, mode)).toBe(false);
        }
      }

      // Preset projection over S00 returns exact 9, 21, 27, 30 contracts
      expect(projectBrainS00.listS00StepContractsForPreset("diagnostic_selection")).toHaveLength(9);
      expect(projectBrainS00.listS00StepContractsForPreset("controlled_pilot")).toHaveLength(21);
      expect(projectBrainS00.listS00StepContractsForPreset("client_handover")).toHaveLength(27);
      expect(projectBrainS00.listS00StepContractsForPreset("full_transformation")).toHaveLength(30);
    });
  });
});
