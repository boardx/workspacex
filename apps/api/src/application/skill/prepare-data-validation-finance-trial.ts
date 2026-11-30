import { FinanceLedgerInput, FinanceLedgerSourceFile, FinanceLedgerTrialRequest } from "@repo/contracts/data-validation-finance";
import type { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const financeDigest = "6cf15e3e118f625251d02385155229602e2b90bb7fd7ae453d4c683063adfbf8";

export function isExactFinanceLedgerCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  return skill.stableName === "data-validation" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === financeDigest;
}

export async function prepareFinanceLedgerTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
): Promise<z.infer<typeof FinanceLedgerInput> | null> {
  try {
    const { projectId, pbc, ledger } = FinanceLedgerTrialRequest.parse(JSON.parse(sampleInput));
    const read = async (ref: typeof pbc) => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId,
        expectedSha256: ref.sha256,
      });
      if (bytes.length > 262144 || metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256 ||
          versionContentHash([computeContentHash(bytes)]) !== ref.sha256) return null;
      const file = FinanceLedgerSourceFile.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
      return { file, ref: { ...ref, artifactId: metadata.artifactId } };
    };
    const [left, right] = await Promise.all([read(pbc), read(ledger)]);
    if (!left || !right || left.file.dataset !== "pbc" || right.file.dataset !== "ledger" ||
        left.ref.artifactId === right.ref.artifactId || left.file.period !== right.file.period ||
        left.file.currency !== right.file.currency) return null;
    return FinanceLedgerInput.parse({
      profile: "finance-ledger",
      scope: "pbc-ledger-reconciliation",
      currency: left.file.currency,
      period: left.file.period,
      sources: { projectId, pbc: left.ref, ledger: right.ref },
      pbc: left.file.rows,
      ledger: right.file.rows,
    });
  } catch {
    return null;
  }
}

export function financeLedgerTrialScript(input: z.infer<typeof FinanceLedgerInput>): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { reconcile } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/reconcile.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'finance-ledger-draft.json'), JSON.stringify(reconcile(input)));",
    "console.log('PBC reconciliation saved for review.');",
    "```",
  ].join("\n");
}
