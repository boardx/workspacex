import { expect, it, vi } from "vitest";
import type { AiCatalogAdminService } from "../../src/application/ai-catalog/admin-service";
import { toOrgId } from "../../src/domain/org-id";
import {
  AiCatalogAdminController,
  AI_CATALOG_LIST_QUERY,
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
