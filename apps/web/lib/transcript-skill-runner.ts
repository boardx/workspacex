"use client";

import type { Locale } from "@/lib/i18n/locale";
import { listSkills } from "./live-skill";
import { listWorkSkillCatalog } from "./live-work-skill";
import { startChatWithSkill } from "./start-chat-with-skill";
import { seedComposerDraft } from "./chat-workbench/use-composer-draft";
import {
  formatTranscriptTimestamp,
  maskClientTranscriptPii,
  type PersonalTranscriptionSynthesisOutput,
} from "./transcript-local-synthesis";

export interface SynthesisSkillEntry {
  readonly skillId: string;
  readonly name: string;
  readonly description: string;
  readonly orgId: string;
  readonly tags: string[];
  readonly enabled: boolean;
  readonly recommendedScore?: number;
  readonly mountableInChat?: boolean;
}

/**
 * Loads real organization-visible Skills from the WorkspaceX Skill Library and Work Skill Catalog.
 * Strictly obeys WorkspaceX's zero-fake-capability invariant: returns `[]` if none are enabled.
 */
export async function loadRealSynthesisSkillEntries(
  orgId: string,
  locale?: Locale,
): Promise<SynthesisSkillEntry[]> {
  if (!orgId || orgId === "guest-local-org") return [];

  const byId = new Map<string, SynthesisSkillEntry>();

  const [libResult, workResult] = await Promise.allSettled([
    listSkills(orgId, locale),
    listWorkSkillCatalog({ includeDeprecated: false, channel: "verified", locale }),
  ]);

  if (libResult.status === "fulfilled") {
    for (const item of libResult.value) {
      if (item.status !== "已启用") continue;
      byId.set(item.skillId, {
        skillId: item.skillId,
        name: item.name,
        description: item.duty || item.name,
        orgId,
        tags: [...item.tags, item.source].filter(Boolean),
        enabled: true,
        mountableInChat: true,
      });
    }
  }

  if (workResult.status === "fulfilled") {
    for (const item of workResult.value.items) {
      if (byId.has(item.skillId)) continue;
      byId.set(item.skillId, {
        skillId: item.skillId,
        name: item.display?.fields.name.value || item.name,
        description: item.display?.fields.summary.value || item.display?.fields.duty.value || item.name || item.stableId,
        orgId: "platform",
        tags: [item.domain, item.channel].filter(Boolean),
        enabled: true,
        mountableInChat: true,
      });
    }
  }

  return Array.from(byId.values());
}

/** Ranks real organization skills by semantic overlap with the current transcript & tags. */
export function rankSkillEntriesForTranscript(
  entries: readonly SynthesisSkillEntry[],
  transcriptText: string,
  sessionTags: readonly string[] = [],
): SynthesisSkillEntry[] {
  const hay = `${transcriptText} ${sessionTags.join(" ")}`.toLowerCase();
  return [...entries]
    .map((entry) => {
      const tokens = `${entry.name} ${entry.description} ${entry.tags.join(" ")}`
        .toLowerCase()
        .split(/[\s,，。/·_-]+/)
        .filter((t) => t.length >= 2);
      let hits = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) hits += 1;
      }
      return { ...entry, recommendedScore: hits };
    })
    .sort((a, b) => (b.recommendedScore ?? 0) - (a.recommendedScore ?? 0) || a.name.localeCompare(b.name));
}

export function buildChatSkillTranscriptPrompt(params: {
  readonly skillName: string;
  readonly title: string;
  readonly finalizedText: string;
  readonly synthesis?: PersonalTranscriptionSynthesisOutput | null;
  readonly redactPii: boolean;
  readonly locale: Locale;
}): string {
  const isZh = params.locale === "zh-CN";
  const clean = (s: string) => (params.redactPii ? maskClientTranscriptPii(s) : s);

  const header = isZh
    ? `请使用「${params.skillName}」技能，对以下录音转写《${params.title}》进行深度分析与结构化产出（请保留 [MM:SS] 时间戳引用）：`
    : `Please apply the "${params.skillName}" skill to analyze this transcript "${params.title}" and produce a structured deliverable citing [MM:SS] timestamps:`;

  const digestBlock =
    params.synthesis?.hasContent && params.synthesis.oneLineDigest
      ? `\n\n${isZh ? "【当前初步摘要】" : "[Initial Digest]"}\n${clean(params.synthesis.oneLineDigest)}`
      : "";

  const segmentLines =
    params.synthesis && params.synthesis.segments.length > 0
      ? params.synthesis.segments
          .slice(0, 40)
          .map((s) => `${formatTranscriptTimestamp(s.startMs)} ${s.speaker}: ${clean(s.text)}`)
          .join("\n")
      : clean(params.finalizedText).slice(0, 4000);

  return `${header}${digestBlock}\n\n${isZh ? "【定稿逐字稿】" : "[Finalized Transcript]"}\n${segmentLines}`.slice(0, 6000);
}

/**
 * Creates a new personal Chat thread, mounts the selected WorkspaceX Skill via `startChatWithSkill`,
 * seeds the finalized transcript & digest into that thread's composer draft, and returns the navigation URL.
 */
export async function launchTranscriptChatWithSkill(params: {
  readonly skillId: string;
  readonly skillName: string;
  readonly title: string;
  readonly finalizedText: string;
  readonly synthesis?: PersonalTranscriptionSynthesisOutput | null;
  readonly redactPii: boolean;
  readonly locale: Locale;
  readonly orgId?: string | null;
  readonly userId?: string | null;
  readonly projectId?: string | null;
}): Promise<{
  readonly chatHref: string;
  readonly mounted: boolean;
  readonly failureReason: string | null;
}> {
  const prompt = buildChatSkillTranscriptPrompt(params);

  if (params.orgId && params.userId && params.orgId !== "guest-local-org") {
    try {
      const started = await startChatWithSkill({
        skillId: params.skillId,
        name: `${params.skillName} · ${params.title}`.slice(0, 60),
      });
      seedComposerDraft(
        {
          orgId: params.orgId,
          userId: params.userId,
          projectId: params.projectId ?? null,
          threadId: started.threadId,
        },
        prompt,
      );
      const projectQs = params.projectId ? `&projectId=${encodeURIComponent(params.projectId)}` : "";
      return {
        chatHref: `/chat?thread=${encodeURIComponent(started.threadId)}${projectQs}`,
        mounted: started.mounted,
        failureReason: started.failureReason,
      };
    } catch {
      // Fall back to prefilled new chat URL if thread pre-creation fails
    }
  }

  return {
    chatHref: `/chat?prefill=${encodeURIComponent(prompt.slice(0, 1800))}`,
    mounted: false,
    failureReason: null,
  };
}
