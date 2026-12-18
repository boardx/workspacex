export interface DigitalExpertProfile {
  readonly userId: string;
  readonly displayName: string;
  readonly roleTitle: string;
  readonly specialty: string;
  readonly badgeLabel: string;
  readonly engineLabel: string;
  readonly accentGradient: string;
  readonly starterPrompts: readonly string[];
}

export const LOCAL_DIGITAL_EXPERTS: readonly DigitalExpertProfile[] = [
  {
    userId: "local-ai-strategist",
    displayName: "AI 战略顾问",
    roleTitle: "企业 AI 转型与经营决策专家",
    specialty: "战略拆解 · 商业模式 · 转型路线图",
    badgeLabel: "数字专家",
    engineLabel: "本地 AI · 随时待命",
    accentGradient: "from-primary to-primary/80",
    starterPrompts: [
      "帮我评估公司 AI 转型的三个高 ROI 切入点",
      "制定一份 90 天 AI 能力落地路线图",
      "分析我们当前业务最大的效率瓶颈",
    ],
  },
  {
    userId: "local-ai-researcher",
    displayName: "AI 深度研究员",
    roleTitle: "行业洞察与竞品分析专家",
    specialty: "行业研报 · 竞品拆解 · 证据归纳",
    badgeLabel: "数字专家",
    engineLabel: "本地 AI · 随时待命",
    accentGradient: "from-info to-primary",
    starterPrompts: [
      "对比分析企业级 AI 协作平台的三种主流架构",
      "帮我起草一份客户深度访谈提纲",
      "提炼这段调研材料的核心洞察与反证",
    ],
  },
  {
    userId: "local-ai-architect",
    displayName: "AI 产品架构师",
    roleTitle: "产品体验与技术架构专家",
    specialty: "需求评审 · 系统设计 · 交互优化",
    badgeLabel: "数字专家",
    engineLabel: "本地 AI · 随时待命",
    accentGradient: "from-success to-info",
    starterPrompts: [
      "评审这个核心工作流的信息架构与交互瓶颈",
      "设计一套高可用的本地优先 + 云端同步方案",
      "帮我将模糊需求拆解为可验收的功能清单",
    ],
  },
  {
    userId: "local-ai-growth",
    displayName: "AI 增长运营官",
    roleTitle: "客户转化与增长策略专家",
    specialty: "获客漏斗 · 留存激活 · 内容营销",
    badgeLabel: "数字专家",
    engineLabel: "本地 AI · 随时待命",
    accentGradient: "from-warning to-primary",
    starterPrompts: [
      "设计一套 B2B 产品冷启动与种子客户转化方案",
      "优化新用户首次打开产品的前 3 分钟留存体验",
      "撰写一封面向企业决策者的产品价值介绍邮件",
    ],
  },
] as const;

export const LOCAL_DIGITAL_EXPERTS_EN: readonly DigitalExpertProfile[] = [
  {
    userId: "local-ai-strategist",
    displayName: "AI Strategy Advisor",
    roleTitle: "Enterprise AI Transformation & Strategy Expert",
    specialty: "Strategy · Business Models · 90-Day Roadmaps",
    badgeLabel: "Digital Expert",
    engineLabel: "Local AI · Always Ready",
    accentGradient: "from-primary to-primary/80",
    starterPrompts: [
      "Evaluate three high-ROI AI transformation entry points for our team",
      "Draft a 90-day AI capability rollout roadmap",
      "Analyze the biggest operational bottleneck in our workflow",
    ],
  },
  {
    userId: "local-ai-researcher",
    displayName: "AI Deep Researcher",
    roleTitle: "Industry Insights & Competitive Analysis Expert",
    specialty: "Market Briefs · Teardowns · Evidence Synthesis",
    badgeLabel: "Digital Expert",
    engineLabel: "Local AI · Always Ready",
    accentGradient: "from-info to-primary",
    starterPrompts: [
      "Compare three mainstream enterprise AI collaboration architectures",
      "Draft an in-depth customer discovery interview guide",
      "Distill core insights and counter-evidence from our research notes",
    ],
  },
  {
    userId: "local-ai-architect",
    displayName: "AI Product Architect",
    roleTitle: "Product Experience & Systems Architecture Expert",
    specialty: "PRD Review · System Design · UX Optimization",
    badgeLabel: "Digital Expert",
    engineLabel: "Local AI · Always Ready",
    accentGradient: "from-success to-info",
    starterPrompts: [
      "Review information architecture and UX bottlenecks in this flow",
      "Design a resilient local-first + cloud sync architecture",
      "Break down an ambiguous goal into verifiable acceptance criteria",
    ],
  },
  {
    userId: "local-ai-growth",
    displayName: "AI Growth Lead",
    roleTitle: "Customer Conversion & Growth Strategy Expert",
    specialty: "Acquisition · Activation & Retention · GTM",
    badgeLabel: "Digital Expert",
    engineLabel: "Local AI · Always Ready",
    accentGradient: "from-warning to-primary",
    starterPrompts: [
      "Design a B2B cold-start and lighthouse customer conversion plan",
      "Optimize first-3-minute activation experience for new users",
      "Draft a value-focused outreach email for enterprise decision makers",
    ],
  },
] as const;

