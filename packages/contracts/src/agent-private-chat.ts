/**
 * Contract bundle `agent-private-chat` — F59 / UC-4.3 private chat with an individual agent.
 *
 * `user_visible_behavior`: Clicking an agent in the AI team slides out an independent chat on the
 * right showing its mounted skills and current model; private messages do not enter the main
 * thread's transcript/insight/artifact columns or count toward thread message count; handing off a
 * conclusion to the main thread attaches full provenance (agent + skill version + timestamp + data
 * sources); private chat remains bound by three-layer permissions and project-level AI permissions
 * (no privilege escalation); private chat content belongs to the project layer; members have no
 * private-chat entry by default unless toggled on per session by the facilitator (never inherited
 * across sessions).
 *
 * ## Why a standalone bundle instead of merging into `chat` or `agent-runtime`
 *
 * Private chat is a third context at the intersection of `chat` (handoff target is the main thread)
 * and `agent-runtime` (agent, skill mounts, three-layer permissions), with its own failure modes
 * (observer no entry, member toggle disabled, incomplete provenance) that do not belong in either
 * `chat.ChatError` or `agentRuntime.AgentRuntimeError`. Keeping it separate also avoids confusion
 * with `chat.ChatVisibility`'s `member-private` (human-to-human private chat between members).
 *
 * ## Why `SkillMount` and `ProjectRole` are reused instead of redefined
 *
 * `HandoffProvenance.skillMounts` references `agent-runtime.SkillMount` (same version-level fact);
 * `PrivateChatSession.initiatorRole` references `identity.ProjectRole` (four values: facilitator /
 * groupLead / member / observer; O-03 ruled that co-facilitators are multiple facilitator instances,
 * not a fifth role).
 */
import { z } from "zod";
import { ProjectRole } from "./identity";
import { SkillMount } from "./agent-runtime";

/**
 * Complete set of private-chat failure modes — dedicated namespace for this bundle.
 * WARNING: Adding values requires an ADR (same discipline as `provenance.ProvenanceEventType`).
 */
export const PrivateChatError = z.enum([
  /** Agent visibility does not cover the current user / unauthenticated / invalid link (R5 / V6) — does not distinguish unauthorized from nonexistent. */
  "NOT_VISIBLE",
  /** Observers have no private-chat entry point (R4 A1 / V5). */
  "OBSERVER_NO_ENTRY",
  /** Members cannot private-chat by default until enabled by the facilitator for this session (Decision O-24 / V15). */
  "MEMBER_TOGGLE_DISABLED",
  /** Target agent is not running — same fact as `lifecycle.visibleOnSurface(agent, "private-chat")`. */
  "AGENT_NOT_RUNNING",
  /** Requested tool is outside the three-layer permission intersection (V2; reuses F56 semantics with a distinct error code). */
  "TOOL_NOT_WHITELISTED",
  /** When project-level "AI writes directly to group canvas" is disabled, private chat cannot write to canvas either (V2 / R2 step 2). */
  "CANVAS_WRITE_DISABLED_PROJECT_LEVEL",
  /** Target thread for handoff is archived read-only; handoff is rejected while private chat content is preserved (V11 / E4). */
  "THREAD_ARCHIVED_READONLY",
  /** Handoff is missing any of agent, skill version, timestamp, or data sources (R7 / V1). */
  "INCOMPLETE_PROVENANCE",
]);

/**
 * Minimal fact for a private chat session. **Belongs to the project layer** (Decision O-24), not
 * the personal layer — once handed off, the private chat becomes a provenance source for project
 * outputs, so personal ownership would break the audit chain (D-18).
 */
export const PrivateChatSession = z
  .object({
    sessionId: z.string(),
    threadId: z.string(),
    projectId: z.string(),
    agentId: z.string(),
    agentVersionId: z.string(),
    initiatorId: z.string(),
    initiatorRole: ProjectRole,
    createdAt: z.string(),
  })
  .strict();

/**
 * Complete provenance required when handing off to the main thread (R7 / V1 / Decision O-22 #5:
 * once agent versions are pinned, private chat must record the exact version used so audits can
 * answer which version ran).
 */
export const HandoffProvenance = z
  .object({
    sourceSessionId: z.string(),
    agentId: z.string(),
    agentVersionId: z.string(),
    skillMounts: z.array(SkillMount),
    dataSources: z.array(z.string()),
    handedOffAt: z.string(),
  })
  .strict();

/**
 * Per-session toggle for member private-chat access (Decision O-24 / V15).
 * WARNING: This is an **explicit facilitator action for the current session**, not a one-time role
 * template default — `enabled` carries no memory of previous sessions (see
 * `resolveMemberToggleForNewSession` in `private-chat.ts`, which never inherits).
 */
export const PrivateChatMemberToggle = z
  .object({
    threadId: z.string(),
    enabled: z.boolean(),
    setBy: z.string(),
    setAt: z.string(),
  })
  .strict();
