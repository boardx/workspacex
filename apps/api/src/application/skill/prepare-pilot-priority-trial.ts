import type { ObjectStore } from "../artifact/ports";
import type { TrialRunRow } from "./trial-run-async-ports";
import { readSourceBoundTrialDraft } from "./read-source-bound-trial-draft";
import { isDeepStrictEqual } from "node:util";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { z } from "zod";
import { PilotPriorityInput, PilotPriorityOutput } from "@repo/contracts/pilot-priority-candidate";
import type { OrgId } from "../../domain/org-id";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

export const PILOT_PRIORITY_DRAFT = "pilot-priority-draft.json";

const coordinate = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,79}$/);
const source = z.object({ versionId: z.string().uuid(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const request = z.object({ projectId: z.string().uuid(), processKey: coordinate, planInstanceRef: coordinate, source }).strict();
const evidence = z.object({ processKey: coordinate, planInstanceRef: coordinate, input: PilotPriorityInput }).strict();

export async function preparePilotPriorityTrial(
  policy: SyntheticTrialProject | undefined,
  reader: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;
    const { projectId, processKey, planInstanceRef, source } = request.parse(JSON.parse(sampleInput));
    if (projectId !== scope.projectId) return null;
    const { metadata, bytes } = await reader.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (!bytes.length || bytes.length > 32_768 || bytes.length !== metadata.sizeBytes ||
        metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;
    const file = evidence.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (file.processKey !== processKey || file.planInstanceRef !== planInstanceRef) return null;
    return { input: file.input, binding: { projectId, processKey, planInstanceRef, ...source, artifactId: metadata.artifactId } };
  } catch {
    return null;
  }
}

export function pilotPriorityTrialScript(prepared: NonNullable<Awaited<ReturnType<typeof preparePilotPriorityTrial>>>) {
  const base64 = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "const fs = require('node:fs'), path = require('node:path');",
    "const { plan } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/plan.cjs'));",
    `const { input, binding } = JSON.parse(Buffer.from('${base64}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, "${PILOT_PRIORITY_DRAFT}"), JSON.stringify({ ...plan(input), binding }));`,
    "console.log('Pilot prioritization draft requires human review.');",
  ].join("\n");
}

export function isExactPilotPriorityCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "continuous-improvement" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "718b88d6a36ee0e247d107af615ea38346bcb72e701000b68eaf937b35bf0006";
}

function readPilotPriorityDraft(
  prepared: NonNullable<Awaited<ReturnType<typeof preparePilotPriorityTrial>>>,
  files: readonly { name: string; contentBase64: string }[],
) {
  if (files.length !== 1 || files[0]?.name !== PILOT_PRIORITY_DRAFT) return null;
  try {
    const { input, binding } = prepared;
    const { binding: actualBinding, ...draft } = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(files[0].contentBase64, "base64")),
    );
    const availableSlots = Math.max(0, input.maxConcurrentPilots - input.activePilots);
    const weights = { confirmed: 3, provisional: 2, low: 1 } as const;
    const eligible: Omit<z.infer<typeof PilotPriorityOutput>["ranked"][number], "disposition">[] = [];
    const held: z.infer<typeof PilotPriorityOutput>["held"] = [];
    for (const { id, rootCauseId, disposition, confidence, impact, effort } of input.candidates) {
      if (rootCauseId === null || !input.rootCauseIds.includes(rootCauseId)) held.push({ id, reason: "ungrounded" });
      else if (disposition !== "accepted-fixture") held.push({ id, reason: "not-accepted" });
      else if (impact === null || confidence === null || effort === null) held.push({ id, reason: "missing-priority-input" });
      else eligible.push({ id, rootCauseId, numerator: impact * weights[confidence], denominator: effort.hours, effortRef: effort.ref });
    }
    eligible.sort((left, right) => right.numerator * left.denominator - left.numerator * right.denominator);
    const ranked = eligible.map((candidate, index) => ({
      ...candidate, disposition: index < availableSlots ? "proposed-pilot" : "queued",
    }));
    const parsed = PilotPriorityOutput.parse(draft);
    return isDeepStrictEqual(actualBinding, binding) && isDeepStrictEqual(parsed, {
      availableSlots, ranked, held, humanDecisionRequired: true,
    }) ? { ...parsed, binding } : null;
  } catch {
    return null;
  }
}

export function matchesPilotPriorityDraft(...args: Parameters<typeof readPilotPriorityDraft>) {
  return readPilotPriorityDraft(...args) !== null;
}

export async function readSavedPilotPriorityDraft(
  deps: { policy: SyntheticTrialProject | undefined; reader: CurrentProjectSourceBytes; objects: Pick<ObjectStore, "get"> },
  actor: { orgId: OrgId; userId: string },
  row: TrialRunRow,
  pinned: PinnedSkillContent,
) {
  return readSourceBoundTrialDraft({
    objects: deps.objects, actorId: actor.userId, row, pinned,
    expectedName: PILOT_PRIORITY_DRAFT, isExactPackage: isExactPilotPriorityCandidate,
    prepareCurrentInput: () => preparePilotPriorityTrial(deps.policy, deps.reader, actor, row.sampleInput),
    validate: readPilotPriorityDraft,
  });
}
