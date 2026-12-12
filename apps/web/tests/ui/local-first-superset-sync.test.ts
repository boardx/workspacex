import { describe, expect, it, vi, beforeEach } from "vitest";
import * as Y from "yjs";
import {
  resolveEffectiveCapabilities,
  CLOUD_REGION_ORIGINS,
  CONNECTION_MODE_LABEL,
} from "@repo/contracts/deployment";
import {
  ClaimLocalBundleRequest,
  ClaimLocalBundleResponse,
  LocalSyncOutboxEntry,
} from "@repo/contracts/local-sync";
import {
  persistYDocState,
  hydrateYDocFromLocal,
  listDirtyYDocs,
  markYDocSynced,
} from "@/lib/workspace-messaging/yjs-local-persistence";
import {
  enqueueLocalSyncOp,
  readPendingOutbox,
  buildGuestClaimBundle,
  flushOutboxToCloud,
  clearPendingOutbox,
  defaultConflictPolicyFor,
} from "@/lib/workspace-messaging/local-sync-outbox";

describe("Phase A: Desktop Superset & Orthogonal Connection Mode", () => {
  it("desktop + cloud-online is a strict superset of browser + cloud-online and desktop + guest-offline", () => {
    const rank = { absent: 0, limited: 1, full: 2 } as const;
    const desktopOnline = resolveEffectiveCapabilities({
      hostKind: "desktop",
      connectionMode: "cloud-online",
    });
    const browserOnline = resolveEffectiveCapabilities({
      hostKind: "browser",
      connectionMode: "cloud-online",
    });
    const desktopGuest = resolveEffectiveCapabilities({
      hostKind: "desktop",
      connectionMode: "guest-offline",
    });

    expect(desktopOnline.length).toBeGreaterThan(0);
    expect(desktopOnline.length).toBe(browserOnline.length);

    for (let i = 0; i < desktopOnline.length; i++) {
      const d = desktopOnline[i]!;
      const b = browserOnline[i]!;
      const g = desktopGuest[i]!;
      expect(rank[d.availability]).toBeGreaterThanOrEqual(rank[b.availability]);
      expect(rank[d.availability]).toBeGreaterThanOrEqual(rank[g.availability]);
    }
  });

  it("maps CN and US cloud region origins and labels cleanly", () => {
    expect(CLOUD_REGION_ORIGINS.cn).toBe("https://app.workspacex.cn");
    expect(CLOUD_REGION_ORIGINS.us).toBe("https://app.workspacex.us");
    expect(CONNECTION_MODE_LABEL["guest-offline"]).toBe("免登录本地离线模式");
    expect(CONNECTION_MODE_LABEL["cloud-offline"]).toContain("离线");
    expect(CONNECTION_MODE_LABEL["cloud-online"]).toContain("云端");
  });
});

describe("Phase B: Yjs Local-First Persistence", () => {
  const docId = "test-doc-phase-b-1";

  it("persists Y.Doc updates locally, marks dirty, hydrates fresh Y.Doc, and clears dirty on sync", async () => {
    const writer = new Y.Doc();
    writer.getText("notes").insert(0, "飞机离线模式下的本地白板草稿");

    const record = await persistYDocState(docId, writer, { dirty: true });
    expect(record.dirty).toBe(true);
    expect(record.pendingUpdates).toBeGreaterThanOrEqual(1);

    const dirtyList = await listDirtyYDocs();
    expect(dirtyList.some((d) => d.docId === docId)).toBe(true);

    const reader = new Y.Doc();
    const hydrated = await hydrateYDocFromLocal(docId, reader);
    expect(hydrated).not.toBeNull();
    expect(reader.getText("notes").toString()).toBe("飞机离线模式下的本地白板草稿");

    await markYDocSynced(docId, writer);
    const afterSync = await listDirtyYDocs();
    expect(afterSync.some((d) => d.docId === docId)).toBe(false);
  });
});

describe("Phase C: Local Sync Outbox & Guest Bundle Claim Contract", () => {
  beforeEach(() => {
    clearPendingOutbox();
  });

  it("validates outbox entries and deduplicates by clientOpId", () => {
    const entry1 = enqueueLocalSyncOp({
      clientOpId: "op-12345678",
      entityKind: "whiteboard_snapshot",
      entityId: "board-local-1",
      operation: "upsert",
      payload: { title: "离线白板" },
    });
    const entry2 = enqueueLocalSyncOp({
      clientOpId: "op-12345678",
      entityKind: "whiteboard_snapshot",
      entityId: "board-local-1",
      operation: "upsert",
      payload: { title: "离线白板" },
    });

    expect(LocalSyncOutboxEntry.safeParse(entry1).success).toBe(true);
    expect(entry2.clientOpId).toBe(entry1.clientOpId);
    expect(readPendingOutbox()).toHaveLength(1);
    expect(defaultConflictPolicyFor("whiteboard_snapshot")).toBe("crdt-merge");
    expect(defaultConflictPolicyFor("spatial_office_config")).toBe("crdt-merge");
    expect(defaultConflictPolicyFor("chat_message")).toBe("append-only");
    expect(defaultConflictPolicyFor("project")).toBe("lww-with-copy");
  });

  it("builds a valid ClaimLocalBundleRequest and flushes to cloud idempotently", async () => {
    enqueueLocalSyncOp({
      clientOpId: "op-claim-1234",
      entityKind: "chat_message",
      entityId: "msg-local-1",
      operation: "append",
      payload: { body: "飞行模式写下的想法" },
    });

    const bundle = buildGuestClaimBundle("org-target-1");
    expect(ClaimLocalBundleRequest.safeParse(bundle).success).toBe(true);
    expect(bundle.entries).toHaveLength(1);
    expect(bundle.targetOrgId).toBe("org-target-1");

    const mockResponse = {
      ok: true,
      acceptedOpIds: ["op-claim-1234"],
      skippedDuplicateOpIds: [],
      conflicts: [],
      syncedAt: new Date().toISOString(),
    };
    expect(ClaimLocalBundleResponse.safeParse(mockResponse).success).toBe(true);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResponse,
    });

    const res = await flushOutboxToCloud({
      apiBaseUrl: "https://app.workspacex.cn/api",
      sessionToken: "tok-test",
      targetOrgId: "org-target-1",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.acceptedOpIds).toEqual(["op-claim-1234"]);
    expect(readPendingOutbox()).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
