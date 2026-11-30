import { isDeepStrictEqual } from "node:util";
import { RenewalTrackingCandidateInput, RenewalTrackingCandidateOutput } from "@repo/contracts/renewal-tracking-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "a44b14cb0c339559cf838f5911ee6504d2a27a83569c0bca1614e3b1f4c8c156";
const register = RenewalTrackingCandidateInput.shape.register;
const ref = register.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = RenewalTrackingCandidateInput.omit({ register: true }).extend({
  compatibility: z.literal("S116-project-renewal-register-v1"), register: ref,
});
const syntheticOnly = z.literal(true);
const agreement = register.shape.agreements.element;
const notice = agreement.shape.recordedNotice.unwrap();
const noticeRef = notice.pick({ anchor: true }).extend({ source: ref });
const entry = agreement.pick({ agreementId: true, termsAnchor: true }).extend({
  source: ref, recordedNotice: noticeRef.nullable(),
});
const registerFile = register.omit({ source: true, agreements: true }).extend({
  syntheticOnly, kind: z.literal("renewal-register"), entries: z.array(entry).max(40),
  asOf: RenewalTrackingCandidateInput.shape.scope.shape.asOf,
});
const agreementFile = agreement.omit({ source: true, recordedNotice: true }).extend({
  syntheticOnly, kind: z.literal("renewal-agreement-terms"),
});
const noticeFile = notice.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("renewal-notice-record"), agreementId: agreement.shape.agreementId,
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactRenewalTrackingCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "renewal-tracking" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticRenewalTrackingTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof RenewalTrackingCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S116_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const index = registerFile.parse(await read(parsed.register));
    if (index.asOf !== parsed.scope.asOf || new Set(index.entries.map(item => item.agreementId)).size !== index.entries.length) return null;
    const agreements: z.infer<typeof agreement>[] = [];
    for (const item of index.entries) {
      const { syntheticOnly: _synthetic, kind: _kind, ...terms } = agreementFile.parse(await read(item.source));
      if (terms.agreementId !== item.agreementId || terms.termsAnchor !== item.termsAnchor) return null;
      let recordedNotice: z.infer<typeof notice> | null = null;
      if (item.recordedNotice) {
        const verified = noticeFile.parse(await read(item.recordedNotice.source));
        if (verified.agreementId !== terms.agreementId || verified.anchor !== item.recordedNotice.anchor) return null;
        recordedNotice = { sentOn: verified.sentOn, anchor: verified.anchor, source: coordinate(item.recordedNotice.source) };
      }
      agreements.push({ ...terms, source: coordinate(item.source), recordedNotice });
    }
    return RenewalTrackingCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      register: { source: coordinate(parsed.register), jurisdiction: index.jurisdiction, reviewLeadDays: index.reviewLeadDays, agreements },
    });
  } catch {
    return null;
  }
}

export async function prepareRenewalTrackingTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticRenewalTrackingTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof RenewalTrackingCandidateInput>;
type TrialOutput = z.infer<typeof RenewalTrackingCandidateOutput>;

export function renewalTrackingTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { track } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/track.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'renewal-review-draft.json'), JSON.stringify(track(input)));",
    "console.log('Renewal tracking saved for human review.');",
    "```",
  ].join("\n");
}

function expectedRenewals(input: TrialInput): TrialOutput["renewals"] {
  const dayMs = 86_400_000;
  const toDay = (date: string) => Date.parse(date) / dayMs;
  return input.register.agreements.map(({ agreementId, recordedNotice, ...terms }) => {
    const base = { agreementId, terms, notice: recordedNotice, cutoff: null, daysUntilCutoff: null };
    if (terms.automatic === false) return { ...base, status: "not-automatic" };
    if (terms.automatic === null || terms.renewalOn === null || terms.noticeDays === null) {
      return { ...base, status: "terms-unknown" };
    }
    const cutoffDay = toDay(terms.renewalOn) - terms.noticeDays;
    const formatted = new Date(cutoffDay * dayMs).toISOString();
    if (formatted.length !== 24) return { ...base, status: "terms-unknown" };
    const cutoff = formatted.slice(0, 10);
    const daysUntilCutoff = cutoffDay - toDay(input.scope.asOf);
    const status = recordedNotice
      ? recordedNotice.sentOn > input.scope.asOf ? "notice-date-unverified"
        : recordedNotice.sentOn <= cutoff ? "recorded-on-time" : "recorded-after-cutoff"
      : daysUntilCutoff < 0 ? "cutoff-passed-without-record"
        : daysUntilCutoff === 0 ? "due-today"
        : daysUntilCutoff <= input.register.reviewLeadDays ? "within-review-window" : "outside-review-window";
    return { ...base, status, cutoff, daysUntilCutoff };
  });
}

export function matchesRenewalTrackingDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "renewal-review-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = RenewalTrackingCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, register } = input;
    if (!isDeepStrictEqual(result.scope, scope) || !isDeepStrictEqual(result.sourceRefs, { register: register.source }) ||
        new Set(register.agreements.map(item => item.agreementId)).size !== register.agreements.length) return false;
    const overlayMatches = scope.jurisdiction === register.jurisdiction;
    const renewals = overlayMatches ? expectedRenewals(input) : [];
    const statuses = new Set(renewals.map(item => item.status));
    const unknown = statuses.has("terms-unknown") || statuses.has("notice-date-unverified");
    const upcoming = statuses.has("due-today") || statuses.has("within-review-window");
    const past = statuses.has("cutoff-passed-without-record") || statuses.has("recorded-after-cutoff");
    return result.summary === (overlayMatches ? "pending-human-review" : "blocked-overlay") &&
      JSON.stringify(result.renewals) === JSON.stringify(renewals.map(row => RenewalTrackingCandidateOutput.shape.renewals.element.parse(row))) &&
      isDeepStrictEqual(result.validation, { overlayMatches, termsComplete: overlayMatches && !unknown }) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-register"] : []),
        ...(unknown ? ["confirm-missing-terms-or-notice"] : []),
        ...(upcoming ? ["review-upcoming-cutoff"] : []),
        ...(past ? ["review-past-cutoff"] : []),
      ]);
  } catch {
    return false;
  }
}
