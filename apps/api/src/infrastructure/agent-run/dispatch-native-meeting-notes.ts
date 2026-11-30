import { MeetingNotesTrialRequest } from "@repo/contracts/meeting-notes-candidate";
import type { PublishContext } from "../../application/agent-run/native-output-staging";
import type { ToolAuthorityReader } from "../../application/agent-run/tool-execution-authority";
import type { AgentRunStore } from "../../application/agent-run/ports";
import type { GetThreadDeps } from "../../application/chat/get-thread";
import { resolveVisibility } from "../../application/chat/resolve-visibility";
import { toolArgumentsDigest } from "../../application/agent-run/tool-arguments-digest";
import { createNativeMeetingNotesExecutor } from "./execute-native-meeting-notes";
import type { PgNativeOutputStaging } from "./pg-native-output-staging";

type ExecutorDeps = Parameters<typeof createNativeMeetingNotesExecutor>[1];
type Scope = Parameters<ExecutorDeps["authorizedVersions"]>[0];
type Authorization = {
  readonly scope: Scope;
  readonly requestSha256: string;
  readonly allowedVersionIds: readonly string[];
};
type Dependencies = Omit<ExecutorDeps, "authorizedVersions" | "runs"> & {
  readonly runs: ExecutorDeps["runs"] & Pick<AgentRunStore, "findLocator" | "findRequesterUserId">;
  readonly authority: ToolAuthorityReader;
  readonly visibility: GetThreadDeps;
  readonly staging: Pick<PgNativeOutputStaging, "stageProducedMeetingNotes">;
  /** The existing authorized owner action must resolve its saved exact request.
   * An active lease alone does not authorize producing meeting notes.
   */
  readonly readOwnerAuthorization: (context: PublishContext) => Promise<Authorization | null>;
};

const unavailable = () => new Error("NATIVE_MEETING_NOTES_DISPATCH_UNAVAILABLE");

/** Internal owner dispatch. The production composition uses the private UDS
 * executor and normal active-run output staging. No model or public tool is mounted.
 */
export function createNativeMeetingNotesDispatch(
  socketPath: string,
  deps: Dependencies,
  bindExecutor = createNativeMeetingNotesExecutor,
  checkVisibility: typeof resolveVisibility = resolveVisibility,
) {
  return async (context: PublishContext, raw: unknown) => {
    const parsed = MeetingNotesTrialRequest.safeParse(raw);
    if (!parsed.success) throw unavailable();
    const request = parsed.data;
    const requestSha256 = toolArgumentsDigest(request);
    const current = async (expectedUser?: string) => deps.authority.withSnapshot(context, async snapshot => {
      if (!snapshot?.active || !snapshot.leaseValid || snapshot.cancelRequested ||
          snapshot.attemptId !== context.attemptId || snapshot.runtimeProfile !== "native-v1" ||
          snapshot.explicitlyDenied) return null;
      const authorization = await deps.readOwnerAuthorization(context);
      if (!authorization || authorization.requestSha256 !== requestSha256) return null;
      const { scope } = authorization;
      if (scope.orgId !== context.orgId || scope.runId !== context.parentRunId ||
          scope.attemptId !== context.attemptId || scope.projectId !== request.projectId ||
          (expectedUser !== undefined && scope.userId !== expectedUser)) return null;
      const [owner, locator] = await Promise.all([
        deps.runs.findRequesterUserId?.(scope.orgId, scope.runId),
        deps.runs.findLocator?.(scope.orgId, scope.runId),
      ]);
      if (!owner || owner !== scope.userId || !locator || locator.projectId !== scope.projectId ||
          locator.threadId !== scope.threadId) return null;
      const access = await checkVisibility(deps.visibility, {
        orgId: scope.orgId, userId: scope.userId, threadId: scope.threadId, projectId: scope.projectId,
      });
      if (access.kind !== "allow") return null;
      const versions = snapshot.skillVersionIds.filter(id => authorization.allowedVersionIds.includes(id));
      if (!versions.length) return null;
      return { scope, versions };
    });

    const authorized = await current();
    if (!authorized) throw unavailable();
    const { scope } = authorized;
    const execute = bindExecutor(socketPath, {
      runs: deps.runs, sources: deps.sources, objects: deps.objects,
      authorizedVersions: async () => {
        const latest = await current(scope.userId);
        return latest?.scope.threadId === scope.threadId ? latest.versions : null;
      },
    });
    const receipt = await execute(scope, request);
    const latest = await current(scope.userId);
    if (!latest || latest.scope.threadId !== scope.threadId ||
        !latest.versions.includes(receipt.execution.skillVersion)) throw unavailable();
    return deps.staging.stageProducedMeetingNotes(context, receipt.execution.toolCallId);
  };
}
