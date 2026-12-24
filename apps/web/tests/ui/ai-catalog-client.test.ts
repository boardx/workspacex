import { afterEach, expect, it, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiRequest: request }));
import {
  authorCatalog,
  createPlatformAiCatalogEntry,
  getPlatformAiCatalogEntry,
  listPlatformAiCatalog,
  listCatalogReviews,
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

it("loads the selected legacy Skill from the authoring organization", async () => {
  request.mockResolvedValue({ entry, definition });
  await expect(authorCatalog("org-b").detail(entry)).resolves.toEqual({
    entry,
    definition,
  });
  expect(request).toHaveBeenCalledWith(
    "/organizations/org-b/ai-catalog/skill/same-id",
    { query: { entityType: "skill-contract" } },
  );
});

it("rejects a row retained from a previous organization before requesting it", async () => {
  await expect(authorCatalog("org-c").detail(entry)).rejects.toThrow(
    "catalog_detail_scope_mismatch",
  );
  expect(request).not.toHaveBeenCalled();
});

it.each([
  { orgId: "org-c" },
  { kind: "agent" },
  { id: "other-id" },
  { entityType: "skill" },
])("rejects mismatched organization detail metadata %j", async (override) => {
  request.mockResolvedValue({ entry: { ...entry, ...override }, definition });
  await expect(authorCatalog("org-b").detail(entry)).rejects.toThrow(
    "catalog_detail_scope_mismatch",
  );
});

it("rejects a same-ID ordinary Skill body returned for a legacy Skill", async () => {
  request.mockResolvedValue({
    entry,
    definition: {
      kind: "skill",
      input: { name: "Other", stableName: "other", description: "", content: "# Other" },
    },
  });
  await expect(authorCatalog("org-b").detail(entry)).rejects.toThrow(
    "catalog_detail_scope_mismatch",
  );
});

it("accepts an ordinary Agent detail without optional entity metadata", async () => {
  const agent = { ...entry, kind: "agent" as const, entityType: undefined };
  const body = {
    kind: "agent",
    input: { name: "Helper", description: "", instructions: "Help", modelId: null },
  };
  request.mockResolvedValue({ entry: agent, definition: body });
  await expect(authorCatalog("org-b").detail(agent)).resolves.toEqual({
    entry: agent,
    definition: body,
  });
});

it("paginates the platform catalog without an organization", async () => {
  request.mockResolvedValue({ entries: [entry], nextCursor: null });
  await listPlatformAiCatalog("skill", "page-2");
  expect(request).toHaveBeenCalledWith("/platform/ai-catalog", { query: { kind: "skill", limit: "20", cursor: "page-2" } });
});

it("keeps draft scope and review filters when requesting another Skill page", async () => {
  request.mockResolvedValueOnce({ entries: [], nextCursor: null });
  await listPlatformAiCatalog("skill", "next", "drafts");
  expect(request).toHaveBeenCalledWith("/platform/ai-catalog", {
    query: { kind: "skill", limit: "20", view: "drafts", cursor: "next" },
  });
  request.mockResolvedValueOnce({ entries: [], nextCursor: null, counts: { pending: 0, approved: 2, rejected: 0 } });
  await listCatalogReviews("skill", { cursor: "next", status: "approved", search: "docs" });
  expect(request).toHaveBeenLastCalledWith("/platform/ai-catalog/reviews", {
    query: { kind: "skill", limit: "20", cursor: "next", status: "approved", search: "docs" },
  });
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

it.each(["agent", "skill"] as const)("pages every organization %s filter through the same authorized endpoint", async kind => {
  request.mockResolvedValue({ entries: [], nextCursor: null });
  for (const view of ["all", "drafts", "library", "public"] as const) {
    await authorCatalog("org-b").list(kind, "second", view);
    expect(request).toHaveBeenLastCalledWith("/organizations/org-b/ai-catalog", {
      query: { kind, limit: "20", view, cursor: "second" },
    });
  }
  await listPlatformAiCatalog(kind, "next", "drafts");
  expect(request).toHaveBeenLastCalledWith("/platform/ai-catalog", {
    query: { kind, limit: "20", view: "drafts", cursor: "next" },
  });
  request.mockResolvedValue({ entries: [], nextCursor: null, counts: { pending: 1, approved: 0, rejected: 0 } });
  await listCatalogReviews(kind, { countsOnly: "true" });
  expect(request).toHaveBeenLastCalledWith("/platform/ai-catalog/reviews", {
    query: { kind, limit: "20", countsOnly: "true" },
  });
});
