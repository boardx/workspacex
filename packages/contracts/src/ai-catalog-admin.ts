import { WorkSkillStableId } from "./work-skill-meta";
import { z } from "zod";
import { operations as skillOperations } from "./skills";
import { DeclarativeContract } from "./skills";

export const PLATFORM_CATALOG_ORG_ID = "org-platform";
const Id = z.string().min(1).max(255);
export const Kind = z.enum(["agent", "skill"]);
export const CatalogPublicationReviewStatus = z.enum(["pending","approved","rejected"]);
export const ReviewAudit = z.object({
  submittedAt: z.string().datetime({offset:true}),
  reviewedAt: z.string().datetime({offset:true}).nullable(),
  reviewedBy: Id.nullable(),
  rejectionReason: z.string().nullable(),
});
export const Entry = z
  .object({
    orgId: Id.nullable(),
    id: Id,
    kind: Kind,
    entityType: z.enum(["agent", "skill", "skill-contract"]).optional(),
    name: z.string(),
    description: z.string(),
    workSkillId: WorkSkillStableId.optional(),
    avatarUrl: z.string().nullable(),
    avatarKey: z.string().nullable().optional(),
    versionId: Id.nullable(),
    scope: z.enum(["organization", "public"]),
    published: z.boolean(),
    reviewStatus: CatalogPublicationReviewStatus.optional(),
    reviewAudit: ReviewAudit.optional(),
    authoredByMe: z.boolean().optional(),
    tenantEnabled: z.boolean().optional(),
    // True only for an explicit organization stop, across versions of the offer.
    tenantDisabled: z.boolean().optional(),
    // A locally authored entry may also have an approved platform release.
    offer: z.object({ versionId: Id, enabled: z.boolean(), tenantEnabled: z.boolean() }).strict().optional(),
    organizationAvailable: z.boolean().optional(),
    libraryOnly: z.boolean().optional(),
    hasDraft: z.boolean().optional(),
    enabled: z.boolean(),
  })
  .strict();
export const Page = z
  .object({ entries: z.array(Entry), nextCursor: z.string().nullable() })
  .strict();
const DEFAULT_CATALOG_PAGE_SIZE = 50;
const CatalogLimit = z.number().int().min(1).max(100);
export const List = z
  .object({
    kind: Kind,
    orgId: Id.optional(),
    cursor: z.string().optional(),
    limit: CatalogLimit.default(DEFAULT_CATALOG_PAGE_SIZE),
  })
  .strict();
export const ADMIN_CATALOG_PAGE_SIZE = 20;
export const PLATFORM_SKILL_PAGE_SIZE = ADMIN_CATALOG_PAGE_SIZE;
export const OrganizationList = List.omit({ orgId: true }).extend({
  view: z.enum(["all", "drafts", "library", "public"]).default("all"),
  limit: CatalogLimit.default(ADMIN_CATALOG_PAGE_SIZE),
});
export const PlatformList = List.extend({
  view: z.literal("drafts").optional(),
  limit: CatalogLimit.default(ADMIN_CATALOG_PAGE_SIZE),
}).refine(q => !q.orgId || (!q.view && (q.kind === "skill" || q.orgId === PLATFORM_CATALOG_ORG_ID)));
export const Enable = z
  .object({
    kind: Kind,
    id: Id,
    versionId: Id,
    idempotencyKey: z.string().min(1).max(128),
  })
  .strict();
export const DisableTenant = Enable.omit({ idempotencyKey: true });
export const MissingSkill = z.object({id:Id,versionId:Id,name:z.string()}).strict();
export const EnableResult = z
  .object({
    kind: Kind,
    id: Id,
    versionId: Id,
    originId: Id,
    originVersionId: Id,
  })
  .strict();
export const AgentWrite = z
  .object({
    name: z.string().trim().min(1).max(200),
    description: z.string().max(2000),
    instructions: z.string().max(100000),
    modelId: Id.nullable(),
  })
  .strict();
export const SkillWrite = z
  .object({
    name: z.string().trim().min(1).max(200),
    stableName: z.string().trim().min(1).max(200),
    description: z.string().max(2000),
    content: z.string().min(1).max(1000000),
  })
  .strict();
export const Write = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("agent"), input: AgentWrite }).strict(),
  z.object({ kind: z.literal("skill"), input: SkillWrite }).strict(),
]);

export const LegacySkillDefinition = z
  .object({
    kind: z.literal("skill-contract"),
    input: z
      .object({
        name: z.string(),
        description: z.string(),
        source: z.string(),
        status: z.string(),
        versionId: Id.nullable(),
        modelRef: z.string().nullable(),
        versionState: z.string().nullable(),
        declaration: DeclarativeContract.nullable(),
      })
      .strict(),
  })
  .strict();
export const Detail = z
  .object({ entry: Entry, definition: z.union([Write, LegacySkillDefinition]) })
  .strict();
export const Publish = z
  .object({
    audience: z.enum(["all", "organizations", "internal"]),
    targetOrgIds: z.array(Id).max(1000).optional(),
  })
  .strict()
  .refine((value) =>
    value.audience === "organizations"
      ? Boolean(value.targetOrgIds?.length)
      : !value.targetOrgIds?.length,
  );
