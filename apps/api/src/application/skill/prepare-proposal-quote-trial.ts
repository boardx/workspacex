import { isDeepStrictEqual } from "node:util";
import { ProposalQuoteCandidateInput, ProposalQuoteCandidateOutput } from "@repo/contracts/proposal-quote-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const Request = z.object({
  compatibility: z.literal("S036-project-proposal-quote-v1"),
  source: z.object({ versionId: z.string().min(1).max(120), sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
}).strict();

export function isExactProposalQuoteCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "proposal-builder" && !!skill.versionId && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === "5fc85462c1bbf4cb368021a0955a4149808699690c349d3b84f758e4cf744a4f";
}

/** Resolve the source from a trusted synthetic project and confirm the current immutable bytes. */
export async function prepareProposalQuoteTrial(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  skill: PinnedSkillContent,
  sampleInput: string,
) {
  try {
    if (!isExactProposalQuoteCandidate(skill)) return null;
    const request = Request.safeParse(JSON.parse(sampleInput));
    if (!request.success) return null;
    const scope = await resolveSyntheticTrialActor(policy, actor);
    if (!scope) return null;

    const { source } = request.data;
    const { metadata, bytes } = await sources.readCurrentBytes(scope.orgId, scope.userId, scope.projectId, {
      versionId: source.versionId, expectedSha256: source.sha256,
    });
    if (metadata.versionId !== source.versionId || metadata.contentHash !== source.sha256 ||
        metadata.sizeBytes !== bytes.byteLength || bytes.byteLength > 262_144 ||
        versionContentHash([computeContentHash(bytes)]) !== source.sha256) return null;

    const input = ProposalQuoteCandidateInput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    return { source: { ...source, artifactId: metadata.artifactId }, input };
  } catch {
    return null;
  }
}

type Prepared = NonNullable<Awaited<ReturnType<typeof prepareProposalQuoteTrial>>>;
const recordSchema = z.object({
  source: Request.shape.source.extend({ artifactId: z.string().min(1) }),
  quote: ProposalQuoteCandidateOutput,
}).strict();

/** Check provenance, exact minor-unit values and approval boundaries before draft storage. */
export function verifyProposalQuoteTrial(prepared: Prepared, result: unknown): boolean {
  const parsed = recordSchema.safeParse(result);
  if (!parsed.success || !parsed.data.quote.ok || !isDeepStrictEqual(parsed.data.source, prepared.source)) return false;

  const draft = parsed.data.quote;
  const { catalog, discountPolicy, currency, requestedLines } = prepared.input;
  if (!discountPolicy || catalog.sourceRef !== draft.catalogRef || discountPolicy.sourceRef !== draft.policyRef ||
      currency !== draft.currency || requestedLines.length !== draft.lines.length ||
      discountPolicy.managerMaxBps > discountPolicy.dealDeskMaxBps ||
      discountPolicy.dealDeskMaxBps > discountPolicy.financeExecMaxBps) return false;

  const prices = new Map(catalog.lines.map(item => [item.sku, item]));
  if (prices.size !== catalog.lines.length || new Set(requestedLines.map(item => item.sku)).size !== requestedLines.length) return false;
  const bands = [
    { tier: "manager", limit: discountPolicy.managerMaxBps },
    { tier: "deal-desk", limit: discountPolicy.dealDeskMaxBps },
    { tier: "finance-exec", limit: discountPolicy.financeExecMaxBps },
  ];
  let subtotal = 0;
  let blocked = false;
  for (const [index, request] of requestedLines.entries()) {
    const line = draft.lines[index];
    const price = prices.get(request.sku);
    if (!line || !price || price.currency !== currency || price.taxBasis !== "exclusive") return false;

    const list = price.listUnitMinor;
    const net = request.requestedNetUnitMinor ?? list;
    if (net > list) return false;
    const discountUnits = (list - net) * 10_000;
    const approval = discountUnits === 0 ? "none" : bands.find(band => discountUnits <= band.limit * list)?.tier ?? "out-of-policy";
    const lineSubtotal = net * request.quantity;
    if (line.sku !== request.sku || line.quantity !== request.quantity || line.listUnitMinor !== list ||
        line.netUnitMinor !== net || line.lineSubtotalExTaxMinor !== lineSubtotal || line.requiredApproval !== approval) return false;
    subtotal += lineSubtotal;
    blocked ||= approval === "out-of-policy";
  }
  return draft.subtotalExTaxMinor === subtotal &&
    draft.readiness === (blocked ? "blocked-by-policy" : "human-review-required");
}

const draftFile = "proposal-quote-draft.json";

export function targetsProposalQuoteTrial(skill: PinnedSkillContent, sampleInput: string): boolean {
  if (isExactProposalQuoteCandidate(skill)) return true;
  if (skill.stableName !== "proposal-builder") return false;
  try {
    return JSON.parse(sampleInput)?.compatibility === Request.shape.compatibility.value;
  } catch {
    return false;
  }
}

export function proposalQuoteTrialScript(prepared: Prepared): string {
  const encoded = Buffer.from(JSON.stringify(prepared)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { draftQuote } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/quote.cjs'));",
    `const { source, input } = JSON.parse(Buffer.from('${encoded}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${draftFile}'), JSON.stringify({ source, quote: draftQuote(input) }));`,
    "```",
  ].join("\n");
}

export function matchesProposalQuoteDraft(prepared: Prepared, files: readonly { name: string; contentBase64: string }[]): boolean {
  const file = files[0];
  if (files.length !== 1 || file?.name !== draftFile) return false;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(file.contentBase64, "base64"));
    return verifyProposalQuoteTrial(prepared, JSON.parse(text));
  } catch {
    return false;
  }
}
