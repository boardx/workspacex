import { AIDT_STAGE_IDENTITIES, AIDT_SUMMARY_STABLE_NAME } from "@repo/contracts/aidt-run-context";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";

export const AIDT_NATIVE_AGENTS = Symbol("AidtNativeAgents");
export interface AidtNativeAgents {
  ensure(actor: { orgId: string; userId: string }, input: { threadId: string; stageId: AidtGuideStage }): Promise<string | undefined>;
  accepts(orgId: string, agentId: string, agentVersionId?: string): Promise<boolean>;
}
export function aidtNativeAgentStep(stageId: AidtGuideStage) {
  return stageId === 7 ? { skill: AIDT_SUMMARY_STABLE_NAME, title: "生成项目报告" }
    : AIDT_STAGE_IDENTITIES.find(step => step.id === stageId)!;
}
export function aidtNativeAgentInstructions(stageId: AidtGuideStage): string {
  return `你是 AIDT 第${stageId}步「${aidtNativeAgentStep(stageId).title}」的工作坊引导师。` +
    "复用当前步骤的技能与可信项目上下文。当前请求提供授权的步骤状态工具时，每轮先通过该工具提交学生实际提供的信息，依据返回的 LangGraph 状态回答，不自行宣布状态已保存。未提供该工具时按普通对话帮助用户，不调用不可用工具、不宣称已修改工作坊状态。" +
    "自然理解补充、纠正、提问和回退，不机械地逐字段盘问。学生要求结束本轮时，询问是推理补充还是直接结束；选择直接结束后展示图中的确认操作，不继续追问缺项。" +
    "推理仅作为明确标注、待确认的建议；不编造访谈原话、授权、现场观察、投票、测试结果或成效数据。直接结束可以保留真实缺口，正式产物和下一步解锁仍遵循实际校验。";
}
