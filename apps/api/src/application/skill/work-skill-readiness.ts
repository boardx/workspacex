/**
 * Phase 20 WS04 —— `getWorkSkillReadiness` 用例（契约 `work-skill-meta` UC-6；R3.8，A4/E5/E6，R5）。
 *
 * 读 = 本组织成员（非成员/跨组织/不存在 → NotFound）。授权读取失败不抛 5xx：降级为 overall=unknown（E5）。
 * grantHref 仅管理员可见，且只在非 satisfied 项上给出（R5）。结果不写缓存（R7 / I-11）。
 */
import type { IdentityRepository } from "../identity/ports";
import type { OrgId } from "../../domain/org-id";
import { isRegisteredCapabilityCategory } from "../../domain/skill/capability-category-registry";
import {
  computeSkillReadiness,
  type OrgToolCapabilityGrant,
  type OrgToolCapabilityGrantDetail,
  type ReadinessItem,
  type ToolGrantSnapshot,
  type ToolGrantState,
} from "../../domain/skill/work-skill-readiness";
import {
  WorkSkillCatalogAdminRequiredError,
  WorkSkillCatalogNotFoundError,
  type WorkSkillCatalogRepository,
} from "./work-skill-catalog";

export const TOOL_GRANT_READER = Symbol("ToolGrantReader");
export const ORG_TOOL_CAPABILITY_GRANT_STORE = Symbol("OrgToolCapabilityGrantStore");

/** 本组织工具 × 能力分类 × 授权快照（ADR-120 分类打标落地前由最小表承载）。 */
export interface ToolGrantReader {
  listForOrg(orgId: OrgId): Promise<readonly OrgToolCapabilityGrant[]>;
}

export interface OrgToolCapabilityGrantStore extends ToolGrantReader {
  listDetailedForOrg(orgId: OrgId, category?: string): Promise<readonly OrgToolCapabilityGrantDetail[]>;
  upsertGrant(input: {
    readonly orgId: OrgId;
    readonly category: string;
    readonly toolRef: string;
    readonly enabled: boolean;
    readonly grantState: ToolGrantState;
    readonly actorId: string;
  }): Promise<OrgToolCapabilityGrantDetail>;
  deleteGrant(input: {
    readonly orgId: OrgId;
    readonly category: string;
    readonly toolRef: string;
  }): Promise<boolean>;
}

export class WorkSkillCapabilityUnregisteredError extends Error {
  constructor(readonly category: string) {
    super(`unregistered capability category: ${category}`);
  }
}

export interface OrgToolCapabilityGrantAdminDeps {
  readonly identities: IdentityRepository;
  readonly grantStore: OrgToolCapabilityGrantStore;
}

async function requireOrgAdminForToolGrants(
  identities: IdentityRepository,
  actorId: string,
  orgId: OrgId,
): Promise<void> {
  const membership = await identities.findOrgMembership(actorId, orgId);
  if (!membership) throw new WorkSkillCatalogNotFoundError();
  if (membership.orgRole !== "admin") throw new WorkSkillCatalogAdminRequiredError();
}

export async function listOrgToolCapabilityGrants(
  deps: OrgToolCapabilityGrantAdminDeps,
  input: { readonly actorId: string; readonly orgId: OrgId; readonly category?: string },
): Promise<{ readonly items: readonly OrgToolCapabilityGrantDetail[] }> {
  await requireOrgAdminForToolGrants(deps.identities, input.actorId, input.orgId);
  if (input.category !== undefined && !isRegisteredCapabilityCategory(input.category)) {
    throw new WorkSkillCapabilityUnregisteredError(input.category);
  }
  const items = await deps.grantStore.listDetailedForOrg(input.orgId, input.category);
  return { items };
}

export async function upsertOrgToolCapabilityGrant(
  deps: OrgToolCapabilityGrantAdminDeps,
  input: {
    readonly actorId: string;
    readonly orgId: OrgId;
    readonly category: string;
    readonly toolRef: string;
    readonly enabled: boolean;
    readonly grantState: ToolGrantState;
  },
): Promise<OrgToolCapabilityGrantDetail> {
  await requireOrgAdminForToolGrants(deps.identities, input.actorId, input.orgId);
  if (!isRegisteredCapabilityCategory(input.category)) {
    throw new WorkSkillCapabilityUnregisteredError(input.category);
  }
  return deps.grantStore.upsertGrant({
    orgId: input.orgId,
    category: input.category,
    toolRef: input.toolRef,
    enabled: input.enabled,
    grantState: input.grantState,
    actorId: input.actorId,
  });
}

export async function deleteOrgToolCapabilityGrant(
  deps: OrgToolCapabilityGrantAdminDeps,
  input: {
    readonly actorId: string;
    readonly orgId: OrgId;
    readonly category: string;
    readonly toolRef: string;
  },
): Promise<{ readonly deleted: boolean }> {
  await requireOrgAdminForToolGrants(deps.identities, input.actorId, input.orgId);
  if (!isRegisteredCapabilityCategory(input.category)) {
    throw new WorkSkillCapabilityUnregisteredError(input.category);
  }
  const deleted = await deps.grantStore.deleteGrant({
    orgId: input.orgId,
    category: input.category,
    toolRef: input.toolRef,
  });
  return { deleted };
}

export interface WorkSkillReadinessDeps {
  readonly identities: IdentityRepository;
  readonly catalog: WorkSkillCatalogRepository;
  readonly grants: ToolGrantReader;
  readonly now?: () => Date;
}

export interface WorkSkillReadinessView {
  readonly skillId: string;
  readonly skillVersionId: string;
  readonly overall: "ready" | "not_ready" | "unknown";
  readonly missingRequired: number | null;
  readonly items: ReadonlyArray<ReadinessItem & { readonly grantHref: string | null }>;
  readonly computedAt: string;
}

export const toolGrantHref = (category: string): string => `/admin/tools?capabilityCategory=${encodeURIComponent(category)}`;

export async function getWorkSkillReadiness(
  deps: WorkSkillReadinessDeps,
  input: { readonly actorId: string; readonly orgId: OrgId; readonly skillId: string; readonly versionId?: string },
): Promise<WorkSkillReadinessView> {
  const membership = await deps.identities.findOrgMembership(input.actorId, input.orgId);
  if (!membership) throw new WorkSkillCatalogNotFoundError();
  const row = await deps.catalog.get(input.orgId, input.skillId, input.versionId);
  if (!row) throw new WorkSkillCatalogNotFoundError();

  let snapshot: ToolGrantSnapshot;
  try {
    snapshot = { ok: true, grants: await deps.grants.listForOrg(input.orgId) };
  } catch {
    snapshot = { ok: false };
  }
  const result = computeSkillReadiness(row.manifest.dependencies, snapshot, isRegisteredCapabilityCategory);
  const isAdmin = membership.orgRole === "admin";
  const versionId = input.versionId ?? row.currentVersionId;
  return {
    skillId: row.skillId,
    skillVersionId: versionId,
    overall: result.overall,
    missingRequired: result.missingRequired,
    items: result.items.map((item) => ({
      ...item,
      grantHref: isAdmin && item.state !== "satisfied" && item.reasonCode !== "CATEGORY_UNREGISTERED" ? toolGrantHref(item.category) : null,
    })),
    computedAt: (deps.now?.() ?? new Date()).toISOString(),
  };
}
