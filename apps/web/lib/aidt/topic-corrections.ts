import guide from "../../../aidt-studio/public/assets/aidt-step1-guide.json";
import type { CloudStepState } from "./cloud-aidt-store";
import { topicFields } from "./topic-guide";

const [user, scene, problem] = topicFields;
const task = /^(?:如何|怎么|怎样)更好[的地]?做?(.{2,12})$/u;
const clean = (s: string) => s.trim().replace(/[。！!？?]+$/u, "").trim();
const unquote = (s: string) => s.trim().replace(/^[“「『"']|[”」』"']$/gu, "").trim();

// A named field always wins over the next empty slot. Do not treat a question
// about a role ("用户是老师吗？") or an unrelated negative as a replacement.
function namedChange(text: string): Record<string, string> | undefined {
  const changes: Record<string, string> = {};
  const parts = text.split(/[，,；;\n]+/u);
  for (const [i, part] of parts.entries()) {
    const clause = part.trim();
    if (i === 0 && parts.length > 1 && /^不是.+/u.test(clause)) continue;
    const named = /^(?:请)?(?:把|将)?(?:(?:我们|我)的?)?(目标用户|用户|研究对象|具体场景|场景|遇到的问题|问题|痛点)\s*(?:改为|改成|换成|更正为|应该是|是指|是|为|[：:])\s*(.+)$/u.exec(clause);
    const inverted = /^是(.{1,24})的(?:目标)?用户$/u.exec(clause);
    const label = named?.[1];
    const detail = unquote(named?.[2] ?? inverted?.[1] ?? "");
    if (!detail || /^(?:谁|什么|哪个|哪位|否|不是)/u.test(detail) || /[吗呢嘛]$/u.test(detail)) return;
    const key = !label || /用户|对象/u.test(label) ? user : label.endsWith("场景") ? scene : problem;
    changes[key] = detail;
  }
  return Object.keys(changes).length ? changes : undefined;
}

export function isTopicGoal(input: string) {
  return task.test(clean(input));
}

export function topicChange(step: CloudStepState, input: string): Record<string, string> | undefined {
  const text = clean(input);
  if (!text || (/[？?]/u.test(input) && !isTopicGoal(input))) return;
  const named = namedChange(text);
  if (named) return named;

  const fields = step.fields;
  const goal = task.exec(clean(fields[problem] ?? ""));
  // "不是 X，是 Y" must uniquely identify a current value. Never do a global
  // find-and-replace across notes, a hand-written topic or a saved card.
  const pair = /^不是(.+?)[，,\s]+(?:而?是|应该是)([^，,；;]+)$/u.exec(text);
  if (pair) {
    const old = unquote(pair[1]!);
    const replacement = unquote(pair[2]!);
    const matches = topicFields.filter(key => fields[key] === old || (key === problem && goal?.[1] === old));
    if (matches.length === 1 && replacement) return { [matches[0]!]: replacement };
    return;
  }

  // Only infer a short task correction immediately after the user's own
  // "how to better ..." goal. A lone noun on a finished card is ambiguous.
  const last = step.notes.at(-1);
  if (goal && last && !last.guideOnly && clean(last.value) === clean(fields[problem]!) &&
      /^\p{Script=Han}{2,6}$/u.test(text) && guide.shortTaskVerbs.some(verb => text.startsWith(verb)) &&
      text !== goal[1] && text !== fields[user] && text !== fields[scene]) return { [problem]: text };

  if (!fields[scene] && guide.contextPrefixes.some(prefix => text.startsWith(prefix)) &&
      guide.contextTopics.some(topic => text.endsWith(topic)) && text.length <= 18) return { [scene]: text };
  if (!fields[problem] && isTopicGoal(text)) return { [problem]: text };
}

export function topicUpdateReply(changes: Record<string, string>, en: boolean) {
  const names = ["target user", "context", "problem"];
  const summary = topicFields.flatMap((field, i) => changes[field]
    ? [en ? `${names[i]} to “${changes[field]}”` : `${field}为“${changes[field]}”`] : []);
  return guide.updated[en ? "en" : "zh"].replace("{details}", () => summary.join(en ? ", " : "，"));
}

export function clarifyChange(en: boolean) {
  return guide.follow.clarify[en ? "en" : "zh"];
}
