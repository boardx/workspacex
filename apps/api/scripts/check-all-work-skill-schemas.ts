import type { ErrorObject } from "ajv";
import { execFileSync } from 'node:child_process';
/** Execute the same strict compiler as G2 for the full authoritative 200-Skill denominator. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { discoverWorkSkillPackages } from "../src/infrastructure/work-eval/fs-work-stack-gates";
import { selectEvalSuite } from "../src/infrastructure/work-eval/select-eval-suite";
import { skillPackageVersion } from "../src/infrastructure/work-eval/fs-eval-suite";
import { newWorkSkillSchemaValidator } from "../src/application/work-eval/machine-schema-validator";

import { sha256 } from "../src/domain/skill/starter-pack";
import { WORK_STACK_GATES_SCRIPT_VERSION } from "../src/domain/work-eval/gate-policy";

const root = resolve(fileURLToPath(new URL("../../../", import.meta.url)));
const denominatorFile = resolve(root, "requirements/work-stack-v2/WORK-STACK-320-LIST.md");
const ids = [...new Set([...readFileSync(denominatorFile, "utf8").matchAll(/\|\s*(S\d{3})\s*\|/g)].map(match => match[1]!))].sort();
if (ids.length !== 200) throw new Error(`authoritative Skill denominator drift: ${ids.length}`);
type OutputMismatch = { caseId: string | null; field: string; rule: string };

function outputMismatches(caseId: string | undefined, errors: readonly ErrorObject[]): OutputMismatch[] {
  return errors.map(error => {
    const property = error.keyword === "required" ? error.params.missingProperty
      : error.keyword === "additionalProperties" ? error.params.additionalProperty : undefined;
    const field = typeof property === "string"
      ? error.instancePath + "/" + property.replace(/~/g, "~0").replace(/\//g, "~1")
      : error.instancePath;
    return { caseId: caseId ?? null, field, rule: error.keyword };
  });
}

const packages = discoverWorkSkillPackages(root).filter(pkg => pkg.kind === "skill");
const rows = ids.map(stableId => {
  const sources = packages.filter(pkg => pkg.stableId === stableId).map(pkg => {
    const issues: string[] = [];
    const manifest = pkg.manifest as Record<string, unknown> | undefined;
    const schemaDigest = (field: string) => manifest?.[field] === undefined ? null : sha256(JSON.stringify(manifest[field]));
    const externalSchemaDigests: { path: string; sha256: string }[] = [];
    const visit = (value: unknown): void => {
      if (!value || typeof value !== "object") return;
      if (Array.isArray(value)) { value.forEach(visit); return; }
      const object = value as Record<string, unknown>;
      if (typeof object.$ref === "string") {
        const path = object.$ref.split("#")[0]!;
        if (path.endsWith(".json") && !/^[a-z]+:/i.test(path)) {
          const file = resolve(dirname(pkg.skillMd), path);
          const relativePath = relative(root, file);
          if (!relativePath.startsWith("..") && existsSync(file) && !externalSchemaDigests.some(item => item.path === relativePath))
            externalSchemaDigests.push({ path: relativePath, sha256: sha256(readFileSync(file)) });
        }
      }
      Object.values(object).forEach(visit);
    };
    visit(manifest?.inputSchema); visit(manifest?.outputSchema);
    const validators = new Map<string, ReturnType<ReturnType<typeof newWorkSkillSchemaValidator>["compile"]>>();
    for (const field of ["inputSchema", "outputSchema"] as const) {
      try {
        const schema = manifest?.[field];
        if (!schema || typeof schema !== "object" || Array.isArray(schema)) throw new Error("missing machine schema object");
        validators.set(field, newWorkSkillSchemaValidator().compile(schema as Record<string, unknown>));
      } catch (error) { issues.push(`${field}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    const semanticVersion = skillPackageVersion(pkg.skillMd).label.slice("skill@".length);
    const suite = selectEvalSuite(resolve(root, `evals/work-stack/${stableId}`), pkg.kind, semanticVersion);
    const casesFile = suite.state === "ok" ? resolve(suite.directory, "cases.jsonl") : null;
    const outputSampleMismatches: OutputMismatch[] = [];
    const sampleIssues: string[] = suite.state === "invalid" ? [...suite.issues] : []; let cases = 0; let inputsValid = 0; let outputsPresent = 0; let outputsValid = 0;
    if (casesFile && existsSync(casesFile)) for (const line of readFileSync(casesFile, "utf8").split("\n").filter(line => line.trim())) {
      try {
        const sample = JSON.parse(line) as { id?: string; input?: unknown; expect?: { outputSample?: unknown } };
        cases++;
        const input = validators.get("inputSchema"), output = validators.get("outputSchema");
        if (input?.(sample.input)) inputsValid++;
        else sampleIssues.push(`case ${sample.id}: input ${input ? JSON.stringify(input.errors) : "schema unavailable"}`);
        if (sample.expect?.outputSample !== undefined) {
          outputsPresent++;
          if (output?.(sample.expect.outputSample)) outputsValid++;
          else {
            sampleIssues.push(`case ${sample.id}: output ${output ? JSON.stringify(output.errors) : "schema unavailable"}`);
            if (output?.errors) outputSampleMismatches.push(...outputMismatches(sample.id, output.errors));
          }
        }
      } catch (error) { sampleIssues.push(`case JSON invalid: ${String(error)}`); }
    }
    return { source: relative(root, pkg.skillMd), sourceSha256: sha256(readFileSync(pkg.skillMd)), inputSchemaSha256: schemaDigest("inputSchema"), outputSchemaSha256: schemaDigest("outputSchema"), externalSchemaDigests, casesPath: casesFile ? relative(root, casesFile) : null, casesSha256: casesFile && existsSync(casesFile) ? sha256(readFileSync(casesFile)) : null, state: issues.length ? "INVALID_MACHINE_SCHEMA" : "COMPILES", issues,
      samples: { cases, inputsValid, outputsPresent, outputsValid, missingOutputSamples: cases - outputsPresent, outputSampleMismatches, issues: sampleIssues } };

  });
  return { stableId, state: sources.length === 0 ? "MISSING_RUNTIME_PACKAGE" : sources.every(source => source.state === "COMPILES") ? "COMPILES" : "INVALID_MACHINE_SCHEMA", suitePresent: existsSync(resolve(root, `evals/work-stack/${stableId}/suite.json`)) || sources.some(source => source.casesPath !== null), sources };
});
const samples = rows.flatMap(row => [
  ...new Map(row.sources.filter(source => source.casesPath && source.samples.cases)
    .map(source => [source.casesPath, source.samples])).values(),
]);
const uniqueSuiteSamples = {
  cases: samples.reduce((n, sample) => n + sample.cases, 0),
  inputsValid: samples.reduce((n, sample) => n + sample.inputsValid, 0),
  outputsPresent: samples.reduce((n, sample) => n + sample.outputsPresent, 0),
  outputsValid: samples.reduce((n, sample) => n + sample.outputsValid, 0),
  missingOutputSamples: samples.reduce((n, sample) => n + sample.missingOutputSamples, 0),
};
const report = { sourceSHA: execFileSync('git', ['rev-parse', 'HEAD'], {cwd:root, encoding:'utf8'}).trim(), scriptVersion: WORK_STACK_GATES_SCRIPT_VERSION,
  compilerImplementationSha256: sha256(readFileSync(resolve(root, "apps/api/src/application/work-eval/machine-schema-validator.ts"))),
  scannerImplementationSha256: sha256(readFileSync(fileURLToPath(import.meta.url))),
  denominatorSourceSha256: sha256(readFileSync(denominatorFile)),
  schemaDigestEncoding: "sha256(JSON.stringify(parsed metadata.work schema)); externalSchemaDigests hash available local JSON bytes, without claiming reference resolution",
  uniqueSuiteSamples, denominator: ids.length, runtimeUnique: rows.filter(row => row.sources.length).length, runtimeFiles: packages.length, suitePresent: rows.filter(row => row.suitePresent).length, schemaCompiles: rows.filter(row => row.state === "COMPILES").length, quality: "BLOCKED: compilation is not subject execution or model quality evidence", rows };
const json = JSON.stringify(report, null, 2) + "\n";
const output = process.argv[process.argv.indexOf("--output") + 1];
if (process.argv.includes("--output")) { if (!output) throw new Error("--output requires a path"); writeFileSync(output, json); }
else process.stdout.write(json);
process.exitCode = rows.some(row => row.state !== "COMPILES") ? 1 : 0;