/** Legacy platform clients send an empty object to publish to every organization. */
export const PlatformPublish = z.union([Publish, z.object({}).strict().transform(() => undefined)]).optional();
export const ReviewDecision = z.discriminatedUnion("decision", [
  z.object({decision:z.literal("approve")}).strict(),
  z.object({decision:z.literal("return"),reason:z.string().trim().min(1).max(2000)}).strict(),
]);
export const Review = ReviewAudit.extend({
  id: Id,
  orgId: Id,
  kind: Kind,
  entityId: Id,
  versionId: Id,
  submittedBy: Id,
  status: CatalogPublicationReviewStatus,
  definition: Write,
});
export const SkillReviewQuery = z.object({
  kind: Kind,
  status: CatalogPublicationReviewStatus.optional(),
  search: z.string().trim().max(500).optional(),
  cursor: z.string().optional(),
  limit: CatalogLimit.default(ADMIN_CATALOG_PAGE_SIZE),
  countsOnly: z.literal("true").optional(),
}).strict();
export const SkillReviewPage = z.object({
  entries: z.array(Review),
  nextCursor: Page.shape.nextCursor,
  counts: z.object({
    pending: z.number().int().nonnegative(),
    approved: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
  }),
});
const LegacyReviewsQuery = z.object({}).strict();
const scopedOperations = {
  listPlatform: {
    method: "GET",
    path: "/platform/ai-catalog",
    in: PlatformList,
    out: Page,
  },
  listPublic: {
    method: "GET",
    path: "/organizations/:orgId/public-ai-catalog",
    in: List.omit({ orgId: true }),
    out: Page,
  },
  enable: {
    method: "POST",
    path: "/organizations/:orgId/public-ai-catalog/enable",
    in: Enable,
    out: EnableResult,
  },
  detail: {
    method: "GET",
    path: "/platform/organizations/:orgId/ai-catalog/:kind/:id",
    in: z
      .object({
        entityType: z.enum(["agent", "skill", "skill-contract"]).optional(),
      })
      .strict(),
    out: Detail,
  },
  create: {
    method: "POST",
    path: "/platform/organizations/:orgId/ai-catalog",
    in: Write,
    out: Entry,
  },
  update: {
    method: "PATCH",
    path: "/platform/organizations/:orgId/ai-catalog/:kind/:id",
    in: Write,
    out: Entry,
  },
  publish: {
    method: "POST",
    path: "/platform/organizations/:orgId/ai-catalog/:kind/:id/publish",
    in: PlatformPublish,
    out: Entry,
  },
  disable: {
    method: "POST",
    path: "/platform/organizations/:orgId/ai-catalog/:kind/:id/disable",
    in: z.object({}).strict(),
    out: Entry,
  },
} as const;
export const operations = {
  ...scopedOperations,
  disableTenant: {
    method: "POST",
    path: "/organizations/:orgId/public-ai-catalog/disable",
    in: DisableTenant,
    out: z.object({ disabled: z.boolean() }),
  },
  orgList: {
    ...scopedOperations.listPlatform,
    in: OrganizationList,
    path: "/organizations/:orgId/ai-catalog",
  },
  orgCreate: {
    ...scopedOperations.create,
    path: "/organizations/:orgId/ai-catalog",
  },
  orgDetail: {
    ...scopedOperations.detail,
    path: "/organizations/:orgId/ai-catalog/:kind/:id",
  },
  orgUpdate: {
    ...scopedOperations.update,
    path: "/organizations/:orgId/ai-catalog/:kind/:id",
  },
  orgPublish: {
    ...scopedOperations.publish,
    in: Publish,
    path: "/organizations/:orgId/ai-catalog/:kind/:id/publish",
  },
  reviews: {
    method: "GET",
    path: "/platform/ai-catalog/reviews",
    in: z.union([SkillReviewQuery, LegacyReviewsQuery]),
    out: z.union([SkillReviewPage, z.object({ entries: z.array(Review) }).strict()]),
  },
  review: {
    method: "POST",
    path: "/platform/ai-catalog/reviews/:reviewId",
    in: ReviewDecision,
    out: Review,
  },
  detailPlatform: {
    ...scopedOperations.detail,
    path: "/platform/ai-catalog/:kind/:id",
  },
  createPlatform: { ...scopedOperations.create, path: "/platform/ai-catalog" },
  updatePlatform: {
    ...scopedOperations.update,
    path: "/platform/ai-catalog/:kind/:id",
  },
  publishPlatform: {
    ...scopedOperations.publish,
    path: "/platform/ai-catalog/:kind/:id/publish",
  },
  disablePlatform: {
    ...scopedOperations.disable,
    path: "/platform/ai-catalog/:kind/:id/disable",
  },
} as const;
export const ErrorCode = z.enum([
  "CATALOG_PLATFORM_WRITE_REQUIRED",
  "CATALOG_ENTRY_NOT_FOUND",
  "CATALOG_VERSION_CONFLICT",
  "CATALOG_MODEL_CHANGE_REQUIRES_VALIDATION",
  "CATALOG_ENTRY_NOT_DRAFT",
  "CATALOG_NOT_FOUND",
  "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION",
  "CATALOG_NAME_CONFLICT",
  "CATALOG_PUBLISH_REJECTED",
  "AGENT_NOT_DRAFT",
  "AGENT_NOT_TOOLLESS",
  "AGENT_VISIBILITY_UNSUPPORTED",
  "AGENT_NO_EXECUTABLE_DEFINITION",
]);
export const ErrorBody = z.object({ reasonCode: ErrorCode }).strict();

export const legacySkillOperations = {
  scan: {
    ...skillOperations.runSecurityScan,
    path: "/platform/skill-versions/:versionId/security-scan",
  },
  submit: {
    ...skillOperations.submitSkillForReview,
    path: "/platform/skill-versions/:versionId/submit",
  },
  review: {
    ...skillOperations.reviewSkillVersion,
    path: "/platform/skill-versions/:versionId/review",
  },
} as const;
