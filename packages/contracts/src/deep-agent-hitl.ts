/**
 * Deep-agent human-in-the-loop (HITL) approval — **single source of truth for tool name and
 * argument shape** (issue #2017).
 *
 * ## Why this module exists
 *
 * Previously, which tool requires human approval and what its arguments look like were declared in
 * **three** unrelated places:
 *
 * | Declaration site | Value | Consequence |
 * |---|---|---|
 * | `APPROVAL_TOOL_NAME` in `apps/web/components/chat/copilotkit-v2-panel.tsx` | `"send_email"` | Frontend only recognized this name |
 * | `APPROVAL_TOOL_NAME` in `apps/api/scripts/loopback-deep-agent-provider.ts` | `"send_email"` | E2E stub emitted this name -> **e2e always green** |
 * | Engine `DEEP_AGENT_HITL_TOOLS` (`build_interrupt_on` in `deep_agent_service/harness.py`) | Real tool name | Production emitted real name -> **production always red** |
 *
 * `send_email` had zero matches across `apps/deep-agent-service` — it only existed in the stub.
 * When names mismatched, CopilotKit's `useHumanInTheLoop` failed silently to claim the call,
 * rendering a plain tool card with `respond === undefined` and leaving runs stuck in
 * `awaiting_tool_permission`.
 *
 * Instead of hardcoding `call_skill` in three places, the tool name and argument schema are
 * declared **once** here and derived everywhere else:
 *
 * ## Derivation (edit here = update everywhere; never duplicate)
 *
 * - Frontend approval dialog registration: `copilotkit-v2-panel.tsx` imports the name and `parameters`.
 * - Deterministic E2E stub: `loopback-deep-agent-provider.ts` imports the name with no fallback literal.
 * - Deployment config: `DEEP_AGENT_HITL_TOOLS_ENV_VALUE` is the verbatim value for `deploy.env`,
 *   projected into the container by `deep_agent_project_capability_env` in `deploy.sh` (PR #2077).
 *
 * ## Cross-language enforcement
 *
 * The tool itself is defined in Python (`@tool def call_skill` in `deep_agent_service/tools.py`),
 * so TypeScript cannot import it directly. `tests/deep-agent-hitl.test.ts` reads that `.py` file
 * and asserts exact function and parameter name parity — any Python rename without updating here
 * fails the test.
 */
import { z } from "zod";

/**
 * Tool name on which the engine actually interrupts, matching `@tool def call_skill(...)` in
 * `deep_agent_service/tools.py` verbatim (LangChain `@tool` uses the function name as the tool name).
 *
 * Why `call_skill`: `build_tools()` registers only two tools — `list_org_skills` is read-only with
 * no side effects, whereas `call_skill` actually executes a skill with side-effect semantics
 * (`write_todos` is a built-in planning bookkeeping tool from deepagents `TodoListMiddleware` and
 * should not block the user either).
 *
 * Matches the existing golden test `apps/deep-agent-service/tests/golden/test_tc2_sensitive_skill_hitl.py`
 * verbatim (`DEEP_AGENT_HITL_TOOLS=call_skill`), requiring zero engine-side code changes.
 */
export const DEEP_AGENT_HITL_TOOL_NAME = "call_skill" as const;

/**
 * Actual argument shape of `call_skill`, matching
 * `def call_skill(skill_stable_name: str, task: str, config: RunnableConfig)` in `tools.py`.
 *
 * `config` is omitted because LangChain injects `RunnableConfig` outside the model-visible schema
 * and event stream args.
 *
 * WARNING: Unrelated to the superseded `{to, subject, body}` (`send_email`) shape — those three
 * fields do not exist in the real engine and would render three blank fields on the approval card.
 */
export const DeepAgentHitlToolArgs = z.object({
  /** Stable tool name of the skill to invoke; must be one returned by `list_org_skills`. */
  skill_stable_name: z.string(),
  /** Free-text task description for the skill; may be long — see `DEEP_AGENT_HITL_ARGS_MAX_CHARS`. */
  task: z.string(),
});

export type DeepAgentHitlToolArgs = z.infer<typeof DeepAgentHitlToolArgs>;

/**
 * Maximum character limit for pending-approval tool args on the event stream so they are **never
 * truncated** into invalid JSON.
 *
 * Background (issue #2017): `TOOL_CALL_ARGS` deltas emitted by `writeToolCallStep` come from
 * `summarizeProgressText(JSON.stringify(call.args), maxChars)` in `deep-agent-model-provider.ts`,
 * which defaults to `PROGRESS_SUMMARY_MAX_CHARS = 500` and appends an ellipsis when exceeded.
 * While human-readable summaries work for ordinary tools, HITL approval cards and edit decisions
 * must `JSON.parse` the delta, and `call_skill.task` naturally exceeds 500 chars on real tasks —
 * causing production failures while short E2E tasks stayed green.
 *
 * Set to 4000 (matching the existing `write_todos` exemption for structured args that the frontend
 * parses) to keep single event-stream frames bounded.
 */
export const DEEP_AGENT_HITL_ARGS_MAX_CHARS = 4000;

/**
 * Entry contributed by this tool to the fixed `DEFAULT_HITL_TOOL_NAMES` list in `harness.py`.
 *
 * Before Phase 14 F02 (R6), this was the verbatim `DEEP_AGENT_HITL_TOOLS` value in `deploy.env`.
 * After R6 enabled HITL by default and removed the env switch (`build_interrupt_on` now returns
 * `DEFAULT_HITL_TOOL_NAMES` unconditionally), this constant and
 * `AGENT_INTERRUPTS_HITL_TOOLS_ENV_VALUE` in `agent-interrupts.ts` remain the single source of
 * truth for their respective tool names, asserted against Python by `deep-agent-hitl.test.ts`.
 */
export const DEEP_AGENT_HITL_TOOLS_ENV_VALUE = DEEP_AGENT_HITL_TOOL_NAME;
