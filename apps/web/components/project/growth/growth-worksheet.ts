import type { Locale } from "@/lib/i18n/locale";

export const GROWTH_STEPS = ["customer", "loop", "experiment", "review"] as const;
export type GrowthStep = (typeof GROWTH_STEPS)[number];
export type GrowthMode = "participate" | "facilitate";

export function growthView(sub: string | null): { mode: GrowthMode; step: GrowthStep; boardId: string | null } {
  const [mode, step, boardId] = sub?.split(":") ?? [];
  return {
    mode: mode === "facilitate" ? "facilitate" : "participate",
    step: GROWTH_STEPS.find((candidate) => candidate === step) ?? "customer",
    boardId: boardId || null,
  };
}

export function growthViewSub(mode: GrowthMode, step: GrowthStep, boardId?: string | null) {
  if (boardId) return `${mode}:${step}:${boardId}`;
  return mode === "participate" && step === "customer" ? undefined : `${mode}:${step}`;
}

type StepCopy = {
  label: string;
  question: string;
  contribution: string;
  facilitation: string;
  output: string;
  fields: string;
};

const worksheets = {
  "zh-CN": {
    customer: {
      label: "找需求",
      question: "客户为什么会选择我们？",
      contribution: "说一个最近发生的例子：客户当时想完成什么，最后用了什么办法？",
      facilitation: "先请大家各写一条真实观察，再一起归纳。问客户做过什么，记录原话和现有替代方案。",
      output: "客户需求与增长机会",
      fields: "客户群、具体情境、观察或原话、现有替代方案、待验证问题",
    },
    loop: {
      label: "画飞轮",
      question: "什么会让新一轮增长更容易？",
      contribution: "从客户第一次得到价值讲起。下一步是复用、续约还是推荐？它如何带来下一批客户或投入？",
      facilitation: "先画实际发生的过程，再画候选方案。逐个检查渠道、兑现价值的能力、收入与成本；对因果连接标注证据和反例。",
      output: "增长飞轮与瓶颈",
      fields: "获客渠道、首次价值、复用或推荐、收入与履约成本、回到下一轮的机制、关键瓶颈",
    },
    experiment: {
      label: "做验证",
      question: "哪个假设最值得先验证？",
      contribution: "挑一个会改变决定的假设，写下你预计看到什么，以及什么结果会让你改主意。",
      facilitation: "先比较两种方案，再选一个高影响、证据弱的假设。为客户需求、交付能力或单位经济性设计小样本测试，预先约定比较组、门槛与停止条件。",
      output: "实验卡",
      fields: "假设、目标客户与对照、最小测试、基线与指标口径、通过或停止阈值、责任人与复盘日期",
    },
    review: {
      label: "定下一步",
      question: "这些证据值得我们做什么？",
      contribution: "选继续、调整或停止。说清哪条证据支持你的决定，还缺什么信息。",
      facilitation: "按原口径核对实际结果。区分观察与归因，问一个反例。确定下一轮投入或停止、责任人和复盘日期，并记录决定引用的成果版本。",
      output: "决定与下一轮行动",
      fields: "实际结果、来源与版本、归因和局限、继续/调整/停止、行动负责人、复盘时间",
    },
  },
  en: {
    customer: {
      label: "Find the need",
      question: "Why would a customer choose us?",
      contribution: "Tell us about a recent example. What was the customer trying to do, and what did they do instead?",
      facilitation: "Ask everyone for one firsthand observation before discussing patterns. Capture customer quotes and the alternatives they actually use.",
      output: "Customer need and growth opportunity",
      fields: "Customer segment, situation, observation or quote, current alternative, open question",
    },
    loop: {
      label: "Map the loop",
      question: "What makes the next round of growth easier?",
      contribution: "Start where the customer first gets value. What leads to repeat use, renewal, or a referral? How does that feed the next round?",
      facilitation: "Map what happens today before sketching alternatives. Check channels, delivery capability, revenue, and costs. Mark the evidence and counterexamples for each connection.",
      output: "Growth loop and bottleneck",
      fields: "Acquisition channel, first value, repeat or referral, revenue and delivery cost, reinvestment mechanism, bottleneck",
    },
    experiment: {
      label: "Test an idea",
      question: "Which assumption should we test first?",
      contribution: "Pick an assumption that would change your decision. Say what you expect to see and what would change your mind.",
      facilitation: "Compare two options. Pick a high-impact assumption with weak evidence. Design a small test of demand, delivery, or unit economics and agree on the comparison, threshold, and stop rule.",
      output: "Experiment brief",
      fields: "Hypothesis, target segment and comparison, smallest test, baseline and metric, pass and stop thresholds, owner and review date",
    },
    review: {
      label: "Decide what’s next",
      question: "What does the evidence justify doing next?",
      contribution: "Choose continue, revise, or stop. Point to the evidence that supports your decision and say what is still missing.",
      facilitation: "Use the original metric definitions and separate observation from attribution. Ask for a counterexample. Capture the action owner, review date, and exact version behind the decision.",
      output: "Decision and next action",
      fields: "Observed results, source and version, attribution and limits, continue/revise/stop, action owner, review date",
    },
  },
} satisfies Record<Locale, Record<GrowthStep, StepCopy>>;

