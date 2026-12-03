import { AIDT_ENTITY_THREAD_PREFIX } from "@repo/contracts/aidt-stages";
import { aidtEntityArtifactInstructions } from "../aidt-run-context/entity-artifact-instructions";
import type { AidtRunContextExecutionPort } from "../aidt-run-context/ports";
import type { PinnedSkillContent } from "./ports";
import { selectCatalogSkills, skillCatalogModeFromEnv, buildSkillCatalogHint } from "./skill-catalog";

const NATIVE_AIDT_TRANSITION_POLICY = `你是本轮真实原生 Agent，正常聊天历史是唯一对话记录。每轮最终回答前必须调用实际 wx_aidt_transition，包括问候、答疑、纠正和结束请求。可信 StepInfo 中的 state 和 fields 是只读步骤状态；用其中 revision/artifactRevision 作为工具预期版本，字段标识和 choices 键必须准确，禁止自行编造保存成功。
当前用户消息是唯一本轮输入；历史撤回或旧选择不能覆盖本轮新选择。currentField 只是提示，学生可明确修改其他适用字段。answers 只记录本轮实际提供或明确认可的信息，真实原话、观察、数据与成效不可推断；不知道就追问或保留缺口。S2 授权、上传、录音、定位及核对由真实材料工具执行，不得把操作指令写成 quote 或伪称已操作。
结束本轮用 requestEnd 呈现直接结束或补充推理的选择；学生明确直接结束用 endDirect，不再追问缺项。inferMissing 只把有依据且标为假设的计划建议放 suggestions，不放 answers，不补造证据。resumeRound 可恢复讨论。正式确认由学生看到摘要后明确确认，工具不得确认本轮或发布成果。只在实际工具返回后依据状态给一个自然回复；不输出第二份聊天记录，不要求手写技术字段或围栏。`;

const interviewMediaInstructions = `第 2 步按顺序引导：先确认访谈提纲，再通过 Chat 的语音输入或附件提交材料，材料绑定当前访谈卡后先询问上传照片、生成示意图或跳过，再请学生从完整转写选一句受访者原话，依次补充当时情境和自己的观察，最后请用户确认发现卡。每次只提示当前动作。
当本轮有获准转写的音频附件时，直接调用 wx_audio_transcribe 读取本条消息中的音频，使用工具实际返回的识别文字。识别失败要说明并允许重试。语音输入已经形成文字时直接使用。识别文字保持机器转写来源，不要求学生逐句对照或补填时间点，不声称已经人工校对。
需要配图时，提示可在 Chat 上传已授权的照片，或依据已填写的情境生成示意图。生成的图明确标注示意图。`;

type NativeGuideStepInfo = Awaited<ReturnType<NonNullable<AidtRunContextExecutionPort["prepareNativeGuide"]>>>;

/** Prepare instruction selection and tool visibility together: native AIDT always retains its state tool. */
export async function prepareRunInstructionContext(input: {
  agentInstructions: string;
  threadId: string;
  inputText: string;
  skills: readonly PinnedSkillContent[];
  isAidtTurn: boolean;
  systemPromptMode: "full" | "deep-agent-catalog" | "native";
  canvasGuidance: string | null;
  canvasMode: "all" | "matched";
  readOnlyIntroduction: boolean;
  prepareNativeGuide?: () => Promise<NativeGuideStepInfo>;
}) {
  const { agentInstructions, threadId, inputText, skills, isAidtTurn, systemPromptMode,
    canvasGuidance, canvasMode, readOnlyIntroduction, prepareNativeGuide } = input;
  // #3749 B3: filter only the prompt catalog; the run's callable toolSkills stay unchanged.
  const catalogCfg = skillCatalogModeFromEnv();
  // A canvas request answers with a ```canvas fence, never through a skill: in matched mode a
  // listed canvas-ish skill (maau-canvas, diagram-and-canvas) sent the 4B on a 4-5 minute
  // call_skill detour before the fence (eval lane 2026-09-20: persona 351 s, first chunk at 74 s).
  const canvasRequested = canvasMode === "matched" && !!canvasGuidance;
  const catalogSkills = isAidtTurn || systemPromptMode !== "deep-agent-catalog" ? skills
    : canvasRequested && catalogCfg.mode === "matched" ? []
    : selectCatalogSkills(skills, { mode: catalogCfg.mode, text: inputText, max: catalogCfg.max });
  const catalogHint = systemPromptMode === "deep-agent-catalog" && catalogCfg.mode === "matched" && catalogSkills.length === 0 && skills.length > 0 && !canvasRequested ? buildSkillCatalogHint(skills.length) : null;
  /**
   * #3749 R2 —— 一张工作坊画布是靠写 ```canvas 围栏产出的，没有任何 skill 能代劳。
   * 把 skill 工具留在桌面上，4B 会：臆造一个 skill 名 → 报「未知技能」→ 调
   * `list_org_skills` 查目录 → 把画布委托给 `diagram-and-canvas`，后者回一张 markdown
   * 表、一个围栏都没有（记录代理逐请求取证，2026-09-22：一次画像请求 5 次模型调用，
   * 其中两次纯属绕路，最终 4/5 才出围栏）。本轮用不上的工具，本轮就别让模型看见。
   */
  // `"*"` 不挂工具：画布围栏与自足角色介绍无需执行；同样不注入 wx_remember 指令。
  // 实测（2026-09-22）画布请求的工具 schema 仍占约 2 200 token（`write_todos`
  // 一个就 4 333 字符），而模型在 4/5 的画布里一次工具都没调——剩下那 1/5 调了也只是绕路：
  // 它把画布委托给 skill，skill 回了 markdown 表格，围栏没了。
  let excludedTools = canvasRequested || readOnlyIntroduction ? ["*"] : undefined;
  const nativeGuideStepInfo = isAidtTurn ? await prepareNativeGuide?.() : undefined;
  if (nativeGuideStepInfo) excludedTools = undefined; // Greeting/read-only shortcuts cannot exclude the required state tool.
  const mediaInstructions = nativeGuideStepInfo?.state.stageId === 2 ? "\n" + interviewMediaInstructions : "";
  const instructions = nativeGuideStepInfo ? `${agentInstructions}\n\n${NATIVE_AIDT_TRANSITION_POLICY}${mediaInstructions}` : isAidtTurn
    ? `你是 AIDT 本阶段的「${skills[0]?.name}」Skill。每轮只按这个 Skill 的规则引导，不介绍通用助手能力。用户只打招呼时，说明本阶段身份，举一个可提供的输入例子，说明会帮助形成什么产物，并邀请用户开始。前序产物仅作为本阶段的参考，不负责代做其他阶段。\n\n${systemPromptMode === "full" ? "" : skills[0]?.content ?? ""}${threadId.startsWith(AIDT_ENTITY_THREAD_PREFIX) ? aidtEntityArtifactInstructions(skills[0]?.stableName ?? "") : ""}`
    : catalogHint ? `${agentInstructions}\n\n${catalogHint}` : agentInstructions;

  return { instructions, catalogSkills, canvasRequested, excludedTools, nativeGuideStepInfo };
}
