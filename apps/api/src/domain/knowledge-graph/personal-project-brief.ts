/**
 * PB16（issue #8976，M2 · P0）—— 用目标解释冲突与下一步（纯函数领域层）。
 *
 * 核心不变量：
 *   1. I-PB-3：时间重叠唯一由服务端程序判定——统一换算到时间戳，仅当 `ownerUserId === viewerUserId` 且
 *      两条记录均具备明确起止区间 `[start, end)`、满足 `max(startA, startB) < min(endA, endB)` 时进入 `timeConflicts`；
 *      边界相接（`endA === startB`）和不同负责人的日程绝不判冲突；
 *   2. 仅有单点 `dueAt` 截止而无起止区间的事项进入 `unverifiedItems`（`DATE_ONLY_NO_INTERVAL`）；
 *      未指明负责人的事项进入 `unverifiedItems`（`OWNER_UNSPECIFIED`）；
 *   3. I-PB-4：已完成看板任务（`status === "done"`，如 T1）折叠进 `completedTasks`，绝不混入 `topActions` 催办；
 *   4. I-PB-7：`topActions` 与 `timeConflicts` 引用的 `refCode` 必须存在于本次合法证据包 `citations`，
 *      模型返回的任何越界幻觉引用（`CITATION_OUT_OF_PACK`）当场剥离；
 *   5. I-PB-2：`project_preview` 模式下 `citations` 仅允许 `projectId === targetProjectId` 的条目，
 *      物理上不存在 `personal` 目标或其他项目的引用。
 */
import { knowledgeGraph as KG, type board as B, type contextPack as CP } from "@repo/contracts";
import type { z } from "zod";

type RetrievalChannel = z.infer<typeof CP.RetrievalChannel>;
type ClaimStatus = z.infer<typeof CP.ClaimStatus>;
type TaskStatus = z.infer<typeof B.TaskStatus>;

export interface BriefPersonalGoalRecord {
  readonly id: string;
  readonly kind: "goal" | "preference";
  readonly statement: string;
  readonly status: ClaimStatus;
  readonly anchor: KG.KgEvidenceAnchor | null;
}

export interface BriefProjectClaimRecord {
  readonly id: string;
  readonly kind: KG.KgClaimKind;
  readonly statement: string;
  readonly status: ClaimStatus;
  /** 已识别负责人（本人 = viewerUserId，同事 = 其他 userId，未知 = null）。 */
  readonly ownerUserId: string | null;
  readonly dueAt: string | null;
  readonly eventStartAt: string | null;
  readonly eventEndAt: string | null;
  readonly pendingReschedule: boolean;
  readonly hasContradiction: boolean;
  readonly linkedTaskId?: string | null;
  readonly anchor: KG.KgEvidenceAnchor | null;
}

export interface BriefProjectTaskRecord {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly ownerUserId: string | null;
  readonly dueAt: string | null;
}

export interface BriefProjectSlice {
  readonly claims: readonly BriefProjectClaimRecord[];
  readonly tasks: readonly BriefProjectTaskRecord[];
  readonly degradedChannels: readonly RetrievalChannel[];
}

export interface ModelBriefSynthesisOutput {
  readonly modelId: string | null;
  readonly degradedReason?: "LOCAL_MODEL_UNAVAILABLE" | null;
  readonly recommendedOption?: string;
  readonly alternativeOption?: string;
  readonly missingConfirmation?: string;
  readonly previewDraftText?: string;
  readonly extraCitationRefCodes?: readonly string[];
}

