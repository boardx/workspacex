/** Reusable local S157/S164 developer batch and exact-version source gate inventory. */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WorkSkillManifest } from "@repo/contracts/work-skill-meta";
import { judgeWorkStackGates } from "../src/application/work-eval/work-stack-gates";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";
import { workSkillSourceContentDigest } from "../src/domain/skill/work-skill-content-digest";
import { skillPackageVersion } from "../src/infrastructure/work-eval/fs-eval-suite";
import { collectGateSubjects } from "../src/infrastructure/work-eval/fs-work-stack-gates";

const exactSubjects = [
  { stableId: "S157", stableName: "data-exploration", version: "1.0.1", packId: "work-data-profile",
    packVersion: "0.1.0", test: "tests/work-content/s157-profile-source-worker.test.ts" },
  { stableId: "S164", stableName: "data-visualization", version: "1.1.0", packId: "data-workflows",
    packVersion: "1.1.0", test: "tests/work-content/s164-authorized-chart-worker.test.ts" },
] as const;

export function assessRestrictedDataSkillSources(repo: string) {
  const sources = collectGateSubjects(repo);
  return exactSubjects.map(subject => {
    const archivePath = `skills/starter-packs/${subject.packId}/${subject.packVersion}.json`;
    const archive = verifySkillStarterPack(JSON.parse(readFileSync(resolve(repo, archivePath), "utf8")), subject);
    const matches = archive.skills.filter(skill => {
      if (skill.stableName !== subject.stableName || skill.semanticVersion !== subject.version) return false;
      const manifest = WorkSkillManifest.safeParse(skill.manifest.work);
      return manifest.success && manifest.data.stableId === subject.stableId;
    });
    if (matches.length !== 1) throw new Error(`Expected exactly one archived ${subject.stableId}@${subject.version}`);
    const skill = matches[0]!;
    const importedContentDigest = skillContentDigest(skill);
    const runtimeBytesDigest = workSkillSourceContentDigest(skill.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    })));
    const sourceResults = sources.filter(row => row.kind === "skill" && row.stableId === subject.stableId &&
      skillPackageVersion(resolve(repo, row.sourcePath)).label === `skill@${subject.version}`)
      .map(row => {
        const judgement = judgeWorkStackGates(row);
        return {
          path: row.sourcePath,
          digest: row.versionDigest,
          matchesImportedContent: row.versionDigest === `sha256:${importedContentDigest}`,
          gates: judgement.gates,
          evidenceReportPath: judgement.status?.evidenceReportPath ?? null,
        };
      });
    return {
      ...subject, archivePath, packDigest: archive.packDigest, importedContentDigest, runtimeBytesDigest,
      sourceResults, sourceGateMatchesArchive: sourceResults.some(result => result.matchesImportedContent),
      formalQualificationWritten: false,
    };
  });
}

function main() {
  const [outputDirectory, mode = "--sources-only"] = process.argv.slice(2);
  if (!outputDirectory || !["--sources-only", "--run"].includes(mode)) {
    throw new Error("Usage: assess-restricted-data-skills.ts <evidence-directory> [--sources-only|--run]");
  }
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const api = resolve(repo, "apps/api");
  const output = resolve(outputDirectory);
  mkdirSync(output, { recursive: true });
  const subjects = assessRestrictedDataSkillSources(repo);
  const developer = mode === "--run" ? (() => {
    const jsonPath = resolve(output, "developer-vitest.json");
    const command = ["run", "--reporter=json", "--outputFile", jsonPath, ...subjects.map(subject => subject.test)];
    const run = spawnSync(resolve(api, "node_modules/.bin/vitest"), command, { cwd: api, encoding: "utf8" });
    writeFileSync(resolve(output, "developer.stdout"), run.stdout ?? "");
    writeFileSync(resolve(output, "developer.stderr"), run.stderr ?? "");
    return { executed: true as const, command: ["./node_modules/.bin/vitest", ...command], cwd: "apps/api",
      exitCode: run.status ?? 1, signal: run.signal, error: run.error?.message ?? null };
  })() : { executed: false as const, reason: "source inventory only; existing developer runs remain separate" };

  writeFileSync(resolve(output, "assessment.json"), JSON.stringify({
    scope: "repository-only exact archived developer suite and source gate inspection",
    developer, subjects, tenantAdmissionChecked: false, formalPassesGranted: 0,
  }, null, 2) + "\n");
  if (developer.executed && developer.exitCode !== 0) process.exitCode = developer.exitCode;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
