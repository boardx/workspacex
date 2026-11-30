import { isDeepStrictEqual } from "node:util";
import { MatterManagementCandidateInput, MatterManagementCandidateOutput } from "@repo/contracts/matter-management-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "2ac5c21ea839f74ee3b699fa413cb00619e01ec1f8f20d5488e257365c1f1635";
const ref = MatterManagementCandidateInput.shape.checklist.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const trialRequest = MatterManagementCandidateInput.omit({ checklist: true, history: true }).extend({
  compatibility: z.literal("S113-project-matter-history-v1"),
  checklist: ref,
  history: ref,
});
const syntheticOnly = z.literal(true);
const checklistFile = MatterManagementCandidateInput.shape.checklist.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("matter-stage-checklist"),
});
const history = MatterManagementCandidateInput.shape.history;
const event = history.shape.events.element;
const entry = event.pick({ sequence: true, anchor: true }).extend({ source: ref });
const indexFile = history.omit({ source: true, events: true }).extend({
  syntheticOnly, kind: z.literal("matter-history"), checklist: ref, entries: z.array(entry).max(50),
});
const eventFile = event.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("matter-stage-event"), matterId: history.shape.matterId,
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactMatterManagementCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "matter-management" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticMatterManagementTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof MatterManagementCandidateInput> | null> {
  try {
    const parsed = trialRequest.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.checklist.artifactId === parsed.history.artifactId ||
        parsed.checklist.versionId === parsed.history.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S113_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [checklistData, indexData] = await Promise.all([read(parsed.checklist), read(parsed.history)]);
    const checklist = checklistFile.parse(checklistData);
    const index = indexFile.parse(indexData);
    if (index.matterId !== parsed.scope.matterId || index.checklist.artifactId !== parsed.checklist.artifactId ||
        index.checklist.versionId !== parsed.checklist.versionId || index.checklist.sha256 !== parsed.checklist.sha256) return null;

    const events: z.infer<typeof event>[] = [];
    const seenVersions = new Set<string>();
    for (const item of index.entries) {
      if (seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { syntheticOnly: _synthetic, kind: _kind, matterId, ...fields } = eventFile.parse(await read(item.source));
      if (matterId !== index.matterId || fields.sequence !== item.sequence || fields.anchor !== item.anchor) return null;
      events.push({ ...fields, source: coordinate(item.source) });
    }
    return MatterManagementCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      checklist: {
        source: coordinate(parsed.checklist), jurisdiction: checklist.jurisdiction,
        initialStage: checklist.initialStage, allowedTransitions: checklist.allowedTransitions,
      },
      history: { source: coordinate(parsed.history), matterId: index.matterId, reportedStage: index.reportedStage, events },
    });
  } catch {
    return null;
  }
}

export async function prepareMatterManagementTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticMatterManagementTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof MatterManagementCandidateInput>;
type TrialOutput = z.infer<typeof MatterManagementCandidateOutput>;

export function matterManagementTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { reviewTimeline } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'matter-timeline-review.json'), JSON.stringify(reviewTimeline(input)));",
    "console.log('Matter timeline saved for human review.');",
    "```",
  ].join("\n");
}

export function matchesMatterManagementDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "matter-timeline-review.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = MatterManagementCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, checklist, history } = input;
    if (history.matterId !== scope.matterId || !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.evidence, { history: history.source, checklist: checklist.source })) return false;

    const overlayMatches = scope.jurisdiction === checklist.jurisdiction;
    const transitionKey = ({ from, to }: { from: string; to: string }) => JSON.stringify([from, to]);
    const allowed = new Set(checklist.allowedTransitions.map(transitionKey));
    if (allowed.size !== checklist.allowedTransitions.length ||
        new Set(history.events.map(item => item.sequence)).size !== history.events.length) return false;
    const ordered = overlayMatches ? [...history.events].sort((a, b) => a.sequence - b.sequence) : [];
    let previousStage = checklist.initialStage;
    let previousDate: string | null = null;
    let incomplete = false;
    const timeline: TrialOutput["timeline"] = ordered.map((item, index) => {
      let status: TrialOutput["timeline"][number]["status"];
      if (incomplete) status = "unverified-after-gap";
      else if (item.sequence !== index + 1) status = "sequence-gap";
      else if (item.from !== previousStage) status = "stage-discontinuity";
      else if (previousDate !== null && item.occurredOn < previousDate) status = "date-regression";
      else if (!allowed.has(transitionKey(item))) status = "transition-not-listed";
      else status = "consistent";
      if (status === "consistent") {
        previousStage = item.to;
        previousDate = item.occurredOn;
      } else {
        incomplete = true;
      }
      return { event: item, status };
    });
    const completeHistory = overlayMatches && !incomplete && timeline.length > 0;
    const reproducedStage = completeHistory ? previousStage : null;
    const reportedStage = overlayMatches ? history.reportedStage : null;
    const status = !overlayMatches ? "blocked-overlay"
      : !completeHistory ? "incomplete-history"
      : reportedStage === null ? "missing-report"
      : reportedStage === reproducedStage ? "matches" : "disagrees";
    return result.summary === (overlayMatches ? "pending-human-review" : "blocked-overlay") &&
      isDeepStrictEqual(result.timeline, timeline) &&
      isDeepStrictEqual(result.stageCheck, {
        reportedStage, reproducedStage, status, evidencedThroughStage: previousDate === null ? null : previousStage,
      }) &&
      isDeepStrictEqual(result.validation, { overlayMatches, completeHistory }) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-checklist"] : []),
        ...(overlayMatches && !completeHistory ? ["reconcile-event-history"] : []),
        ...(status === "disagrees" || status === "missing-report" ? ["confirm-reported-stage"] : []),
      ]);
  } catch {
    return false;
  }
}
