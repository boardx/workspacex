/**
 * `PlatformAdminRepository` -- sole port for the persisted "platform admin" roster (`platform-admin-role` delta).
 * Separate from `PlatformMemberRepository` (read-only roster aggregation): this port is the only **write**
 * surface in this delta, recording only "who was granted this role" without touching org memberships.
 */
export interface PlatformAdminRepository {
  isPlatformAdmin(userId: string): Promise<boolean>;
  /** Batch lookup: avoids per-row queries when `listPlatformMembers` flags each row in the roster. */
  listAdminUserIds(): Promise<ReadonlySet<string>>;
  /** Idempotent: granting again to an existing admin does not error or create a second row. */
  grant(userId: string, grantedBy: string): Promise<void>;
  /** Idempotent: revoking from someone who is not an admin does not error. */
  revoke(userId: string): Promise<void>;
}

export const PLATFORM_ADMIN_REPOSITORY = Symbol("PlatformAdminRepository");
