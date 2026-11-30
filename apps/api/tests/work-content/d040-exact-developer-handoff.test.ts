import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { guard } from "../../src/application/security/permission-filter";
import type { AttachmentRow } from "../../src/application/chat/upload-attachment";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { runKpiVerificationCandidate } from "../../src/application/work-content/run-kpi-verification-candidate";
import { toOrgId } from "../../src/domain/org-id";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { FsObjectStore } from "../../src/infrastructure/storage/fs-object-store";

type Deps = Parameters<typeof runKpiVerificationCandidate>[0];
const root = resolve(import.meta.dirname, "../../../..");
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const mime = "application/json";
const actor = { orgId: toOrgId("d040-developer"), userId: "owner", threadId: "d040-private-thread" };
const window = ["2026-01-01T00:00:00Z", "2026-01-08T00:00:00Z"];
const fixture = {
  definition: {
    kind: "synthetic-kpi-definition", ref: "fixture-definition@1", metricId: "total",
    groups: ["north", "south"], unit: "items", window,
  },
  observations: {
    kind: "synthetic-kpi-observations", ref: "fixture-observations@1", definitionRef: "fixture-definition@1",
    unit: "items", window, rows: [["north", 7], ["south", 11]],
  },
};
const frozenHashes = {
  definition: "8ee0134307064bc54396a681e56cd43a855a3abd4d564ed8b13f841bc42276eb",
  observations: "b07741a58ec03cfaeba04d6c936ea94bd9e0d74566c3e3da62cfcdc1e639bf33",
};
const node = (kpiId: string) => ({ kpiId, name: kpiId, unit: "items", grain: "week", intent: "Count accepted items" });
const subjects = {
  "S162@1.0.1": {
    packId: "work-kpi-design", packVersion: "0.1.0", skillVersion: "1.0.1", entry: "scripts/design.cjs", method: "design",
    filename: "kpi-design.json", digest: "2fbe455f564ce94b94eed7d572d7917f62d9f6e78d0d8417d98cbc152b5cab70",
  },
  "S158@2.0.0": {
    packId: "work-data-validation", packVersion: "0.2.0", skillVersion: "2.0.0", entry: "scripts/recompute.cjs", method: "recompute",
    filename: "recompute.json", digest: "adcb4219b5cda1ea555db543ca2dbf47006827f7279130f8ddc0265c0dfb1963",
  },
} as const;
const designVersionId = "S162@1.0.1";
const recomputeVersionId = "S158@2.0.0";

