import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "../skill/synthetic-trial-project";
import type { CurrentProjectSourceBytes } from "./project-source-reader";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const period = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
const scope = z.object({ projectId: id, period, controlGroup: id }).strict();
const ref = z.object({ artifactId: id, versionId: id, sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
const request = scope.extend({ subledger: ref, generalLedger: ref });
const snapshot = scope.extend({
  syntheticOnly: z.literal(true),
  kind: z.enum(["subledger-totals", "general-ledger-control-totals"]),
  currency: z.enum(["USD", "CNY"]),
  rows: z.array(z.object({
    accountRef: id, totalMinor: z.string().regex(/^(?:0|-?[1-9][0-9]{0,17})$/).nullable(), anchor: id,
  }).strict()).max(200),
});

export async function readS084SubledgerControl(
  policy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  input: unknown,
) {
  const parsed = request.safeParse(input);
  if (!parsed.success) return null;
  const { projectId, period, controlGroup, subledger, generalLedger } = parsed.data;
  const trusted = await resolveSyntheticTrialActor(policy, actor);
  if (trusted?.projectId !== projectId || subledger.artifactId === generalLedger.artifactId ||
      subledger.versionId === generalLedger.versionId) return null;

  try {
    const load = async (locator: z.infer<typeof ref>, kind: z.infer<typeof snapshot>["kind"]) => {
      const { bytes, metadata } = await sources.readCurrentBytes(trusted.orgId, trusted.userId, projectId, {
        versionId: locator.versionId, expectedSha256: locator.sha256,
      });
      if (metadata.artifactId !== locator.artifactId || metadata.versionId !== locator.versionId ||
          metadata.contentHash !== locator.sha256 || metadata.sizeBytes !== bytes.length ||
          versionContentHash([computeContentHash(bytes)]) !== locator.sha256) return null;
      const data = snapshot.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      if (data.kind !== kind || data.projectId !== projectId || data.period !== period || data.controlGroup !== controlGroup ||
          new Set(data.rows.map(row => row.accountRef)).size !== data.rows.length) return null;
      return data;
    };
    const [left, right] = await Promise.all([
      load(subledger, "subledger-totals"), load(generalLedger, "general-ledger-control-totals"),
    ]);
    if (!left || !right || left.currency !== right.currency) return null;

    const leftRows = new Map(left.rows.map(row => [row.accountRef, row]));
    const rightRows = new Map(right.rows.map(row => [row.accountRef, row]));
    const accounts = [...new Set([...leftRows.keys(), ...rightRows.keys()])].sort();
    const findings = accounts.map(accountRef => {
      const a = leftRows.get(accountRef);
      const b = rightRows.get(accountRef);
      const deltaMinor = a?.totalMinor == null || b?.totalMinor == null
        ? null : (BigInt(a.totalMinor) - BigInt(b.totalMinor)).toString();
      const status = !a ? "missing-subledger" : !b ? "missing-general-ledger"
        : deltaMinor === null ? "unknown" : deltaMinor === "0" ? "matched" : "difference";
      return { accountRef, status, deltaMinor, subledgerAnchor: a?.anchor ?? null, generalLedgerAnchor: b?.anchor ?? null };
    });
    const observedDifferences = findings.filter(row => row.status === "difference").length;
    const complete = findings.length > 0 && findings.every(row => row.status === "matched");
    return {
      check: "subledger-tie-out" as const, projectId, period, controlGroup, currency: left.currency,
      state: observedDifferences ? "open-exceptions" : complete ? "evidence-ready" : "unknown",
      observedDifferences, findings, sourceRefs: { subledger, generalLedger }, requiresHumanDecision: true as const,
    };
  } catch {
    return null;
  }
}
