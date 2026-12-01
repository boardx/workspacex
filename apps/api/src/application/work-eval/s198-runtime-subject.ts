import { OkrAlignmentCandidateInput, OkrAlignmentCandidateOutput } from "@repo/contracts/okr-alignment-candidate";
import type { LoopbackAgent } from "./loopback-agents";
import type { ExactSkillRuntime } from "./s086-runtime-subject";

export const S198_VERSION_DIGEST = "sha256:17b16ec20ca5cca0bbfd2c08f0316f6fa7323c94d9760abdc9b76f21660caa67";

/** Composed by the isolated evaluation host with a trusted trial runtime.
 * A missing draft or generic trial rejection is not a structured method result.
 */
export function s198RuntimeSubject(runtime?: ExactSkillRuntime): LoopbackAgent {
  return {
    policyVersion: "s198-http-trial-runtime-1.0.1",
    inputSchema: OkrAlignmentCandidateInput,
    outputSchema: OkrAlignmentCandidateOutput,
    async run(raw) {
      const input = OkrAlignmentCandidateInput.parse(raw);
      if (!runtime) throw new Error("S198_RUNTIME_NOT_CONFIGURED");

      const receipt = await runtime.run(input);
      if (receipt.versionDigest !== S198_VERSION_DIGEST ||
          !receipt.versionId.trim() || !receipt.runtimeRunId.trim()) {
        throw new Error("S198_RUNTIME_RECEIPT_MISMATCH");
      }

      const output = OkrAlignmentCandidateOutput.parse(receipt.output);
      if (output.ok && (output.source.artifactId !== input.source.artifactId ||
          output.source.versionId !== input.source.versionId ||
          output.source.sha256 !== input.source.sha256)) {
        throw new Error("S198_RUNTIME_SOURCE_MISMATCH");
      }
      return output;
    },
  };
}
