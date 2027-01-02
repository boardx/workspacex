import { legacyInterviewEvidence } from "../../../aidt-studio/web/legacyInterview";
import type { CloudStepState, CloudWorkshop } from "./cloud-aidt-store";

export { CloudActionError as PersonaActionError };
export class CloudActionError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

// The browser workshop store has no authenticated model transport. Like the
// desktop engine's non-model path, derive hypotheses without sending interviews
// to a provider. Label inferences and keep the supporting evidence on each card.
const perspectives = [
  { match: /等待|排队|耗时|迟到|时间|等太久|赶不|wait|time/i,
    zh: ["时间紧迫型", "提前知道耗时和进度", "等待时间难以预估", "按计划完成任务，减少无效等待"],
    en: ["Time constrained", "See progress and timing", "Unpredictable delays", "Finish on schedule"] },
  { match: /反复|比较|对比|切换|信息|确认|compare|check/i,
    zh: ["审慎决策型", "集中核对关键信息", "反复查找容易遗漏细节", "有依据地做决定"],
    en: ["Careful evaluator", "Check key details together", "Details get missed across sources", "Make an informed decision"] },
  { match: /首次|第一次|不懂|不会|复杂|first|confus/i,
    zh: ["初次尝试型", "知道第一步和下一步", "不熟悉流程，缺少引导", "能独立完成第一次尝试"],
    en: ["First-time user", "Know what to do next", "Unfamiliar steps", "Complete the first attempt independently"] },
  { specific: true, match: /费用|价格|报价|预算|成本|收费|钱|cost|price|budget/i,
    zh: ["预算敏感型", "看清各项费用及差异", "总成本不易判断", "选到预算内的合适方案"],
    en: ["Budget conscious", "Compare all costs", "Unclear total cost", "Choose within budget"] },
  { specific: true, match: /同事|家人|一起|沟通|协作|team|family/i,
    zh: ["协作沟通型", "与同行者共享进展", "多方信息容易不同步", "共同确认下一步安排"],
    en: ["Collaborator", "Share progress with others", "Information gaps across people", "Agree on next steps"] },
  { match: /担心|错|损失|失败|risk|mistake/i,
    zh: ["风险规避型", "提前了解风险与补救方法", "出错后不知如何恢复", "出现意外时也能继续"],
    en: ["Risk aware", "Understand risks and recovery", "Unclear recovery options", "Continue after a setback"] },
] as const;

// Use general workflow needs for additional hypotheses. Never infer a
// price concern or reliance on other people from unrelated interview text.
const generalNeeds = [
  { zh: ["自主探索型", "弄清可选路径及其区别", "找不到适合自己的方式", "自主选择合适的路径"],
    en: ["Explorer", "Understand available options", "Hard to tell options apart", "Choose a suitable path"] },
  { zh: ["结果导向型", "确认实际结果是否符合预期", "缺少明确的结果反馈", "能及时判断任务是否完成"],
    en: ["Outcome focused", "Check whether the result meets expectations", "Unclear feedback", "Recognize completion"] },
  { zh: ["灵活调整型", "情况变化时可以调整计划", "更改选择需要从头再来", "灵活调整并保留进度"],
    en: ["Adaptable user", "Adapt to changing circumstances", "Having to start over", "Adjust without losing progress"] },
] as const;

function excerpt(text?: string | null) {
  return text?.trim().replace(/\s+/g, " ").slice(0, 120) || "";
}

function discoveryEvidence(step: CloudStepState) {
  // Step-level fields mirror the first interview in newer workshops. They
  // are an independent source only for older workshops without participants.
  const rows = step.interviews?.length ? step.interviews : [legacyInterviewEvidence(step)];
  return rows.map((item, index) => {
    const selected = excerpt(item.selectedQuote);
    const behavior = excerpt(item.behavior) || excerpt(item.context);
    return { index: index + 1, quote: selected || excerpt(item.transcript), behavior, complete: Boolean(selected && behavior) };
  }).filter(item => item.quote || item.behavior);
}

export function hasCompletedDiscoveryCard(step: CloudStepState) {
  return discoveryEvidence(step).some(item => item.complete);
}

