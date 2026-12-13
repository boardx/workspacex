/**
 * System preset agent `stable_name` / display names — **single source of truth**.
 *
 * The three system preset agents (`ensure-default-agent.ts` / `ensure-deep-research-agent.ts` /
 * `ensure-image-gen-agent.ts`) previously declared these string constants locally in each file.
 * The frontend needs to know which agent is the general assistant to pick the default agent
 * (see "Why this file exists" below). Copying the string constants in the frontend would violate
 * the single-source-of-truth discipline in AGENTS.md, so this file centralizes them: both the
 * three backend `ensure-*.ts` files and the frontend `chat-live-message-panel.tsx` import from
 * here instead of holding duplicate literals.
 *
 * ## Why this file exists (root cause, observed on devapp 2026-08-14)
 * `getAgentPanel`/`listCapabilities` returns the agent list sorted by `ORDER BY name` (default DB
 * collation). Latin letters ("Deep Research") sort before CJK characters (`DEFAULT_AGENT_NAME`) under the
 * default collation, so picking the first array item as the default agent for a new conversation
 * accidentally selected "Deep Research" purely by alphabetical order rather than product intent.
 * Deep Research is a slow multi-step external workflow, making a simple chat message appear stuck
 * on "thinking". The frontend uses these constants to prefer the general assistant as the default
 * agent instead of blindly picking index 0.
 */
export const DEFAULT_AGENT_STABLE_NAME = "default-assistant";
export const DEFAULT_AGENT_NAME = "通用助手";

export const DEEP_RESEARCH_AGENT_STABLE_NAME = "deep-research-agent";
export const DEEP_RESEARCH_AGENT_NAME = "Deep Research";

export const IMAGE_GEN_AGENT_STABLE_NAME = "image-gen-agent";
export const IMAGE_GEN_AGENT_NAME = "图片生成";
