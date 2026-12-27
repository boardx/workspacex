import scenarios from "../../../aidt-studio/public/assets/aidt-interview-scenarios.json";
import { interviewGuideRequest } from "../../../aidt-studio/web/interviewGuideRequest";
import type { CloudStepState, CloudWorkshop } from "./cloud-aidt-store";

type Guide = NonNullable<CloudStepState["guideDraft"]>;
const clean = (value = "") => value.replace(/\s+/g, " ").replace(/[。？?，,；; ]+$/u, "").trim();

// The guide can be filled one field at a time, in a single note, or by the
// transcript of the five-minute discussion. A goal alone must not rename a person.
function captureBrief(step: CloudStepState, message: string, discussion: boolean) {
  const labels = [...message.matchAll(/(?:^|[\s，,；;。])(?:最)?(访谈对象|受访者|采访对象|想了解什么|访谈目标|访谈目的|学生拟题|想问的问题|interviewee|interview goal|student question)\s*[:：]\s*/gi)];
  for (const [i, match] of labels.entries()) {
    const value = message.slice(match.index + match[0].length, labels[i + 1]?.index).trim();
    if (!value) continue;
    if (/学生拟题|想问的问题|student question/i.test(match[1]!)) step.studentQuestion = value;
    else if (/对象|受访者|interviewee/i.test(match[1]!)) step.fields["访谈对象"] = clean(value);
    else step.fields["想了解什么"] = clean(value);
  }
  if (labels.length) return;
  const spoken = /^(.*?)(?:[，,；;。\s]+|^)(?:我们)?(?:最)?(?:想了解|想知道|希望了解|想弄清楚|want to learn|want to understand)\s*[:：]?\s*(.+)$/iu.exec(message);
  if (spoken) {
    const person = spoken[1]!.replace(/^(?:我们)?(?:打算|想|计划)?(?:采访|访谈)/, "").trim();
    if (person && person.length < 60) step.fields["访谈对象"] = person;
    step.fields["想了解什么"] = clean(spoken[2]);
  } else if (discussion || step.fields["访谈对象"] || /[？?。]|如何|怎样|为什么|怎么/.test(message)) {
    step.fields["想了解什么"] = clean(message);
  } else {
    step.fields["访谈对象"] = clean(message);
  }
}

function findScenario(text: string) {
  const lower = text.toLowerCase();
  let best: typeof scenarios[number] | undefined;
  let score = 0;
  for (const candidate of scenarios) {
    const hits = candidate.terms.filter(term => lower.includes(term)).length;
    if (hits > score) {
      best = candidate;
      score = hits;
    }
  }
  return best;
}

function selectScenario(inputs: string[], person: string) {
  const matches = inputs.map(findScenario);
  // A queue at a produce depot or a clinic has more specific events than waiting in general.
  const match = matches.find(row => row && row.id !== "queue") ?? matches.find(Boolean);
  const isCustomer = /客户|消费者|买家|购买|用户|顾客|customer|consumer|buyer|user/i.test(person)
    && !/创业|创始|商家|销售|负责人|团队|founder|sales|seller|entrepreneur/i.test(person);
  if (isCustomer && match) {
    const perspective = new Map([["payment", "buyer"], ["retention", "returning-buyer"], ["activation", "first-use"]]);
    return scenarios.find(row => row.id === perspective.get(match.id)) ?? match;
  }
  return match;
}

