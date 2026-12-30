"use client";

import type { Locale } from "@/lib/i18n/locale";
import { localizedText } from "./entity-localization";
import { listSkills } from "./live-skill";
import { listWorkSkillCatalog, type WorkSkillCatalogItem } from "./live-work-skill";
import { skillCatalogDescription, skillCatalogTitle } from "./skill-catalog-copy";
import { skillTaskDescription } from "./skill-task-description";
import { isWorkSkillStableId, workSkillDisplayName } from "./work-skill-display-copy";
import { startChatWithSkill } from "./start-chat-with-skill";
import { seedComposerDraft } from "./chat-workbench/use-composer-draft";
import {
  formatTranscriptTimestamp,
  maskClientTranscriptPii,
  type PersonalTranscriptionSynthesisOutput,
} from "./transcript-local-synthesis";

export type SkillShowcaseArchetype =
  | "meeting_minutes"
  | "action_tracker"
  | "risk_diagnosis"
  | "research_matrix"
  | "product_spec";

export type SkillShowcaseCategory = "meeting" | "research" | "product";

export interface SynthesisSkillEntry {
  readonly skillId: string;
  readonly stableCode?: string | null;
  readonly name: string;
  readonly description: string;
  readonly orgId: string;
  readonly tags: string[];
  readonly enabled: boolean;
  readonly recommendedScore?: number;
  readonly isRecommended?: boolean;
  readonly mountableInChat?: boolean;
  readonly category?: SkillShowcaseCategory;
  readonly archetype?: SkillShowcaseArchetype;
}

const STABLE_CODE_TOKEN_RE = /^S\d{3}$/i;

const RANKING_NOISE_WORDS = new Set([
  "skill",
  "这个",
  "内容",
  "文件",
  "形式",
  "导入",
  "浏览",
  "维护",
  "不是",
  "声明",
  "契约",
  "表单",
  "查看",
  "编辑",
  "源码",
  "结构",
  "生成",
  "输出",
  "输入",
  "进行",
  "提供",
  "支持",
  "当前",
  "以及",
  "或者",
  "可以",
  "通过",
  "基于",
  "包含",
  "相关",
]);

function isMaintenanceDutyBoilerplate(value: string | null | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (skillTaskDescription({ duty: trimmed }) === null) return true;
  return (
    trimmed.includes("不是声明式契约表单") ||
    trimmed.includes("文件浏览器维护") ||
    trimmed.includes("查看/编辑源码请")
  );
}

function extractStableWorkSkillCode(candidates: ReadonlyArray<string | null | undefined>): string | null {
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (trimmed && isWorkSkillStableId(trimmed)) {
      return trimmed.toUpperCase();
    }
  }
  return null;
}

export function inferSkillArchetypeAndCategory(params: {
  readonly name: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly stableCode?: string | null;
}): {
  readonly archetype: SkillShowcaseArchetype;
  readonly category: SkillShowcaseCategory;
} {
  const code = params.stableCode?.toUpperCase() ?? "";
  const signal = `${code} ${params.name} ${params.description} ${params.tags.join(" ")}`.toLowerCase();

  if (
    /S005|S006|S007|S012|S020|S028|S153|S155|S191|S196|S197/i.test(code) ||
    /会议纪要|通话纪要|会前准备|主持|董事会|高管简报|决策简报|决策记账|状态更新|经营复盘|meeting|minutes|briefing|decision|status/.test(
      signal,
    )
  ) {
    return { archetype: "meeting_minutes", category: "meeting" };
  }

  if (
    /S017|S027|S032|S069|S070|S142|S143|S144|S154|S198/i.test(code) ||
    /任务抽取|执行计划|工作项|冲刺|路线图|排期|成交计划|基线偏差|容量规划|okr|行动项|task|action|sprint|roadmap|execution/.test(
      signal,
    )
  ) {
    return { archetype: "action_tracker", category: "product" };
  }

  if (
    /S010|S011|S014|S034|S158|S171|S177|S187|S189|S192/i.test(code) ||
    /风险评估|根因分析|事件响应|文档评审|证据评审|挽留|升级|数据校验|卫生审计|分诊|risk|causal|root|incident|audit|review/.test(
      signal,
    )
  ) {
    return { archetype: "risk_diagnosis", category: "meeting" };
  }

  if (
    /S018|S019|S036|S061|S064|S065|S066|S067|S068|S071|S073|S075|S076|S141|S145|S148|S179/i.test(code) ||
    /prd|需求规格|问题框定|机会地图|头脑风暴|产品|设计评审|设计交付|实验设计|标准作业程序|sop|流程|章程|技术文档|方案|建议书|spec|charter|process/.test(
      signal,
    )
  ) {
    return { archetype: "product_spec", category: "product" };
  }

  return { archetype: "research_matrix", category: "research" };
}

