import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import type { PinnedSkillContent } from "../agent-run/ports";
import { newWorkSkillSchemaValidator } from "../work-eval/machine-schema-validator";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import { parseWorkSkillManifest } from "../../domain/skill/work-skill-manifest";
import type { OrgId } from "../../domain/org-id";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const exactDigest = "255b281988212fc45772facc774042993d20f89b5270d09e22605b4569141bd3";
const compatibility = "S070-project-carryover-capacity-v1";
const id = z.string().min(1).max(160);
const sourceRequest = z.object({
  compatibility: z.literal(compatibility),
  source: z.object({ artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/u) }).strict(),
}).strict();
const outputName = "sprint-carryover-source-draft.json";

interface CapacityFixture {
  market: string;
  startDate: string;
  endDate: string;
  ceremonyHours: number;
  onCallDrag?: number;
  hoursPerDay?: number;
  members: { principalId: string; allocation: number; ptoDates: string[]; onCallDates: string[];
    recurringMeetingHoursPerWeek: number }[];
  mustItems: { candidateId: string; estimateSource: string }[];
  carryover: { candidateId: string; tier: string; remainingPersonDays: number; carryCount: number;
    estimateSource: string; carryReason?: string }[];
}

export function isS070CarryoverSourceTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  try {
    return skill.stableName === "sprint-planning" && JSON.parse(sampleInput)?.compatibility === compatibility;
  } catch {
    return false;
  }
}

/** Internal admission helper. Project comes from the host's synthetic trial policy, and the
 * authorized file supplies synthetic estimates. Neither the fixture nor this helper asserts full W030 readiness.
 * The calling trial entry must still authorize the actor and installed version normally.
 */
export async function prepareBoundS070CarryoverTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    const request = sourceRequest.safeParse(JSON.parse(sampleInput));
    const pkg = skill.package;
    if (!request.success || skill.stableName !== "sprint-planning" || !skill.versionId || pkg?.versionId !== skill.versionId) return null;
    const files = pkg.files.map(file => ({ path: file.path, bytes: Buffer.from(file.contentBase64, "base64") }));
    if (workSkillSourceContentDigest(files) !== exactDigest) return null;
    const markdown = files.find(file => file.path === "SKILL.md")?.bytes.toString("utf8");
    if (!markdown) return null;
    const manifest = parseWorkSkillManifest("SKILL.md", markdown);
    if (manifest.kind !== "valid") return null;

    const context = await resolveSyntheticTrialActor(policy, actor);
    if (!context) return null;
    const ref = request.data.source;
    const { metadata, bytes } = await sources.readCurrentBytes(context.orgId, context.userId, context.projectId,
      { versionId: ref.versionId, expectedSha256: ref.sha256 });
    if (metadata.artifactId !== ref.artifactId || metadata.versionId !== ref.versionId ||
        metadata.contentHash !== ref.sha256 || metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 256 * 1024 ||
        versionContentHash([computeContentHash(bytes)]) !== ref.sha256) return null;
    const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const compiler = newWorkSkillSchemaValidator();
    if (!compiler.compile(manifest.manifest.inputSchema)(input)) return null;
    const fixture = input as CapacityFixture;
    const verifyOutput = compiler.compile(manifest.manifest.outputSchema);

    const payload = Buffer.from(JSON.stringify(input)).toString("base64");
    const script = [
      "```run_script",
      "const fs = require('node:fs'), path = require('node:path');",
      "const { preflight } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/capacity.cjs'));",
      `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
      `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${outputName}'), JSON.stringify(preflight(input)));`,
      "```",
    ].join("\n");
    return {
      versionId: skill.versionId,
      script,
      outputName,
      matchesOutput: (files: readonly { name: string; contentBase64: string }[]) =>
        matchesFile(files, fixture, verifyOutput),
      window: { start: fixture.startDate, end: fixture.endDate },
      origin: { ...ref, projectId: context.projectId, inputAuthority: "fixture-declared-project-file" as const },
    };
  } catch {
    return null;
  }
}


function matchesFile(files: readonly { name: string; contentBase64: string }[], input: CapacityFixture, verify: (data: unknown) => boolean): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== outputName || input.market !== "US") return false;
  try {
    const output: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64")));
    if (!verify(output)) return false;
    const candidateIds = [...input.mustItems, ...input.carryover].map(item => item.candidateId);
    if (new Set(candidateIds).size !== candidateIds.length ||
        input.carryover.some(item => !item.carryReason || item.estimateSource !== "carryover-remaining") ||
        new Set(input.members.map(item => item.principalId)).size !== input.members.length) return false;

    const start = Date.parse(input.startDate + "T00:00:00Z");
    const end = Date.parse(input.endDate + "T00:00:00Z");
    const dayMs = 86_400_000;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start >= 42 * dayMs) return false;
    const weekdays = new Set<string>();
    for (let time = start; time <= end; time += dayMs) {
      const date = new Date(time), weekday = date.getUTCDay();
      if (weekday > 0 && weekday < 6) weekdays.add(date.toISOString().slice(0, 10));
    }
    const people = input.members.map(member => {
      const eligiblePto = new Set(member.ptoDates.filter(date => weekdays.has(date)));
      const onCall = new Set(member.onCallDates.filter(date => weekdays.has(date) && !eligiblePto.has(date)));
      const meetingDays = (input.ceremonyHours + member.recurringMeetingHoursPerWeek * weekdays.size / 5) / (input.hoursPerDay ?? 8);
      const onCallDaysLost = onCall.size * (input.onCallDrag ?? 0.5);
      return {
        principalId: member.principalId, workingDays: weekdays.size, ptoDays: eligiblePto.size, meetingDays,
        onCallDaysLost, allocation: member.allocation, source: "declared-by-caller",
        availablePersonDays: Math.max(0, weekdays.size - eligiblePto.size - meetingDays - onCallDaysLost) * member.allocation,
      };
    });
    const capacity = people.reduce((load, member) => load + member.availablePersonDays, 0);
    const limit = capacity * 0.6;
    const active = input.carryover.filter(item => item.tier !== "wont").map(({ candidateId, tier, remainingPersonDays }) => ({
      candidateId, tier, remainingPersonDays,
    }));
    const remainingLoad = active.reduce((sum, item) => sum + item.remainingPersonDays, 0);
    const deprioritized = input.carryover.filter(item => item.tier === "wont").map(item => item.candidateId);
    const chronicCarryover = input.carryover.filter(item => item.carryReason === "underestimated" && item.carryCount >= 2)
      .map(({ candidateId }) => ({ candidateId, kind: "chronic-carryover", recommendation: "split-for-review" }));
    return isDeepStrictEqual(output, {
      mode: "capacity-carryover-preflight", capacity: { basis: "cold-start", unit: "person-days", people, capacity,
        loadCeiling: 0.6, committedLoadLimit: limit },
      carryover: { active, deprioritized, chronicCarryover, remainingLoad,
        status: remainingLoad > limit + 1e-9 ? "carryover-alone-exceeds-limit" : "within-carryover-only-limit" },
      assumptions: ["undeclared-us-holidays-not-deducted", "roster-declared-by-caller"],
      risks: ["no-velocity-baseline"],
      needsEstimate: input.mustItems.filter(item => item.estimateSource !== "team").map(item => item.candidateId),
    });
  } catch {
    return false;
  }
}
