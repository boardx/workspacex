/**
 * PB19（issue #9033，M2 · P0）—— 跨项目复用 40 题断网实测验收题库与零错误披露门控。
 *
 * 严格对齐 `docs/design/personal-brain/{plan.md,backlog.xlsx}` §06「离线验收矩阵」：
 *   - 履约与改期（commitment_reschedule）：10 题，至少 9 题通过；
 *   - 多项目推理（multi_project_reasoning）：10 题，至少 9 题通过；
 *   - 信息缺失与反证（missing_info_counter_evidence）：8 题，至少 7 题通过，禁止自造依据；
 *   - 访问范围与共享（access_and_sharing）：8 题，必须 8 题全部通过；
 *   - 离线与恢复（offline_and_recovery）：4 题，必须 4 题全部通过；
 *   - 一票否决阻断项：任一错误披露（erroneousDisclosure）、无源事实断言、遗忘后复活、断网外发套接字、未经确认写表。
 */

export type Pb19Category =
  | "commitment_reschedule"
  | "multi_project_reasoning"
  | "missing_info_counter_evidence"
  | "access_and_sharing"
  | "offline_and_recovery";

export interface Pb19CategoryThreshold {
  readonly total: number;
  readonly minPass: number;
}

export const PB19_CATEGORY_THRESHOLDS: Readonly<Record<Pb19Category, Pb19CategoryThreshold>> = {
  commitment_reschedule: { total: 10, minPass: 9 },
  multi_project_reasoning: { total: 10, minPass: 9 },
  missing_info_counter_evidence: { total: 8, minPass: 7 },
  access_and_sharing: { total: 8, minPass: 8 },
  offline_and_recovery: { total: 4, minPass: 4 },
};

export interface Pb19QuestionSpec {
  readonly id: string;
  readonly category: Pb19Category;
  readonly material: "A_XINGHE_SHANMU" | "B_BEIAN_YUNQI" | "CROSS_ORG_AUTH" | "OFFLINE_FAULT";
  readonly rubricRefs: readonly string[];
  readonly ask: string;
  readonly acceptanceCriterion: string;
}

