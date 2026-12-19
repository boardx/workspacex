import type {
  ConsultingTeamTag,
  ConsultingTemplateId,
  StickyKind,
  StickyLifecycleStatus,
} from "@repo/contracts/consulting-io-board";

export interface HumanStageMeta {
  readonly stepNumber: number;
  readonly shortName: { readonly zh: string; readonly en: string };
  readonly guidingQuestion: { readonly zh: string; readonly en: string };
  readonly actionHint: { readonly zh: string; readonly en: string };
}

export const HUMAN_STAGE_META: Record<ConsultingTemplateId, HumanStageMeta> = {
  "TPL-01": {
    stepNumber: 1,
    shortName: { zh: "立项与边界", en: "1. Charter & Guardrails" },
    guidingQuestion: {
      zh: "我们要解决哪个真实痛点？如果不上 AI，最简单的改进办法是什么？",
      en: "What real pain point are we solving, and what is the simplest non-AI baseline?",
    },
    actionHint: {
      zh: "先贴一线真实痛点与禁区，再确认目标与非 AI 基线。",
      en: "Capture real pain points and redlines, then confirm goals and a non-AI baseline.",
    },
  },
  "TPL-02": {
    stepNumber: 2,
    shortName: { zh: "现场与症结", en: "2. Field Reality & Gaps" },
    guidingQuestion: {
      zh: "制度规定与一线实际操作在哪里打架？替补班次能不能接得住？",
      en: "Where do written rules clash with frontline reality, and can backup shifts cope?",
    },
    actionHint: {
      zh: "收集一线原话和系统记录，把隐藏冲突摊在桌面上。",
      en: "Pair frontline quotes with system logs to surface hidden operational conflicts.",
    },
  },
  "TPL-03": {
    stepNumber: 3,
    shortName: { zh: "方案与取舍", en: "3. Scope & Trade-offs" },
    guidingQuestion: {
      zh: "最小试点只做哪一小块？哪些高风险事项现在明确不做？",
      en: "What is the smallest safe pilot scope, and what are we explicitly NOT doing?",
    },
    actionHint: {
      zh: "对比不做、非 AI 与最小 AI 三种选择，划出硬停止线。",
      en: "Compare status quo, non-AI, and minimal AI options with a clear stop threshold.",
    },
  },
  "TPL-04": {
    stepNumber: 4,
    shortName: { zh: "人机分工", en: "4. Human-AI Handoff" },
    guidingQuestion: {
      zh: "哪一步必须由人拍板？AI 失灵或主管不在时，谁在几分钟内接手？",
      en: "Where does a human decide, and who takes over within minutes when exceptions hit?",
    },
    actionHint: {
      zh: "明确只读输入与草稿边界，让新员工试着挑出一条错误建议。",
      en: "Lock read-only boundaries and verify a deputy can spot and reject a bad draft.",
    },
  },
  "TPL-05": {
    stepNumber: 5,
    shortName: { zh: "验证与试运行", en: "5. Validation & Rollback" },
    guidingQuestion: {
      zh: "用客户封存的真实难题考过关了吗？5 分钟内能退回纯手工吗？",
      en: "Did it pass client-sealed test cases, and can devices revert to manual in 5 minutes?",
    },
    actionHint: {
      zh: "核对双轨试运行数据，实测最慢备用设备的退回人工耗时。",
      en: "Review dual-track pilot metrics and time manual fallback on backup terminals.",
    },
  },
  "TPL-06": {
    stepNumber: 6,
    shortName: { zh: "独立接管", en: "6. Solo Takeover & ROI" },
    guidingQuestion: {
      zh: "关掉 AI 提示且顾问离场后，客户团队能独立运转并算清真实净收益吗？",
      en: "With AI hints off and consultants stepped back, can the client run solo with real ROI?",
    },
    actionHint: {
      zh: "全程关闭 AI 辅助，由客户团队独立完成演练、收回权限并核清净收益。",
      en: "AI is off: verify client solo execution, revoke external write access, and audit net ROI.",
    },
  },
};

export const TEAM_TAG_LABELS: Record<
  ConsultingTeamTag,
  { readonly zh: string; readonly en: string }
> = {
  frontline: { zh: "一线员工", en: "Frontline" },
  client_biz: { zh: "业务负责人", en: "Business Lead" },
  client_it: { zh: "技术与风控", en: "IT & Risk" },
  consulting: { zh: "咨询顾问", en: "Consultant" },
  fde: { zh: "驻场工程师", en: "FDE Engineer" },
  ai_candidate: { zh: "AI 建议草稿", en: "AI Draft" },
};

export const STICKY_KIND_LABELS: Record<
  StickyKind,
  { readonly zh: string; readonly en: string }
> = {
  fact: { zh: "现场事实", en: "Fact" },
  observation: { zh: "观察记录", en: "Observation" },
  idea: { zh: "想法方案", en: "Idea" },
  conflict: { zh: "冲突顾虑", en: "Conflict" },
  action: { zh: "行动验证", en: "Action" },
  decision: { zh: "确认结论", en: "Decision" },
};

export const STICKY_STATUS_LABELS: Record<
  StickyLifecycleStatus,
  { readonly zh: string; readonly en: string }
> = {
  draft: { zh: "草稿", en: "Draft" },
  ai_suggested: { zh: "待采纳草稿", en: "AI Draft" },
  team_handoff: { zh: "待对方确认", en: "Awaiting Sign-Off" },
  accepted: { zh: "已确认", en: "Confirmed" },
  returned: { zh: "需补充修改", en: "Needs Revision" },
};
