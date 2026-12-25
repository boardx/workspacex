import {
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from "@nestjs/common";
import * as C from "@repo/contracts/ai-catalog-admin";
import { WorkSkillStableId } from "@repo/contracts/work-skill-meta";
import type { z } from "zod";
import type { DatabasePort } from "../ports/database.port";
import type { IdentityRepository } from "../identity/ports";
import { PLATFORM_ORG_ID, isOrgId, toOrgId } from "../../domain/org-id";
import { assertPrincipal, type Principal } from "../../domain/principal";
import type { AiCatalogStorage } from "./storage-port";
export const AI_CATALOG_ADMIN_SERVICE = Symbol("AI_CATALOG_ADMIN_SERVICE");
function catalogOffset(cursor?: string): number {
  if (!cursor) return 0;
  try {
    const { offset } = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error();
    return offset;
  } catch {
    throw new ConflictException("INVALID_CURSOR");
  }
}

function catalogPage<T>(rows: T[], limit: number, offset: number) {
  return {
    entries: rows.slice(0, limit),
    nextCursor: rows.length > limit
      ? Buffer.from(JSON.stringify({ offset: offset + limit })).toString("base64url")
      : null,
  };
}

/** Authorization and catalog orchestration; SQL lives behind the named storage port. */
export class AiCatalogAdminService {
  constructor(
    private readonly storage: AiCatalogStorage,
    private readonly db: DatabasePort,
    private readonly identities: IdentityRepository,
  ) {}
  private async transaction<T>(
    orgId: string,
    fn: (
      s: import("../../application/ports/database.port").TenantSession,
    ) => Promise<T>,
  ): Promise<T> {
    if (!isOrgId(orgId)) throw new NotFoundException();
    try {
      return await this.db.withTenant(toOrgId(orgId), async (session) => {
        if (!(await this.storage.catalogTargetExists(session, orgId)))
          throw new NotFoundException();
        return fn(session);
      });
    } catch (error) {
      const candidate = error as { message?: string; code?: string };
      const code = C.ErrorCode.safeParse(candidate.message);
      if (code.success) {
        if (code.data.includes("NOT_FOUND"))
          throw new NotFoundException({ reasonCode: code.data });
        throw new ConflictException({ reasonCode: code.data });
      }
      if (candidate.code === "23505")
        throw new ConflictException({ reasonCode: "CATALOG_NAME_CONFLICT" });
      if (candidate.code === "P0001")
        throw new ConflictException({ reasonCode: "CATALOG_PUBLISH_REJECTED" });
      throw error;
    }
  }
  private async orgMember(p: Principal, orgId: string, write = false) {
    assertPrincipal(p);
    if (p.orgId !== orgId) throw new NotFoundException();
    const m = await this.identities.findOrgMembership(p.userId, toOrgId(orgId));
    if (!m) throw new NotFoundException();
    if (write && m.orgRole !== "admin") throw new ForbiddenException();
  }
  async authorizeAuthoring(p: Principal, orgId: string) {
    if (orgId === PLATFORM_ORG_ID || !isOrgId(orgId))
      throw new NotFoundException();
    await this.orgMember(p, orgId, true);
  }
  async list(p: Principal, raw: Record<string, unknown>) {
    assertPrincipal(p);
    const q = C.PlatformList.parse(raw);
    return this.listPage(p, q.orgId ?? PLATFORM_ORG_ID, q);
  }
  async organizationList(
    p: Principal, orgId: string, query: z.infer<typeof C.OrganizationList>,
  ) {
    await this.authorizeAuthoring(p, orgId);
    return this.listPage(p, orgId, query);
  }
  private async listPage(
    p: Principal, orgId: string,
    q: z.infer<typeof C.PlatformList> | z.infer<typeof C.OrganizationList>,
  ) {
    const offset = catalogOffset(q.cursor);
    const rows = await this.transaction(orgId, async (s) => {
      await this.storage.catalogSetActor(s, p.userId);
      return this.storage.catalogEntries(
        s, orgId, q.kind, q.limit + 1, offset, undefined, undefined, q.view,
      );
    });
    return C.Page.parse(catalogPage(rows, q.limit, offset));
  }
  async detail(
    orgId: string,
    raw: string,
    id: string,
    query: z.infer<typeof C.operations.detail.in> = {},
    actor?: string,
  ) {
    return this.transaction(orgId, async (s) => {
      if (actor) await this.storage.catalogSetActor(s, actor);
      const kind = C.Kind.parse(raw);
      const row = (
        await this.storage.catalogEntries(
          s,
          orgId,
          kind,
          1,
          0,
          id,
          query.entityType ?? kind,
        )
      )[0];
      if (!row) throw new NotFoundException();
      return C.Detail.parse({
        entry: row,
        definition: await this.storage.catalogDefinition(s, orgId, row),
      });
    });
  }
  async create(p: Principal, orgId: string, body: z.infer<typeof C.Write>) {
    return this.transaction(orgId, async (s) => {
      await this.storage.catalogSetActor(s, p.userId);
      const out = await this.storage.catalogWrite(s, orgId, p.userId, body);
      await this.storage.catalogAudit(
        s,
        orgId,
        p.userId,
        "create",
        body.kind,
        out.id,
      );
      if (orgId === PLATFORM_ORG_ID)
        await this.storage.catalogMarkManaged(s, body.kind, out.id);
      return (
        await this.storage.catalogEntries(
          s,
          orgId,
          body.kind,
          1,
          0,
          out.id,
          body.kind,
        )
      ).find((r) => r.id === out.id);
    });
  }
  async update(
    p: Principal,
    orgId: string,
    kind: string,
    id: string,
    body: z.infer<typeof C.Write>,
  ) {
    if (body.kind !== kind) throw new NotFoundException();
    return this.transaction(orgId, async (s) => {
      await this.storage.catalogSetActor(s, p.userId);
      await this.storage.catalogRequireAuthor(s, orgId, kind, id, p.userId);
      await this.storage.catalogWrite(s, orgId, p.userId, body, id);
      await this.storage.catalogAudit(
        s,
        orgId,
        p.userId,
        "update",
        body.kind,
        id,
      );
      return (
        await this.storage.catalogEntries(
          s,
          orgId,
          body.kind,
          1,
          0,
          id,
          body.kind,
        )
      ).find((r) => r.id === id);
    });
  }
  async publish(
    p: Principal,
    orgId: string,
    raw: string,
    id: string,
    input?: z.infer<typeof C.Publish>,
  ) {
    const kind = C.Kind.parse(raw);
    const audience =
      input?.audience ?? (orgId === PLATFORM_ORG_ID ? "all" : "internal");
    if (audience === "organizations") {
      if (orgId !== PLATFORM_ORG_ID) throw new ForbiddenException();
      for (const target of new Set(input?.targetOrgIds)) {
        if (target === PLATFORM_ORG_ID || !isOrgId(target))
          throw new NotFoundException();
        const exists = await this.db.withTenant(target, (s) =>
          this.storage.catalogTargetExists(s, target),
        );
        if (!exists) throw new NotFoundException();
      }
    }
    return this.transaction(orgId, async (s) => {
      await this.storage.catalogSetActor(s, p.userId);
      await this.storage.catalogRequireAuthor(s, orgId, kind, id, p.userId);
      const out = await this.storage.catalogPublish(
        s,
        orgId,
        p.userId,
        kind,
        id,
      );
      await this.storage.catalogAudit(s, orgId, p.userId, "publish", kind, id);
      if (orgId !== PLATFORM_ORG_ID && audience === "all") {
        const row = (
          await this.storage.catalogEntries(s, orgId, kind, 1, 0, id, kind)
        )[0];
        if (!row) throw new NotFoundException();
        const definition = C.Write.parse(
          await this.storage.catalogDefinition(s, orgId, row),
        );
        await this.storage.catalogSubmit(
          s,
          orgId,
          kind,
          id,
          out.versionId,
          p.userId,
          definition,
        );
      } else {
        if (orgId === PLATFORM_ORG_ID)
          await this.storage.catalogMarkManaged(s, kind, id);
        await this.storage.catalogMarkPublished(
          s,
          kind,
          id,
          out.versionId,
          p.userId,
          orgId,
          audience,
          input?.targetOrgIds,
        );
      }
      return (
        await this.storage.catalogEntries(s, orgId, kind, 1, 0, id, kind)
      ).find((r) => r.id === id);
    });
  }
  async reviews(query: z.infer<typeof C.operations.reviews.in> = {}) {
    if ("kind" in query) {
      const offset = catalogOffset(query.cursor);
      return this.transaction(PLATFORM_ORG_ID, async (s) => {
        const { entries, counts } = await this.storage.catalogSkillReviews(s, query, offset);
        return C.SkillReviewPage.parse({ ...catalogPage(entries, query.limit, offset), counts });
      });
    }
    // Older clients request the unpaged Agent/Skill queue without any query parameters.
    return this.transaction(PLATFORM_ORG_ID, async (s) => ({
      entries: await this.storage.catalogReviews(s),
    }));
  }
  async review(
    p: Principal,
    id: string,
    decision: z.infer<typeof C.ReviewDecision>,
  ) {
    return this.transaction(PLATFORM_ORG_ID, async (s) => {
      const row = await this.storage.catalogDecide(s, id, p.userId, decision);
      if (decision.decision === "approve")
        await this.storage.catalogMarkPublished(
          s,
          row.kind,
          row.entityId,
          row.versionId,
          p.userId,
          PLATFORM_ORG_ID,
          "all",
        );
      return row;
    });
  }
  async disable(p: Principal, orgId: string, raw: string, id: string) {
    const kind = C.Kind.parse(raw);
    return this.transaction(orgId, async (s) => {
      await this.storage.catalogSetActor(s, p.userId);
      await this.storage.catalogRequireAuthor(s, orgId, kind, id, p.userId);
      await this.storage.catalogDisable(s, orgId, kind, id);
      await this.storage.catalogAudit(s, orgId, p.userId, "disable", kind, id);
      return (
        await this.storage.catalogEntries(s, orgId, kind, 1, 0, id, kind)
      ).find((r) => r.id === id);
    });
  }
  async publicList(p: Principal, orgId: string, raw: Record<string, unknown>) {
    await this.orgMember(p, orgId);
    const q = C.List.omit({ orgId: true }).parse({
      ...raw,
      limit: raw.limit ? Number(raw.limit) : 50,
    });
    const offset = q.cursor ? Number(q.cursor) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw new ConflictException("INVALID_CURSOR");
    const rows = await this.transaction(orgId, (s) =>
      this.storage.catalogPublications(s, q.kind, q.limit + 1, offset),
    );
    const entries = rows.slice(0, q.limit).map((row) => {
      const workSkillId = WorkSkillStableId.safeParse(row.work_skill_id);
      return C.Entry.parse({
        orgId: null,
        id: row.entity_id,
        kind: q.kind,
        entityType: q.kind,
        name: row.name,
        description: row.description,
        avatarUrl: null,
        versionId: row.version_id,
        scope: "public",
        published: true,
        enabled: row.enabled,
        tenantEnabled: row.tenant_enabled,
        tenantDisabled: row.tenant_disabled,
        ...(workSkillId.success ? { workSkillId: workSkillId.data } : {}),
      });
    });
    return C.Page.parse({
      entries,
      nextCursor: rows.length > q.limit ? String(offset + q.limit) : null,
    });
  }
  async enable(p: Principal, orgId: string, body: z.infer<typeof C.Enable>) {
    await this.orgMember(p, orgId, true);
    return this.transaction(orgId, async (s) => {
      await this.storage.catalogLockOrganization(s, orgId);
      const receipt = await this.storage.catalogIdempotency(
        s,
        orgId,
        body.idempotencyKey,
      );
      if (receipt) {
        if (
          receipt.kind !== body.kind ||
          receipt.origin_id !== body.id ||
          receipt.origin_version_id !== body.versionId
        )
          throw new ConflictException();
        return C.EnableResult.parse({
          kind: receipt.kind,
          id: receipt.local_id,
          versionId: receipt.local_version_id,
          originId: receipt.origin_id,
          originVersionId: receipt.origin_version_id,
        });
      }
      if (
        !(await this.storage.catalogPublicationExists(
          s,
          body.kind,
          body.id,
          body.versionId,
        ))
      )
        throw new NotFoundException();
      const old = await this.storage.catalogFindEnablement(
        s,
        orgId,
        body.idempotencyKey,
        body.kind,
        body.id,
        body.versionId,
      );
      const id = old?.local_id ?? body.id;
      const version = old?.local_version_id ?? body.versionId;
      await this.storage.catalogClearEnablement(s, orgId, body.kind, body.id);
      await this.storage.catalogRecordEnablement(
        s,
        orgId,
        body.kind,
        body.id,
        body.versionId,
        id,
        version,
        p.userId,
        body.idempotencyKey,
      );
      if (body.kind === "agent") {
        const dependencies = await this.storage.catalogMissingAgentSkills(
          s,
          body.id,
          body.versionId,
        );
        if (dependencies.unsatisfied)
          throw new ConflictException({
            reasonCode: "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION",
            missingSkills: dependencies.missing,
          });
      }
      await this.storage.catalogAudit(
        s,
        orgId,
        p.userId,
        "enable",
        body.kind,
        id,
      );
      return C.EnableResult.parse({
        kind: body.kind,
        id,
        versionId: version,
        originId: body.id,
        originVersionId: body.versionId,
      });
    });
  }
  async disableTenant(
    p: Principal,
    orgId: string,
    body: z.infer<typeof C.DisableTenant>,
  ) {
    await this.orgMember(p, orgId, true);
    return this.transaction(orgId, async (s) => {
      await this.storage.catalogLockOrganization(s, orgId);
      const disabled = await this.storage.catalogClearEnablement(
        s,
        orgId,
        body.kind,
        body.id,
      );
      if (disabled)
        await this.storage.catalogAudit(
          s,
          orgId,
          p.userId,
          "disable",
          body.kind,
          body.id,
        );
      return { disabled };
    });
  }
}
