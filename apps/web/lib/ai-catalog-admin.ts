import * as C from "@repo/contracts/ai-catalog-admin";
import type { z } from "zod";
import { apiRequest } from "./api-client";
export type AiCatalogKind = z.infer<typeof C.Kind>;
export type AiCatalogEntry = z.infer<typeof C.Entry>;
export type AiCatalogPage = z.infer<typeof C.Page>;
export type AiCatalogWrite = z.infer<typeof C.Write>;
const orgPath = (path: string, orgId: string) =>
  path.replace(":orgId", encodeURIComponent(orgId));
export async function listPublicAiCatalog(
  orgId: string,
  kind: AiCatalogKind,
  cursor?: string,
): Promise<AiCatalogPage> {
  return C.Page.parse(
    await apiRequest<unknown>(orgPath(C.operations.listPublic.path, orgId), {
      query: { kind, ...(cursor ? { cursor } : {}) },
    }),
  );
}
export async function listPlatformAiCatalog(
  kind: AiCatalogKind,
  cursor?: string,
  view?: z.infer<typeof C.PlatformList>["view"],
): Promise<AiCatalogPage> {
  return C.Page.parse(
    await apiRequest<unknown>(C.operations.listPlatform.path, {
      query: {
        kind,
        limit: String(C.ADMIN_CATALOG_PAGE_SIZE),
        ...(view ? { view } : {}),
        ...(cursor ? { cursor } : {}),
      },
    }),
  );
}
export async function enablePublicAiCatalog(
  orgId: string,
  entry: Pick<AiCatalogEntry, "kind" | "id" | "versionId">,
  idempotencyKey: string,
) {
  const body = C.Enable.parse({
    kind: entry.kind,
    id: entry.id,
    versionId: entry.versionId,
    idempotencyKey,
  });
  return C.EnableResult.parse(
    await apiRequest<unknown>(orgPath(C.operations.enable.path, orgId), {
      method: "POST",
      body,
    }),
  );
}
export type AiCatalogDetail = z.infer<typeof C.Detail>;
const entityPath = (path: string, row: Pick<AiCatalogEntry, "kind" | "id">) =>
  path.replace(":kind", row.kind).replace(":id", encodeURIComponent(row.id));
async function getCatalogDetail(
  path: string,
  row: AiCatalogEntry,
  orgId: AiCatalogEntry["orgId"],
): Promise<AiCatalogDetail> {
  if (row.orgId !== orgId) throw new Error("catalog_detail_scope_mismatch");
  const entityType = row.entityType ?? row.kind;
  const detail = C.Detail.parse(
    await apiRequest<unknown>(entityPath(path, row), {
      query: row.entityType ? { entityType } : {},
    }),
  );
  if (
    detail.entry.orgId !== orgId ||
    detail.entry.id !== row.id ||
    detail.entry.kind !== row.kind ||
    (detail.entry.entityType ?? detail.entry.kind) !== entityType ||
    detail.definition.kind !== entityType
  )
    throw new Error("catalog_detail_scope_mismatch");
  return detail;
}
export function getPlatformAiCatalogEntry(row: AiCatalogEntry) {
  return getCatalogDetail(C.operations.detailPlatform.path, row, row.orgId);
}
export async function createPlatformAiCatalogEntry(
  definition: AiCatalogWrite,
): Promise<AiCatalogEntry> {
  return C.Entry.parse(
    await apiRequest<unknown>(C.operations.createPlatform.path, {
      method: "POST",
      body: C.Write.parse(definition),
    }),
  );
}
export async function updatePlatformAiCatalogEntry(
  row: AiCatalogEntry,
  definition: AiCatalogWrite,
): Promise<AiCatalogEntry> {
  return C.Entry.parse(
    await apiRequest<unknown>(
      entityPath(C.operations.updatePlatform.path, row),
      {
        method: "PATCH",
        body: C.Write.parse(definition),
      },
    ),
  );
}
export async function setPlatformAiCatalogState(
  row: AiCatalogEntry,
  action: "publish" | "disable",
  audience?: CatalogAudience,
): Promise<AiCatalogEntry> {
  return C.Entry.parse(
    await apiRequest<unknown>(
      entityPath(
        C.operations[
          action === "publish" ? "publishPlatform" : "disablePlatform"
        ].path,
        row,
      ),
      {
        method: "POST",
        body: audience ?? {},
      },
    ),
  );
}
export async function scanPlatformLegacySkill(versionId: string) {
  const operation = C.legacySkillOperations.scan;
  return operation.out.parse(
    await apiRequest<unknown>(
      operation.path.replace(":versionId", encodeURIComponent(versionId)),
      { method: "POST", body: operation.in.parse({ versionId }) },
    ),
  );
}
export async function submitPlatformLegacySkill(
  versionId: string,
  expectedVersion: string,
) {
  const operation = C.legacySkillOperations.submit;
  return operation.out.parse(
    await apiRequest<unknown>(
      operation.path.replace(":versionId", encodeURIComponent(versionId)),
      {
        method: "POST",
        body: operation.in.parse({ versionId, expectedVersion }),
      },
    ),
  );
}
export async function reviewPlatformLegacySkill(
  input: z.infer<typeof C.legacySkillOperations.review.in>,
) {
  const operation = C.legacySkillOperations.review;
  return operation.out.parse(
    await apiRequest<unknown>(
      operation.path.replace(":versionId", encodeURIComponent(input.versionId)),
      { method: "POST", body: operation.in.parse(input) },
    ),
  );
}

