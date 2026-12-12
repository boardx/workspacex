import { afterEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest: request }));
import {
  createPlatformAiCatalogEntry,
  getPlatformAiCatalogEntry,
  listPlatformAiCatalog,
  setPlatformAiCatalogState,
  updatePlatformAiCatalogEntry,
} from "@/lib/ai-catalog-admin";
const entry = {
  orgId: "org-b",
  kind: "skill" as const,
  entityType: "skill-contract" as const,
  id: "same-id",
  name: "Contract",
  description: "Description",
  versionId: null,
  scope: "organization" as const,
  published: false,
  enabled: true,
  avatarUrl: null,
};
const definition = {
  kind: "skill-contract",
  input: {
    name: "Contract",
    description: "Description",
    source: "自建",
    status: "草稿",
    versionId: null,
    modelRef: null,
    versionState: null,
    declaration: null,
  },
};
afterEach(() => vi.clearAllMocks());
it("disambiguates same-ID legacy definitions using the canonical query", async () => {
  request.mockResolvedValue({ entry, definition });
  await getPlatformAiCatalogEntry(entry);
  expect(request).toHaveBeenCalledWith(
    "/platform/ai-catalog/skill/same-id",
    { query: { entityType: "skill-contract" } },
  );
});
it("rejects a detail response belonging to a different organization", async () => {
  request.mockResolvedValue({
    entry: { ...entry, orgId: "org-c" },
    definition,
  });
  await expect(getPlatformAiCatalogEntry(entry)).rejects.toThrow(
    "catalog_detail_scope_mismatch",
  );
});

it("paginates the platform catalog without an organization", async () => {
  request.mockResolvedValue({ entries: [entry], nextCursor: null });
  await listPlatformAiCatalog("skill", "page-2");
  expect(request).toHaveBeenCalledWith("/platform/ai-catalog", { query: { kind: "skill", cursor: "page-2" } });
});

it("creates and edits a platform definition", async () => {
  const agent = { ...entry, kind: "agent" as const, entityType: "agent" as const };
  const draft = { kind: "agent" as const, input: { name: "Assistant", description: "", instructions: "Help", modelId: null } };
  request.mockResolvedValue(agent);
  await createPlatformAiCatalogEntry(draft);
  expect(request).toHaveBeenLastCalledWith("/platform/ai-catalog", { method: "POST", body: draft });
  await updatePlatformAiCatalogEntry(agent, draft);
  expect(request).toHaveBeenLastCalledWith("/platform/ai-catalog/agent/same-id", { method: "PATCH", body: draft });
});

it.each(["publish", "disable"] as const)("uses the platform endpoint to %s an entry", async (action) => {
  const skill = { ...entry, entityType: "skill" as const };
  request.mockResolvedValue(skill);
  await setPlatformAiCatalogState(skill, action);
  expect(request).toHaveBeenCalledWith(`/platform/ai-catalog/skill/same-id/${action}`, { method: "POST", body: {} });
});

it.each(["internal", "all"] as const)("publishes from the author organization to %s", async audience => {
  const {authorCatalog} = await import("@/lib/ai-catalog-admin");
  const skill = {...entry, entityType:"skill" as const};
  request.mockResolvedValue(skill);
  await authorCatalog("org-b").publish(skill,{audience});
  expect(request).toHaveBeenCalledWith("/organizations/org-b/ai-catalog/skill/same-id/publish",{method:"POST",body:{audience}});
});

it("sends the selected organization set when publishing from the platform", async () => {
  const skill = {...entry,entityType:"skill" as const};
  const audience = {audience:"organizations" as const,targetOrgIds:["org-b","org-c"]};
  request.mockResolvedValue(skill);
  await setPlatformAiCatalogState(skill,"publish",audience);
  expect(request).toHaveBeenCalledWith("/platform/ai-catalog/skill/same-id/publish",{method:"POST",body:audience});
});

it("requires a reason when returning a submitted version", async () => {
  const { decidePublicationReview } = await import("@/lib/ai-catalog-admin");
  await expect(decidePublicationReview("submitted", {decision:"return",reason:"  "})).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
});
