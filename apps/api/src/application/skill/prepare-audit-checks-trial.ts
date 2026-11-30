import { BoundModelAuditInput, BoundReconciliationInput, ModelAuditSourceRequest, ModelSumAuditInput, ReconciliationSourceFile, ReconciliationSourceRequest } from "@repo/contracts/audit-checks-candidate";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

const digests = new Map([
  ["model-audit", "ad41923006eaf4f687d23b6ed993cc7db5513ae20bfa3564b43fdab4d45e6794"],
  ["reconciliation", "7fc2ba3236ae479ad320b6f7f7c70726b57f30e0e0d1d32fb0f353e7b05fdc8f"],
]);

export function isExactAuditChecksSourceCandidate(skill: PinnedSkillContent) {
  const pkg = skill.package;
  const expected = digests.get(skill.stableName);
  return expected !== undefined && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === expected;
}

export async function prepareAuditChecksTrial(
  ...args: Parameters<typeof readAuditChecksInput>
): Promise<string | null> {
  const prepared = await readAuditChecksInput(...args);
  return prepared ? auditChecksScript(prepared.input, prepared.filename) : null;
}

export async function readAuditChecksInput(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  stableName: string,
  sampleInput: string,
) {
  try {
    const raw: unknown = JSON.parse(sampleInput);
    const read = async (projectId: string, ref: { versionId: string; sha256: string }) => {
      const { metadata, bytes } = await sources.readCurrentBytes(actor.orgId, actor.userId, projectId, {
        versionId: ref.versionId, expectedSha256: ref.sha256,
      });
      if (metadata.versionId !== ref.versionId || metadata.contentHash !== ref.sha256) {
        throw new Error("Audit source mismatch");
      }
      const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      return { data, source: { ...ref, artifactId: metadata.artifactId } };
    };
    if (stableName === "reconciliation") {
      const { projectId, ledger, statement } = ReconciliationSourceRequest.parse(raw);
      const [left, right] = await Promise.all([read(projectId, ledger), read(projectId, statement)]);
      const a = ReconciliationSourceFile.parse(left.data);
      const b = ReconciliationSourceFile.parse(right.data);
      if (left.source.artifactId === right.source.artifactId || a.currency !== b.currency) return null;
      return { input: BoundReconciliationInput.parse({
        syntheticOnly: true, currency: a.currency, ledger: a.rows, statement: b.rows,
        sources: { projectId, ledger: left.source, statement: right.source },
      }), filename: "reconciliation-draft.json" as const };
    }
    if (stableName === "model-audit") {
      const { projectId, model } = ModelAuditSourceRequest.parse(raw);
      const { data, source } = await read(projectId, model);
      return { input: BoundModelAuditInput.parse({
        ...ModelSumAuditInput.parse(data), sources: { projectId, model: source },
      }), filename: "model-audit-draft.json" as const };
    }
    return null;
  } catch {
    return null;
  }
}

function auditChecksScript(input: unknown, filename: "reconciliation-draft.json" | "model-audit-draft.json"): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, '${filename}'), JSON.stringify(method.check(input)));`,
    "console.log('Audit check draft saved; human review required.');",
    "```",
  ].join("\n");
}
