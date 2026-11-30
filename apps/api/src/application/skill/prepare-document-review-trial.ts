import { createHash } from "node:crypto";
import { BoundDocumentReviewOutput, DocumentReviewDraftReadInput, BoundDocumentReviewInput, DocumentReviewSourceRequest, ProjectReviewStandard } from "@repo/contracts/document-review-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const digest = "71e688bcd9cbd3c321ff04bf31f3cbe24ed98a4c2a7315c4692c81efe5c958e3";

export function isExactDocumentReviewSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "document-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === digest;
}

export async function prepareDocumentReviewTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundDocumentReviewInput> | null> {
  try {
    const parsed = DocumentReviewSourceRequest.safeParse(JSON.parse(sampleInput));
    if (!parsed.success) return null;
    const { projectId, document, standard } = parsed.data;
    const read = (ref: typeof document) => sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: ref.versionId, expectedSha256: ref.sha256,
    });
    const [doc, std] = await Promise.all([read(document), read(standard)]);
    if (doc.metadata.artifactId === std.metadata.artifactId ||
        doc.metadata.versionId !== document.versionId || doc.metadata.contentHash !== document.sha256 ||
        std.metadata.versionId !== standard.versionId || std.metadata.contentHash !== standard.sha256) return null;

    const decoder = new TextDecoder("utf-8", { fatal: true });
    const reviewStandard = ProjectReviewStandard.safeParse(JSON.parse(decoder.decode(std.bytes)));
    if (!reviewStandard.success) return null;
    const lines = decoder.decode(doc.bytes).replace(/\r?\n$/, "").split(/\r?\n/);
    if (lines.length > 100) return null;
    const all = lines.map((text, i) => ({ blockId: `L${i + 1}`, text }));
    const expectedBlockIds = all.map(line => line.blockId);
    const blocks = all.filter(line => line.text.length <= 500 && line.text.trim() && !/[\x00-\x08\x0b-\x1f\x7f]/.test(line.text));
    const contentHash = createHash("sha256").update(JSON.stringify([expectedBlockIds, blocks])).digest("hex");
    const input = BoundDocumentReviewInput.safeParse({
      syntheticOnly: true, artifactVersionId: doc.metadata.versionId, contentHash,
      expectedBlockIds, blocks, reviewStandard: reviewStandard.data,
      sources: {
        projectId, document: { ...document, artifactId: doc.metadata.artifactId },
        standard: { ...standard, artifactId: std.metadata.artifactId },
      },
    });
    return input.success ? input.data : null;
  } catch {
    return null;
  }
}

export function documentReviewTrialScript(input: z.infer<typeof BoundDocumentReviewInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'document-review-draft.json'), JSON.stringify(method.review(input)));",
    "console.log('Exact-text review draft saved; review pending.');",
    "```",
  ].join("\n");
}

export async function readCurrentDocumentReviewDraft(
  deps: {
    sources: CurrentProjectSourceBytes;
    store: Pick<import("./trial-run-async-ports").SkillTrialRunStore, "findForActor">;
    runs: Pick<import("../agent-run/ports").AgentRunStore, "readPinnedSkills">;
    objects: Pick<import("../artifact/ports").ObjectStore, "get">;
  },
  actor: { orgId: OrgId; userId: string; projectId: string },
  receipt: z.infer<typeof DocumentReviewDraftReadInput>,
) {
  try {
    const row = await deps.store.findForActor({ orgId: actor.orgId, actorId: actor.userId, id: receipt.trialRunId });
    if (row?.status !== "succeeded" || row.versionId !== receipt.versionId || row.artifacts.length !== 1) return null;
    const [skill] = await deps.runs.readPinnedSkills(actor.orgId, [row.versionId]);
    if (!skill || !isExactDocumentReviewSourceCandidate(skill)) return null;
    const request = DocumentReviewSourceRequest.safeParse(JSON.parse(row.sampleInput));
    if (!request.success || request.data.projectId !== actor.projectId) return null;
    const artifact = row.artifacts[0]!;
    const name = "document-review-draft.json";
    if (artifact.name !== name || artifact.objectKey !== `skill-trial-runs/${row.id}/${name}`) return null;
    const bytes = await deps.objects.get(artifact.objectKey);
    if (!bytes || bytes.length !== artifact.sizeBytes || bytes.length > 262144 ||
        createHash("sha256").update(bytes).digest("hex") !== receipt.expectedSha256) return null;
    const draft = BoundDocumentReviewOutput.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (!draft.success) return null;
    const prepared = await prepareDocumentReviewTrial(deps.sources, actor, row.sampleInput);
    if (!prepared || JSON.stringify(draft.data.sources) !== JSON.stringify(prepared.sources) ||
        draft.data.contentHash !== prepared.contentHash || draft.data.artifactVersionId !== prepared.artifactVersionId ||
        draft.data.reviewStandard.standardId !== prepared.reviewStandard.standardId ||
        draft.data.reviewStandard.standardVersion !== prepared.reviewStandard.standardVersion) return null;
    return { status: "read" as const, receipt, draft: draft.data };
  } catch {
    return null;
  }
}
