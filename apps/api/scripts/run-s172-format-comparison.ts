import { readFileSync } from "node:fs";
import { comparisonPoints, formatNumber, numberAllowed, type Comparison } from "../src/application/work-eval/s172-number-format";

try {
  const { artifact, runId, hypothesisId, locale, format } = JSON.parse(readFileSync(0, "utf8")) as {
    artifact: { skillId?: unknown; runId?: unknown; report?: { verdict?: unknown; results?: { hypothesisId?: unknown; allowedAssertion?: unknown }[] };
      presentation?: Record<string, { beforeAfter?: Comparison }> };
    runId: string;
    hypothesisId: string;
    locale: string;
    format: string;
  };
  const result = artifact?.report?.results?.find(row => row.hypothesisId === hypothesisId);
  const comparison = artifact?.presentation?.[hypothesisId]?.beforeAfter;
  if (typeof runId !== "string" || !runId || typeof hypothesisId !== "string" || !hypothesisId
    || artifact?.runId !== runId || artifact?.skillId !== "S161" || artifact.report?.verdict === "invalid-design"
    || !result || !["establishes", "suggests"].includes(String(result.allowedAssertion))
    || comparison?.unit !== "ratio" || typeof comparison.denominator !== "string" || !comparison.denominator.trim()
    || ![comparison.before, comparison.after].every(Number.isFinite)
    || !["zh-CN", "en-US"].includes(locale) || !["narrative-md", "slide-outline", "spoken-script"].includes(format)) {
    throw new Error("Expected an authorized S161 ratio comparison.");
  }

  const options = { locale, format };
  const numbers = comparisonPoints(comparison, options).filter(numberAllowed).map(point => formatNumber(point, options));
  if (numbers.some(number => !number)) throw new Error("Invalid formatted comparison.");
  process.stdout.write(JSON.stringify({ hypothesisId, numbers }) + "\n");
} catch {
  process.stderr.write("S172 could not format the supplied ratio comparison.\n");
  process.exitCode = 1;
}
