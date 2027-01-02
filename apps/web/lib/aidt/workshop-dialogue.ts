import { interviewGuideRequest } from "../../../aidt-studio/web/interviewGuideRequest";
import { FIELD_LABELS_EN } from "../../../aidt-studio/web/i18n";
import { workshopGuide } from "../../../aidt-studio/web/workshopGuide";
import { conversationalIntent, withoutSalutation } from "./topic-guide";
import type { CloudStepState, CloudWorkshop } from "./cloud-aidt-store";

// The Studio includes its current language in engine even before the language
// change is saved. Older clients send a top-level lang.
export function messageLanguage(body: Record<string, unknown>) {
  const lang = body.lang ?? (body.engine as { lang?: unknown } | null)?.lang;
  return typeof lang === "string" && lang.trim() ? lang.trim() : undefined;
}

const lessons = [
  {
    zh: "访谈先让对方回忆最近一次经历，再追问当时做了什么。把对方的原话和你看到的动作分开记。",
    en: "Start the interview with a recent experience. Keep the participant’s exact words separate from what you observed.",
    example: ["请带我回顾上次等车的过程，从到站说起。", "Walk me through your last trip, starting when you arrived at the stop."],
  },
  {
    zh: "画像概括访谈中反复出现的行为和需求。HMW 是“我们如何能够”，用它把需求写成一个可以有多种解法的问题。",
    en: "A persona summarizes patterns in interviews. HMW stands for “How might we”. Frame the need so it allows several solutions.",
    example: ["我们如何帮助赶时间的乘客判断是否值得继续等车？", "How might we help a passenger in a hurry decide whether to keep waiting?"],
  },
  {
    zh: "先围绕同一个问题想出不同做法，再投票选出三个点子。SCAMPER 可以帮你替换、组合或删减已有做法。",
    en: "Explore different approaches to one challenge, then vote for three ideas. Try substituting, combining or removing a part with SCAMPER.",
    example: ["把时刻表和车辆位置合成一张到站倒计时牌。", "Combine the timetable and vehicle location in a countdown display."],
  },
  {
    zh: "原型只需让人试做一个关键动作。用草图或故事板展示用户从哪里开始、如何操作和最后看到的结果。",
    en: "Build a prototype for one key action. Use a sketch or storyboard to show the starting point, the action and the result.",
    example: ["画一张站牌，让乘客指出下一班车还有几分钟到站。", "Sketch a board that lets riders find the wait for the next bus."],
  },
  {
    zh: "测试时让对方独自试用，先记下真实动作和原话。四格反馈表分为亮点、问题、疑问和新点子，没有证据的格子可以留空。",
    en: "Let someone try the prototype without coaching. Record what they do and say. Leave unsupported feedback grid entries blank.",
    example: ["乘客反复查看时间戳。下一版把更新时间移到倒计时旁。", "A rider repeatedly checked the timestamp. Move it beside the countdown in the next version."],
  },
];

// Only the fields offered in the corresponding composer can be addressed by
// label. Preserve punctuation inside a quote, including a second colon.
const labels: Record<number, string[]> = {
  1: ["访谈对象", "想了解什么", "学生拟题", "一句原话", "观察到的行为"],
  2: ["画像名称", "核心需求", "核心阻碍", "目标用户", "具体场景", "期望结果", "HMW问题"],
  3: ["上一个点子"],
  4: ["原型用途", "展示图说明"],
  5: ["测试目标", "现场反馈", "本轮改进"],
};
const aliases: Record<string, string> = {
  访谈目标: "想了解什么", 访谈目的: "想了解什么", 受访者: "访谈对象", "student question": "学生拟题",
  用户原话: "一句原话", 受访者原话: "一句原话", 现场观察: "观察到的行为",
  设计问题: "HMW问题", hmw: "HMW问题", "the design question": "HMW问题",
  上个点子: "上一个点子", 上一条点子: "上一个点子", "the last idea": "上一个点子",
  优先改进项: "本轮改进", 测试反馈: "现场反馈",
};

export function fieldAnswer(index: number, message: string) {
  // A delimiter inside a user's quote belongs to the value.
  const match = /^(?:请)?(?:把|将)?([^，,。？?：:\n]{1,30}?)\s*(改成|改为|换成|更正为|[:：])\s*([\s\S]*)$/u.exec(message)
    ?? /^change (.+?) (to)\s+([\s\S]*)$/iu.exec(message);
  const label = match?.[1]?.trim().toLowerCase() ?? "";
  const key = labels[index]?.find(name => name === (aliases[label] || label) || FIELD_LABELS_EN[name]?.toLowerCase() === label);
  const revision = Boolean(match && !/[:：]/.test(match[2]!));
  const value = match?.[3]?.trim() ?? "";
  const needsClarification = revision && (!key || /(?:可以|行|好|对|合适|能行)吗[?？。]*$/u.test(value));
  return { key: key ?? "", value: key ? value : message, revision, needsClarification };
}

