import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import type { TrialRunRow } from "./trial-run-async-ports";
import {
  AuditApprovalRegister, AuditJournalControlInput, AuditJournalControlOutput, AuditJournalControlRequest, AuditPostingRegister,
} from "@repo/contracts/audit-journal-control-candidate";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

export async function prepareAuditJournalControl(
  sources: CurrentProjectSourceBytes, actor: { orgId: OrgId; userId: string }, raw: unknown,
) {
  try {
    const request = AuditJournalControlRequest.parse(raw);
    const read = async (reference: typeof request.postings) => {
      const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, request.projectId, reference);
      if (bytes.length > 262144 || bytes.length !== metadata.sizeBytes || metadata.versionId !== reference.versionId ||
          metadata.contentHash !== reference.expectedSha256 ||
          versionContentHash([computeContentHash(bytes)]) !== reference.expectedSha256) throw new Error();
      return {
        source: { versionId: metadata.versionId, artifactId: metadata.artifactId, sha256: metadata.contentHash },
        data: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown,
      };
    };
    const [postings, approvals] = await Promise.all([read(request.postings), read(request.approvals)]);
    if (postings.source.artifactId === approvals.source.artifactId) return null;
    return AuditJournalControlInput.parse({
      projectId: request.projectId, sources: { postings: postings.source, approvals: approvals.source },
      postings: AuditPostingRegister.parse(postings.data), approvals: AuditApprovalRegister.parse(approvals.data),
    });
  } catch {
    return null;
  }
}

const trialRequest = AuditJournalControlRequest.extend({ compatibility: z.literal("W038-audit-journal-raw-v1") });
const draftName = "journal-review.json";
const digest = "4f5070bdae4942e4ce7197c430afb2f4a5d2fa22f41dfa2b66b1ceac4ded8742";
type JournalInput = z.infer<typeof AuditJournalControlInput>;
type JournalOutput = z.infer<typeof AuditJournalControlOutput>;
type Actor = { orgId: OrgId; userId: string };

export function isExactAuditJournalControlCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "audit-support" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({ path: file.path, bytes: Buffer.from(file.contentBase64, "base64") }))) === digest;
}

export async function prepareAuditJournalControlTrial(
  policy: SyntheticTrialProject | undefined, sources: CurrentProjectSourceBytes, actor: Actor, sampleInput: string,
) {
  try {
    const { compatibility: _compatibility, ...request } = trialRequest.parse(JSON.parse(sampleInput));
    const trusted = await resolveSyntheticTrialActor(policy, actor);
    return trusted?.projectId === request.projectId ? await prepareAuditJournalControl(sources, trusted, request) : null;
  } catch {
    return null;
  }
}

export function auditJournalControlTrialScript(input: JournalInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { prepare } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/prepare.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftName}'), JSON.stringify(prepare(input)));`,
    "console.log('Journal source checks saved for human review.');",
    "```",
  ].join("\n");
}

export function verifiedAuditJournalControlOutput(
  input: JournalInput, files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): JournalOutput | null {
  const [file] = files;
  if (files.length !== 1 || file?.name !== draftName) return null;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes || bytes.length > 262144) return null;
  try {
    const draft = AuditJournalControlOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (draft.projectId !== input.projectId || !isDeepStrictEqual(draft.sources, input.sources)) return null;
    const postings = new Set(input.postings.entries.map(row => row.entryId));
    if (postings.size !== input.postings.entries.length ||
        new Set(input.approvals.entries.map(row => row.approvalId)).size !== input.approvals.entries.length) return null;
    const orphanIds = input.approvals.entries.filter(row => !postings.has(row.entryId)).map(row => row.approvalId);
    const conclusions = input.postings.entries.map((row): JournalOutput["conclusions"][number] => {
      const related = input.approvals.entries.filter(item => item.entryId === row.entryId);
      const result: JournalOutput["conclusions"][number] = {
        entryId: row.entryId, approvalIds: related.map(item => item.approvalId), status: "unknown", issues: [],
      };
      const [approval] = related;
      if (!approval || related.length !== 1) {
        result.issues.push(approval ? "conflicting-approvals" : "missing-approval");
        return result;
      }
      const ordered = row.postedAt !== null && approval.approvedAt !== null;
      if (row.preparerId && approval.reviewerId === row.preparerId) result.issues.push("self-approval");
      if (approval.approvedAt !== null && row.postedAt !== null && Date.parse(approval.approvedAt) > Date.parse(row.postedAt)) result.issues.push("approved-after-posting");
      const violation = result.issues.length > 0;
      if (ordered && approval.approvedAt === row.postedAt) result.issues.push("ordering-indeterminate");
      if (!ordered || !row.preparerId || !approval.reviewerId) result.issues.push("missing-control-evidence");
      result.status = violation ? "exception" : result.issues.length ? "unknown" : "no-observed-exception";
      return result;
    });
    return isDeepStrictEqual(draft.conclusions, conclusions) &&
      isDeepStrictEqual(draft.approvalIdsWithoutPosting, orphanIds) ? draft : null;
  } catch {
    return null;
  }
}

export function requestsAuditJournalControlDraft(row: TrialRunRow): boolean {
  if (row.status !== "succeeded" || !row.artifacts.some(file => file.name === draftName)) return false;
  try {
    return JSON.parse(row.sampleInput)?.compatibility === trialRequest.shape.compatibility.value;
  } catch {
    return false;
  }
}

export async function readSavedAuditJournalControlDraft(
  policy: SyntheticTrialProject | undefined, sources: CurrentProjectSourceBytes,
  objects: Pick<ObjectStore, "get">, actor: Actor, row: TrialRunRow, skill: PinnedSkillContent,
) {
  try {
    const [file] = row.artifacts;
    if (row.actorId !== actor.userId || row.versionId !== skill.versionId || !isExactAuditJournalControlCandidate(skill) ||
        !requestsAuditJournalControlDraft(row) || row.artifacts.length !== 1 ||
        file?.objectKey !== `skill-trial-runs/${row.id}/${draftName}`) return null;
    const parsed = await prepareAuditJournalControlTrial(policy, sources, actor, row.sampleInput);
    if (!parsed) return null;
    const bytes = await objects.get(file.objectKey);
    if (!bytes || bytes.length !== file.sizeBytes) return null;
    return verifiedAuditJournalControlOutput(parsed, [{ name: file.name, sizeBytes: file.sizeBytes, contentBase64: Buffer.from(bytes).toString("base64") }]);
  } catch {
    return null;
  }
}