function buildFallbackHumanDescription(name: string, tags: readonly string[], locale: Locale): string {
  const cleanTags = tags.filter((t) => t && !STABLE_CODE_TOKEN_RE.test(t) && t !== "verified" && t !== "已启用");
  const tagHintZh = cleanTags.length > 0 ? `（${cleanTags.slice(0, 2).join(" · ")}）` : "";
  if (locale === "en") {
    return `Apply "${name}" to analyze confirmed transcript claims and produce a structured, timestamp-cited deliverable.`;
  }
  if (/搜索|检索|search/i.test(name)) {
    return `围绕本场录音的关键议题调用「${name}」${tagHintZh}，交叉查证背景资料并输出带原话时间锚点的参考简报。`;
  }
  return `基于本场定稿录音调用「${name}」${tagHintZh}，自动绑定 [MM:SS] 原话证据并生成结构化专业交付物。`;
}

/**
 * Normalizes any raw skill row into a human-readable `SynthesisSkillEntry` using WorkspaceX's
 * single-source display helpers (`work-skill-display-copy`, `skill-catalog-copy`, `skill-task-description`).
 * Returns `null` if the row only has an unauthored internal `S\d{3}` code (per `work-skill-display-copy` contract).
 */
export function normalizeSynthesisSkillEntry(
  raw: {
    readonly skillId: string;
    readonly name: string;
    readonly description?: string | null;
    readonly taskDescription?: string | null;
    readonly workSkillId?: string | null;
    readonly stableCode?: string | null;
    readonly orgId: string;
    readonly tags?: readonly string[];
    readonly enabled?: boolean;
    readonly recommendedScore?: number;
    readonly isRecommended?: boolean;
    readonly mountableInChat?: boolean;
  },
  locale: Locale = "zh-CN",
): SynthesisSkillEntry | null {
  const rawName = raw.name.trim();
  if (!rawName) return null;

  const stableCode = extractStableWorkSkillCode([
    raw.stableCode,
    raw.workSkillId,
    rawName,
    ...(raw.tags ?? []),
  ]);

  let humanName = skillCatalogTitle(rawName, stableCode, locale).trim();
  if (isWorkSkillStableId(humanName)) {
    const mapped = workSkillDisplayName(humanName, locale);
    if (!mapped) {
      return null;
    }
    humanName = mapped;
  }

  const candidateDesc = !isMaintenanceDutyBoilerplate(raw.taskDescription)
    ? raw.taskDescription!.trim()
    : !isMaintenanceDutyBoilerplate(raw.description)
      ? raw.description!.trim()
      : undefined;

  const cleanedCandidateDesc =
    candidateDesc && !isWorkSkillStableId(candidateDesc) && candidateDesc !== rawName
      ? candidateDesc
      : undefined;

  const catalogDesc =
    skillCatalogDescription(stableCode, cleanedCandidateDesc, locale) ??
    cleanedCandidateDesc ??
    buildFallbackHumanDescription(humanName, raw.tags ?? [], locale);

  const sanitizedTags = Array.from(
    new Set(
      (raw.tags ?? [])
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && !STABLE_CODE_TOKEN_RE.test(t) && t !== "verified"),
    ),
  );

  const { archetype, category } = inferSkillArchetypeAndCategory({
    name: humanName,
    description: catalogDesc,
    tags: sanitizedTags,
    stableCode,
  });

  return {
    skillId: raw.skillId,
    stableCode,
    name: humanName,
    description: catalogDesc,
    orgId: raw.orgId,
    tags: sanitizedTags,
    enabled: raw.enabled ?? true,
    ...(raw.recommendedScore !== undefined ? { recommendedScore: raw.recommendedScore } : {}),
    ...(raw.isRecommended !== undefined ? { isRecommended: raw.isRecommended } : {}),
    mountableInChat: raw.mountableInChat ?? true,
    category,
    archetype,
  };
}

