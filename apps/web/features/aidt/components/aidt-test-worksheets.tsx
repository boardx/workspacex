"use client";

import * as React from "react";
import { aidtTestMaterialsKey, readAidtTestMaterials, type AidtTestMaterials } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useOptionalSession } from "@/components/session/session-provider";
import { readAidtStage } from "../lib/live-aidt-stages";
import { previewAidtPdf } from "../lib/aidt-print-preview";
import { readAidtTestGroups, updateAidtTestGroup, type AidtTestGroup } from "../lib/aidt-test-groups";
import type { AidtUiStageDraft } from "../lib/aidt-ui-drafts";
import { AidtSheetFields, AidtWorkshopSheet } from "./aidt-workshop-sheet";

type Props = {
  projectId: string; group: AidtTestGroup; savedDraft: AidtUiStageDraft; goal?: string;
  readOnly: boolean; completed?: boolean; saveDraft?: (change: (old: AidtUiStageDraft) => AidtUiStageDraft) => Promise<boolean>;
};

const quadrants = ["有效的地方", "不顺的地方", "疑问", "新点子"] as const;
const signs = ["＋", "−", "？", "✦"];
const planFields = [
  ["goal", "本轮唯一测试目标"], ["task", "要请参与者做什么"], ["questions", "要问的问题"], ["observation", "现场观察重点"],
] as const;

function FeedbackGrid({ feedback = "", blank = false, gap }: { feedback?: string; blank?: boolean; gap?: string }) {
  const values = new Map<string, string[]>();
  const uncategorized: string[] = [];
  let category: string | undefined;
  for (const line of feedback.split(/\r?\n/u)) {
    const label = quadrants.find(key => new RegExp("^\\s*[-+−＋？?✦]?\\s*" + key + "[：:]").test(line));
    if (label) category = label;
    const content = (label ? line.slice(line.search(/[：:]/u) + 1) : line).trim();
    if (!content) continue;
    if (category) values.set(category, [...values.get(category) ?? [], content]);
    else uncategorized.push(content);
  }
  return <AidtWorkshopSheet code="6-2" note={blank ? "现场填写" : gap && !feedback ? "待补真实用户反馈" : "已确认反馈"}>
    <div className="grid grid-cols-2 gap-2">{quadrants.map((label, index) => <section key={label} className="min-h-24 min-w-0 rounded-control border border-border bg-muted/30 p-3">
      <h4 className="text-12 font-semibold">{signs[index]} {label}</h4>
      {!blank && <p className="mt-2 whitespace-pre-wrap break-words text-13">{values.get(label)?.join("\n") || "未记录"}</p>}
    </section>)}</div>
    {uncategorized.length > 0 && <AidtSheetFields rows={[["现场反馈（未分类）", uncategorized.join("\n")]]} />}
  </AidtWorkshopSheet>;
}

function Checklist({ record }: { record: AidtTestMaterials }) {
  return <AidtWorkshopSheet code="6-1" note={"原型 · 第 5 步 V" + record.stage5Revision}>
    <AidtSheetFields rows={[["本轮唯一测试目标", record.goal], ["使用的原型版本", record.versionId], ...planFields.slice(1).map(([key, label]) => [label, record[key]] as const)]} />
  </AidtWorkshopSheet>;
}

export function AidtTestMaterialsPanel(props: Props) {
  const session = useOptionalSession()?.session;
  const record = readAidtTestMaterials(props.savedDraft, props.group);
  const scope = JSON.stringify([props.projectId, props.group.id, props.group.stage5Revision, props.group.versionId, props.goal, record, props.readOnly, session?.currentOrgId, session?.userId, session?.sessionToken]);
  return <MaterialsEditor key={scope} {...props} record={record && (!props.goal || props.goal === record.goal) ? record : null} />;
}

