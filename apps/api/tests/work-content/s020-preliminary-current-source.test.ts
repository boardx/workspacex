import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { ExecutiveBriefingCandidateOutput } from "@repo/contracts/executive-briefing-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { isExactExecutiveBriefingCandidate, prepareExecutiveBriefingTrial } from "../../src/application/skill/prepare-executive-briefing-trial";
import { ProjectSourceVersionStale, type CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const actor = { orgId: toOrgId("s020-preliminary"), userId: "ordinary-member" };
const projectId = "synthetic-project";
const sourceBody = {
  compatibility: "S020-synthetic-preliminary-source-v1",
  items: [
    { kind: "audited-claim", claimId: "weekly-sample", text: "The weekly sample has 18 entries.", allowedAssertion: "preliminary", sensitivity: "normal" },
    { kind: "audited-claim", claimId: "unverified-causes", text: "This note discusses possible explanations.", allowedAssertion: "omit", sensitivity: "normal" },
  ],
  requiredCaveats: ["The sample covers the weekly window only.", "The source has not been independently reviewed."],
};

function fixture(body: unknown = sourceBody) {
  const bytes = Buffer.from(JSON.stringify(body));
  const metadata = { artifactId: "material", versionId: "material-v2", contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.byteLength };
  const resolveProject = vi.fn().mockResolvedValue(projectId);
  const readCurrentBytes = vi.fn<CurrentProjectSourceBytes["readCurrentBytes"]>().mockResolvedValue({ bytes, metadata });
  const request = {
    compatibility: "S020-project-preliminary-brief-v1",
    source: { versionId: metadata.versionId, sha256: metadata.contentHash },
    question: "What do the weekly materials cover?",
    audience: { tier: "self", locale: "en-US" },
    lengthBudget: { bodyMax: 180, bodyUnit: "words", blufMaxChars: 200 },
  };
  const prepare = (raw: unknown = request) => prepareExecutiveBriefingTrial(
    { resolveProject }, { readCurrentBytes }, actor, JSON.stringify(raw),
  );
  return { bytes, metadata, resolveProject, readCurrentBytes, request, prepare };
}

it("uses the exact authorized S020 upload to produce a preliminary draft with source caveats", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(new URL(
    "../../../../skills/starter-packs/work-executive-briefing/0.1.0.json", import.meta.url,
  ), "utf8")), { packId: "work-executive-briefing", packVersion: "0.1.0" });
  const [skill] = pack.skills;
  if (!skill) throw new Error("missing S020 package");
  const pinned = {
    stableName: skill.stableName, name: skill.name, content: "", versionId: "skill-s020",
    package: { skillId: "S020", versionId: "skill-s020", files: [...skill.files] },
  };
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(isExactExecutiveBriefingCandidate(pinned)).toBe(true);
  expect(isExactExecutiveBriefingCandidate({ ...pinned, versionId: "different" })).toBe(false);

  const { prepare, request, readCurrentBytes, metadata } = fixture();
  const prepared = await prepare();
  if (!prepared) throw new Error("authorized fixture was rejected");
  expect(readCurrentBytes).toHaveBeenCalledWith(actor.orgId, actor.userId, projectId, {
    versionId: request.source.versionId, expectedSha256: request.source.sha256,
  });
  expect(prepared.source).toEqual({
    projectId, artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash,
  });
  expect(prepared.input).toMatchObject({
    mode: "direct-chat", sourceReportRefs: [], requireIndependentSupport: true,
    items: [
      { claimId: "weekly-sample", independentSupportCount: 0, supportClusterIds: [] },
      { claimId: "unverified-causes", independentSupportCount: 0, supportClusterIds: [] },
    ],
    requiredCaveats: sourceBody.requiredCaveats,
  });

  const payload = Buffer.from(JSON.stringify(prepared.input)).toString("base64");
  const execution = await executeScript({
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { brief } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/brief.cjs'));",
      `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'draft.json'), JSON.stringify(brief(input)));",
    ].join("\n"), timeoutMs: 5_000,
  });
  expect(execution.exitCode, execution.stderr).toBe(0);
  const stored = execution.files.find(file => file.name === "draft.json");
  if (!stored) throw new Error("missing S020 draft");
  const output = ExecutiveBriefingCandidateOutput.parse(JSON.parse(Buffer.from(stored.contentBase64, "base64").toString("utf8")));
  expect(output).toMatchObject({
    ok: true, draftKind: "preliminary-draft", bluf: null, caveats: sourceBody.requiredCaveats,
    provisionalLead: { refId: "weekly-sample", assertion: "preliminary" },
    keyPoints: [{ refId: "weekly-sample", assertion: "preliminary" }],
  });
});

it("rejects caller assertions, stale or tampered snapshots and fixtures that claim support", async () => {
  const active = fixture();
  expect(await active.prepare({ ...active.request, projectId: "another", mode: "workflow-stage" })).toBeNull();
  active.resolveProject.mockResolvedValueOnce(null);
  expect(await active.prepare()).toBeNull();
  expect(active.readCurrentBytes).not.toHaveBeenCalled();

  active.readCurrentBytes.mockRejectedValueOnce(new ProjectSourceVersionStale());
  expect(await active.prepare()).toBeNull();
  active.readCurrentBytes.mockResolvedValueOnce({ bytes: Buffer.alloc(active.bytes.length, 0x41), metadata: active.metadata });
  expect(await active.prepare()).toBeNull();
  const overstated = fixture({
    ...sourceBody, items: [{ ...sourceBody.items[0], allowedAssertion: "state", independentSupportCount: 3 }],
  });
  expect(await overstated.prepare()).toBeNull();
});
