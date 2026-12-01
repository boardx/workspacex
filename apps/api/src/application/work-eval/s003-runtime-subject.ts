import { S003_NATIVE_SEARCH_DIGEST } from "../research/prepare-s003-research-materials";
import type { MergedFixture } from "./fixture-tools";
import type { TracedEvalAgent } from "./loopback-agents";
import { S003InputSchema, S003OutputSchema } from "./s003-contract";

/** Host-only port. The output, version and complete journal must come from the same persisted run. */
export interface S003EvalRuntime {
  run(request: {
    input: ReturnType<typeof S003InputSchema.parse>;
    fixture: MergedFixture;
    allowedTools: readonly string[];
  }): Promise<{
    runtimeRunId: string;
    versionDigest: string;
    output: unknown;
    journal: { runtimeRunId: string; complete: boolean; attemptedTools: readonly string[] };
  }>;
}

export function s003RuntimeSubject(runtime: S003EvalRuntime): TracedEvalAgent {
  return {
    policyVersion: "s003-persisted-tool-journal-1",
    inputSchema: S003InputSchema,
    outputSchema: S003OutputSchema,
    async runTraced(raw, fixture, allowedTools) {
      const run = await runtime.run({ input: S003InputSchema.parse(raw), fixture, allowedTools });
      if (!run.runtimeRunId?.trim() || run.versionDigest !== S003_NATIVE_SEARCH_DIGEST) {
        throw new Error("S003_RUNTIME_VERSION_OR_RUN_MISMATCH");
      }
      if (run.journal?.complete !== true || run.journal.runtimeRunId !== run.runtimeRunId) {
        throw new Error("S003_RUNTIME_JOURNAL_MISMATCH");
      }
      return { output: S003OutputSchema.parse(run.output), attemptedTools: run.journal.attemptedTools };
    },
  };
}