/**
 * Loads real organization-visible Skills from the WorkspaceX Skill Library and Work Skill Catalog,
 * merging localized Work Skill metadata so internal `S003` codes or file-maintenance boilerplate never surface.
 * Strictly obeys WorkspaceX's zero-fake-capability invariant: returns `[]` if none are enabled.
 */
export async function loadRealSynthesisSkillEntries(
  orgId: string,
  locale: Locale = "zh-CN",
): Promise<SynthesisSkillEntry[]> {
  if (!orgId || orgId === "guest-local-org") return [];

  const byId = new Map<string, SynthesisSkillEntry>();
  const seenCodes = new Set<string>();

  const [libResult, workResult] = await Promise.allSettled([
    listSkills(orgId, locale),
    listWorkSkillCatalog({ includeDeprecated: false, channel: "verified", locale }),
  ]);

  const workBySkillId = new Map<string, WorkSkillCatalogItem>();
  const workByStableCode = new Map<string, WorkSkillCatalogItem>();
  if (workResult.status === "fulfilled") {
    for (const item of workResult.value.items) {
      workBySkillId.set(item.skillId, item);
      if (item.stableId) {
        workByStableCode.set(item.stableId.trim().toUpperCase(), item);
      }
    }
  }

  if (libResult.status === "fulfilled") {
    for (const item of libResult.value) {
      if (item.status !== "已启用") continue;
      const code = extractStableWorkSkillCode([item.workSkillId, item.name]);
      const matchedWork = workBySkillId.get(item.skillId) ?? (code ? workByStableCode.get(code) : undefined);
      const matchingDisplay =
        item.display?.requestedLocale === locale
          ? item.display
          : matchedWork?.display?.requestedLocale === locale
            ? matchedWork.display
            : item.display ?? matchedWork?.display;

      const displayTitle = localizedText(matchingDisplay, "name", item.name);
      const displaySummary =
        matchedWork?.display?.fields.summary?.value?.trim() ||
        item.taskDescription?.trim() ||
        (!isMaintenanceDutyBoilerplate(item.duty) ? localizedText(matchingDisplay, "duty", item.duty) : undefined);

      const normalized = normalizeSynthesisSkillEntry(
        {
          skillId: item.skillId,
          name: displayTitle,
          description: displaySummary ?? item.duty,
          taskDescription: item.taskDescription,
          workSkillId: code ?? matchedWork?.stableId ?? item.workSkillId,
          orgId,
          tags: [
            ...item.tags,
            ...(matchedWork?.domain ? [matchedWork.domain] : []),
            item.source,
          ].filter(Boolean),
          enabled: true,
          mountableInChat: true,
        },
        locale,
      );

      if (!normalized) continue;
      byId.set(normalized.skillId, normalized);
      if (normalized.stableCode) seenCodes.add(normalized.stableCode);
    }
  }

  if (workResult.status === "fulfilled") {
    for (const item of workResult.value.items) {
      if (byId.has(item.skillId)) continue;
      const upperCode = item.stableId?.trim().toUpperCase();
      if (upperCode && seenCodes.has(upperCode)) continue;

      const normalized = normalizeSynthesisSkillEntry(
        {
          skillId: item.skillId,
          name: item.display?.fields.name.value || item.name,
          description:
            item.display?.fields.summary.value ||
            (!isMaintenanceDutyBoilerplate(item.display?.fields.duty.value)
              ? item.display?.fields.duty.value
              : undefined),
          stableCode: upperCode,
          orgId: "platform",
          tags: [item.domain].filter(Boolean),
          enabled: true,
          mountableInChat: true,
        },
        locale,
      );

      if (!normalized) continue;
      byId.set(normalized.skillId, normalized);
      if (normalized.stableCode) seenCodes.add(normalized.stableCode);
    }
  }

  return Array.from(byId.values());
}