// Turn a research objective or several follow-up notes into spoken questions.
// Never read the full proposition or facilitator instructions back to the participant.
function probesFor(value: string, en: boolean, person: string) {
  const fragments = value.split(/[、，,。；;？?\n]+/).map(part => part.trim())
    .filter(part => !/^(?:先|请|暂时)?(?:不要|不用|避免|别|不问|不讨论|do not|don't|avoid)/i.test(part))
    .map(part => part.replace(/^(?:请|希望|想要|想|再|多|重点|继续|进一步|先)*(?:追问|询问|了解|聚焦|关注|问问|问|补充|探究|围绕|侧重|改为|focus on|ask about|please ask about)\s*[:：]?\s*/i, "")
      .replace(/^(?:上一次|上次|最近一次|当时|他们|她们|他|她|你|更具体的)+/u, "").trim())
    .filter(part => part.length >= 2 && part.length <= 64);
  return fragments.slice(0, 3).map(part => {
    if (en) return /^(?:what|how|why|when|where|who)\b/i.test(part)
      ? part + "?" : "Thinking about “" + part + "”, what did you actually do that time?";
    const actor = /^(.{1,12}?)(?=是?(?:怎样|如何|怎么|为什么|为何))/.exec(part)?.[1];
    if (actor && person.includes(actor)) part = part.slice(actor.length);
    const how = /^是?(?:怎样|如何|怎么)(.+?)(?:的)?$/.exec(part);
    if (how) return "上一次，你是怎么" + how[1] + "的？";
    if (/^(?:为什么|为何)/.test(part)) return "上一次，是什么让你" + part.replace(/^(?:为什么|为何)(?:会)?/, "") + "？";
    if (/^(?:是否|有没有|会不会)/.test(part)) return "那次有没有" + part.replace(/^(?:是否|有没有|会不会)/, "") + "？当时的情况是怎样的？";
    const when = /^(?:最后)?(?:何时|什么时候)(.+)$/.exec(part);
    if (when) return "如果有" + when[1] + "，那是什么时候？如果没有，事情停在了哪一步？";
    if (/(?:哪|谁|多少|何时|多久|几[点分次天]|怎样|怎么|如何|什么|多长)/.test(part)) return "那一次，" + part + "？";
    if (/^(?:做出|判断|确认|选择|安排|处理|决定|核对|发现|验证|比较|调整)/.test(part)) return "你上次是怎么" + part + "的？";
    if (/心态|情绪|感受/.test(part)) return "回想那次经历，" + part + "有什么变化？是从哪一刻开始的？";
    return "说到「" + part + "」，能讲讲上次你亲自做了什么、结果怎样吗？";
  });
}

// Extract the action from an open-ended custom topic, including ones outside
// the scenario library. Keep its situational qualifier when it changes the action.
function topicAction(chosen: string, en: boolean, person: string) {
  if (!chosen || chosen.includes("围绕「") || chosen.includes("这一场景中")) return;
  if (en) {
    const detail = /^how (?:do|does|did) (?:you|people|users) (.+)/i.exec(chosen)?.[1];
    if (detail) return { question: "How did you " + detail + " the last time?", detail };
    return;
  }
  const action = /^(.*?)(?:如何|怎么|怎样)([^，。？?]{2,45})/.exec(chosen);
  if (!action) return;
  const when = /在(.{1,24}?)(?:时|中|过程中)?$/.exec(action[1]!)?.[1];
  const verb = action[2]!.replace(/(?:的|呢)$/, "");
  // A design team's “how might we help …” is not the participant's job.
  if (/^(?:帮助|让|解决|提升|改善|留下|吸引|优化|设计|支持|促进|提高|减少|降低)/.test(verb) ||
      (!when && verb.length <= 2) || (verb.includes(person) && !action[1]!.includes(person))) return;
  const setting = when ? "在" + when + "时，" : "";
  return { question: "回想上一次，" + setting + "你是怎么" + verb + "的？", detail: verb };
}

function openQuestions(scene: string, subject: string, person: string, en: boolean) {
  const context = scene || person;
  if (en) return [
    "Think of your last experience with “" + context + "”. What were you trying to do?",
    "When did “" + subject + "” first come up, and what did you notice?",
    "What information or help did you use to decide what to do about “" + subject + "”?",
    "How did that experience compare with another time in the same setting?",
  ];
  const action = scene ? "回想上一次「" + scene + "」的经历" : "作为" + person + "，回想最近一次相关经历";
  return [
    action + "，你原本要完成什么？从哪件事开始的？",
    "你最早从哪个细节注意到「" + subject + "」？当时你接着做了什么？",
    "处理「" + subject + "」时，你参考了哪些信息？其中哪一条改变了你的做法？",
    "对比另一次" + (scene ? "「" + scene + "」的经历" : "类似的经历") + "，当时的条件和最后的结果分别有什么不同？",
  ];
}

function numbered(items: string[]) {
  return items.map((q, i) => (i + 1) + ". " + q).join("\n");
}

function alternateQuestions(scene: string, subject: string, person: string, en: boolean) {
  const context = scene || person;
  return en ? [
    `Thinking about “${subject}”, what options did you consider last time?`,
    `What happened in “${context}” that made one option stand out?`,
    `Who else was involved in “${subject}”, and what did they do?`,
    `What did you check afterwards to see how your choice worked out in “${context}”?`,
  ] : [
    `上次遇到「${subject}」时，你考虑过哪些做法？`,
    `回到「${context}」这个场景，哪个具体细节影响了你最后的选择？`,
    `处理「${subject}」的过程中，还有谁参与？对方当时做了什么？`,
    `结束后，你怎么判断这次在「${context}」的做法是否合适？`,
  ];
}

export function buildInterviewGuide(ws: CloudWorkshop, en: boolean, revision?: string): Guide {
  const topic = ws.steps[0]!;
  const step = ws.steps[1]!;
  const person = clean(step.fields["访谈对象"] || topic.fields["目标用户"]) || (en ? "participant" : "受访者");
  const scene = clean(topic.fields["具体场景"]);
  const problem = clean(topic.fields["遇到的问题"]);
  const chosen = clean(topic.chosen ?? "");
  // Older snapshots copied the whole proposition to the goal when only a role was provided.
  const goal = clean(step.fields["想了解什么"]);
  const aim = goal !== chosen && !goal.includes("这一场景中，") ? goal : "";
  const profile = selectScenario([aim, chosen, scene, problem, person, ws.title], person);
  const subject = (chosen.match(/围绕「(.+?)」/)?.[1] || problem || aim || chosen || ws.title).slice(0, 60);
  const lang = en ? "en" : "zh";
  const alternate = profile?.alternate[lang] ?? alternateQuestions(scene.slice(0, 55), subject, person, en);
  const fresh = revision === "" && step.guideDraft && !step.guideDraft.主要问题?.includes(alternate[0]!);
  const [first, second, probe, contrast] = fresh ? alternate :
    profile?.[lang] ?? openQuestions(scene.slice(0, 55), subject, person, en);
  const core = [first!, second!];
  const follow = [probe!, contrast!];
  // Same situation, different Step 01 hypotheses (obstacle, decision, workaround).
  if (/如何比较现有做法|哪些取舍|make decisions about/.test(chosen)) {
    core[1] = en ? "Which choices did you compare that time, and what tipped the balance?"
      : "上次面对「" + subject + "」，你实际比较了哪几种做法？最后根据什么选定了一种？";
    follow[0] = en ? "What made you rule out the next best option?" : "当时放弃了哪个选项？你为此多花了什么，或省下了什么？";
  } else if (/临时替代|额外成本|workarounds/.test(chosen)) {
    core[1] = en ? "What did you try when the usual approach was unavailable?"
      : "为了应对「" + subject + "」，你当时试过哪些平常不会用的办法？";
    follow[0] = en ? "What extra time, money or help did that take?" : "那次做法额外用掉了多少时间、费用或人手？后来还用过吗？";
  }
  const action = topicAction(chosen, en, person);
  if (action && !aim.includes(action.detail)) {
    core.push(action.question);
    follow.push(en ? "What helped you decide how to " + action.detail + " that time?"
      : "回到「" + action.detail + "」这一步，哪些具体线索影响了你的判断？");
  }
  const [target, ...details] = probesFor(aim, en, person);
  // For short topic labels the specific scenario already supplies the questions.
  if (target && (!profile || findScenario(aim)?.id !== profile.id || aim.length > 7) &&
      !(profile && /^(?:付费意愿|复购动机|购买决策|续费意愿|付费假设)$/.test(aim))) {
    if (!en && profile?.id === "payment" && /从.+到.+付费/.test(aim)) {
      core[1] = "那次从客户表达兴趣开始，双方在哪些节点有过联系？最终是否成交，你是怎样确认的？";
    } else core.push(target);
  }
  follow.push(...details);
  if (revision) {
    const [lead, ...more] = probesFor(revision, en, person);
    if (lead) {
      if (profile?.id === "payment" && /报[出过]?价.*(客户|对方)/.test(lead)) core[0] = lead;
      else core.splice(1, 0, lead);
    }
    follow.unshift(...more);
    if (!more.length) follow.unshift(en ? "What could you show me from that moment to explain your decision?"
      : "回到刚才提到的那个时刻，你能指给我看当时用来判断的具体线索吗？");
  }
  const student = step.studentQuestion || step.fields["想问的问题"];
  if (student?.trim()) core.unshift(student.trim());
  return { 主要问题: numbered([...new Set(core)]), 扩展问题: numbered([...new Set(follow)]) };
}

export function sameGuide(previous: Guide | null | undefined, next: Guide) {
  const questions = (text: string) => (text || "").replace(/^\s*\d+[.、．)）]\s*/gm, "").replace(/\s+/g, "");
  return !!previous && questions(previous.主要问题) === questions(next.主要问题)
    && questions(previous.扩展问题) === questions(next.扩展问题);
}

export function regenerateInterviewGuide(ws: CloudWorkshop, en: boolean, feedback: string) {
  const topic = ws.steps[0]!;
  const step = ws.steps[1]!;
  // Earlier workshops can contain the facilitator's entire command as the
  // interviewee. Repair only the brief. Participant records belong to the team.
  for (const [key, fallback] of Object.entries({ 访谈对象: topic.fields["目标用户"], 想了解什么: topic.chosen })) {
    const value = step.fields[key]?.trim();
    if (!value || interviewGuideRequest(value) !== undefined) step.fields[key] = fallback || "";
  }
  const next = buildInterviewGuide(ws, en, feedback);
  if (sameGuide(step.guideDraft, next)) return false;
  step.guideVersion = step.guideDraft ? (step.guideVersion || 1) + 1 : 1;
  step.guideDraft = next;
  step.ready = false;
  return true;
}

export function draftInterview(ws: CloudWorkshop, message: string, en: boolean, discussion = false) {
  const step = ws.steps[1]!;
  const focus = discussion ? undefined : interviewGuideRequest(message);
  if (focus !== undefined) {
    if (step.confirmed) return en ? "This step is confirmed. You can edit the guide on the right."
      : "本步成果已确认，未更改访谈提纲。可在右侧编辑提纲。";
    if (!regenerateInterviewGuide(ws, en, focus)) return en ? "The guide already covers this focus. Try a different one."
      : "当前提纲已包含这条提示，请补充新的追问方向。";
    return en ? `Review the new interview questions (V${step.guideVersion}) before confirming.`
      : `已生成访谈问题（V${step.guideVersion}），请核对主要问题和扩展问题后确认提纲。`;
  }
  if (step.ready || step.confirmed || !message.trim()) return;
  captureBrief(step, message.trim(), discussion);
  const next = buildInterviewGuide(ws, en);
  if (step.guideDraft && (next.主要问题 !== step.guideDraft.主要问题 || next.扩展问题 !== step.guideDraft.扩展问题)) {
    step.guideVersion = (step.guideVersion || 1) + 1;
  }
  step.guideDraft = next;
}