export function getLocalizedDigitalExperts(locale?: string): readonly DigitalExpertProfile[] {
  return locale === "en" ? LOCAL_DIGITAL_EXPERTS_EN : LOCAL_DIGITAL_EXPERTS;
}

const EXPERT_BY_ID = new Map<string, DigitalExpertProfile>(
  LOCAL_DIGITAL_EXPERTS.map((item) => [item.userId, item]),
);
const EXPERT_BY_ID_EN = new Map<string, DigitalExpertProfile>(
  LOCAL_DIGITAL_EXPERTS_EN.map((item) => [item.userId, item]),
);

const EXPERT_ID_PATTERN = /^(local-ai-|ai-|agent-|bot-|digital-expert-|workspacex-ai)/i;
const EXPERT_NAME_PATTERN = /^(AI\s|WorkspaceX\s+AI|数字专家|智能体)/i;

export function isDigitalExpertUser(userId?: string | null, displayName?: string | null): boolean {
  if (userId && (EXPERT_BY_ID.has(userId) || EXPERT_ID_PATTERN.test(userId.trim()))) {
    return true;
  }
  if (displayName && EXPERT_NAME_PATTERN.test(displayName.trim())) {
    return true;
  }
  return false;
}

export function getDigitalExpertProfile(
  userId?: string | null,
  displayName?: string | null,
  locale?: string,
): DigitalExpertProfile | null {
  const isEn = locale === "en";
  const map = isEn ? EXPERT_BY_ID_EN : EXPERT_BY_ID;
  if (userId && map.has(userId)) {
    return map.get(userId) ?? null;
  }
  if (!isDigitalExpertUser(userId, displayName)) return null;
  return isEn
    ? {
        userId: userId || "ai-expert",
        displayName: displayName || "AI Digital Expert",
        roleTitle: "WorkspaceX Intelligent Digital Expert",
        specialty: "Real-Time Collaboration · Analysis · Knowledge Q&A",
        badgeLabel: "Digital Expert",
        engineLabel: "AI Engine Online",
        accentGradient: "from-primary to-primary/80",
        starterPrompts: [
          "Summarize key takeaways and action items from this thread",
          "Provide three actionable recommendations",
          "Audit potential risks in this proposal",
        ],
      }
    : {
        userId: userId || "ai-expert",
        displayName: displayName || "AI 数字专家",
        roleTitle: "WorkspaceX 智能数字专家",
        specialty: "实时协作 · 专业分析 · 知识问答",
        badgeLabel: "数字专家",
        engineLabel: "AI 引擎在线",
        accentGradient: "from-primary to-primary/80",
        starterPrompts: [
          "总结当前讨论的关键结论与待办",
          "从专业角度给出三条可执行建议",
          "帮我检查这个方案的潜在风险",
        ],
      };
}
