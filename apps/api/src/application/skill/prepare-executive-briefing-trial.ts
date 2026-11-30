import { ExecutiveBriefingCandidateInput, ExecutiveBriefingCandidateOutput } from "@repo/contracts/executive-briefing-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

// S020 1.0.2 only changes the empty-array JSON Schema; the preliminary method is byte-identical.
const legacyCandidateDigests = new Set([
  "144e200d37f50faad2c86b1f75e9e64d38c77790cd06b0b173502958b17c610c",
  "caa7f37374357f8cb750eff1765539fd47f1a71558c55dceb9d66c3d3025bfc4",
]);
const budgetCandidateDigest = "770791254f2d9f9b37c1f8e5297200457aaea861e6a93457de1da106a7a7636a";
const Request = ExecutiveBriefingCandidateInput.pick({ question: true, audience: true, lengthBudget: true }).extend({
  compatibility: z.literal("S020-project-preliminary-brief-v1"),
  source: z.object({
    versionId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  }).strict(),
});
const FixtureClaim = ExecutiveBriefingCandidateInput.shape.items.element.omit({
  independentSupportCount: true, supportClusterIds: true, overclaimAllowed: true, partialSupportedVersion: true,
}).extend({ allowedAssertion: z.enum(["preliminary", "hypothesis-only", "omit"]) });
const SourceFixture = z.object({
  compatibility: z.literal("S020-synthetic-preliminary-source-v1"),
  items: FixtureClaim.array().min(1).max(120),
  requiredCaveats: ExecutiveBriefingCandidateInput.shape.requiredCaveats,
}).strict();

type TrialVariant = "legacy" | "budget-fit";

export function executiveBriefingTrialVariant(skill: PinnedSkillContent): TrialVariant | null {
  const pkg = skill.package;
  if (skill.stableName !== "executive-briefing" || !skill.versionId || pkg?.versionId !== skill.versionId) return null;
  const digest = workSkillSourceContentDigest(pkg.files.map(file => ({
    path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
  })));
  if (digest === budgetCandidateDigest) return "budget-fit";
  return digest !== null && legacyCandidateDigests.has(digest) ? "legacy" : null;
}

export function isExactExecutiveBriefingCandidate(skill: PinnedSkillContent): boolean {
  return executiveBriefingTrialVariant(skill) !== null;
}

/** The existing supplied-material contract does not invoke the project reader. */
export function isSuppliedExecutiveBriefingTrialInput(sampleInput: string): boolean {
  try {
    return ExecutiveBriefingCandidateInput.safeParse(JSON.parse(sampleInput)).success;
  } catch {
    return false;
  }
}

/** Prepares synthetic source material for a preliminary draft. It does not
 * turn versioned project bytes into independently verified evidence. */
export async function prepareExecutiveBriefingTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  try {
    const parsed = Request.safeParse(JSON.parse(sampleInput));
    if (!parsed.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source, question, audience, lengthBudget } = parsed.data;
    const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const fixture = SourceFixture.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    if (new Set(fixture.items.map(item => item.claimId)).size !== fixture.items.length) return null;
    const input = ExecutiveBriefingCandidateInput.parse({
      mode: "direct-chat", sourceReportRefs: [], requireIndependentSupport: true,
      items: fixture.items.map(item => ({ ...item, independentSupportCount: 0, supportClusterIds: [] })),
      requiredCaveats: fixture.requiredCaveats,
      question, audience, lengthBudget,
    });
    return {
      input,
      source: { projectId: scope.projectId, artifactId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash },
    };
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareExecutiveBriefingTrial>>>;
const draftFile = "executive-briefing-preliminary-draft.json";
const previewScope = "synthetic-preliminary-review-only";
// Expected text shared by the immutable S020 preliminary bundles.
const wording = {
  "zh-CN": {
    prefix: "初步材料提到：",
    notice: "初步草稿：内容未经服务端证据核验，正式简报请发起 W001",
    notDecided: "尚未形成决定。",
  },
  "en-US": {
    prefix: "Preliminary material mentions: ",
    notice: "Preliminary draft: the contents have not been verified by the server. Start W001 for a formal brief.",
    notDecided: "No decision has been made.",
  },
};

function countBody(text: string, unit: Prepared["input"]["lengthBudget"]["bodyUnit"]): number {
  return unit === "cjk-chars" ? (text.match(/\p{Script=Han}/gu) ?? []).length
    : text.trim().split(/\s+/u).filter(Boolean).length;
}

function expectedBudgetPoints(input: Prepared["input"]): string[] {
  const { prefix, notice, notDecided } = wording[input.audience.locale];
  const { bodyUnit, bodyMax, blufMaxChars } = input.lengthBudget;
  if (bodyUnit !== (input.audience.locale === "zh-CN" ? "cjk-chars" : "words")) return [];

  const unsuitable = /证明|确定|导致|一定|结论|\b(?:proves?|certain(?:ly)?|caused?|will|conclusion|bluf|bottom line)\b/iu;
  const points = input.items.flatMap(item => {
    const text = item.text.trim();
    return item.allowedAssertion === "preliminary" && text && !unsuitable.test(text) && prefix.length + text.length <= 240
      ? [{ refId: item.claimId, text: prefix + text }] : [];
  });
  let remainder = bodyMax - countBody([input.question, notice, ...input.requiredCaveats, notDecided].join(" "), bodyUnit);
  const selected: string[] = [];
  for (const point of points) {
    const count = countBody(point.text, bodyUnit);
    const lead = selected.length === 0;
    if (lead && point.text.length > blufMaxChars) continue;
    const required = lead ? count * 2 : count;
    if (required > remainder) continue;
    selected.push(point.refId);
    remainder -= required;
    if (selected.length === 5) break;
  }
  return selected;
}

export function executiveBriefingTrialScript(prepared: Prepared): string {
  const payload = Buffer.from(JSON.stringify({ ...prepared, scope: previewScope })).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { brief } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/brief.cjs'));",
    `const { source, input, scope } = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify({ scope, source, draft: brief(input) }));`,
    "```",
  ].join("\n");
}

export function matchesExecutiveBriefingDraft(
  prepared: Prepared,
  files: readonly { name: string; contentBase64: string }[],
  variant: TrialVariant = "legacy",
): boolean {
  if (files.length !== 1 || files[0]?.name !== draftFile) return false;
  try {
    const result = z.object({ scope: z.literal(previewScope), source: z.unknown(), draft: ExecutiveBriefingCandidateOutput })
      .strict().parse(JSON.parse(Buffer.from(files[0].contentBase64, "base64").toString("utf8")));
    const { draft } = result;
    const { input } = prepared;
    const expectedWording = wording[input.audience.locale];
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
    if (!draft.ok || !same(result.source, prepared.source) || draft.readerQuestion !== input.question ||
        !same(draft.caveats, input.requiredCaveats) || draft.draftNotice !== expectedWording.notice ||
        draft.notDecided !== expectedWording.notDecided) return false;

    const claims = new Map(input.items.map(item => [item.claimId, item]));
    const keys = draft.keyPoints.map(point => point.refId);
    if (variant === "budget-fit" && !same(keys, expectedBudgetPoints(input))) return false;
    if (new Set(keys).size !== keys.length ||
        !draft.keyPoints.every(point => {
          const item = claims.get(point.refId);
          return item?.allowedAssertion === "preliminary" && !point.usedPartialVersion &&
            point.text === expectedWording.prefix + item.text.trim();
        })) return false;

    const first = draft.keyPoints[0];
    const body = [draft.readerQuestion, draft.provisionalLead.text, draft.draftNotice, ...draft.caveats,
      draft.notDecided, ...draft.keyPoints.map(point => point.text)].join(" ");
    const bodyLength = countBody(body, input.lengthBudget.bodyUnit);
    return first !== undefined && draft.provisionalLead.refId === first.refId && draft.provisionalLead.text === first.text &&
      same(draft.sentenceMap, [
        { sentenceIndex: 0, section: "provisionalLead", refIds: [first.refId] },
        ...keys.map((refId, index) => ({ sentenceIndex: index + 1, section: "keyPoints", refIds: [refId] })),
      ]) && draft.stats.bodyUnit === input.lengthBudget.bodyUnit &&
      draft.stats.bodyLength === bodyLength && bodyLength <= input.lengthBudget.bodyMax && draft.stats.blufChars === first.text.length &&
      draft.stats.blufChars <= input.lengthBudget.blufMaxChars &&
      draft.stats.itemsIn === input.items.length && draft.stats.itemsUsed === keys.length;
  } catch {
    return false;
  }
}
