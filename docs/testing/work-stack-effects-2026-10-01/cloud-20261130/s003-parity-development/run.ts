import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { formatSummary, runLoopbackEval } from "../../../../../apps/api/src/application/work-eval/eval-runner";
import { genericAgentBaselineLoopback, s003EnterpriseSearchLoopback } from "../../../../../apps/api/src/application/work-eval/loopback-agents";
import { evalEvidenceDigests } from "../../../../../apps/api/src/infrastructure/work-eval/fs-eval-suite";
import { GRADER_VERSION, grade } from "../../../../../evals/work-stack/S003/grader";

async function main() {
  const dir = resolve("evals/work-stack/S003");
  const original = JSON.parse(readFileSync(resolve(dir, "suite.json"), "utf8"));
  const suite = { ...original, baseline: { ...original.baseline, tools: [...original.toolsUnderTest] } };
  const cases = readFileSync(resolve(dir, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  const fixtures = new Map(readdirSync(resolve(dir, "fixtures")).map(name =>
    [name, JSON.parse(readFileSync(resolve(dir, "fixtures", name), "utf8"))]));
  const { fixturesDigest, suiteDigest: originalDigest } = evalEvidenceDigests(dir);
  const suiteDigest = "sha256:" + createHash("sha256").update(JSON.stringify([originalDigest, suite])).digest("hex");
  const report = await runLoopbackEval({
    suite, cases, fixtures, grader: { version: GRADER_VERSION, grade },
    subject: s003EnterpriseSearchLoopback, baseline: genericAgentBaselineLoopback,
    subjectVersionDigest: "sha256:7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd",
    subjectVersionLabel: "1.0.1|fixture-only",
    suiteDigest, fixturesDigest, runId: "S003-parity-development",
  });
  console.error(formatSummary(report));
  console.log(JSON.stringify({ scope: "fixture-only, no registration", subjectTools: suite.toolsUnderTest, baselineTools: suite.baseline.tools, report }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
