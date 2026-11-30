import { z } from "zod";
import {
  BoundPilotCountermetricInput, PilotCountermetricFile, PilotCountermetricSourceRequest,
} from "@repo/contracts/pilot-countermetric-candidate";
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