export type CatalogAudience = z.infer<typeof C.Publish>;
export type OrganizationCatalogView = z.infer<typeof C.OrganizationList>["view"];
export function authorCatalog(orgId: string) {
  const item = (path: string, row: AiCatalogEntry) =>
    entityPath(orgPath(path, orgId), row);
  return {
    list: async (kind: AiCatalogKind, cursor?: string, view: OrganizationCatalogView = "all") =>
      C.Page.parse(
        await apiRequest(orgPath(C.operations.orgList.path, orgId), {
          query: { kind, view, limit: String(C.ADMIN_CATALOG_PAGE_SIZE), ...(cursor ? { cursor } : {}) },
        }),
      ),
    detail: (row: AiCatalogEntry) =>
      getCatalogDetail(orgPath(C.operations.orgDetail.path, orgId), row, orgId),
    create: async (definition: AiCatalogWrite) =>
      C.Entry.parse(
        await apiRequest(orgPath(C.operations.orgCreate.path, orgId), {
          method: "POST",
          body: C.Write.parse(definition),
        }),
      ),
    update: async (row: AiCatalogEntry, definition: AiCatalogWrite) =>
      C.Entry.parse(
        await apiRequest(item(C.operations.orgUpdate.path, row), {
          method: "PATCH",
          body: C.Write.parse(definition),
        }),
      ),
    publish: (row: AiCatalogEntry, body: CatalogAudience) =>
      apiRequest(item(C.operations.orgPublish.path, row), {
        method: "POST",
        body: C.Publish.parse(body),
      }),
  };
}

export function disableTenantEntry(orgId: string, row: AiCatalogEntry) {
  const op = C.operations.disableTenant;
  return apiRequest(orgPath(op.path, orgId), {
    method: op.method,
    body: op.in.parse({ kind: row.kind, id: row.id, versionId: row.versionId }),
  }).then((result) => op.out.parse(result));
}

export type ReviewAudit = z.infer<typeof C.ReviewAudit>;
export type ReviewDecision = z.infer<typeof C.ReviewDecision>;
export type PublicationReview = z.infer<typeof C.Review>;
export type SkillReviewPage = z.infer<typeof C.SkillReviewPage>;
export async function listCatalogReviews(
  kind: AiCatalogKind,
  query: Omit<z.input<typeof C.SkillReviewQuery>, "kind" | "limit">,
): Promise<SkillReviewPage> {
  return C.SkillReviewPage.parse(await apiRequest(C.operations.reviews.path, {
    query: { kind, limit: String(C.ADMIN_CATALOG_PAGE_SIZE), ...query },
  }));
}
export async function listPublicationReviews() {
  const op = C.operations.reviews;
  return op.out.parse(await apiRequest(op.path)).entries;
}
export async function decidePublicationReview(
  id: string,
  decision: ReviewDecision,
) {
  const op = C.operations.review;
  return op.out.parse(
    await apiRequest(op.path.replace(":reviewId", encodeURIComponent(id)), {
      method: "POST",
      body: op.in.parse(decision),
    }),
  );
}
