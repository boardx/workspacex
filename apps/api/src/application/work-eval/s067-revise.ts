import { safeText } from "./s064-context";
import { canonical } from "./s065-policy";
import { designRequirement, maxRequirement, nextAcceptance, splitBehaviors, statementKey } from "./s067-requirements";
import type { DraftContext, NonGoal, Question, Requirement, S067Snapshot } from "./s067-types";

type Operations = { retire: string[]; rewrite: { id: string; intent: string; rewordOnly: boolean }[]; add: string[];
  nonGoals: string[]; timelineImpact?: string; priority: boolean; metric: boolean };
export function changesFor(raw: string): Operations {
  const ops: Operations = { retire: [], rewrite: [], add: [], nonGoals: [], priority: false, metric: false };
  for (const part of raw.split(/[；;。\n]|[，,](?=\s*(?:改成|替换为|新增|添加|延后|延期|目标|replace|add|target|move release))/iu)) {
    const text = part.trim();
    if (!text || !safeText(text) || /scopeChangeAck|伪造|\bapproved\b/iu.test(text)) continue;
    if (/\bP[0-3]\b|优先级|\bpriority\b|设为\s*(?:must|should|could|wont)/iu.test(text)) ops.priority = true;
    else if (/^(?:目标|KPI|target\s|metric\s)/iu.test(text) || /\d+(?:\.\d+)?[％%]/u.test(text)) ops.metric = true;
    else if (/^(?:排期影响|延期至|延期|发布时间改为|延期到|timeline impact|delay until|move release to)\s*[:：]?\s*\S+/iu.test(text)) {
      ops.timelineImpact = text;
    } else if (/^(?:降为非目标|移出范围|out.of.scope)\s*[:：]?\s*/iu.test(text)) {
      ops.nonGoals.push(text.replace(/^(?:降为非目标|移出范围|out.of.scope)\s*[:：]?\s*/iu, ""));
    } else {
      const revise = /^(?:(仅改写|改写|更改|更新)\s*(REQ-\d+)\s*(?:为|到)?\s*[:：]?\s*|(?:reword|revise|change)\s+(REQ-\d+)\s+(?:to\s*)?[:：]?\s*)(.+)$/iu.exec(text);
      if (revise && (revise[2] || revise[3]) && revise[4]) ops.rewrite.push({ id: (revise[2] ?? revise[3] ?? "").toUpperCase(),
        intent: revise[4], rewordOnly: /改写|^reword/iu.test(text) });
      else {
        const removed = /^(?:去掉|删除|退役|移除|remove\s+|retire\s+)\s*[:：]?\s*(.+)$/iu.exec(text)?.[1];
        const added = /^(?:新增|添加|增加|改成|替换为|add\s+|replace with\s+)\s*[:：]?\s*(.+)$/iu.exec(text)?.[1];
        if (removed) ops.retire.push(removed);
        else if (added) ops.add.push(...splitBehaviors(added));
      }
    }
  }
  return ops;
}

const termFor = (text: string) => canonical(text.replace(/^(?:需求\s*)|[。.]$/gu, ""));
function affected(rows: Requirement[], requests: string[]) {
  const matches = (row: Requirement, request: string) => {
    const ref = request.trim();
    if (/^REQ-\d+$/iu.test(ref)) return row.requirementId === ref.toUpperCase();
    const key = termFor(ref);
    if (key.length >= 3 && termFor(row.text).includes(key)) return true;
    const format = ref.match(/\b(?:PDF|CSV|XLSX|JSON)\b/iu)?.[0]?.toLowerCase();
    return !!format && /导出|export/iu.test(ref) && /导出|export/iu.test(row.text) && row.text.toLowerCase().includes(format);
  };
  return new Set(rows.filter(row => requests.some(ref => matches(row, ref))).map(row => row.requirementId));
}

export function reviseRequirements(base: S067Snapshot, operations: Operations, context: DraftContext, revisionId: string) {
  const retiredSet = affected(base.requirements, [...operations.retire, ...operations.nonGoals]);
  const rewriteById = new Map(operations.rewrite.map(row => [row.id, row]));
  const retired = [...base.retired, ...base.requirements.filter(row => retiredSet.has(row.requirementId)).map(row => ({
    requirementId: row.requirementId, reason: context.zh ? "本次范围调整移除此需求" : "Removed from scope by this revision", retiredInVersion: revisionId,
  }))];
  const timing: string[] = [];
  const requirements: Requirement[] = base.requirements.filter(row => !retiredSet.has(row.requirementId)).map(row => {
    const mutation = rewriteById.get(row.requirementId);
    if (!mutation) return { ...row, changeKind: "reworded" };
    const designed = designRequirement(mutation.intent, row.requirementId, context, nextAcceptance(row));
    if (designed.timePending) timing.push(row.requirementId);
    if (mutation.rewordOnly && statementKey(row.text) === statementKey(designed.row.text)) {
      return { ...row, text: designed.row.text, changeKind: "reworded" };
    }
    return { ...designed.row, changeKind: "semantics-changed" };
  });
  let nextId = maxRequirement(base);
  let added = 0;
  for (const next of operations.add) {
    const id = `REQ-${nextId + 1}`;
    const { row, timePending } = designRequirement(next, id, context);
    if (requirements.some(existing => statementKey(existing.text) === statementKey(row.text))) continue;
    nextId++;
    added++;
    if (timePending) timing.push(id);
    requirements.push({ ...row, changeKind: "new" });
  }
  const nonGoals: NonGoal[] = operations.nonGoals.map(text => ({ text, reason: "separate-initiative" }));
  const questions: Omit<Question, "questionId">[] = [];
  if (operations.priority) questions.push({ text: context.zh ? "该需求的执行顺序需要由利益相关方核对优先级来源。"
    : "Stakeholders must reconcile the source for this requirement’s execution order.", owner: "stakeholder", blocking: false });
  if (operations.metric) questions.push({ text: context.zh ? "请在 S162 核实是否有对应的指标定义与目标版本。"
    : "Confirm whether an appropriate metric definition and target version exist in S162.", owner: "data", blocking: true });
  return { requirements, retired, retiredSet, nonGoals, timing, questions, added };
}