export function personaEvidence(discovery: CloudStepState) {
  const sources = discoveryEvidence(discovery);
  const completed = sources.filter(item => item.complete);
  // Keep the draft workflow for transcript-only workshops. Once discovery
  // is confirmed, use the same complete cards shown in the handoff.
  return discovery.confirmed && completed.length ? completed : sources;
}

export function synthesizePersonas(ws: CloudWorkshop, payload: Record<string, unknown>) {
  const [topic, discovery, step] = ws.steps;
  if (!topic || !discovery || !step) throw new CloudActionError(404, "STEP_NOT_FOUND", "工作坊步骤不存在。");
  const lang = (payload.engine as { lang?: string } | null)?.lang ?? ws.engine.lang;
  const en = lang === "en";
  const append = payload.append === true;
  const count = append ? 1 : payload.count ?? (payload.action === "generate_personas" ? 1 : 3);
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 6) {
    throw new CloudActionError(400, "INVALID_PERSONA_COUNT", en ? "Choose 1–6 personas." : "请选择 1 至 6 个画像。");
  }
  const evidence = personaEvidence(discovery);
  if (!evidence.length) {
    throw new CloudActionError(422, "PERSONA_EVIDENCE_REQUIRED", en
      ? "Save an interview quote or observation in Step 02, then retry."
      : "请先在第 02 步保存访谈原话或观察记录，再重试生成。");
  }

  const previous = append ? step.personaCandidates ?? [] : [];
  const role = excerpt(topic.fields["目标用户"]) || (en ? "Target user" : "目标用户");
  const subject = excerpt(topic.chosen) || excerpt(topic.fields["具体场景"]) || ws.title;
  const ranked = evidence.map(({ quote, behavior }) => {
    const matches = (p: typeof perspectives[number]) => p.match.test(quote + " " + behavior);
    return [
      ...perspectives.filter(matches),
      ...generalNeeds,
      ...perspectives.filter((p) => !matches(p) && !("specific" in p)),
    ];
  });
  const generated = Array.from({ length: count }, (_, i) => {
    const position = previous.length + i;
    const source = position % evidence.length;
    const { quote, behavior, index } = evidence[source]!;
    const choices = ranked[source]!;
    const lens = choices[Math.floor(position / evidence.length) % choices.length]!;
    const [label, coreNeed, barrier, outcome] = en ? lens.en : lens.zh;
    const name = en ? `Persona ${position + 1} · ${label}` : `画像 ${position + 1} · ${label}`;
    const scene = behavior || subject;
    const reference = en ? `Interview ${index}` : `访谈 ${index}`;
    const summary = en
      ? `Hypothesis based on ${reference}: “${quote || behavior}”. Check whether this user needs to ${coreNeed.toLowerCase()}.`
      : `${reference}「${quote || behavior}」 · 待验证需求：${coreNeed}。`;
    return {
      id: `per-${crypto.randomUUID()}`, name, role, summary, coreNeed, scene, barrier, outcome, version: 1,
      details: {
        姓名: name, 职位: role,
        用户描述: [summary, subject],
        目标和需求: [coreNeed, outcome],
        行为与偏好: [behavior || quote],
        痛点和挑战: [barrier, excerpt(topic.fields["遇到的问题"])].filter(Boolean),
        动机: [outcome],
        影响因素: [reference, quote].filter(Boolean),
      },
    };
  });

  step.personaCandidates = [...previous, ...generated];
  if (!previous.length) {
    const first = generated[0]!;
    step.activePersonaId = first.id;
    step.personaPhoto = null;
    step.personaChosen = first.name;
    step.personaDetails = first.details;
    Object.assign(step.fields, {
      画像名称: first.name, 典型用户: first.name, 目标用户: first.role,
      核心需求: first.coreNeed, 具体场景: first.scene, 核心阻碍: first.barrier,
      期望结果: first.outcome, 核心痛点: first.barrier,
    });
  }
  step.personaConfirmed = false;
  step.hmwChoice = null;
  step.notes.push({
    value: en ? "Synthesize personas" : "综合用户画像",
    reply: en ? `Created ${count} draft(s) from interview evidence. Verify these hypotheses.`
      : `已根据访谈整理 ${count} 个画像草稿。请核对推测的需求和阻碍。`,
    aiPowered: false, timestamp: new Date().toISOString(),
  });
}