it("runs the exact D040 handoff over frozen observations and cold-reads both verification outcomes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "d040-developer-handoff-"));
  try {
    const writer = new FsObjectStore(directory);
    const reader = new FsObjectStore(directory);
    const trials = new Map<string, TrialRunRow>();
    const rows = new Map<string, AttachmentRow>();
    const receipts: Array<{ runId: string; versionId: string; packageSha256: string; sha256: string; exitCode: number }> = [];
    async function attach(id: string, bytes: Uint8Array) {
      const storageRef = `attachments/${id}`;
      await writer.putOnce(storageRef, bytes, mime);
      rows.set(id, {
        id, orgId: actor.orgId, threadId: actor.threadId, storageRef, filename: `${id}.json`, mime,
        bytes: bytes.length, createdAt: "2026-01-08T00:00:00Z",
      });
      return { attachmentId: id, sha256: hash(bytes) };
    }
    const definition = await attach("definition", Buffer.from(JSON.stringify(fixture.definition)));
    const observations = await attach("observations", Buffer.from(JSON.stringify(fixture.observations)));
    expect(definition.sha256).toBe(frozenHashes.definition);
    expect(observations.sha256).toBe(frozenHashes.observations);
    const deps: Deps = {
      designVersionId, recomputeVersionId, objects: reader,
      attachments: {
        // In-memory metadata ports; the normal application authorizer and disk read run below.
        chat: {
          findThreadFacts: async (orgId, threadId) => orgId === actor.orgId && threadId === actor.threadId
            ? { threadId, projectId: null, groupId: null, createdBy: actor.userId, visibilityScope: "plenary", archived: false }
            : null,
        } as Deps["attachments"]["chat"],
        repo: {
          findOrgMembership: async () => ({ orgRole: "consultant", teamId: null }),
          findBindings: async () => new Map(),
          findNonWorkshopStanding: async () => null,
          findProjectMembership: async () => null,
          findOrganization: async () => { throw new Error("unexpected org lookup"); },
          listMemberships: async () => { throw new Error("unexpected membership list"); },
          ensurePersonalLocalOrg: async () => { throw new Error("unexpected org creation"); },
          findPersonalLocalOrg: async () => { throw new Error("unexpected personal org lookup"); },
          countOrgMembers: async () => { throw new Error("unexpected org member count"); },
        },
        ids: { next: () => "d040-developer-decision" },
        attachments: {
          findById: async (orgId, threadId, id) => guard({ kind: "project", id: `personal:${threadId}` },
            orgId === actor.orgId && threadId === actor.threadId ? rows.get(id) ?? null : null),
          countPendingByThread: async () => { throw new Error("unexpected attachment count"); },
          insertAttachment: async () => { throw new Error("unexpected attachment write"); },
          listSentByThread: async () => { throw new Error("unexpected attachment list"); },
        },
        store: reader,
      },
      trials: {
        findForActor: async ({ orgId, actorId, id }) => {
          const row = trials.get(id);
          return orgId === actor.orgId && row?.actorId === actorId ? row : null;
        },
      },
      executeTrial: async (requestActor, invocation) => {
        const versionId = invocation.versionId;
        if (versionId !== designVersionId && versionId !== recomputeVersionId) throw new Error("unexpected pin");
        const subject = subjects[versionId];
        const pack = verifySkillStarterPack(JSON.parse(await readFile(
          resolve(root, "skills/starter-packs", subject.packId, `${subject.packVersion}.json`), "utf8",
        )), subject);
        const [skill] = pack.skills;
        if (!skill || pack.skills.length !== 1) throw new Error("expected one installed skill");
        expect(skill.semanticVersion).toBe(subject.skillVersion);
        expect(skillContentDigest(skill)).toBe(subject.digest);
        const payload = Buffer.from(JSON.stringify(invocation.input)).toString("base64");
        const execution = await executeScript({
          inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
          script: [
            "const fs = require('node:fs'), path = require('node:path');",
            `const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, '${subject.entry}'));`,
            `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
            `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${subject.filename}'), JSON.stringify(method.${subject.method}(input)));`,
          ].join("\n"),
          timeoutMs: 5_000,
        });
        const exitCode = execution.exitCode;
        if (exitCode !== 0) throw new Error(`Skill process ended with ${exitCode}: ${execution.stderr}`);
        expect(execution.timedOut).toBe(false);
        expect(execution.files.map(file => file.name)).toEqual([subject.filename]);
        const bytes = Buffer.from(execution.files[0]!.contentBase64, "base64");
        const runId = `developer-run-${receipts.length + 1}`;
        const objectKey = `runs/${runId}/${subject.filename}`;
        await writer.putOnce(objectKey, bytes, mime);
        const raw = bytes.toString("utf8");
        trials.set(runId, {
          id: runId, actorId: requestActor.userId, versionId, sampleInput: JSON.stringify(invocation.input),
          status: "succeeded", output: raw, durationMs: null, tokens: null,
          artifacts: [{ name: subject.filename, mime, objectKey, sizeBytes: bytes.length }],
          failureCode: null, failureStderr: null, attempts: 1,
        });
        const sha256 = hash(bytes);
        receipts.push({ runId, versionId, packageSha256: subject.digest, sha256, exitCode });
        return { runId, versionId, sha256, output: JSON.parse(raw) };
      },
    };

    const match = await runKpiVerificationCandidate(deps, actor, [designVersionId, recomputeVersionId], {
      intent: "design-and-verify", definition, observations, claimedValue: 18,
      designInput: {
        syntheticOnly: true, mode: "design-new", objective: "Review weekly count", reviewCadence: "weekly",
        parent: node("total"), children: [node("north"), node("south")], tolerance: 0,
      },
    });
    expect(match.output).toMatchObject({ status: "match", claimedValue: 18, recomputedValue: 18, difference: 0 });
    const design = trials.get(match.sources.designRunId)!.artifacts[0]!;
    const designBytes = await reader.get(design.objectKey);
    expect(designBytes).not.toBeNull();
    const designAttachment = await attach("saved-design", designBytes!);
    expect(designAttachment.sha256).toBe(match.sources.designSha256);
    const saved = {
      intent: "verify-existing", definition, observations, claimedValue: 19, designAttachment,
      designRunId: match.sources.designRunId, designSha256: match.sources.designSha256, checkId: match.checkId,
    };
    const mismatch = await runKpiVerificationCandidate(deps, actor, [recomputeVersionId], saved);
    expect(mismatch.output).toMatchObject({ status: "mismatch", claimedValue: 19, recomputedValue: 18, difference: 1 });
    expect(mismatch.output.snapshotSha256).toBe(match.output.snapshotSha256);
    for (const result of [match, mismatch]) {
      const { objectKey } = trials.get(result.execution.runId)!.artifacts[0]!;
      const bytes = await reader.get(objectKey);
      expect(hash(bytes!)).toBe(result.execution.sha256);
      expect(JSON.parse(new TextDecoder().decode(bytes!))).toEqual(result.output);
    }
    await expect(runKpiVerificationCandidate(deps, actor, [recomputeVersionId], {
      ...saved, observations: { ...observations, sha256: "0".repeat(64) },
    })).rejects.toThrow("KPI_INPUT_UNAVAILABLE");
    await expect(runKpiVerificationCandidate(deps, { ...actor, userId: "other-member" }, [recomputeVersionId], saved))
      .rejects.toThrow("KPI_INPUT_UNAVAILABLE");
    expect(receipts.map(receipt => receipt.versionId)).toEqual([designVersionId, recomputeVersionId, recomputeVersionId]);

    if (process.env.WORK_STACK_D040_CHAIN_DEV_EVIDENCE) {
      await writeFile(process.env.WORK_STACK_D040_CHAIN_DEV_EVIDENCE, JSON.stringify({
        scope: "Developer-only exact package subprocess, application handoff and filesystem readback with synthetic metadata ports.",
        exclusions: ["Chat", "PostgreSQL", "native session transport", "independent G3/G5"],
        independentReview: false, baseline: null, formalGateDecision: null,
        frozenHashes, receipts, match, mismatch, rejectedWithoutNewRun: ["incorrect observation digest", "other member"],
      }, null, 2) + "\n");
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