function labelFor(key: string, en: boolean) {
  if (!en) return key === "想了解什么" ? "访谈目标" : key === "HMW问题" ? "设计问题" : key;
  if (key === "学生拟题") return "Student question";
  if (key === "上一个点子") return "Last idea";
  return FIELD_LABELS_EN[key] || key;
}

export function editHint(step: CloudStepState, index: number, en: boolean) {
  const key = index === 1 && step.ready ? "观察到的行为" :
    index === 2 && step.personaConfirmed ? "HMW问题" : index === 3 ? "上一个点子" :
    labels[index]?.find(name => step.fields[name]) || labels[index]?.[0] || "";
  const name = labelFor(key, en);
  return en ? `What would you like to change? Type “${name}: …” with the new wording.`
    : `你想改哪一处？可以直接说“${name}改为……”并写下新内容。`;
}

export function receipt(key: string, value: string, en: boolean) {
  const summary = value.replace(/\s+/g, " ").replace(/[。？?！!.]+$/u, "").trim();
  const detail = summary.length > 64 ? summary.slice(0, 63) + "…" : summary;
  return en ? `${labelFor(key, true)} is now “${detail}”.` : `已把${labelFor(key, false)}记为“${detail}”。`;
}

const method = /共情|访谈|提纲|发现卡|画像|定义卡|HMW|创意|点子|头脑风暴|投票|SCAMPER|Crazy\s*8|原型|故事板|分镜|反馈|测试|迭代|四格|四象限|这一?步|下一步|本步|成果卡|interview|persona|ideat|idea|vote|prototype|storyboard|feedback|test|iteration|this step|next step/iu;
const request = /^(?:请问|请教|什么是|什么叫|(?:我们)?(?:如何|怎样|怎么)|请解释|能不能帮|能否帮|我们?(?:该|应该)|帮我|请帮我|what (?:is|are|does|should)|how (?:do i|can i|to|should)|can you|could you|help me|explain)|是什么|什么意思|(?:怎么|如何)(?:做|写|填|问|选|用|开始)|做什么/iu;
const navigation = /^(?:请问)?(?:这一?步|下一步|这个|这里|现在|接下来|然后)?(?:我们?)?(?:要|该|应该)?(?:如何|怎样|怎么|做什么|问什么|填什么|写什么)(?:做|写|问|填|开始|继续|操作|进行)?[啊呀呢？?！!。.\s]*$/u;
const example = /^(?:请|你|能|可以|可不可以|帮我|给我|给个|举|来|can you|could you|please|give|show).{0,24}(?:示例|例子|举例|example)/iu;

export function isGuidance(index: number, message: string) {
  if (!message) return true;
  // An explicit guide command must still reach the versioned guide workflow.
  if (index === 1 && interviewGuideRequest(message) !== undefined) return false;
  const answer = fieldAnswer(index, message);
  if (answer.needsClarification) return true;
  if (answer.key) return false;
  const input = withoutSalutation(message);
  // Quoted questions, labelled fields and a team's own challenge are evidence.
  if (/^[“「"‘].+[”」"’]$|^[^，。！？,!?\n]{1,20}[:：]|^(?:用户|受访者|客户)(?:说|问|表示)/u.test(input)) return false;
  if (/^(?:我们(?:如何|怎样)(?:能够|能|可以)?(?:帮|让|为|使)|how might we )/iu.test(input)) return false;
  if (/^(?:这[个里]?(?:应该)?怎么改|能帮我|能不能帮我|帮我看看|请问|什么是|请解释|can you help|could you help|what is )|(?:是什么意思|怎么修改)[？?。\s]*$/iu.test(input)) return true;
  if (/^(?:不太对|不对|错了|想改一下|重新来|怎么改|怎么修改|能改吗|可以改吗|换一个|能再说一遍吗|说错了|能帮我改一下吗|not quite|how (?:can|do) i (?:edit|change) (?:it|this))[。！!？?\s]*$/iu.test(input)) return true;
  return Boolean(conversationalIntent(input) || navigation.test(input) || example.test(input) ||
    (method.test(input) && request.test(input)));
}

export function coachingReply(ws: CloudWorkshop, index: number, message: string, en: boolean, guideOnly: boolean, update?: string) {
  const { source, action, question } = workshopGuide(ws, index, en);
  const lesson = lessons[index - 1]!;
  const input = withoutSalutation(message);
  const kind = conversationalIntent(input);
  if (guideOnly && (kind === "greeting" || kind === "capability")) {
    const opener = kind === "greeting" ? (en ? "Hello!" : "你好！")
      : (en ? "I can help you review this step or revise a draft." : "我可以帮你梳理这一步的材料、举例或修改草稿。");
    return opener + " " + (question || action);
  }
  const showExample = guideOnly && (example.test(input) || conversationalIntent(input) === "example");
  const context = source ? (en ? "From the previous step: " : "上一步已确认：") + source : "";
  const answer = showExample ? (en ? "Example only — " + lesson.example[1] : "示例（不写入卡片）：" + lesson.example[0])
    : guideOnly ? (en ? lesson.en : lesson.zh) : update || context;
  return [answer, [action, question].filter(Boolean).join(en ? ". " : "。")].filter(Boolean).join("\n\n");
}
