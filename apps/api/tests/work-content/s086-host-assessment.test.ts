import { expect, it } from "vitest";
import { EXIT, parseEvalArgs } from "../../src/infrastructure/work-eval/fs-eval-suite";
import { createS086HostAssessment } from "../../src/infrastructure/work-eval/s086-host-assessment";

it("requires an authenticated host binding before using the exact S086 formal runner", async () => {
  const errors: string[] = [];
  let reads = 0;
  const run = createS086HostAssessment({ readAuthorizedBindings: async () => { reads++; return null; } });
  expect(await run({ err: line => errors.push(line) })).toEqual({
    exitCode: EXIT.SUITE_INVALID, report: null, reportPath: null,
  });
  expect(reads).toBe(1);
  expect(errors).toContainEqual(expect.stringContaining("exact host-authorized runtime and independent registration required"));
});

it("keeps comparator module references and registration files outside the CLI argument grammar", () => {
  expect(parseEvalArgs([
    "--entity", "S086", "--baseline", "--comparator-module", "provider.mjs", "--registration-file", "registration.json",
  ]).unknown).toEqual(["--comparator-module", "provider.mjs", "--registration-file", "registration.json"]);
});
