import { AIDT_STAGE_IDENTITIES } from "@repo/contracts/aidt-run-context";
import { PROJECT_CREATION_PROFILE_TAGS } from "@repo/contracts/project";
import { isAidtModuleEnabled } from "@/features/aidt/lib/aidt-module-config";

/** A special project profile initialized atomically by the project creation contract.
 * This is presentation metadata, not a third ProjectKind or a new permission model.
 */
export const AIDT_PROJECT_TAG = PROJECT_CREATION_PROFILE_TAGS.aidt;
export const AIDT_PROJECT_LABEL = "AIDT · 设计思维项目";
export function isAidtProject(project: { kind: string; tags: readonly string[] } | null | undefined): boolean {
  return project?.kind === "general" && (project.tags ?? []).includes(AIDT_PROJECT_TAG);
}
/** Shared entry routing, including Home's recent work and current project links. */
export function projectWorkspaceHref(project: { id: string; kind: string; tags: readonly string[] }): string {
  return isAidtModuleEnabled() && isAidtProject(project) ? aidtHref(project.id) : `/projects/${encodeURIComponent(project.id)}`;
}
/** Presentation guidance only: no completion or assessment state is inferred. */
export const AIDT_STEPS = [
  { ...AIDT_STAGE_IDENTITIES[0], opening: "请依次分享小组讨论的「目标用户」「具体场景」和「遇到的问题」。你也可以直接对着电脑说出来，引导师会自动记录。", summary: "把工作坊命题收敛成一个可以实地研究的问题。", task: "先写原始命题，回答为什么值得研究、来自观察／抱怨／猜测；再讨论人、场景与希望改善的体验；不清楚的保留待讨论。回答追问后，由学生重写本轮主题。", outcome: "原命题与学生重写的工作坊主题对照；保留讨论分歧与假设。本步主题不是第三步HMW或已证实的洞察。", prompt: "提交原始命题后先问选题价值和观察／抱怨／猜测来源，等学生回答，保留未验证状态。再检查学生原始命题，缺用户、场景或活动时追问并允许待讨论，不编答案。按是什么、包含什么、意味着什么拆解；区分学生已有方向与AI补充方向，保留分歧。等待回答和学生选择，由学生重写并确认一个主题，不直接提供解决方案，不把本步主题混为HMW或研究结论。" },
  { ...AIDT_STAGE_IDENTITIES[1], opening: "请先提交「访谈对象」和「想了解什么」（可附加「学生拟题：……」）。确认提纲并完成访谈后，再提交原话与情境。", summary: "拟好访谈问题，带回可以支撑判断的现场证据。", task: "承接本轮主题与选题来源反思，检验最初猜测；先提交学生访谈问题初稿，再修订清单。取得适当授权后开展真实采访；回来先由学生发现，一位受访者一张卡。", outcome: "学生采纳的访谈清单与PDF、定性质量反馈、照片＋headline＋具体情况的人物发现卡；不是画像或共情地图。缺图缺引文明确标缺失。", prompt: "先等待学生访谈问题初稿，再指出封闭、诱导或空泛处并说明原因，学生采纳后才形成清单。按受访者整理真实录音、转写和照片，提示校对；发现卡前先请学生提交自己的发现与原话。一位受访者一张卡，headline优先有出处原话，学生概括须标记不是引文；照片缺失不造图。只给定性反馈，不默认访谈分数，不编造采访或心理动机。" },
  { ...AIDT_STAGE_IDENTITIES[2], opening: "请先提交「画像名称」与「核心需求」并选择画像侧重点，再核对用户、场景、阻碍与期望结果，并写一条 HMW 原稿。", summary: "把发现卡综合成画像，再定义一个开放式 HMW。", task: "先记录有证据关联的意外发现，或明确填写“暂无”；保留矛盾与例外，再讨论 persona 与‘我们如何能够…’问题。", outcome: "证据 → 用户画像（persona）→ 我们如何能够（HMW）；标注来源、缺口和待验证假设。", prompt: "画像前先问与先前想法不同或意外的发现，允许暂无且不扣分、不强制补访；非空发现关联真实材料，保留例外，再协助归纳 persona 和 HMW。没有证据时明确不足，不能生成虚构用户画像当事实。给出选项，等待人选择。" },
  { ...AIDT_STAGE_IDENTITIES[3], opening: "先开启 Crazy 8s 独立速写，再逐人提交点子，选定改造起点后用 SCAMPER 深化，最后小组投票并补全使用过程与验证目标。", summary: "用 Crazy 8s 找方向，再用 SCAMPER 深化，投票选一个点子做原型。", task: "围绕选定HMW先提出自己的点子，必要时选择类比、反转或SCAMPER再想一轮。由学生按最容易实现、最具突破性、最有趣分类并说明理由，允许多标签和空类别，分类与选择分开；至少整理三个不同点子的描述单，再由学生选择进入原型的方向。", outcome: "至少三份不同点子的描述单：名称、图像、2–3句核心说明，可导出PDF；保留进入原型的选择，投票规则待确认。", prompt: "先等待学生头脑风暴；提供鼓励式追问与可选方法，不以否定评分压缩发散。至少整理三个不同点子的描述单，每案名称、图像、2–3句说明；缺图或PDF失败保留缺失，不声称文件成功，不以同一点子的排版变化凑数。学生确认容易实现／突破性／有趣分类及理由，允许多标签、未分类和空类，不把类别当配额；学生投票或选择后明确进入原型的点子，不替学生决定。" },
  { ...AIDT_STAGE_IDENTITIES[4], opening: "请提交「原型用途」和「展示图说明」，然后选择 UI 示意、设施概念或九宫格故事板（可拍下白板草图上传）。", summary: "把选中的点子做成别人看得懂、可以拿去测试的静态方案。", task: "先由学生确认本轮最想验证的问题与先前看法，再明确类型和验证范围，比较不同方向，再进入 Design Workbench 制作静态方案。", outcome: "原型目标、类型、方向比较、选择理由及真实版本；优先静态图和简单界面。", prompt: "先问“通过这次制作原型，你最想知道什么？”，未明确并确认问题可以存草稿但不生成。记录先前看法、依据和静态原型不能证明真实行为的边界，再问类型，提出可比较的静态方案方向，数量规则待确认，等学生选定后再协助原型。关联设计不代表研究证据已收集或原型已验收。" },
  { ...AIDT_STAGE_IDENTITIES[5], opening: "请先确认「测试目标」并导出问题清单与空白四格反馈表。完成现场测试后，提交「现场反馈」与「本轮改进」。", summary: "带一个明确目标去测试，用现场反馈决定下一轮改什么。", task: "先写原型测试问题，再记录真实对象说了什么、做了什么及材料来源。对照原验证问题与测试前看法，记录认识变化／未改变／证据不足，选择从第1至5步哪里重新入手或暂未决定，保留旧版。", outcome: "测试问题、真实反馈、前后认识与下一轮行动；只有回第五步时继续原型，不强制返回前四步前先生成新版。", prompt: "先确认被测原型并等待学生测试问题初稿；没有真实测试材料时标待测试。区分实际陈述、行为和学生推断，先请学生反思，再由学生选择修改。学生先回答对原问题的认识变化（可未变或证据不足），再决定从前五步哪个步骤重来及理由和行动，也可暂未决定。保留旧版与原始问题，回前四步无需新版，仅回第五步时协助迭代，明确新版待复测，不以AI模拟替代真实测试或声称已验证。" },
] as const;
export type AidtStep = (typeof AIDT_STEPS)[number];
export function aidtStep(sub: string | null): AidtStep | null {
  return AIDT_STEPS.find((step) => sub === `aidt-${step.id}`) ?? null;
}
export function aidtHref(projectId: string, step?: number, params?: { tool?: string; resource?: string; thread?: string | null; returnRevision?: string | null; returnEntity?: string | null }): string {
  const q = new URLSearchParams();
  if (step) q.set("step", String(step));
  for (const [key, value] of Object.entries(params ?? {})) if (value) q.set(key, value);
  return `/aidt/${encodeURIComponent(projectId)}${q.size ? `?${q}` : ""}`;
}
export const AIDT_TEACHING_RULES = "学生先输入和讨论；AI 通过提问、质疑和选项协助；人做决策。真实研究证据不可合成，AI 生成内容必须标为草稿或假设。不要声称小组已确认或步骤已完成。";
