import { createHash } from "node:crypto";
import { BoundDocumentReviewOutput, DocumentReviewDraftReadInput, BoundDocumentReviewInput, DocumentReviewDispositionInput, DocumentReviewDispositionOutput, DocumentReviewSourceRequest } from "@repo/contracts/document-review-candidate";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const exactSourceDigest = "71e688bcd9cbd3c321ff04bf31f3cbe24ed98a4c2a7315c4692c81efe5c958e3";
const dispositionDigest = "e4fe7adb0c1d37fce3bdb63068d9292369f268ceff3418c3df4a7999df11eda4";

function hasDocumentReviewDigest(skill: PinnedSkillContent, digest: string) {
  const pkg = skill.package;
  return skill.stableName === "document-review" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === digest;
}

export function isExactDocumentReviewSourceCandidate(skill: PinnedSkillContent) {
  return hasDocumentReviewDigest(skill, exactSourceDigest);
}

export function isExactDocumentReviewDispositionCandidate(skill: PinnedSkillContent) {
  return hasDocumentReviewDigest(skill, dispositionDigest);
}

type Actor = { orgId: OrgId; userId: string };

async function readDocumentReviewSources(
  sources: CurrentProjectSourceBytes,
  actor: Actor,
  sampleInput: string,
  expectedProjectId?: string,
) {
  try {
    const parsed = DocumentReviewSourceRequest.safeParse(JSON.parse(sampleInput));
    if (!parsed.success || (expectedProjectId !== undefined && parsed.data.projectId !== expectedProjectId)) return null;
    const { projectId, document, standard } = parsed.data;
    const read = (ref: typeof document) => sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
      versionId: ref.versionId, expectedSha256: ref.sha256,
    });
    const [doc, std] = await Promise.all([read(document), read(standard)]);
    if (doc.metadata.artifactId === std.metadata.artifactId ||
        doc.metadata.versionId !== document.versionId || doc.metadata.contentHash !== document.sha256 ||
        std.metadata.versionId !== standard.versionId || std.metadata.contentHash !== standard.sha256) return null;

    if (expectedProjectId !== undefined && [doc, std].some(({ metadata, bytes }) =>
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== metadata.contentHash)) return null;

    const decoder = new TextDecoder("utf-8", { fatal: true });
    const reviewStandard = JSON.parse(decoder.decode(std.bytes)) as unknown;
    const lines = decoder.decode(doc.bytes).replace(/\r?\n$/, "").split(/\r?\n/);
    if (lines.length > 100) return null;
    const all = lines.map((text, i) => ({ blockId: `L${i + 1}`, text }));
    const expectedBlockIds = all.map(line => line.blockId);
    const blocks = all.filter(line => line.text.length <= 500 && line.text.trim() && !/[\x00-\x08\x0b-\x1f\x7f]/.test(line.text));
    const contentHash = createHash("sha256").update(JSON.stringify([expectedBlockIds, blocks])).digest("hex");
    return {
      syntheticOnly: true, artifactVersionId: doc.metadata.versionId, contentHash,
      expectedBlockIds, blocks, reviewStandard,
      sources: {
        projectId, document: { ...document, artifactId: doc.metadata.artifactId },
        standard: { ...standard, artifactId: std.metadata.artifactId },
      },
    };
  } catch {
    return null;
  }
}

export async function prepareDocumentReviewTrial(
  sources: CurrentProjectSourceBytes,
  actor: Actor,
  sampleInput: string,
): Promise<z.infer<typeof BoundDocumentReviewInput> | null> {
  const input = BoundDocumentReviewInput.safeParse(await readDocumentReviewSources(sources, actor, sampleInput));
  return input.success ? input.data : null;
}

export async function prepareDocumentReviewDispositionTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: Actor,
  sampleInput: string,
): Promise<z.infer<typeof DocumentReviewDispositionInput> | null> {
  const scope = await resolveSyntheticTrialActor(policy, actor);
  if (!scope) return null;
  const input = DocumentReviewDispositionInput.safeParse(await readDocumentReviewSources(sources, actor, sampleInput, scope.projectId));
  return input.success ? input.data : null;
}

const dispositionFile = "document-review-disposition-draft.json";

export function documentReviewTrialScript(input: z.infer<typeof BoundDocumentReviewInput>): string {
  return reviewScript(input, "document-review-draft.json");
}

export function documentReviewDispositionTrialScript(input: z.infer<typeof DocumentReviewDispositionInput>): string {
  return reviewScript(input, dispositionFile);
}

function reviewScript(input: z.infer<typeof BoundDocumentReviewInput>, fileName: string): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${fileName}'), JSON.stringify(method.review(input)));`,
    "console.log('Exact-text review draft saved; review pending.');",
    "```",
  ].join("\n");
}

export function matchesDocumentReviewDispositionDraft(
  input: z.infer<typeof DocumentReviewDispositionInput>,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== dispositionFile) return false;
  try {
    const output = DocumentReviewDispositionOutput.parse(
      JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")),
    );
    const standard = input.reviewStandard;
    if (output.artifactVersionId !== input.artifactVersionId || output.contentHash !== input.contentHash ||
        JSON.stringify(output.sources) !== JSON.stringify(input.sources) ||
        output.reviewStandard.standardId !== standard.standardId ||
        output.reviewStandard.standardVersion !== standard.standardVersion ||
        output.criteria.length !== standard.criteria.length) return false;

    const absent = standard.criteria.filter((criterion, index) => output.criteria[index]?.status === "not-met");
    const blocks = new Map(input.blocks.map(block => [block.blockId, block.text]));
    const notReviewed = input.expectedBlockIds.filter(blockId => !blocks.has(blockId));
    if (output.parseCoverage !== blocks.size / input.expectedBlockIds.length ||
        JSON.stringify(output.notReviewed) !== JSON.stringify(notReviewed)) return false;

    if (!standard.criteria.every((criterion, index) => {
      const result = output.criteria[index];
      const text = blocks.get(criterion.blockId);
      if (!result || text === undefined || result.criterionId !== criterion.criterionId ||
          result.anchor.blockId !== criterion.blockId) return false;
      return text.includes(criterion.requiredText)
        ? result.status === "met" && result.anchor.quote === criterion.requiredText
        : result.status === "not-met" && result.anchor.quote === "";
    }) || output.findings.length !== absent.length ||
        !absent.every((criterion, index) => {
          const finding = output.findings[index];
          return finding?.criterionId === criterion.criterionId && finding.severity === criterion.defaultSeverity &&
            finding.anchor.blockId === criterion.blockId && finding.requiredOutcome === criterion.requiredText;
        })) return false;

    const disposition = absent.some(criterion => criterion.defaultSeverity === "blocker") ? "revise"
      : absent.some(criterion => criterion.defaultSeverity === "major") ? "approve-with-changes" : "approve-recommended";
    return output.recommendedDisposition === disposition;
  } catch {
    return false;
  }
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