/** 将 epoch 毫秒格式化为请求时区的 ISO 8601 带偏移字符串（如 `2027-01-07T15:30:00+08:00`）。 */
export function formatEpochInTimeZone(epochMs: number, timeZone: string): string {
  try {
    const dtf = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
      timeZoneName: "longOffset",
    });
    const parts = Object.fromEntries(
      dtf.formatToParts(new Date(epochMs)).map((p) => [p.type, p.value]),
    );
    const rawOffset = (parts.timeZoneName ?? "GMT+00:00").replace(/^GMT/, "");
    const offset =
      rawOffset === "" || rawOffset === "Z"
        ? "+00:00"
        : /^[+-]\d{2}:\d{2}$/.test(rawOffset)
          ? rawOffset
          : "+00:00";
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offset}`;
  } catch {
    return new Date(epochMs).toISOString();
  }
}

function projectLetterPrefix(index: number): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return index < letters.length ? letters[index]! : `P${index + 1}_`;
}

function inTimeWindow(
  isoA: string | null,
  isoB: string | null,
  winStartMs: number,
  winEndMs: number,
): boolean {
  if (isoA && isoB) {
    const s = Date.parse(isoA);
    const e = Date.parse(isoB);
    if (Number.isFinite(s) && Number.isFinite(e)) {
      return Math.max(s, winStartMs) < Math.min(e, winEndMs);
    }
  }
  if (isoA) {
    const t = Date.parse(isoA);
    if (Number.isFinite(t)) {
      return t >= winStartMs && t <= winEndMs;
    }
  }
  return true;
}

export function buildDeterministicBriefPlan(params: {
  readonly purpose: KG.PersonalBriefPurpose;
  readonly targetProjectId: string | null;
  readonly viewerUserId: string;
  readonly windowStartAt: string;
  readonly windowEndAt: string;
  readonly timezone: string;
  readonly coveredProjects: readonly { readonly projectId: string; readonly projectName: string }[];
  readonly unprocessedProjectIds: readonly string[];
  readonly excludedScopes: readonly {
    readonly scopeLabel: string;
    readonly reason: "AI_SOURCE_DISABLED" | "MEMORY_PAUSED" | "PROJECT_ARCHIVED";
  }[];
  readonly personalGoals: readonly BriefPersonalGoalRecord[];
  readonly slicesByProjectId: ReadonlyMap<string, BriefProjectSlice>;
  readonly now?: Date;
}) {
  const now = params.now ?? new Date();
  const winStartMs = Date.parse(params.windowStartAt);
  const winEndMs = Date.parse(params.windowEndAt);

  const citations: KG.BriefCitationRef[] = [];
  const degradedSet = new Set<RetrievalChannel>();

  // 1. 仅 personal_brief 读取本人确认的目标 P1..Pn（project_preview 物理跳过，I-PB-2）
  const goalRefs: Array<{ readonly refCode: string; readonly record: BriefPersonalGoalRecord }> = [];
  if (params.purpose === "personal_brief") {
    let pIdx = 1;
    for (const g of params.personalGoals) {
      const tri = KG.claimTriState(g.status);
      if (tri === null) continue;
      const refCode = `P${pIdx++}`;
      goalRefs.push({ refCode, record: g });
      citations.push({
        refCode,
        kind: "claim",
        id: g.id,
        projectId: null,
        projectName: null,
        statement: g.statement,
        triState: tri,
        claimKind: g.kind,
        anchor: g.anchor && !g.anchor.revoked ? g.anchor : null,
      });
    }
  }

  // 2. 逐项目收集任务（已完成折叠进 completedTasks）与时间窗内有效结论
  const completedTasks: KG.BriefCompletedTask[] = [];
  const doneTaskIds = new Set<string>();
  let tIdx = 1;

  interface IndexedClaim {
    readonly refCode: string;
    readonly projectId: string;
    readonly projectName: string;
    readonly claim: BriefProjectClaimRecord;
  }
  const indexedClaims: IndexedClaim[] = [];

  params.coveredProjects.forEach((proj, projIdx) => {
    const slice = params.slicesByProjectId.get(proj.projectId);
    if (!slice) return;
    for (const ch of slice.degradedChannels) degradedSet.add(ch);

    for (const task of slice.tasks) {
      const refCode = `T${tIdx++}`;
      citations.push({
        refCode,
        kind: "board_task",
        id: task.id,
        projectId: proj.projectId,
        projectName: proj.projectName,
        statement: `${task.title}（状态：${task.status}）`,
        triState: null,
        claimKind: null,
        anchor: null,
      });
      if (task.status === "done") {
        doneTaskIds.add(task.id);
        completedTasks.push({
          refCode,
          taskId: task.id,
          projectId: proj.projectId,
          title: task.title,
        });
      }
    }

    const prefix = projectLetterPrefix(projIdx);
    let cIdx = 1;
    for (const clm of slice.claims) {
      const tri = KG.claimTriState(clm.status);
      if (tri === null) continue;
      if (clm.linkedTaskId && doneTaskIds.has(clm.linkedTaskId)) {
        continue; // 已关联完成看板任务的承诺不再进入冲突或催办（I-PB-4）
      }
      const inWin = inTimeWindow(
        clm.eventStartAt ?? clm.dueAt,
        clm.eventEndAt,
        winStartMs,
        winEndMs,
      );
      if (!inWin) continue;

      const refCode = `${prefix}${cIdx++}`;
      citations.push({
        refCode,
        kind: "claim",
        id: clm.id,
        projectId: proj.projectId,
        projectName: proj.projectName,
        statement: clm.statement,
        triState: tri,
        claimKind: clm.kind,
        anchor: clm.anchor && !clm.anchor.revoked ? clm.anchor : null,
      });
      indexedClaims.push({
        refCode,
        projectId: proj.projectId,
        projectName: proj.projectName,
        claim: clm,
      });
    }
  });

  // 3. 纯程序确定性时间区间重叠与待核实项分类（I-PB-3）
  const unverifiedItems: KG.BriefUnverifiedItem[] = [];
  const intervalClaims: Array<
    IndexedClaim & { readonly startMs: number; readonly endMs: number }
  > = [];

  for (const item of indexedClaims) {
    const { claim } = item;
    const hasInterval =
      claim.eventStartAt !== null &&
      claim.eventEndAt !== null &&
      Number.isFinite(Date.parse(claim.eventStartAt)) &&
      Number.isFinite(Date.parse(claim.eventEndAt)) &&
      Date.parse(claim.eventStartAt) < Date.parse(claim.eventEndAt);

    if (!hasInterval && claim.dueAt !== null) {
      unverifiedItems.push({
        refCode: item.refCode,
        reason: "DATE_ONLY_NO_INTERVAL",
        promptToVerify: `项目「${item.projectName}」事项（${item.refCode}）仅有截止时间、缺少具体起止时段，请核实当天实际占用时间。`,
      });
    }

    if (claim.ownerUserId === null) {
      unverifiedItems.push({
        refCode: item.refCode,
        reason: "OWNER_UNSPECIFIED",
        promptToVerify: `项目「${item.projectName}」事项（${item.refCode}）尚未指明具体负责人，请确认是否由你本人主持或执行。`,
      });
    }

    if (claim.pendingReschedule) {
      unverifiedItems.push({
        refCode: item.refCode,
        reason: "RESCHEDULE_PENDING_CONFIRMATION",
        promptToVerify: `项目「${item.projectName}」事项（${item.refCode}）存在待对方确认的改期意向，请跟进确认结果。`,
      });
    }

    if (claim.hasContradiction) {
      unverifiedItems.push({
        refCode: item.refCode,
        reason: "CONTRADICTING_EVIDENCE",
        promptToVerify: `项目「${item.projectName}」事项（${item.refCode}）存在相反或未决争议证据，请打开原文核对。`,
      });
    }

    if (hasInterval && claim.ownerUserId === params.viewerUserId) {
      intervalClaims.push({
        ...item,
        startMs: Date.parse(claim.eventStartAt!),
        endMs: Date.parse(claim.eventEndAt!),
      });
    }
  }

  interface RawOverlapPair {
    readonly overlapStartMs: number;
    readonly overlapEndMs: number;
    readonly overlapMinutes: number;
    readonly left: IndexedClaim;
    readonly right: IndexedClaim;
  }
  const rawOverlaps: RawOverlapPair[] = [];

  for (let i = 0; i < intervalClaims.length; i += 1) {
    for (let j = i + 1; j < intervalClaims.length; j += 1) {
      const a = intervalClaims[i]!;
      const b = intervalClaims[j]!;
      const maxStart = Math.max(a.startMs, b.startMs);
      const minEnd = Math.min(a.endMs, b.endMs);
      // 充要条件：max(startA, startB) < min(endA, endB)；边界相接 maxStart === minEnd 重叠为 0 不判冲突
      if (maxStart < minEnd) {
        const overlapMinutes = Math.max(1, Math.round((minEnd - maxStart) / 60_000));
        rawOverlaps.push({
          overlapStartMs: maxStart,
          overlapEndMs: minEnd,
          overlapMinutes,
          left: a,
          right: b,
        });
      }
    }
  }

  const primaryGoal =
    goalRefs.find((g) => g.record.status === "accepted") ?? goalRefs[0] ?? null;

  return {
    now,
    citations,
    degradedChannels: [...degradedSet],
    goalRefs,
    primaryGoal,
    indexedClaims,
    completedTasks,
    unverifiedItems,
    rawOverlaps,
  };
}

function sanitizeOverbroadFreeClaim(text: string): string {
  return text.replace(
    /(周[一二三四五六日天]?(?:上午|下午|晚上|全天)?\s*)?(全天空闲|完全空闲|没有任何其他安排)/g,
    "在当前可用资料内未发现时段重叠",
  );
}

export function finalizePersonalProjectBrief(params: {
  readonly input: KG.BuildPersonalProjectBriefIn;
  readonly viewerUserId: string;
  readonly coveredProjects: readonly { readonly projectId: string; readonly projectName: string }[];
  readonly unprocessedProjectIds: readonly string[];
  readonly excludedScopes: readonly {
    readonly scopeLabel: string;
    readonly reason: "AI_SOURCE_DISABLED" | "MEMORY_PAUSED" | "PROJECT_ARCHIVED";
  }[];
  readonly plan: ReturnType<typeof buildDeterministicBriefPlan>;
  readonly synthesis: ModelBriefSynthesisOutput;
  readonly revocationRecomputed?: boolean;
}): KG.BuildPersonalProjectBriefOut {
  const { plan, synthesis, input } = params;
  const validRefSet = new Set(plan.citations.map((c) => c.refCode));

  const filterValidRefs = (codes: readonly string[]): string[] =>
    [...new Set(codes.filter((code) => validRefSet.has(code)))];

  // 组装确定性时间冲突及其两个选项 + 缺失信息
  const timeConflicts: KG.BriefTimeConflict[] =
    input.purpose === "project_preview"
      ? []
      : plan.rawOverlaps.map((ov) => {
          const overlapStartAt = formatEpochInTimeZone(ov.overlapStartMs, input.timezone);
          const overlapEndAt = formatEpochInTimeZone(ov.overlapEndMs, input.timezone);
          const goalRefCode =
            plan.primaryGoal && validRefSet.has(plan.primaryGoal.refCode)
              ? plan.primaryGoal.refCode
              : null;

          const defaultRec = goalRefCode
            ? `依据你已确认的目标（${goalRefCode}），建议优先保留「${ov.left.projectName}」（${ov.left.refCode}），与「${ov.right.projectName}」协商改期（${ov.right.refCode}）。`
            : `建议保留已拍板的「${ov.left.projectName}」安排（${ov.left.refCode}），协调「${ov.right.projectName}」（${ov.right.refCode}）调整时段。`;
          const defaultAlt = `备选方案：请「${ov.right.projectName}」项目其他同事代为主持或参加该重叠时段（${ov.right.refCode}）。`;
          const defaultMissing = `尚未确认「${ov.right.projectName}」相关方是否同意改期，或是否已落实代主持人。`;

          return {
            overlapStartAt,
            overlapEndAt,
            overlapMinutes: ov.overlapMinutes,
            ownerUserId: params.viewerUserId,
            leftRefCode: ov.left.refCode,
            rightRefCode: ov.right.refCode,
            goalRefCode,
            recommendedOption: sanitizeOverbroadFreeClaim(
              synthesis.recommendedOption?.trim() || defaultRec,
            ),
            alternativeOption: sanitizeOverbroadFreeClaim(
              synthesis.alternativeOption?.trim() || defaultAlt,
            ),
            missingConfirmation: sanitizeOverbroadFreeClaim(
              synthesis.missingConfirmation?.trim() || defaultMissing,
            ),
          };
        });

  // 组装最多 3 条置顶优先行动：1. 已核实冲突 -> 2. 到期未完成承诺 -> 3. 待确认缺口（已完成任务绝不入内）
  const candidateActions: Array<Omit<KG.BriefTopAction, "rank">> = [];

  for (const c of timeConflicts) {
    const rawRefs = [
      c.leftRefCode,
      c.rightRefCode,
      ...(c.goalRefCode ? [c.goalRefCode] : []),
      ...(synthesis.extraCitationRefCodes ?? []),
    ];
    const verifiedRefs = filterValidRefs(rawRefs);
    if (verifiedRefs.length === 0) continue;
    candidateActions.push({
      category: "verified_conflict",
      summary: `时段重叠 ${c.overlapMinutes} 分钟（${c.overlapStartAt.slice(11, 16)}–${c.overlapEndAt.slice(11, 16)}）：${c.recommendedOption} ${c.alternativeOption}（待确认：${c.missingConfirmation}）`,
      isSuggestion: true,
      citationRefCodes: verifiedRefs,
    });
  }

  for (const item of plan.indexedClaims) {
    if (candidateActions.length >= 3) break;
    const inConflict = timeConflicts.some(
      (c) => c.leftRefCode === item.refCode || c.rightRefCode === item.refCode,
    );
    if (inConflict) continue;
    const verifiedRefs = filterValidRefs([item.refCode]);
    if (verifiedRefs.length === 0) continue;
    candidateActions.push({
      category: "due_commitment",
      summary: `「${item.projectName}」有效事项：${item.claim.statement}`,
      isSuggestion: false,
      citationRefCodes: verifiedRefs,
    });
  }

  for (const uv of plan.unverifiedItems) {
    if (candidateActions.length >= 3) break;
    const verifiedRefs = filterValidRefs([uv.refCode]);
    if (verifiedRefs.length === 0) continue;
    candidateActions.push({
      category: "needs_verification",
      summary: uv.promptToVerify,
      isSuggestion: true,
      citationRefCodes: verifiedRefs,
    });
  }

  const topActions: KG.BriefTopAction[] = candidateActions.slice(0, 3).map((a, idx) => ({
    rank: idx + 1,
    ...a,
  }));

  // 单项目可分享预览文本（仅使用目标项目可见证据，行动建议句显式标「建议」）
  let previewDraftText: string | null = null;
  if (input.purpose === "project_preview") {
    const rawDraft = synthesis.previewDraftText
      ? sanitizeOverbroadFreeClaim(synthesis.previewDraftText.trim())
      : undefined;
    if (rawDraft) {
      previewDraftText = rawDraft.includes("建议")
        ? rawDraft
        : `${rawDraft}（建议会上确认责任人与下一步记录方式）`;
    } else {
      const targetProj = params.coveredProjects[0];
      const claimParts = plan.indexedClaims.map((c) => `${c.claim.statement}（[${c.refCode}]）`);
      const doneParts = plan.completedTasks.map((t) => `「${t.title}」已完成（[${t.refCode}]）`);
      const factual = [...claimParts, ...doneParts].join("；");
      const baseText = factual.length > 0
        ? factual
        : `项目「${targetProj?.projectName ?? input.targetProjectId ?? ""}」当前时间窗内暂无已登记的有效纪要或已完成清单`;
      previewDraftText = `${baseText}。建议会上确认关键事项记录人与未决行动项（建议）。`;
    }
  }

  const omissions: z.infer<typeof CP.Omission>[] = [];
  if (params.unprocessedProjectIds.length > 0) {
    omissions.push({
      ref: `unprocessed:${params.unprocessedProjectIds.length}`,
      reason: "budget",
      compliance: false,
      explain: `还有 ${params.unprocessedProjectIds.length} 个已选授权项目超出单次预算未纳入比较，不能视为没有其他冲突。`,
    });
  }

  const availabilityNotice =
    timeConflicts.length === 0
      ? "在当前可用资料内未发现时段重叠（仅反映本次已授权纳入的项目与有效证据，不代表其他时段或未纳入项目空闲）。"
      : "已在当前授权纳入的可用资料内识别出上述时段重叠，请结合原文核实。";

  return {
    purpose: input.purpose,
    targetProjectId: input.purpose === "project_preview" ? input.targetProjectId : null,
    dataAsOf: plan.now.toISOString(),
    inferenceLocation: {
      mode: "local",
      modelId: synthesis.modelId,
      degradedReason: synthesis.degradedReason ?? null,
    },
    coveredProjectIds: params.coveredProjects.map((p) => p.projectId),
    unprocessedProjectIds: [...params.unprocessedProjectIds],
    excludedScopes: [...params.excludedScopes],
    degradedChannels: plan.degradedChannels,
    omissions,
    topActions,
    timeConflicts,
    unverifiedItems: plan.unverifiedItems,
    completedTasks: plan.completedTasks,
    previewDraftText,
    citations: plan.citations,
    revocationRecomputed: Boolean(params.revocationRecomputed),
    availabilityNotice,
  };
}
