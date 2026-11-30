import { KnowledgeReadInput } from "@repo/contracts/standard-context-tools";
import type { AgentRunStore } from "../agent-run/ports";
import type { StandardKnowledgeSource } from "../agent-run/standard-context-tools";
import type { ExecutionAuthorityContext, ToolExecutionAuthority } from "../agent-run/tool-execution-authority";
import { resolveVisibility, type ResolveVisibilityDeps } from "../chat/resolve-visibility";

type Read = StandardKnowledgeSource["read"];
type RunContext = Pick<ExecutionAuthorityContext, "orgId" | "parentRunId" | "attemptId" | "leaseEpoch">;

interface Deps {
  readonly knowledge: Pick<StandardKnowledgeSource, "read">;
  readonly authority: Pick<ToolExecutionAuthority, "check">;
  readonly runs: Pick<AgentRunStore, "findLocator" | "findRequesterUserId">;
  readonly visibility: ResolveVisibilityDeps;
}

/** The workflow host must supply an authenticated W001→native attempt binding.
 * Reconstruct the current actor on every read rather than using a stored ledger's scope.
 */
export function createS003NativeKnowledgeReader(deps: Deps, boundRun: RunContext): Pick<StandardKnowledgeSource, "read"> {
  const { orgId, parentRunId, attemptId, leaseEpoch } = boundRun;
  const read: Read = async (actor, raw) => {
    const args = KnowledgeReadInput.parse(raw);
    if (actor.orgId !== orgId || !actor.projectId || args.projectId !== actor.projectId) {
      throw new Error("s003_native_read_unavailable");
    }

    const decision = await deps.authority.check({
      orgId, parentRunId, attemptId, leaseEpoch, toolName: "wx_knowledge_read", toolArgs: args,
    });
    if (!decision.allowed) throw new Error("s003_native_read_unavailable");

    const [userId, locator] = await Promise.all([
      deps.runs.findRequesterUserId?.(orgId, parentRunId),
      deps.runs.findLocator(orgId, parentRunId),
    ]);
    if (!userId || userId !== actor.userId || !locator?.projectId ||
        locator.projectId !== actor.projectId || locator.threadId !== actor.threadId) {
      throw new Error("s003_native_read_unavailable");
    }

    const current = { orgId, userId, projectId: locator.projectId, threadId: locator.threadId };
    const visibility = await resolveVisibility(deps.visibility, current);
    if (visibility.kind !== "allow") throw new Error("s003_native_read_unavailable");

    return deps.knowledge.read({
      ...current,
      modelRequestAccounting: { orgId, runId: parentRunId, attemptId, leaseEpoch },
    }, args);
  };

  return { read };
}
