import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";

/**
 * 把一条已开的租户会话包装成 `DatabasePort`：`withTenant(同一个组织)` 直接在这条会话上跑，
 * 不开新事务、不重设 `app.current_org`。组织不一致一律抛——跨租户读永远不该经过这里。
 */
export function sessionBoundDatabase(session: TenantSession, orgId: OrgId): DatabasePort {
  return {
    async withTenant<T>(requested: OrgId, fn: (s: TenantSession) => Promise<T>): Promise<T> {
      if (requested !== orgId) throw new Error("session-bound database: tenant mismatch");
      return fn(session);
    },
    async withoutTenant<T>(): Promise<T> {
      throw new Error("session-bound database: global reads are not allowed");
    },
    async close(): Promise<void> {
      /* 会话归调用方所有 */
    },
  };
}
