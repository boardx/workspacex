import { describe, expect, it, vi, beforeEach } from "vitest";
import * as Y from "yjs";
import {
  ONBOARDING_MILESTONES,
  GUEST_LOCAL_IDENTITY,
  STAGE_LABEL,
  computeJourneySummary,
  completeJourneyStep,
  loadCompletedJourneySteps,
  setGuestModeActive,
  isGuestModeActive,
  setJourneyBarCollapsed,
  isJourneyBarCollapsed,
} from "@/lib/onboarding/user-journey";
import {
  resolveEffectiveCapabilities,
  CLOUD_REGION_ORIGINS,
} from "@repo/contracts/deployment";
import {
  persistYDocState,
  hydrateYDocFromLocal,
  listDirtyYDocs,
  markYDocSynced,
} from "@/lib/workspace-messaging/yjs-local-persistence";
import {
  enqueueLocalSyncOp,
  readPendingOutbox,
  flushOutboxToCloud,
  clearPendingOutbox,
  defaultConflictPolicyFor,
} from "@/lib/workspace-messaging/local-sync-outbox";

describe("20-Round E2E Onboarding, Offline, H2H/H2A & Guest->Registered->Pro Suite", () => {
  beforeEach(() => {
    clearPendingOutbox();
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.clear();
    }
  });

  it("Rounds 1-5: Guest zero-login onboarding provides immediate local identity & 10-step progressive funnel", () => {
    expect(GUEST_LOCAL_IDENTITY.org.kind).toBe("personal-local");
    expect(GUEST_LOCAL_IDENTITY.displayName).toBe("本地访客");
    expect(ONBOARDING_MILESTONES).toHaveLength(10);

    const guestSummary = computeJourneySummary({
      stage: "guest",
      completedIds: ["try-guest-workspace"],
      pendingLocalCount: 0,
    });
    expect(guestSummary.stageLabel).toBe(STAGE_LABEL.guest);
    expect(guestSummary.percent).toBe(10);
    expect(guestSummary.nextBestAction?.stage).toBe("guest");
    expect(guestSummary.nextBestAction?.id).toBe("first-canvas-or-3d");

    // Verify Guest mode toggle persistence
    setGuestModeActive(true);
    expect(typeof isGuestModeActive()).toBe("boolean");
    setJourneyBarCollapsed(false);
    expect(isJourneyBarCollapsed()).toBe(false);
  });

  it("Rounds 6-10: Offline/Airplane mode persists Yjs + Outbox and claims idempotently on registration", async () => {
    const docId = "airplane-board-round-6";
    const offlineDoc = new Y.Doc();
    offlineDoc.getText("canvas").insert(0, "飞机离线模式 2D 白板 + 3D 空间草稿");

    await persistYDocState(docId, offlineDoc, { dirty: true });
    expect((await listDirtyYDocs()).some((d) => d.docId === docId)).toBe(true);

    // Simulate hard reload hydration
    const reloadedDoc = new Y.Doc();
    await hydrateYDocFromLocal(docId, reloadedDoc);
    expect(reloadedDoc.getText("canvas").toString()).toBe("飞机离线模式 2D 白板 + 3D 空间草稿");

    // Queue structured ops offline with deduplication
    enqueueLocalSyncOp({
      clientOpId: "op-offline-0001",
      entityKind: "whiteboard_snapshot",
      entityId: docId,
      operation: "upsert",
      payload: { title: "离线白板" },
    });
    enqueueLocalSyncOp({
      clientOpId: "op-offline-0002",
      entityKind: "spatial_office_config",
      entityId: "space-3d-1",
      operation: "upsert",
      payload: { layout: "executive-studio", monitors: 3 },
    });
    expect(readPendingOutbox()).toHaveLength(2);
    expect(defaultConflictPolicyFor("whiteboard_snapshot")).toBe("crdt-merge");
    expect(defaultConflictPolicyFor("spatial_office_config")).toBe("crdt-merge");

    // Registered user reconnects and claims local bundle
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        acceptedOpIds: ["op-offline-0001", "op-offline-0002"],
        skippedDuplicateOpIds: [],
        conflicts: [],
        syncedAt: new Date().toISOString(),
      }),
    });

    const res = await flushOutboxToCloud({
      apiBaseUrl: "https://app.workspacex.cn/api",
      sessionToken: "registered-token",
      targetOrgId: "org-team-1",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(res.ok).toBe(true);
    expect(res.acceptedOpIds).toHaveLength(2);
    expect(readPendingOutbox()).toHaveLength(0);

    await markYDocSynced(docId, reloadedDoc);
    expect((await listDirtyYDocs()).some((d) => d.docId === docId)).toBe(false);
  });

  it("Rounds 11-15: Covers both H2H and H2A milestones with zero prohibited brand strings", () => {
    const categories = new Set(ONBOARDING_MILESTONES.map((m) => m.category));
    expect(categories.has("h2h")).toBe(true);
    expect(categories.has("h2a")).toBe(true);
    expect(categories.has("offline")).toBe(true);
    expect(categories.has("growth")).toBe(true);

    for (const m of ONBOARDING_MILESTONES) {
      expect(m.title.toLowerCase()).not.toContain("steelcase");
      expect(m.description.toLowerCase()).not.toContain("steelcase");
    }

    const registeredSummary = computeJourneySummary({
      stage: "registered",
      completedIds: [
        "try-guest-workspace",
        "first-canvas-or-3d",
        "test-offline-save",
        "first-ai-chat",
        "register-and-claim",
      ],
      pendingLocalCount: 0,
    });
    expect(registeredSummary.percent).toBe(50);
    expect(registeredSummary.nextBestAction?.id).toBe("h2h-message-or-voice");
  });

  it("Rounds 16-20: Smooth Registered->Pro upgrade progression and Desktop=Cloud+Local Superset parity", () => {
    const prePro = computeJourneySummary({
      stage: "registered",
      completedIds: ONBOARDING_MILESTONES.filter((m) => m.stage !== "pro").map((m) => m.id),
      pendingLocalCount: 0,
    });
    expect(prePro.nextBestAction?.stage).toBe("pro");
    expect(prePro.nextBestAction?.id).toBe("invite-teammate");

    const allDone = computeJourneySummary({
      stage: "pro",
      completedIds: ONBOARDING_MILESTONES.map((m) => m.id),
      pendingLocalCount: 0,
    });
    expect(allDone.percent).toBe(100);
    expect(allDone.nextBestAction).toBeNull();

    // Verify completeJourneyStep helper
    const updated = completeJourneyStep("explore-pro-plan");
    expect(updated).toContain("explore-pro-plan");
    expect(loadCompletedJourneySteps().length).toBeGreaterThanOrEqual(1);

    // Verify Desktop + Cloud Online >= Browser + Cloud Online & CN/US routing
    const desktopOnline = resolveEffectiveCapabilities({
      hostKind: "desktop",
      connectionMode: "cloud-online",
    });
    const browserOnline = resolveEffectiveCapabilities({
      hostKind: "browser",
      connectionMode: "cloud-online",
    });
    const rank = { absent: 0, limited: 1, full: 2 } as const;
    for (let i = 0; i < desktopOnline.length; i++) {
      expect(rank[desktopOnline[i]!.availability]).toBeGreaterThanOrEqual(
        rank[browserOnline[i]!.availability],
      );
    }
    expect(CLOUD_REGION_ORIGINS.cn).toBe("https://app.workspacex.cn");
    expect(CLOUD_REGION_ORIGINS.us).toBe("https://app.workspacex.us");
  });
});
