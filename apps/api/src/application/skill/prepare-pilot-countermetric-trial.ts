import { z } from "zod";
import {
  BoundPilotCountermetricInput, BoundPilotCountermetricOutput, PilotCountermetricFile, PilotCountermetricSourceRequest,
} from "@repo/contracts/pilot-countermetric-candidate";
import { isDeepStrictEqual } from "node:util";
import type { PinnedSkillContent } from "../agent-run/ports";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

type Request = z.infer<typeof PilotCountermetricSourceRequest>;
type Locator = Request["primary"];

export async function preparePilotCountermetricTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof BoundPilotCountermetricInput> | null> {
  try {
    const { projectId, processKey, planInstanceRef, pilotId, baselineWindow, pilotWindow, primary, counter } =
      PilotCountermetricSourceRequest.parse(JSON.parse(sampleInput));
    if (projectId !== actor.projectId || baselineWindow === pilotWindow || primary.versionId === counter?.versionId) return null;

    async function resolve(locator: Locator, role: "primary" | "counter") {
      const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId: locator.versionId, expectedSha256: locator.sha256,
      });
      if (!bytes.length || bytes.length > 16_384 || bytes.length !== metadata.sizeBytes ||
          metadata.versionId !== locator.versionId || metadata.contentHash !== locator.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== locator.sha256) throw Error("Invalid pilot source");
      const file = PilotCountermetricFile.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      if (file.processKey !== processKey || file.planInstanceRef !== planInstanceRef || file.pilotId !== pilotId ||
          file.baselineWindow !== baselineWindow || file.pilotWindow !== pilotWindow || file.role !== role) {
        throw Error("Wrong pilot source coordinates");
      }
      return {
        input: { direction: file.direction, baseline: file.baseline, observed: file.observed, sourceRef: `source-${locator.sha256}` },
        bound: { ...locator, artifactId: metadata.artifactId },
      };
    }

    const main = await resolve(primary, "primary");
    const guardrail = counter ? await resolve(counter, "counter") : null;
    if (guardrail?.bound.artifactId === main.bound.artifactId) return null;
    return BoundPilotCountermetricInput.parse({
      input: { syntheticOnly: true, mode: "review-pilot", pilotId, primary: main.input, counter: guardrail?.input ?? null },
      binding: { projectId, processKey, planInstanceRef, pilotId, baselineWindow, pilotWindow,
        primary: main.bound, counter: guardrail?.bound ?? null },
    });
  } catch {
    return null;
  }
}

const draftFile = "pilot-countermetric-draft.json";

export function isExactPilotCountermetricCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "continuous-improvement" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "ab973d2fda381a84c0c6006879d3ccffe38b5d9027e10415bc46e44a985a2cff";
}

export async function prepareBoundPilotCountermetricTrial(
  policy: SyntheticTrialProject | undefined, sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string }, sampleInput: string,
) {
  const scope = await resolveSyntheticTrialActor(policy, actor);
  return scope ? preparePilotCountermetricTrial(sources, scope, sampleInput) : null;
}

export function pilotCountermetricTrialScript(prepared: z.infer<typeof BoundPilotCountermetricInput>) {
  const data = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const { input, binding } = JSON.parse(Buffer.from('${data}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify({ ...review(input), binding }));`,
    "console.log('Pilot countermetric draft requires human review.');",
    "```",
  ].join("\n");
}

export function matchesPilotCountermetricDraft(
  prepared: z.infer<typeof BoundPilotCountermetricInput>,
  files: readonly { name: string; contentBase64: string }[],
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const draft = BoundPilotCountermetricOutput.parse(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(files[0].contentBase64, "base64"))),
    );
    const { input, binding } = prepared;
    const compare = ({ sourceRef, baseline, observed, direction }: typeof input.primary) => ({
      sourceRef, directionalDelta: baseline === null || observed === null ? null
        : direction === "higher-better" ? observed - baseline : baseline - observed,
    });
    const primary = compare(input.primary);
    const counter = input.counter ? compare(input.counter) : null;
    let observation: typeof draft.observation = "insufficient-data";
    if (counter && counter.directionalDelta !== null && primary.directionalDelta !== null) {
      if (counter.directionalDelta < 0) observation = "counter-metric-worse";
      else if (primary.directionalDelta <= 0) observation = "primary-not-improved";
      else observation = "review-checks-met";
    }
    const meetsStandardizeIf = observation === "counter-metric-worse" || observation === "primary-not-improved"
      ? false : "cannot-assess";
    return isDeepStrictEqual(draft, {
      pilotId: input.pilotId, primary, counter, observation, meetsStandardizeIf, humanDecisionRequired: true, binding,
    });
  } catch {
    return false;
  }
}
