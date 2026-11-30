import { isDeepStrictEqual } from "node:util";
import { RenewalRadarCandidateInput, RenewalRadarCandidateOutput } from "@repo/contracts/renewal-radar-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "dc63152015305eda5180e0811941ee4ef1b82cdaa35137407a5d9b51bd10de05";
const ref = RenewalRadarCandidateInput.shape.snapshot.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = RenewalRadarCandidateInput.omit({ snapshot: true, policy: true }).extend({
  compatibility: z.literal("S033-project-renewal-radar-v1"), snapshot: ref, policy: ref,
});
const syntheticOnly = z.literal(true);
const projectId = RenewalRadarCandidateInput.shape.scope.shape.projectId;
const snapshotFile = RenewalRadarCandidateInput.shape.snapshot.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("renewal-contract-snapshot"), asOf: RenewalRadarCandidateInput.shape.scope.shape.asOf,
});
const policyFile = RenewalRadarCandidateInput.shape.policy.omit({ source: true }).extend({
  syntheticOnly, projectId, kind: z.literal("renewal-lead-policy"),
});

export function isExactRenewalRadarCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "renewal-radar" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticRenewalRadarTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof RenewalRadarCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.snapshot.artifactId === parsed.policy.artifactId ||
        parsed.snapshot.versionId === parsed.policy.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S033_SOURCE_MISMATCH");
      }
      return { raw: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown, source: { versionId, sha256 } };
    };
    const [snapshotArtifact, policyArtifact] = await Promise.all([read(parsed.snapshot), read(parsed.policy)]);
    const { kind: _snapshotKind, syntheticOnly: _snapshotSynthetic, projectId: snapshotProject, asOf, ...snapshot } =
      snapshotFile.parse(snapshotArtifact.raw);
    const { kind: _policyKind, syntheticOnly: _policySynthetic, projectId: policyProject, ...policy } = policyFile.parse(policyArtifact.raw);
    if (snapshotProject !== actor.projectId || policyProject !== actor.projectId ||
        asOf !== parsed.scope.asOf) return null;
    return RenewalRadarCandidateInput.parse({
      syntheticOnly: true, mode: parsed.mode, scope: parsed.scope,
      snapshot: { ...snapshot, source: snapshotArtifact.source },
      policy: { ...policy, source: policyArtifact.source },
    });
  } catch {
    return null;
  }
}

export async function prepareRenewalRadarTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticRenewalRadarTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof RenewalRadarCandidateInput>;
type CalendarRow = z.infer<typeof RenewalRadarCandidateOutput>["calendar"][number];

export function renewalRadarTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'renewal-radar-draft.json'), JSON.stringify(review(input)));",
    "console.log('Synthetic renewal calendar saved for review.');",
    "```",
  ].join("\n");
}

function shiftDate(day: string, offset: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return z.string().date().parse(date.toISOString().split("T")[0]);
}

export function matchesRenewalRadarDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "renewal-radar-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const output = RenewalRadarCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, snapshot, policy } = input;
    if (snapshot.source.versionId === policy.source.versionId ||
        new Set(snapshot.contracts.map(row => row.contractId)).size !== snapshot.contracts.length ||
        !isDeepStrictEqual(output.scope, scope) ||
        !isDeepStrictEqual(output.evidence, { snapshot: snapshot.source, policy: policy.source })) return false;
    const dayMillis = 86_400_000;
    const end = Date.parse(scope.asOf) + scope.windowDays * dayMillis;
    const calendar: CalendarRow[] = [];
    for (const row of snapshot.contracts) {
      const { contractId, expiresOn, autoRenews, noticeDays, signal, anchor } = row;
      if (expiresOn !== null && (expiresOn < scope.asOf || Date.parse(expiresOn) > end)) continue;

      const noticeDeadline = expiresOn !== null && autoRenews === true && noticeDays !== null
        ? shiftDate(expiresOn, -noticeDays) : null;
      const actionBy = noticeDeadline !== null ? shiftDate(noticeDeadline, -policy.internalLeadDays)
        : expiresOn !== null && autoRenews === false ? shiftDate(expiresOn, -policy.procurementLeadDays) : null;
      const assessment: Pick<CalendarRow, "verdict" | "reason"> =
        signal === "non-renewal-notice-received" || signal === "health-red" ? { verdict: "at-risk", reason: signal }
          : signal === "open-escalation" ? { verdict: "needs-attention", reason: signal }
            : actionBy === null ? { verdict: "insufficient-evidence", reason: "terms-unverified" }
              : signal === "recent-activity" ? { verdict: "on-track", reason: signal }
                : { verdict: "insufficient-evidence", reason: "signals-unverified" };
      calendar.push({ contractId, anchor, expiresOn, noticeDeadline, actionBy, ...assessment });
    }
    calendar.sort((a, b) => {
      const aDate = a.actionBy ?? "9999-99-99";
      const bDate = b.actionBy ?? "9999-99-99";
      if (aDate !== bDate) return aDate < bDate ? -1 : 1;
      return a.contractId < b.contractId ? -1 : a.contractId > b.contractId ? 1 : 0;
    });

    const unknowns = calendar.filter(row => row.actionBy === null || row.verdict === "insufficient-evidence").map(row => row.contractId);
    const riskFlags = calendar.filter(row => row.verdict === "at-risk" || row.verdict === "needs-attention").map(row => row.contractId);
    return isDeepStrictEqual(output.calendar, calendar) && isDeepStrictEqual(output.unknowns, unknowns) &&
      isDeepStrictEqual(output.riskFlags, riskFlags) &&
      isDeepStrictEqual(output.recommendedActions, [
        ...(unknowns.length ? ["verify-missing-terms-or-signals"] : []),
        ...(riskFlags.length ? ["review-flagged-renewals"] : []),
      ]) && output.validation.completeWithinWindow === (unknowns.length === 0);
  } catch {
    return false;
  }
}
