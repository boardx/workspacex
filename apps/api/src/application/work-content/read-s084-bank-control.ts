import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "../skill/synthetic-trial-project";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const period = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
const ref = z.object({ artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const request = z.object({ projectId: id, accountId: id, period, bank: ref, ledger: ref }).strict();
const balance = z.object({
  kind: z.enum(["bank-closing-summary", "ledger-cash-summary"]),
  syntheticOnly: z.literal(true), projectId: id, accountId: id, period,
  currency: z.enum(["USD", "CNY"]),
  adjustedBalanceMinor: z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/).nullable(),
  unresolvedCount: z.number().int().min(0).max(10000).nullable(),
  anchor: id,
}).strict();

export async function readS084BankControl(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  input: unknown,
) {
  const parsed = request.safeParse(input);
  if (!parsed.success) return null;
  const { projectId, accountId, period, bank, ledger } = parsed.data;
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (trusted?.projectId !== projectId || bank.artifactId === ledger.artifactId || bank.versionId === ledger.versionId) return null;

  try {
    const load = async (locator: z.infer<typeof ref>, kind: z.infer<typeof balance>["kind"]) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: locator.versionId, expectedSha256: locator.sha256,
      });
      if (metadata.artifactId !== locator.artifactId || metadata.versionId !== locator.versionId ||
          metadata.contentHash !== locator.sha256 || metadata.sizeBytes !== bytes.length ||
          versionContentHash([computeContentHash(bytes)]) !== locator.sha256) return null;
      const read = balance.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      return read.kind === kind && read.projectId === projectId && read.accountId === accountId && read.period === period ? read : null;
    };
    const [a, b] = await Promise.all([load(bank, "bank-closing-summary"), load(ledger, "ledger-cash-summary")]);
    if (!a || !b || a.currency !== b.currency) return null;
    const deltaMinor = a.adjustedBalanceMinor === null || b.adjustedBalanceMinor === null
      ? null : String(BigInt(a.adjustedBalanceMinor) - BigInt(b.adjustedBalanceMinor));
    // Each summary has its own unresolved-count scope, so counts cannot be safely added.
    const knownExceptions = (a.unresolvedCount ?? 0) > 0 || (b.unresolvedCount ?? 0) > 0 || (deltaMinor !== null && deltaMinor !== "0");
    const state = knownExceptions ? "open-exceptions"
      : deltaMinor === null || a.unresolvedCount === null || b.unresolvedCount === null ? "unknown" : "evidence-ready";
    return {
      check: "bank-reconciliation" as const, projectId, accountId, period, currency: a.currency, state, deltaMinor,
      sourceRefs: { bank: { ...bank, anchor: a.anchor }, ledger: { ...ledger, anchor: b.anchor } },
      requiresHumanDecision: true as const,
    };
  } catch {
    return null;
  }
}
