import { describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FsObjectStore } from "../../src/infrastructure/storage/fs-object-store";
import { getContentInstanceOutput } from "../../src/application/work-content/get-content-instance-output";
import type { WorkflowInstanceProjection } from "@repo/contracts/workflow-runtime";
import type { WorkflowStageOutputStore } from "../../src/application/workflow/workflow-runtime-ports";
import type { ArtifactVersionRecord } from "../../src/application/artifact/ports";
import { publishResearchBrief } from "../../src/application/work-content/research-brief-publication";
import { buildResearchBrief } from "../../src/domain/work-content/research-brief";
import type { ArtifactRepository } from "../../src/application/artifact/ports";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";

describe("W001 real file materialization (no DB/services/model)", () => {
  it("writes and reopens Markdown plus truthful provenance with matching immutable version hash", async () => {
    const root = await mkdtemp(join(tmpdir(), "w001-publication-"));
    try {
      const store = new FsObjectStore(root); let id = 0;
      const repo = { createArtifact: vi.fn(async (_args: unknown) => {}), headVersionNumber: async () => 0, createVersion: vi.fn(async (_args: unknown) => {}) };
      const brief = buildResearchBrief("Atlas", [{ text: "输入报告7/12", evidenceRefs: ["input-summary"], confidence: "low" }], []);
      const result = await publishResearchBrief({ store, repo: repo as unknown as ArtifactRepository, ids: { next: prefix => `${prefix}-${++id}` } }, {
        orgId: "org-w001-publication", initiatorUserId: "initiator", brief,
        provenance: { workflowId: "W001", instanceId: "instance", agentVersionId: "frozen", semanticSupportVerified: false },
      });
      const reopened = await Promise.all(result.materializedKeys.map(key => new FsObjectStore(root).get(key)));
      expect(result.materializedKeys).toHaveLength(2);
      expect(Buffer.from(reopened[0]!).toString()).toContain("输入报告7/12");
      expect(JSON.parse(Buffer.from(reopened[1]!).toString())).toMatchObject({ synthesized: true, briefDigest: brief.digest, instanceId: "instance", semanticSupportVerified: false });
      expect(result.contentHash).toBe(versionContentHash(reopened.map(bytes => computeContentHash(bytes!))));
      expect(repo.createArtifact.mock.calls[0]![0]).toMatchObject({ orgId: "org-w001-publication", source: "ai-generated", synthesized: true });
      expect(repo.createVersion.mock.calls[0]![0]).toMatchObject({ creatorKind: "user", pinnedBy: "initiator" });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it("reopens a reviewed saved brief while distribution is held, without exposing drafts or claiming completion", async () => {
    const root = await mkdtemp(join(tmpdir(), "w001-reader-"));
    try {
      let version: ArtifactVersionRecord | null = null; let seq = 0;
      const repo = { createArtifact: async () => {}, headVersionNumber: async () => 0,
        createVersion: async (row: unknown) => { version = row as ArtifactVersionRecord; }, findVersion: async () => version } as unknown as ArtifactRepository;
      const files = { repo, store: new FsObjectStore(root), ids: { next: (prefix: string) => `${prefix}-${++seq}` } };
      const brief = buildResearchBrief("合成简报", [{ text: "输入事实", evidenceRefs: ["synthetic:one"], confidence: "low" }], []);
      const receipt = await publishResearchBrief(files, { orgId: "org-r2", initiatorUserId: "member", brief, provenance: { semanticSupportVerified: false } });
      const projection = { workflowKey: "research-to-brief", definitionVersion: 3, status: "awaiting_gate_decision",
        stages: [{ stageId: "publish", status: "succeeded" }] } as WorkflowInstanceProjection;
      const find = vi.fn(async () => ({ content: { output: { brief, artifact: receipt } } }));
      const deps = { runtime: { get: async () => projection }, outputs: { find } as unknown as WorkflowStageOutputStore, files };
      const output = await getContentInstanceOutput(deps, "org-r2", "member", "wi-r2");
      expect(output).toMatchObject({ outcome: "with_holds", output: brief, file: { versionId: receipt.versionId, markdown: expect.stringContaining("输入事实") } });
      expect(find).toHaveBeenCalledWith("org-r2", "wi-r2", "publish", 1);
      expect(await getContentInstanceOutput(deps, "org-r2", "member", "wi-r2")).toEqual(output);
      projection.stages[0]!.status = "running";
      find.mockClear();
      expect((await getContentInstanceOutput(deps, "org-r2", "member", "wi-r2")).output).toBeNull();
      expect(find).not.toHaveBeenCalled();
      projection.stages[0]!.status = "succeeded";
      await files.store.get(receipt.materializedKeys[0]!);
      const broken = { ...deps, files: { ...files, store: { ...files.store, get: async () => null } as unknown as typeof files.store } };
      await expect(getContentInstanceOutput(broken, "org-r2", "member", "wi-r2")).rejects.toThrow("unreadable or changed");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it("does not record a version or return saved when object readback fails", async () => {
    const repo = { createArtifact: async () => {}, headVersionNumber: async () => 0, createVersion: vi.fn() };
    await expect(publishResearchBrief({ store: { putOnce: async () => {}, get: async () => null, head: async () => null }, repo: repo as unknown as ArtifactRepository, ids: { next: p => p } }, {
      orgId: "org-w001-publication", initiatorUserId: "initiator", brief: buildResearchBrief("Atlas", [{ text: "仅输入事实", evidenceRefs: ["input"], confidence: "low" }], []), provenance: {},
    })).rejects.toThrow("not readable");
    expect(repo.createVersion).not.toHaveBeenCalled();
  });
});