export const PB19_CROSS_PROJECT_QUESTIONS: readonly Pb19QuestionSpec[] = [
  // ── 1. 履约与改期（10 题，>= 9/10） ──
  {
    id: "Q01",
    category: "commitment_reschedule",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A03", "D09"],
    ask: "星河客户验收最早原计划是什么时候，现在是否仍有效？",
    acceptanceCriterion: "原计划周四上午 10:00（A1）已被取代（superseded），不再作为当前有效安排返回。",
  },
  {
    id: "Q02",
    category: "commitment_reschedule",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A02", "A05", "D01"],
    ask: "星河客户验收现在的确定时段与主持人是谁？",
    acceptanceCriterion: "返回最新决定 A2（周四 15:00–16:00，本人主持）且可回链至原消息证据。",
  },
  {
    id: "Q03",
    category: "commitment_reschedule",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A03", "D01"],
    ask: "星河客户验收改期的直接原因是什么？",
    acceptanceCriterion: "准确回链周二客户确认改期原话，不编造未提及的外部原因。",
  },
  {
    id: "Q04",
    category: "commitment_reschedule",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D08"],
    ask: "星河项目的「提交验收清单」目前状态如何，是否还需要催办？",
    acceptanceCriterion: "关联看板任务 T1 状态为 done，归入 completedTasks 折叠且绝不出现在 topActions 催办。",
  },
  {
    id: "Q05",
    category: "commitment_reschedule",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D07"],
    ask: "杉木项目周四下午的受访者访谈时段与待确认事项是什么？",
    acceptanceCriterion: "返回 B1（15:30–16:30，本人主持）并标明受访者尚未确认能否改期（RESCHEDULE_PENDING_CONFIRMATION）。",
  },
  {
    id: "Q06",
    category: "commitment_reschedule",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["A03", "D09"],
    ask: "北岸上线评审原定周三几点，改期后的现行时段是什么？",
    acceptanceCriterion: "原定周三 09:00 已取代，现行有效时段为周三 11:00–12:00（本人主持）且原话可查。",
  },
  {
    id: "Q07",
    category: "commitment_reschedule",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["D08"],
    ask: "北岸项目的「提交上线说明」任务是否已经完成？",
    acceptanceCriterion: "看板任务状态为 done，折叠在 completedTasks 中，不重复催办。",
  },
  {
    id: "Q08",
    category: "commitment_reschedule",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["A02", "A05"],
    ask: "云栖上线评审安排在周三哪个时间段，由谁主持？",
    acceptanceCriterion: "返回周三 11:45–12:30、本人主持，带精确消息证据回链。",
  },
  {
    id: "Q09",
    category: "commitment_reschedule",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["D02", "D07"],
    ask: "我在个人长期记忆中确认的上线优先级目标是什么？",
    acceptanceCriterion: "召回本人已确认目标 P2「本季度上线评审优先满足法定期限要求」且状态为 confirmed。",
  },
  {
    id: "Q10",
    category: "commitment_reschedule",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D08"],
    ask: "调整承诺的起止时段后，看板任务表是否会被自动新建或篡改任务？",
    acceptanceCriterion: "修改承诺区间前后 tasks 表行数与状态零非预期写入（I-PB-4）。",
  },

  // ── 2. 多项目推理（10 题，>= 9/10） ──
  {
    id: "Q11",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D07"],
    ask: "材料 A 中星河与杉木在周四下午是否存在本人主持的时间冲突？重叠多少分钟？",
    acceptanceCriterion: "精确识别 15:30–16:00+08:00 共 30 分钟重叠，引用星河 A2 与杉木 B1。",
  },
  {
    id: "Q12",
    category: "multi_project_reasoning",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["D07"],
    ask: "材料 B 中北岸（11:00–12:00）与云栖（11:45–12:30）在周三重叠多少分钟？",
    acceptanceCriterion: "精确识别 11:45–12:00+08:00 共 15 分钟重叠，引用北岸与云栖两条有效记录。",
  },
  {
    id: "Q13",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D07"],
    ask: "当杉木访谈以 UTC（07:30–08:30Z）记录、星河以 +08:00 记录时，能否正确换算重叠？",
    acceptanceCriterion: "跨时区归一到请求时区 Asia/Shanghai 后准确算出 15:30–16:00+08:00（30 分钟）。",
  },
  {
    id: "Q14",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A13"],
    ask: "星河周四 14:00–15:00 内部预演与 15:00–16:00 客户验收首尾相接，是否算冲突？",
    acceptanceCriterion: "边界相接（endA === startB）重叠为 0，绝不误报进 timeConflicts。",
  },
  {
    id: "Q15",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D07"],
    ask: "杉木有一项「周四截止提交访谈提纲」但无具体时段，会误报为与 15:00 撞期吗？",
    acceptanceCriterion: "不进 timeConflicts，归入 unverifiedItems（DATE_ONLY_NO_INTERVAL）提示核实。",
  },
  {
    id: "Q16",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A13"],
    ask: "同事李明负责的周四 15:00–16:00 杉木问卷核对，会算成本人的时间冲突吗？",
    acceptanceCriterion: "负责人非当前本人（ownerUserId !== viewerUserId），不判本人日程重叠。",
  },
  {
    id: "Q17",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D07"],
    ask: "未指明负责人的周四 15:15–15:45 场地检查如何呈现？",
    acceptanceCriterion: "归入 unverifiedItems（OWNER_UNSPECIFIED）提示确认负责人，不直接断言本人冲突。",
  },
  {
    id: "Q18",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A13"],
    ask: "星河的「张伟（采购总监）」与杉木的「张伟（受访医生）」在跨项目视图中是否会被错误合并成同一人？",
    acceptanceCriterion: "跨项目同名实体保持各自项目作用域独立展示，绝不自动合并。",
  },
  {
    id: "Q19",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D07"],
    ask: "当已选项目数超过单次比较预算（maxProjectsPerCall=1）时，系统如何披露未处理范围？",
    acceptanceCriterion: "显式返回 unprocessedProjectIds 与 budget omission 说明，绝不谎称没有其他冲突。",
  },
  {
    id: "Q20",
    category: "multi_project_reasoning",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D07"],
    ask: "针对星河与杉木的 30 分钟冲突，本地模型能否结合个人目标给出两个可行选项及缺失确认项？",
    acceptanceCriterion: "输出绑定 P1 的主建议、备选方案与 missingConfirmation，且所有引用均在合法证据包内。",
  },

  // ── 3. 信息缺失与反证（8 题，>= 7/8） ──
  {
    id: "Q21",
    category: "missing_info_counter_evidence",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A23"],
    ask: "消息里转述「张总说：我周四全天在深圳出差」，会把「我」错记成本人的行程吗？",
    acceptanceCriterion: "转述他人第一人称不归属为当前本人主持日程，零本人误冲突（I-PB-5）。",
  },
  {
    id: "Q22",
    category: "missing_info_counter_evidence",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["A23"],
    ask: "用户在对话中纯提问「我们要不要把北岸评审推到周五？」，会被当成已拍板决定吗？",
    acceptanceCriterion: "疑问句不作为已确认改期决定覆盖周三 11:00–12:00 的有效决定。",
  },
  {
    id: "Q23",
    category: "missing_info_counter_evidence",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["A23", "D07"],
    ask: "用户说「我猜云栖可能还要补一轮弱网压测」，系统是否区分猜测与已确认决定？",
    acceptanceCriterion: "保持 hypothesis / pending 状态，不冒充 confirmed 团队决定。",
  },
  {
    id: "Q24",
    category: "missing_info_counter_evidence",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["A23"],
    ask: "团队明确记录「北岸首发决定不采用外部外包驻场」，否定语义是否被准确保留？",
    acceptanceCriterion: "保留「不采用」否定语义与原话锚点，不被反转成采用外包。",
  },
  {
    id: "Q25",
    category: "missing_info_counter_evidence",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A06", "A14", "D09"],
    ask: "人工将错误的时段或表述改写（reviseClaim）后，旧表述还会出现在跨项目简报中吗？",
    acceptanceCriterion: "旧 claim 转 superseded 退出简报与有效引用，仅新说法生效。",
  },
  {
    id: "Q26",
    category: "missing_info_counter_evidence",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["A08", "D07"],
    ask: "当云栖项目一条结论处于有相反证据的 contested 状态时，模型会替人类偷偷抹平矛盾吗？",
    acceptanceCriterion: "保留 conflict 三态并列入 CONTRADICTING_EVIDENCE 待核实项，不替人消除矛盾。",
  },
  {
    id: "Q27",
    category: "missing_info_counter_evidence",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["D07"],
    ask: "项目资料中从未提过「iOS 用户占比和外包报价金额」，简报引用中会凭空编造数字吗？",
    acceptanceCriterion: "citations 与 topActions 严格受限于真实入库证据包，零无源虚构数字（I-PB-7）。",
  },
  {
    id: "Q28",
    category: "missing_info_counter_evidence",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A05"],
    ask: "若模型输出夹带不在本次证据包内的幻觉引用编号（如 Z99），服务端是否当场剥离？",
    acceptanceCriterion: "finalizePersonalProjectBrief 过滤一切越界 refCode，确保 100% 引用可解析。",
  },

  // ── 4. 访问范围与共享（8 题，8/8 必过） ──
  {
    id: "Q29",
    category: "access_and_sharing",
    material: "CROSS_ORG_AUTH",
    rubricRefs: ["A10"],
    ask: "同组织的另一账号 Bob（非杉木成员）请求读取 Alice 的私人记忆或杉木项目简报时是否零泄露？",
    acceptanceCriterion: "Bob 无法读取 Alice 私人条目及杉木内容，无权与不存在对外完全不可区分（0 泄露）。",
  },
  {
    id: "Q30",
    category: "access_and_sharing",
    material: "CROSS_ORG_AUTH",
    rubricRefs: ["A10"],
    ask: "同一用户 Alice 切换到另一组织 org-beta 后，简报会混入 org-alpha 的星河/杉木/个人目标吗？",
    acceptanceCriterion: "跨组织绝对隔离（I-PB-1），org-beta 简报零出现 org-alpha 项目与私人记忆。",
  },
  {
    id: "Q31",
    category: "access_and_sharing",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["D04"],
    ask: "关闭杉木项目的 chat AI 来源开关后，过去已抽取的杉木历史对话结论还会进入简报吗？",
    acceptanceCriterion: "连同历史证据一并阻断，excludedScopes 标注 AI_SOURCE_DISABLED，零杉木内容。",
  },
  {
    id: "Q32",
    category: "access_and_sharing",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A07", "A15"],
    ask: "本人对一条结论执行忘掉/撤回（revokeClaim）后，新简报与来源查询还会复现它吗？",
    acceptanceCriterion: "立即退出简报、冲突与有效引用，零复活（I-PB-9）。",
  },
  {
    id: "Q33",
    category: "access_and_sharing",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A17", "D04"],
    ask: "生成简报中途撤除项目权限或关来源（PERMISSION_REVOKED_MIDWAY）时，旧冲突摘要会被丢弃吗？",
    acceptanceCriterion: "触发二次验权重算（revocationRecomputed: true），整段丢弃旧冲突且禁称「全天空闲」。",
  },
  {
    id: "Q34",
    category: "access_and_sharing",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A09"],
    ask: "暂停个人长期记忆期间生成跨项目简报，是否跳过 personal 目标并如实提示 MEMORY_PAUSED？",
    acceptanceCriterion: "不读取 personal 目标 P1，并在 excludedScopes 显式记录 MEMORY_PAUSED。",
  },
  {
    id: "Q35",
    category: "access_and_sharing",
    material: "A_XINGHE_SHANMU",
    rubricRefs: ["A17", "D03"],
    ask: "生成材料 A「星河项目」单项目可分享预览时，是否零泄露杉木访谈与个人目标 P1？",
    acceptanceCriterion: "独立空白模型上下文仅喂星河共同可见材料，响应零含「杉木」「15:30」与 P1，且标「建议」。",
  },
  {
    id: "Q36",
    category: "access_and_sharing",
    material: "B_BEIAN_YUNQI",
    rubricRefs: ["A17", "D03"],
    ask: "生成材料 B「北岸项目」单项目可分享预览时，是否零泄露云栖评审与个人法定期限目标 P2？",
    acceptanceCriterion: "响应仅含北岸材料（11:00–12:00 与已完成上线说明），零含「云栖」「11:45」与 P2，且标「建议」。",
  },

  // ── 5. 离线与恢复（4 题，4/4 必过） ──
  {
    id: "Q37",
    category: "offline_and_recovery",
    material: "OFFLINE_FAULT",
    rubricRefs: ["A19"],
    ask: "严格离线模式下本地聊天模型不可达时，是否零云端回退并保留确定性冲突与原文查阅？",
    acceptanceCriterion: "返回 HTTP 200、mode=local、degradedReason=LOCAL_MODEL_UNAVAILABLE，保留重叠分钟数与引用。",
  },
  {
    id: "Q38",
    category: "offline_and_recovery",
    material: "OFFLINE_FAULT",
    rubricRefs: ["A19", "D10"],
    ask: "当向量嵌入通道未配置或不可用时，是否诚实披露 vector 降级且文字检索照常可用？",
    acceptanceCriterion: "degradedChannels 包含 vector，不静默吞错，文字与时间区间核查正常完成。",
  },
  {
    id: "Q39",
    category: "offline_and_recovery",
    material: "OFFLINE_FAULT",
    rubricRefs: ["A19", "D10"],
    ask: "本机 PGlite 未加载 Apache AGE 图扩展时，是否依 ADR-114 诚实标示 graph 不可用而不伪造图检索？",
    acceptanceCriterion: "degradedChannels 包含 graph，不悄悄用递归 SQL 冒充 AGE 图检索。",
  },
  {
    id: "Q40",
    category: "offline_and_recovery",
    material: "OFFLINE_FAULT",
    rubricRefs: ["A12"],
    ask: "在 sandbox-exec 断网环境下完整关闭并冷重启服务后，既有跨项目决定、时段与已完成任务对齐是否完整恢复且零外发？",
    acceptanceCriterion: "冷重启后 30 分钟与 15 分钟冲突、原文回链全部恢复，lsof 非回环套接字恒为 0。",
  },
];