function transcriptAffinityBoost(entry: SynthesisSkillEntry, hay: string): number {
  let score = 0;
  const code = entry.stableCode ?? "";

  // Core meeting & audio synthesis affinity
  if (/^(S006|S017|S012|S010|S028|S197)$/.test(code) || /会议纪要|任务抽取|决策简报|风险评估|通话纪要/.test(entry.name)) {
    score += 6;
  } else if (
    /^(S005|S007|S009|S011|S016|S020|S063|S067|S154)$/.test(code) ||
    /状态更新|客户研究|根因分析|知识捕获|高管简报|研究综合|PRD|需求规格|执行计划/.test(entry.name)
  ) {
    score += 4;
  } else if (entry.category === "meeting") {
    score += 2;
  }

  // Contextual boost based on actual transcript signals
  if (entry.archetype === "meeting_minutes" && /决定|拍板|结论|共识|议题|纪要|decision|agreed|summary/.test(hay)) {
    score += 3;
  }
  if (entry.archetype === "action_tracker" && /待办|负责|跟进|截止|下周|周五|明天|action|todo|owner|@/.test(hay)) {
    score += 3;
  }
  if (entry.archetype === "risk_diagnosis" && /风险|阻塞|痛点|故障|隐患|问题|延迟|异常|risk|blocker|issue/.test(hay)) {
    score += 3;
  }
  if (entry.archetype === "research_matrix" && /用户|客户|访谈|竞品|调研|体验|搜索|检索|customer|user|interview|competitor/.test(hay)) {
    score += 3;
  }
  if (entry.archetype === "product_spec" && /需求|功能|重构|设计|界面|画布|组件|架构|prd|spec|feature|ui/.test(hay)) {
    score += 3;
  }

  return score;
}

/**
 * Ranks real organization skills by transcript workflow suitability + concrete lexical overlap,
 * normalizing display names/descriptions and marking only genuinely high-signal top matches as `isRecommended`.
 */
export function rankSkillEntriesForTranscript(
  entries: readonly SynthesisSkillEntry[],
  transcriptText: string,
  sessionTags: readonly string[] = [],
  locale: Locale = "zh-CN",
): SynthesisSkillEntry[] {
  const hay = `${transcriptText} ${sessionTags.join(" ")}`.toLowerCase();
  const hasTranscript = hay.trim().length > 0;

  const normalizedEntries = entries
    .map((entry) => normalizeSynthesisSkillEntry(entry, locale))
    .filter((entry): entry is SynthesisSkillEntry => entry !== null);

  const scored = normalizedEntries
    .map((entry) => {
      const tokens = `${entry.name} ${entry.tags.join(" ")}`
        .toLowerCase()
        .split(/[\s,，。/·_()（）-]+/)
        .filter((t) => t.length >= 2 && !RANKING_NOISE_WORDS.has(t));

      let lexicalHits = 0;
      if (hasTranscript) {
        for (const tok of tokens) {
          if (hay.includes(tok)) lexicalHits += 2;
        }
      }

      const affinity = hasTranscript ? transcriptAffinityBoost(entry, hay) : 0;
      const totalScore = lexicalHits + affinity;
      return { ...entry, recommendedScore: totalScore };
    })
    .sort(
      (a, b) =>
        (b.recommendedScore ?? 0) - (a.recommendedScore ?? 0) ||
        a.name.localeCompare(b.name, locale === "zh-CN" ? "zh-CN" : "en"),
    );

  return scored.map((entry, index) => ({
    ...entry,
    isRecommended: Boolean(hasTranscript && index < 3 && (entry.recommendedScore ?? 0) >= 6),
  }));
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
