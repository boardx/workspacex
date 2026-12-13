/**
 * Thread auto-titling -- single truncation & clamping rule (#2094, resolving #2068).
 *
 * Originally truncated the first human message server-side in `acceptHumanMessage` as a
 * deterministic baseline; since 2026-08-27 / 2026-09-16 (`generate-thread-title.ts` and
 * `thread-title-algorithm.ts`), model-generated session summaries run first and fall back to
 * `deriveThreadTitle` when the model times out or is unavailable. Both paths share
 * `collapseAndClamp` as the sole whitespace-folding and code-point truncation rule.
 *
 * User renames (`mutateThread` `op: "rename"`) always take precedence via SQL guards in
 * `pg-chat-repository.ts` (`autoTitleThread`).
 */

import { chat } from "@repo/contracts";

/** Max auto-title length in Unicode code points (fits cleanly in a single sidebar line). */
export const AUTO_TITLE_MAX_LENGTH = 24;

/** Single-character truncation ellipsis (counted toward `AUTO_TITLE_MAX_LENGTH`). */
const ELLIPSIS = "…";

/**
 * Derives a thread title from the first user message body (pure function):
 * strips control markers and long request framing, collapses whitespace, and clamps by
 * Unicode code points (avoiding split surrogate pairs). Returns `null` for blank input.
 */
export function deriveThreadTitle(body: string): string | null {
  return collapseAndClamp(stripLeadingRequestFraming(chat.stripControlMarkers(body)));
}

/**
 * Only strips request framing when the collapsed body exceeds `AUTO_TITLE_MAX_LENGTH`,
 * keeping short messages verbatim (`thread-title-and-status.test.ts`).
 */
function needsFramingStrip(collapsed: string): boolean {
  return Array.from(collapsed).length > AUTO_TITLE_MAX_LENGTH;
}

/**
 * Closed set of request-framing prefixes stripped when a long first message would otherwise
 * lose its actual topic to truncation (especially relevant on local models where title
 * generation exceeds `THREAD_TITLE_TIMEOUT_MS` and falls back here). Only strips if at least
 * `MIN_TOPIC_POINTS` code points remain.
 */
const REQUEST_FRAMING = [
  "做一个深度研究，关于", "做一个深度研究关于", "做一个深度研究",
  "帮我做一个", "帮我写一个", "帮我写一下", "帮我生成一个", "帮我生成", "帮我分析一下", "帮我分析", "帮我查一下", "帮我查", "帮我",
  "请帮我", "请你", "请问", "请",
  "我想要", "我想", "我需要",
  "写一个", "写一份", "写一下", "生成一个", "生成一份", "生成",
  "分析一下", "分析", "研究一下", "研究", "调研一下", "调研",
  "总结一下", "总结", "介绍一下", "介绍",
] as const;

/** Minimum code points that must remain after stripping framing, else keep the original body. */
const MIN_TOPIC_POINTS = 4;

/** Leading punctuation/connectors stripped immediately after a matched request prefix. */
const LEADING_CONNECTORS = /^[\s,，、:：。.!！?？~—-]*(?:关于|有关|针对)?[\s,，、:：]*/u;

function stripLeadingRequestFraming(body: string): string {
  const text = body.replace(/\s+/gu, " ").trim();
  if (!needsFramingStrip(text)) return body;
  // Longest-prefix first so compound framing phrases match before shorter prefixes.
  const framing = [...REQUEST_FRAMING].sort((a, b) => b.length - a.length)
    .find((prefix) => text.startsWith(prefix));
  if (framing === undefined) return body;
  const rest = text.slice(framing.length).replace(LEADING_CONNECTORS, "");
  return Array.from(rest).length >= MIN_TOPIC_POINTS ? rest : body;
}

/**
 * Shared whitespace-collapsing and code-point clamping used by both `deriveThreadTitle`
 * and `clampModelGeneratedTitle` (single source of truth).
 */
function collapseAndClamp(text: string): string | null {
  const collapsed = text.replace(/\s+/gu, " ").trim();
  if (collapsed.length === 0) return null;

  // `Array.from` splits by Unicode code points; `.slice` on UTF-16 units would split surrogate pairs.
  const points = Array.from(collapsed);
  if (points.length <= AUTO_TITLE_MAX_LENGTH) return collapsed;
  return points.slice(0, AUTO_TITLE_MAX_LENGTH - 1).join("") + ELLIPSIS;
}

/**
 * Sanitizes a model-generated title before persistence using `collapseAndClamp`.
 * Returns `null` for blank output so callers fall back to `deriveThreadTitle`.
 */
export function clampModelGeneratedTitle(text: string): string | null {
  return collapseAndClamp(chat.stripControlMarkers(text));
}
