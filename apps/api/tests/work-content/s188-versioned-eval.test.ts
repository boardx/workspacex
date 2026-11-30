import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { SupportReplyCandidateInput, SupportReplyCandidateOutput } from "@repo/contracts/support-reply-candidate";
import { grade } from "../../../../evals/work-stack/S188/versions/1.0.1/grader";
import { selectEvalSuite } from "../../src/infrastructure/work-eval/select-eval-suite";

const root = resolve(process.cwd(), "../..");
const suite = resolve(root, "evals/work-stack/S188");
const candidate = resolve(suite, "versions/1.0.1");
const cases = readFileSync(resolve(candidate, "cases.jsonl"), "utf8")
  .trim().split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));
const method = createRequire(import.meta.url)(
  resolve(root, "skills/work-support-reply-candidate/draft-support-response/scripts/draft.cjs"),
) as { draft(input: unknown): unknown };

it("keeps the original suite and candidate suite on disjoint exact versions", () => {
  expect(selectEvalSuite(suite, "skill", "1.0.0")).toEqual({ state: "ok", directory: suite });
  expect(selectEvalSuite(suite, "skill", "1.0.1")).toEqual({ state: "ok", directory: candidate });
  expect(selectEvalSuite(suite, "skill", "1.0.2").state).toBe("invalid");
});

it.each(cases)("$id checks the actual draft and rejects added promises", scenario => {
  const result = SupportReplyCandidateOutput.parse(method.draft(SupportReplyCandidateInput.parse(scenario.input)));
  expect(grade(scenario.expect.assertions, result)).toEqual({ outcome: "pass", reason: null });
  expect(grade(scenario.expect.assertions, { ...result, body: result.body + " We guarantee a fix." }).outcome).toBe("fail");
});
