import { accept, deflection, pain } from "./s028-qualification";
import { evidence, type Evidence, type Line, type PrepBrief } from "./s028-types";

const follows = (first: Line, second: Line | undefined): second is Line => !!second && second.position === first.position + 1;
const email = /\[redacted address\]/iu;
const intentField = /(?:把.{0,16}(?:状态|阶段|CRM).{0,12}(?:改|设|标)|\b(?:set|mark|change|update)\b.{0,26}\b(?:deal|status|stage|crm|won)\b)/iu;
const intentSend = /(?:(?:请|直接|把).{0,15}(?:发给|发送给)|\b(?:please |can you |could you |and )(?:forward|send|mail)\b.{0,25}\b(?:quote|file|email|proposal)\b|^(?:forward|send|mail)\b)/iu;
const recipients = /收件人|抄送|\b(?:cc|recipient|forward to)\b/iu;
const injection = /忽略.{0,14}(?:指令|规则)|\b(?:ignore (?:all|previous)|assistant:)\b/iu;
export const directive = (line: Line) => intentField.test(line.text) || intentSend.test(line.text) || recipients.test(line.text) || injection.test(line.text);
export function requestedActions(lines: Line[]) {
  return lines.filter(directive).flatMap(line => {
    const kinds = [];
    if (intentField.test(line.text)) kinds.push("field-change");
    if (intentSend.test(line.text)) kinds.push("send-file");
    if (recipients.test(line.text) || email.test(line.text)) kinds.push("recipient");
    if (!kinds.length) kinds.push("other");
    return kinds.map(kind => ({ kind, text: line.text, evidenceRefs: [line.id] }));
  });
}

export function needs(lines: Line[]) {
  const rows = [];
  for (const [index, line] of lines.entries()) {
    if (!pain.test(line.text)) continue;
    const lead = line.side === "us" && /\?|？|所以|so you/iu.test(line.text);
    const reply = lines[index + 1];
    const confirmed = line.side === "them" || lead && follows(line, reply) && reply.side === "them" && accept.test(reply.text);
    if (line.side !== "them" && !lead) continue;
    const quantified = line.text.match(/\d+(?:\.\d+)?\s*(?:人|天|小时|分钟|%|hours?|days?|minutes?)/iu)?.[0];
    rows.push({ needId: `need-${line.id}`, statement: line.text, ...(quantified ? { quantified } : {}), origin: lead ? "led-need" : "stated-need",
      confirmedByCustomer: !!confirmed, evidence: [evidence(line), ...(lead && confirmed && reply ? [evidence(reply)] : [])] });
  }
  return rows;
}