function MaterialsEditor({ projectId, group, savedDraft, goal, readOnly, saveDraft, record, completed }: Props & { record: AidtTestMaterials | null }) {
  const session = useOptionalSession()?.session;
  const [values, change] = React.useState({ goal: goal || record?.goal || "", task: record?.task || group.task, questions: record?.questions || "", observation: record?.observation || "" });
  const [editing, setEditing] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const printable = React.useRef<HTMLDivElement>(null);
  const operation = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => operation.current?.abort(), []);
  async function save() {
    if (!saveDraft || readOnly || busy || group.archived || planFields.some(([key]) => !values[key].trim())) return;
    const controller = new AbortController();
    operation.current = controller; setBusy(true); setError("");
    const key = aidtTestMaterialsKey(group.id);
    const plan: AidtTestMaterials = { schemaVersion: 1, stage5Revision: group.stage5Revision, designId: group.designId, versionId: group.versionId,
      goal: values.goal.trim(), task: values.task.trim(), questions: values.questions.trim(), observation: values.observation.trim() };
    try {
      const ok = await saveDraft(old => {
        const current = readAidtTestGroups(old.fields).find(item => item.id === group.id);
        if (!current || current.archived || JSON.stringify(current) !== JSON.stringify(group) || old.fields[key] !== savedDraft.fields[key]) throw new Error("测试计划已更新");
        if (!(key in old.fields) && Object.keys(old.fields).length >= 100) throw new Error("保存空间不足");
        if (JSON.stringify(readAidtTestMaterials(old, current)) === JSON.stringify(plan)) return old;
        // A test performed against a different checklist requires another review.
        const next = current.confirmedFromMessageId
          ? updateAidtTestGroup(old, { ...current, confirmedFromMessageId: undefined })
          : old;
        return { ...next, fields: { ...next.fields, [key]: JSON.stringify(plan),
          ...(next !== old && next.fields.reflectionTestEntityId === group.id ? { reflectionConfirmed: "" } : {}) } };
      });
      if (!ok) throw new Error("保存失败");
      if (!controller.signal.aborted) setEditing(false);
    } catch { if (!controller.signal.aborted) setError("测试材料未能保存。请核对小组最新版本后重试。"); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function print() {
    if (busy || !session?.sessionToken || !record || !printable.current) return;
    const controller = new AbortController(); operation.current = controller; setBusy(true); setError("");
    try {
      const { stage } = await readAidtStage(projectId, 6, session.sessionToken, controller.signal);
      const current = readAidtTestGroups(stage?.content.draft.fields ?? {}).find(item => item.id === group.id && !item.archived);
      if (!stage || !current || JSON.stringify(readAidtTestMaterials(stage.content.draft, current)) !== JSON.stringify(record)) throw new Error("测试材料已更新");
      if (controller.signal.aborted || !printable.current) return;
      const copy = printable.current.cloneNode(true) as HTMLDivElement;
      copy.querySelectorAll(".hidden").forEach(node => node.classList.remove("hidden"));
      for (const sheet of copy.querySelectorAll<HTMLElement>("[data-aidt-sheet]")) {
        sheet.style.breakInside = "avoid";
        const grid = sheet.querySelector<HTMLElement>(".grid");
        if (grid) grid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8pt";
        for (const box of Array.from(grid?.children ?? [])) (box as HTMLElement).style.cssText = "border:1px solid #888;padding:8pt;min-height:36mm";
      }
      await previewAidtPdf(copy, "测试问题清单与空白四格反馈表", { isCurrent: () => !controller.signal.aborted, defaultPaper: "A4" });
    } catch { if (!controller.signal.aborted) setError("无法核对当前测试材料，未打开打印预览。"); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  if (!record && (readOnly || !saveDraft)) return null;
  return <section aria-label="测试材料" className="space-y-3">
    {record && <><div className="space-y-3" ref={printable}><Checklist record={record} /><div className={completed ? "hidden" : undefined}><FeedbackGrid blank /></div></div>
      <Button size="sm" variant="outline" disabled={!session?.sessionToken || busy} onClick={() => void print()}>打印测试清单和空白反馈表</Button></>}
    {!readOnly && saveDraft && <details open={editing} onToggle={event => setEditing(event.currentTarget.open)}>
      <summary className="cursor-pointer text-13 font-medium">{record ? "修订测试材料" : "准备测试材料"}</summary>
      <div className="mt-2 space-y-2">{planFields.map(([key, label]) => <label key={key} className="block space-y-1 text-12">{label}
        <Textarea maxLength={600} disabled={busy || (key === "goal" && Boolean(goal))} value={values[key]} onChange={event => change({ ...values, [key]: event.currentTarget.value })} /></label>)}
        <Button size="sm" disabled={busy || !planFields.every(([key]) => values[key].trim())} onClick={() => void save()}>确认并保存测试材料</Button></div>
    </details>}
    {error && <p role="alert" className="text-12">{error}</p>}
  </section>;
}

export function AidtTestResultSheets({ feedback, gap, improvement, revision }: { feedback?: string; gap?: string; improvement?: string; revision?: number }) {
  return <><FeedbackGrid feedback={feedback} gap={gap} /><AidtWorkshopSheet code="6-3" note={revision ? `已确认 · V${revision}` : "已确认"}>
    <AidtSheetFields rows={[[feedback || !gap ? "测试发现与证据" : "真实用户证据缺口", feedback || gap]]} />
    <section><h4 className="text-13 font-semibold">当前要改进的列表</h4>
      {improvement?.trim() ? <ul className="mt-2 list-disc space-y-1 pl-5 text-14">{improvement.split(/\r?\n/u).filter(line => line.trim()).map((item, index) => <li key={index}>{item}</li>)}</ul> : <p className="mt-2 text-13 text-muted-foreground">未记录</p>}
    </section>
  </AidtWorkshopSheet></>;
}
