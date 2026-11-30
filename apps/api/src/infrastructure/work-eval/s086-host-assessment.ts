import { fileURLToPath } from "node:url";
import type { RegisteredIndependentRuntimeComparator } from "../../application/work-eval/independent-runtime-comparator";
import { S086_VERSION_DIGEST, type ExactSkillRuntime } from "../../application/work-eval/s086-runtime-subject";
import { EXIT, runEvalCommand, type EvalCommandResult } from "./fs-eval-suite";

interface TrustedS086Bindings {
  readonly runtime: ExactSkillRuntime;
  readonly comparator: RegisteredIndependentRuntimeComparator;
}

/** For deployment-controlled host composition. This port is supplied by trusted
 * application code after authenticating registrations, never by assessment JSON.
 */
export interface S086AssessmentHost {
  readAuthorizedBindings(): Promise<TrustedS086Bindings | null>;
}

const repoRoot = fileURLToPath(new URL("../../../../../", import.meta.url));

/** An assessment can emit a report, but this entry point performs no catalog or role writes. */
export function createS086HostAssessment(host: S086AssessmentHost) {
  return async (logs: { out?: (line: string) => void; err?: (line: string) => void } = {}): Promise<EvalCommandResult> => {
    const bindings = await host.readAuthorizedBindings();
    if (!bindings || bindings.comparator.registration.stableId !== "S086" ||
        bindings.comparator.registration.subjectVersionDigest !== S086_VERSION_DIGEST) {
      (logs.err ?? console.error)("SUITE_INVALID S086: exact host-authorized runtime and independent registration required");
      return { exitCode: EXIT.SUITE_INVALID, report: null, reportPath: null };
    }
    return runEvalCommand({
      out: logs.out, err: logs.err,
      repoRoot, entity: "S086", version: S086_VERSION_DIGEST, baseline: true, requireIndependentComparator: true,
      runtimes: { S086: bindings.runtime }, independentComparators: { S086: bindings.comparator },
    });
  };
}
