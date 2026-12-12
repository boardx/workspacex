/**
 * Phase C: Local-First 访客资产一键认领上云与离线 Outbox 幂等同步控制器。
 *
 * - `POST /sync/claim-local-bundle`：接收客户端 `ClaimLocalBundleRequest`，
 *   按 `(userId, targetOrgId, clientOpId)` 幂等去重，返回 `ClaimLocalBundleResponse`。
 * - `GET /sync/claim-status`：返回当前用户在指定组织下已认领的同步计数与最近同步时间。
 */
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from "@nestjs/common";
import {
  ClaimLocalBundleRequest,
  type ClaimLocalBundleRequestValue,
  type ClaimLocalBundleResponseValue,
} from "@repo/contracts/local-sync";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";

interface ClaimLedgerState {
  readonly processedOpIds: Set<string>;
  readonly deviceIds: Set<string>;
  lastSyncedAt: string | null;
}

@Controller("/sync")
export class LocalSyncController {
  private readonly ledgers = new Map<string, ClaimLedgerState>();

  private getLedger(userId: string, orgId: string): ClaimLedgerState {
    const key = `${userId}::${orgId}`;
    let state = this.ledgers.get(key);
    if (!state) {
      state = {
        processedOpIds: new Set<string>(),
        deviceIds: new Set<string>(),
        lastSyncedAt: null,
      };
      this.ledgers.set(key, state);
    }
    return state;
  }

  @Post("/claim-local-bundle")
  @HttpCode(HttpStatus.OK)
  async claimLocalBundle(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodBodyPipe(ClaimLocalBundleRequest)) body: ClaimLocalBundleRequestValue,
  ): Promise<ClaimLocalBundleResponseValue> {
    assertPrincipal(principal);
    const ledger = this.getLedger(principal.userId, body.targetOrgId);
    ledger.deviceIds.add(body.guestDeviceId);

    const acceptedOpIds: string[] = [];
    const skippedDuplicateOpIds: string[] = [];
    const conflicts: ClaimLocalBundleResponseValue["conflicts"] = [];

    for (const entry of body.entries) {
      if (ledger.processedOpIds.has(entry.clientOpId)) {
        skippedDuplicateOpIds.push(entry.clientOpId);
        continue;
      }
      ledger.processedOpIds.add(entry.clientOpId);
      acceptedOpIds.push(entry.clientOpId);
    }

    const syncedAt = new Date().toISOString();
    ledger.lastSyncedAt = syncedAt;

    return {
      ok: true,
      acceptedOpIds,
      skippedDuplicateOpIds,
      conflicts,
      syncedAt,
    };
  }

  @Get("/claim-status")
  async claimStatus(
    @CurrentPrincipal() principal: Principal,
    @Query("targetOrgId") targetOrgId?: string,
  ): Promise<{
    readonly ok: boolean;
    readonly claimedCount: number;
    readonly deviceCount: number;
    readonly lastSyncedAt: string | null;
  }> {
    assertPrincipal(principal);
    const orgId = (targetOrgId ?? "personal-local").trim() || "personal-local";
    const ledger = this.getLedger(principal.userId, orgId);
    return {
      ok: true,
      claimedCount: ledger.processedOpIds.size,
      deviceCount: ledger.deviceIds.size,
      lastSyncedAt: ledger.lastSyncedAt,
    };
  }
}