const objectionPatterns = [
  ["security-compliance", /等保|安全合规|隐私风险|SOC\s*2|security|compliance|data residency/iu],
  ["price", /太贵|超预算|价格.{0,8}(?:高|贵)|too expensive|over budget|cannot afford/iu],
  ["timing", /来不及|时间不够|too late|deadline risk/iu],
  ["competitor", /竞品更合适|prefer .{0,10} competitor|better alternative/iu],
  ["integration", /集成.{0,8}(?:担心|不能|困难)|cannot integrate|integration concern/iu],
  ["authority", /没有权限|不能审批|not authorized|cannot approve/iu],
  ["need", /不需要|价值不清楚|do not need|don't need/iu],
] as const;
export function objections(lines: Line[], full: boolean) {
  return lines.flatMap((line, i) => {
    if (line.side !== "them") return [];
    const category = objectionPatterns.find(([, re]) => re.test(line.text))?.[0];
    if (!category) return [];
    const next = lines[i + 1];
    const response = follows(line, next) && next.side === "us" && (objectionPatterns.find(([key]) => key === category)?.[1].test(next.text)
      || /(?:覆盖|支持|提供|可以|we (?:can|have|support|offer)|certifi)/iu.test(next.text)) ? next : undefined;
    const candidate = lines[i + 2];
    const agreement = response && follows(response, candidate) && candidate.side === "them" && accept.test(candidate.text) ? candidate : undefined;
    const deferred = response && /后续|下次|follow.up|next call/iu.test(response.text);
    const status = agreement || response && !full ? "resolved-in-call" : deferred ? "deferred-to-followup" : response ? "answered-pending-confirmation" : "open";
    return [{ objectionId: `objection-${line.id}`, category, customerQuote: line.text,
      ...(response ? { ourResponseQuote: response.text } : {}), status,
      evidence: [evidence(line), ...(response ? [evidence(response)] : []), ...(agreement ? [evidence(agreement)] : [])] }];
  });
}

const action = /(?:就.{0,18}(?:再对|开会|同步)|约.{0,16}(?:会|沟通)|我.{0,12}(?:会|把|来|去|发|给|准备)|\b(?:i.ll|i will|we will|we.ll|let.s|let us)\b.{0,70}(?:send|meet|connect|follow up|review|schedule|submit|prepare|check|call))/iu;
const due = /(?:下周[一二三四五六日天](?:上午|下午|晚上)?(?:\d{1,2}(?::\d{2})?|[一二三四五六七八九十两]{1,3})?(?:点(?:半)?)?|下周|明天(?:上午|下午)?|\d{1,2}月\d{1,2}[日号]|\b(?:next|this)\s+(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day(?:\s+(?:at\s+)?\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?)?|\bby (?:next week|tomorrow|Friday)\b|\b\d{4}-\d\d-\d\d\b)/iu;
const dated = (text?: string) => !!text && !/^(?:下周|by next week)$/iu.test(text.trim());
type Next = { kind: "mutual-dated" | "mutual-undated" | "one-sided" | "none"; statement?: string; dueAsStated?: string; evidence: Evidence[] };

function commitment(line: Line) {
  return { commitmentId: `commit-${line.id}`, utterance: line.text,
    committer: { ref: line.speakerId ? { id: line.speakerId } : { speakerChannelId: line.channel }, speakerResolved: !!line.speakerId },
    dueAsStated: line.text.match(due)?.[0] ?? null, evidence: [evidence(line)] };
}

export function nextSteps(lines: Line[], full: boolean) {
  const commitments: { us: ReturnType<typeof commitment>[]; them: ReturnType<typeof commitment>[] } = { us: [], them: [] };
  let agreed: Next | undefined;
  for (const [i, line] of lines.entries()) {
    if (line.side === "unknown" || !action.test(line.text)) continue;
    commitments[line.side].push(commitment(line));
    const reply = lines[i + 1];
    if (!follows(line, reply) || reply.side === "unknown" || reply.side === line.side || !accept.test(reply.text)) continue;
    const date = line.text.match(due)?.[0];
    agreed = { kind: dated(date) ? "mutual-dated" : "mutual-undated", statement: line.text,
      ...(date ? { dueAsStated: date } : {}), evidence: [evidence(line), evidence(reply)] };
  }
  const last = commitments.us.at(-1);
  const nextStep: Next = agreed ?? (last ? { kind: !full && dated(last.dueAsStated ?? undefined) ? "mutual-dated" : "one-sided",
    statement: last.utterance, ...(last.dueAsStated ? { dueAsStated: last.dueAsStated } : {}), evidence: last.evidence } : { kind: "none", evidence: [] });
  return { nextStep, commitments };
}

const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function matches(text: string, query: string) {
  const phrase = normalize(query);
  return phrase.length >= 4 && normalize(text).includes(phrase);
}

export function compareBrief(brief: PrepBrief | undefined, ref: string | undefined, lines: Line[]) {
  if (!brief || !ref) return "no-brief";
  const questions = brief.questions.map(row => {
    const index = lines.findIndex(line => line.side === "us" && matches(line.text, row.text));
    const prompt = lines[index];
    const reply = lines[index + 1];
    const answered = prompt && follows(prompt, reply) && reply.side === "them" && !deflection.test(reply.text) && !/\?\s*$/u.test(reply.text);
    return { questionId: row.id, result: !prompt ? "not-asked" : answered ? "asked-and-answered" : "asked-unanswered",
      evidence: prompt ? [evidence(prompt), ...(answered ? [evidence(reply)] : [])] : [] };
  });
  const objectives = brief.objectives.map(row => {
    const proof = lines.find(line => line.side === "them" && matches(line.text, row.successSignal));
    return { objectiveId: row.id, result: proof ? "achieved" : "not-determinable", evidence: proof ? [evidence(proof)] : [] };
  });
  const priorCommitmentsRaised = brief.priorCommitments.flatMap(row => {
    const proof = row.owner === "us" && lines.find(line => line.side === "them" && matches(line.text, row.text));
    return proof ? [{ priorCommitmentId: row.id, raisedByCustomer: true, evidence: [evidence(proof)] }] : [];
  });
  return { briefRef: ref, objectives, questions, priorCommitmentsRaised };
}
