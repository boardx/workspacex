import { expect, it, vi } from "vitest";
import type { AiCatalogAdminService } from "../../src/application/ai-catalog/admin-service";
import { toOrgId } from "../../src/domain/org-id";
import {
  AiCatalogAdminController,
  AI_CATALOG_LIST_QUERY,
  AI_CATALOG_ORG_QUERY,
  AI_CATALOG_REVIEWS_QUERY,
  AI_CATALOG_PUBLIC_QUERY,
} from "../../src/interface/controllers/ai-catalog-admin.controller";
import {
  ContractValidationError,
  ZodBodyPipe,
} from "../../src/interface/pipes/zod-body.pipe";
it("coerces bounded HTTP pagination through the canonical query contract", () => {
  expect(
    new ZodBodyPipe(AI_CATALOG_LIST_QUERY).transform({
      kind: "agent",
      limit: "25",
    }),
  ).toMatchObject({ kind: "agent", limit: 25 });
  expect(
    new ZodBodyPipe(AI_CATALOG_PUBLIC_QUERY).transform({ kind: "skill" }),
  ).toMatchObject({ kind: "skill", limit: 50 });
  for (const raw of [
    { kind: "unknown" },
    { kind: "agent", limit: "101" },
    { kind: "skill", limit: "NaN" },
    { kind: "skill", orgId: "forged" },
  ])
    expect(() =>
      new ZodBodyPipe(AI_CATALOG_PUBLIC_QUERY).transform(raw),
    ).toThrow(ContractValidationError);
});

it("forwards the requested Skill type only after organization authorization", async () => {
  const principal = { userId: "author", orgId: toOrgId("org-b") };
  const service = { authorizeAuthoring: vi.fn(), detail: vi.fn() };
  const controller = new AiCatalogAdminController(
    service as unknown as AiCatalogAdminService,
  );
  const query = { entityType: "skill-contract" as const };
  const load = () =>
    controller.orgDetail(principal, principal.orgId, "skill", "same-id", query);
  service.authorizeAuthoring.mockRejectedValueOnce(new Error("forbidden"));
  await expect(load()).rejects.toThrow("forbidden");
  expect(service.detail).not.toHaveBeenCalled();
  await load();
  expect(service.authorizeAuthoring).toHaveBeenCalledWith(principal, principal.orgId);
  expect(service.detail).toHaveBeenCalledWith(
    principal.orgId,
    "skill",
    "same-id",
    query,
    principal.userId,
  );
});

it("validates both admin catalogs and keeps the unpaged review call compatible", () => {
  const list = new ZodBodyPipe(AI_CATALOG_LIST_QUERY);
  const reviews = new ZodBodyPipe(AI_CATALOG_REVIEWS_QUERY);
  expect(list.transform({ kind: "skill" })).toMatchObject({ limit: 20 });
  expect(list.transform({ kind: "agent", view: "drafts" })).toMatchObject({ limit: 20 });
  expect(reviews.transform({ kind: "agent" })).toEqual({ kind: "agent", limit: 20 });
  const org = new ZodBodyPipe(AI_CATALOG_ORG_QUERY);
  expect(org.transform({kind:"agent"})).toMatchObject({limit:20, view:"all"});
  for (const view of ["all","drafts","library","public"])
    expect(org.transform({kind:"skill", view})).toMatchObject({ view, limit:20 });
  expect(() => org.transform({kind:"agent", orgId:"forged"})).toThrow(ContractValidationError);
  expect(list.transform({ kind: "skill", view: "drafts", limit: "20" })).toMatchObject({ view: "drafts", limit: 20 });
  expect(reviews.transform({})).toEqual({});
  expect(reviews.transform({ kind: "skill" })).toEqual({ kind: "skill", limit: 20 });
  for (const input of [{ kind: "skill", creator: "someone" }, { kind: "agent", view: "library" },
    { kind: "skill", orgId: "other", view: "drafts" }]) {
    expect(() => list.transform(input)).toThrow(ContractValidationError);
  }
  for (const input of [{ kind: "skill", status: "draft" }, { kind: "skill", limit: "0" },
    { kind: "skill", orgId: "org-b" }, { countsOnly: "true" }]) {
    expect(() => reviews.transform(input)).toThrow(ContractValidationError);
  }
});