const interfaceCopy = {
  "zh-CN": {
    title: "增长飞轮",
    modeLabel: "选择参与方式",
    stepsLabel: "选择增长问题",
    participate: "参与讨论",
    facilitate: "引导讨论",
    start: "在项目对话开始",
    openChat: "打开项目对话",
    continue: "继续已有讨论",
    evidence: "打开项目材料",
    board: "在白板上共创",
    closeBoard: "收起白板",
    openFullBoard: "全屏打开",
    allBoards: "管理项目白板",
    boardList: "选择共创白板",
    boardUnavailable: "链接中的白板目前不在本项目材料中。请确认已关联白板并具备查看权限。",
    teamChat: "和组员讨论",
    closeTeamChat: "收起组员讨论",

    aiChat: "和 AI 一起梳理",
    cooperation: "在共享白板写便签、连出增长回路。用便签评论讨论具体问题，用组员讨论同步分工。",
    newBoard: "打开白板入口",
    results: "查看项目成果",
    worksheet: "本环节要交付什么",
    sourceError: "有些项目材料暂时读不到。",
    retry: "重试",
    emptyResults: "讨论或白板内容发布后，从项目成果查找正式版本。",
    archive: "当前可回看此前的讨论、白板和成果。",
    facilitation: "引导提示",
    facilitatorReview: "在成果里根据已发布材料做决定。",
    facilitatorLoop: "在白板上画出连接和反例。",
    draftHint: "打开项目对话后，可编辑这条问题再发送。",
  },
  en: {
    title: "Growth loop",
    modeLabel: "Choose how to participate",
    stepsLabel: "Choose a growth question",
    participate: "Participate",
    facilitate: "Facilitate",
    start: "Start in project chat",
    openChat: "Open project chat",
    continue: "Continue a discussion",
    evidence: "Open project evidence",
    board: "Collaborate on the board",
    closeBoard: "Close board",
    openFullBoard: "Open full screen",
    allBoards: "Manage project boards",
    boardList: "Choose a shared board",
    boardUnavailable: "This board is unavailable in the project. Check that it is linked and that you have access.",
    teamChat: "Discuss with teammates",
    closeTeamChat: "Close team discussion",

    aiChat: "Work with AI in chat",
    cooperation: "Add notes and connect the growth loop on your shared board. Comment on specific notes and use team chat to coordinate.",
    newBoard: "Go to project boards",
    results: "View project results",
    worksheet: "See what to deliver",
    sourceError: "Some project materials are temporarily unavailable.",
    retry: "Retry",
    emptyResults: "Find the published version in Project results after the team publishes its work.",
    archive: "You can open past discussions, boards, and results from here.",
    facilitation: "Facilitator prompt",
    facilitatorReview: "Use published results when making the decision.",
    facilitatorLoop: "Map connections and counterexamples on the board.",
    draftHint: "You can edit this question in project chat before sending it.",
  },
} satisfies Record<Locale, Record<string, string>>;

export function growthCopy(locale: Locale) {
  return { ...interfaceCopy[locale], steps: worksheets[locale] };
}

export function growthChatHref(projectId: string, step: GrowthStep, mode: GrowthMode, locale: Locale) {
  const worksheet = worksheets[locale][step];
  const prompt = [
    worksheet.question,
    mode === "facilitate" ? worksheet.facilitation : worksheet.contribution,
    locale === "zh-CN" ? `希望形成：${worksheet.output}。包括：${worksheet.fields}。` : `Draft: ${worksheet.output}. Include: ${worksheet.fields}.`,
    locale === "zh-CN"
      ? "只在项目协作范围内准备草稿。区分有出处的证据和待验证假设，缺资料时先说明要补什么。请勿改变已有指标口径，也不要发布、签核或启动外部动作。"
      : "Prepare an internal project draft. Distinguish cited evidence from untested assumptions and name missing sources. Keep existing metric definitions. Do not publish, approve, or start external actions.",
  ].join("\n\n");
  return `/chat?${new URLSearchParams({ projectId, prefill: prompt })}`;
}
