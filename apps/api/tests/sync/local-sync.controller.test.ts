import { describe, expect, it } from "vitest";
import { LocalSyncController } from "../../src/interface/controllers/local-sync.controller";
import type { Principal } from "../../src/domain/principal";

describe("LocalSyncController (POST /sync/claim-local-bundle)", () => {
  const principal = {
    userId: "user-1",
    orgId: "org-1",
    orgRole: "admin",
  } as unknown as Principal;

  it("accepts new offline operations and deduplicates repeated clientOpId idempotently", async () => {
    const controller = new LocalSyncController();
    const payload = {
      guestDeviceId: "wsx-dev-macbook-1",
      targetOrgId: "org-1",
      entries: [
        {
          clientOpId: "op-claim-1001",
          entityKind: "whiteboard_snapshot" as const,
          entityId: "board-1",
          operation: "upsert" as const,
          conflictPolicy: "crdt-merge" as const,
          baseVersion: null,
          payload: { title: "离线白板" },
          createdAt: new Date().toISOString(),
        },
        {
          clientOpId: "op-claim-1002",
          entityKind: "chat_message" as const,
          entityId: "msg-1",
          operation: "append" as const,
          conflictPolicy: "append-only" as const,
          baseVersion: null,
          payload: { text: "飞行模式消息" },
          createdAt: new Date().toISOString(),
        },
      ],
    };

    const first = await controller.claimLocalBundle(principal, payload);
    expect(first.ok).toBe(true);
    expect(first.acceptedOpIds).toEqual(["op-claim-1001", "op-claim-1002"]);
    expect(first.skippedDuplicateOpIds).toEqual([]);

    // Retry same bundle — must be 100% idempotent
    const second = await controller.claimLocalBundle(principal, payload);
    expect(second.ok).toBe(true);
    expect(second.acceptedOpIds).toEqual([]);
    expect(second.skippedDuplicateOpIds).toEqual(["op-claim-1001", "op-claim-1002"]);

    const status = await controller.claimStatus(principal, "org-1");
    expect(status.claimedCount).toBe(2);
    expect(status.deviceCount).toBe(1);
    expect(status.lastSyncedAt).not.toBeNull();
  });
});
