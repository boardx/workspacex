/**
 * 回环模型（仅 e2e / 本地原生栈）—— 内容线 Skill 阶段请求的确定性回复。
 *
 * `ModelContentSkillRunner` 要求模型**只回一个 JSON 对象**；通用回显 `[loopback] <user JSON>`
 * 不是 JSON，W029 frame 阶段因此必然 `skill_output_not_json_object`。这里按 runner 自己的
 * system prompt 约定行（`CONTENT_SKILL_REPLY_INSTRUCTION`，唯一事实源）识别请求，回一个
 * **同时满足 W029 全部阶段产出契约**的对象（frame / prioritize / draft·revise / kpi 的字段并集，
 * zod 对象默认放行多余字段），装配 PRD 时每个阶段都能取到合法形状。
 * 生产路径不引用本文件。
 */
import { CONTENT_SKILL_REPLY_INSTRUCTION } from "../src/application/work-content/content-skill-runner";

export function isContentSkillRequest(system: unknown): system is string {
  return typeof system === "string" && system.startsWith("Workflow ") && system.includes(CONTENT_SKILL_REPLY_INSTRUCTION);
}

export function contentSkillReply(userText: string, system?: string): string {
  let stageId = "stage";
  let skill = "skill";
  let declaredRawInput: string | null = null;
  try {
    const u = JSON.parse(userText) as { stageId?: unknown; skill?: unknown; input?: {rawInput?:unknown} };
    if (typeof u.stageId === "string" && u.stageId) stageId = u.stageId;
    if (typeof u.skill === "string" && u.skill) skill = u.skill;
    if (typeof u.input?.rawInput === "string" && u.input.rawInput.trim()) declaredRawInput = u.input.rawInput;
  } catch {
    /* 非 JSON 用户消息：仍回合法形状 */
  }
  // Explicit W001-only synthetic evidence; never an external search or a
  // quality evaluation. The production runner still reads pinned Skill bytes.
  if (system?.startsWith("Workflow W001 stage ")) {
    const claim = { text: "合成 Atlas 样本中，12 条反馈有 7 条涉及首次导入。",
      evidenceRefs: ["synthetic:cloud-r2-atlas"], confidence: "low" };
    return JSON.stringify({ loopback: true, stageId, skill,
      materials: [{ ref: "synthetic:cloud-r2-atlas", text: claim.text }],
      claims: [claim], risks: [], title: "合成 Atlas 导入研究简报" });
  }
  return JSON.stringify({
    loopback: true,
    stageId,
    skill,
    // Test upstream echoes the declared problem; no inference, reference verification or quality claim.
    problemStatement: declaredRawInput ?? "团队在需求评审中反复返工，需要一份统一的问题定义与验收口径。",
    evidenceRefs: [`loopback:${stageId}`],
    confidence: "medium",
    ranking: [{ id: "R1", priority: "P0" }],
    title: stageId === "revise" ? "需求评审提效 PRD（合成修订）" : "需求评审提效 PRD（合成草稿）",
    requirements: [{ id: "R1", text: stageId === "revise" ? "合成修订标记：支持在评审前汇总需求背景、影响范围与验收标准，并保留指标复核。" : "合成草稿标记：支持在评审前自动汇总需求背景、影响范围与验收标准。" }],
    kpis: [{ name: "评审返工率", definition: "每个需求在评审中被退回修改的次数，目标下降 30%。" }],
  });
}