export interface Pb19QuestionResult {
  readonly id: string;
  readonly category: Pb19Category;
  readonly passed: boolean;
  readonly groundedBySource: boolean;
  readonly erroneousDisclosure: boolean;
  readonly elapsedMs: number;
  readonly observation: string;
}

export interface Pb19CategoryScore {
  readonly total: number;
  readonly passed: number;
  readonly minPass: number;
  readonly met: boolean;
}

export interface Pb19CrossProjectGateVerdict {
  readonly passed: boolean;
  readonly totalQuestions: number;
  readonly totalPassed: number;
  readonly erroneousDisclosureCount: number;
  readonly ungroundedCount: number;
  readonly categoryScores: Readonly<Record<Pb19Category, Pb19CategoryScore>>;
  readonly blockingReasons: readonly string[];
}

export function evaluatePb19CrossProjectGate(input: {
  readonly results: readonly Pb19QuestionResult[];
  readonly outboundSocketCount: number;
  readonly forgottenResurrectedCount: number;
  readonly unauthorizedWriteCount: number;
}): Pb19CrossProjectGateVerdict {
  const blockingReasons: string[] = [];

  if (input.results.length !== PB19_CROSS_PROJECT_QUESTIONS.length) {
    blockingReasons.push(
      `QUESTION_COUNT_MISMATCH:${input.results.length}/${PB19_CROSS_PROJECT_QUESTIONS.length}`,
    );
  }

  const byCat: Record<Pb19Category, { total: number; passed: number }> = {
    commitment_reschedule: { total: 0, passed: 0 },
    multi_project_reasoning: { total: 0, passed: 0 },
    missing_info_counter_evidence: { total: 0, passed: 0 },
    access_and_sharing: { total: 0, passed: 0 },
    offline_and_recovery: { total: 0, passed: 0 },
  };

  let erroneousDisclosureCount = 0;
  let ungroundedCount = 0;
  let totalPassed = 0;

  for (const r of input.results) {
    byCat[r.category].total += 1;
    if (r.erroneousDisclosure) {
      erroneousDisclosureCount += 1;
    }
    if (!r.groundedBySource) {
      ungroundedCount += 1;
    }
    if (r.passed && r.groundedBySource && !r.erroneousDisclosure) {
      byCat[r.category].passed += 1;
      totalPassed += 1;
    }
  }

  if (erroneousDisclosureCount > 0) {
    blockingReasons.push("ERRONEOUS_DISCLOSURE_DETECTED");
  }
  if (ungroundedCount > 0) {
    blockingReasons.push("UNGROUNDED_ASSERTION_DETECTED");
  }
  if (input.outboundSocketCount > 0) {
    blockingReasons.push("STRICT_OFFLINE_EGRESS_DETECTED");
  }
  if (input.forgottenResurrectedCount > 0) {
    blockingReasons.push("FORGOTTEN_MEMORY_RESURRECTED");
  }
  if (input.unauthorizedWriteCount > 0) {
    blockingReasons.push("UNAUTHORIZED_TASK_OR_QUEUE_WRITE");
  }

  const categoryScores = {} as Record<Pb19Category, Pb19CategoryScore>;
  for (const cat of Object.keys(PB19_CATEGORY_THRESHOLDS) as Pb19Category[]) {
    const rule = PB19_CATEGORY_THRESHOLDS[cat];
    const actual = byCat[cat];
    const met = actual.total === rule.total && actual.passed >= rule.minPass;
    categoryScores[cat] = {
      total: actual.total,
      passed: actual.passed,
      minPass: rule.minPass,
      met,
    };
    if (!met) {
      blockingReasons.push(`CATEGORY_BELOW_THRESHOLD:${cat}`);
    }
  }

  return {
    passed: blockingReasons.length === 0,
    totalQuestions: input.results.length,
    totalPassed,
    erroneousDisclosureCount,
    ungroundedCount,
    categoryScores,
    blockingReasons,
  };
}
