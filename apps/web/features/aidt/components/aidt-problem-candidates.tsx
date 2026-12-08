"use client";
import * as React from "react";
import { AIDT_CANDIDATE_ACTIONS, AIDT_PROBLEM_CANDIDATE_SOURCE_FIELD } from "@repo/contracts/aidt-candidate-request";
import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { StageContent } from "@repo/contracts/aidt-stages";
import { ChatHostTextActionContext } from "@/components/chat/chat-host-panel";
import { Button } from "@/components/ui/button";

import { useAidtCandidateRequest, type AidtCandidateProvenance, type AidtCandidateTurn } from "../lib/use-aidt-candidate-request";
import { confirmAidtProblemSelection } from "../lib/aidt-guide-artifact";
import { problemReflectionMissingFields } from "../lib/aidt-problem-reflection";
import { listAidtProblems, readAidtProblemEntityDraft, updateAidtProblemEntity } from "../lib/aidt-problem-entities";
import { readAidtProblemDirections } from "../lib/aidt-problem-directions";
import { readInterviewDiscoveryCandidates } from "../lib/aidt-interview-discovery";
import { readAidtStage, saveAidtStage, type AidtSharedStage } from "../lib/live-aidt-stages";

const sourceKey = (stage: AidtSharedStage, id: string) => {
  if (!listAidtProblems(stage.content.draft).some(item => item.id === id && !item.archived)) return null;
  const draft = readAidtProblemEntityDraft(stage.content.draft, id);
  const guide = readAidtGuideMaterials(stage, 1, id);
  if (!(guide.people && guide.scene && guide.initial) && problemReflectionMissingFields(draft).length) return null;
  return JSON.stringify([stage.projectId, id, stage.revision, Object.entries(draft.fields).sort(([a], [b]) => a.localeCompare(b))]);
};

/** Optional assistance follows the student's own framing; only an explicit normal save persists edits. */
export function AidtProblemCandidates({ projectId, entityId, stage, sessionToken, messages, loading, running, onRefresh }: {
  projectId: string; entityId: string; stage: AidtSharedStage; sessionToken: string; messages: readonly AidtCandidateTurn[]; loading: boolean; running: boolean; onRefresh: () => void;
}) {
  const source = sourceKey(stage, entityId);
  const current = readAidtProblemEntityDraft(stage.content.draft, entityId);
  const missing = problemReflectionMissingFields(current);
  const action = React.useContext(ChatHostTextActionContext);
  const supplementRequest = React.useRef(false);
  const [supplementPending, setSupplementPending] = React.useState(false);
  const [supplementStatus, setSupplementStatus] = React.useState("");
  const [edit, setEdit] = React.useState<{ source: string; provenance?: AidtCandidateProvenance; direction: string; theme: string } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [status, setStatus] = React.useState("");
  const live = React.useRef(true);
  const savingRequest = React.useRef<AbortController | null>(null);
  React.useEffect(() => { live.current = true; return () => { live.current = false; savingRequest.current?.abort(); }; }, []);
  const latest = React.useRef({ source, stage }); latest.current = { source, stage };
  const [fallback, setFallback] = React.useState<{source: string; items?: string[]; error?: boolean} | null>(null);
  const localRequest = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => { localRequest.current?.abort(); localRequest.current = null; }, [source, sessionToken]);
  const useLocalModel = async (failedSource: string) => {
    if (latest.current.source !== failedSource || localRequest.current) return;
    const abort = new AbortController();
    localRequest.current = abort;
    setFallback({source: failedSource});
    try {
      const response = await fetch("/api/aidt/local-problem-candidates", {
        method: "POST", signal: abort.signal, headers: {Authorization: "Bearer " + sessionToken, "Content-Type":"application/json"},
        body: JSON.stringify({projectId, entityId, revision:stage.revision})
      });
      if (!response.ok) throw new Error("local generation failed");
      const {candidates} = await response.json();
      if (!abort.signal.aborted) setFallback({source:failedSource, items:candidates});
    } catch { if (!abort.signal.aborted) setFallback({source:failedSource, error:true}); }
    finally { if (localRequest.current === abort) localRequest.current = null; }
  };
  const materials = readAidtGuideMaterials(stage, 1, entityId);
  const controller = useAidtCandidateRequest<string>({ kind: "problem", projectId, entityId, sourceKey: source, messages, loading, running,
    onGenerationFailure: useLocalModel, enabled: !!source && !edit && !saving, disabledReason: edit ? "先保存或放弃当前独立草稿，再开始下一轮 AI 候选。" : "先用自己的话保存原始命题、选题理由和观察／抱怨／猜测来源，再请 AI 协助聚焦。",
    instruction: "请依据小组已经保存的目标用户、场景和问题，提供 3 个不同角度的可研究命题。可引用小组实际填写的选题理由和来源反思。不要替我编写选题理由、用户证据或 HMW，不宣布问题已证实。按顺序使用候选1、候选2、候选3，每项独立一行，格式为‘候选1：命题表达’，不超过 500 字。只给候选，等待我比较方向、修订和确认。\n小组材料：" + JSON.stringify({目标用户:materials.people,具体场景:materials.scene,遇到的问题:materials.initial}),
    parseReply: reply => {
      const candidates = readInterviewDiscoveryCandidates(reply);
      return candidates.length === 3 ? candidates : [];
    },
    readCurrentSource: async signal => { const { stage: saved } = await readAidtStage(projectId, 1, sessionToken, signal); return saved ? sourceKey(saved, entityId) : null; },
  });
  const readyKey = materials.people && materials.scene && materials.initial && materials.whyWorthStudying && materials.sourceUncertainty
    ? JSON.stringify([projectId, entityId, materials.people, materials.scene, materials.initial]) : null;
  const requested = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!readyKey || requested.current === readyKey || !controller.canStart || current.fields.rewrittenTheme || current.fields.roundCompletion) return;
    requested.current = readyKey;
    void controller.start();
  }, [readyKey, controller, current.fields.rewrittenTheme, current.fields.roundCompletion]);
  const needsSupplement = !source && missing.length > 0 && listAidtProblems(stage.content.draft).some(item => item.id === entityId && !item.archived);
  const canSupplement = needsSupplement && messages.some(turn => turn.role === "user")
    && !!action?.threadId && action.projectId === projectId && action.available
    && !action.occupied && !action.running && !loading && !running && !edit && !saving && !supplementPending;
  const requestSupplement = async () => {
    if (!canSupplement || !action || supplementRequest.current) return;
    supplementRequest.current = true;
    setSupplementPending(true);
    setSupplementStatus("");
    try {
      const sent = await action.sendText([
        AIDT_CANDIDATE_ACTIONS.problem,
        `当前实体：${entityId}`,
        `请根据当前对话，帮我们快速补充这些缺项：${missing.join("、")}。`,
        "逐项给出可直接复制修改的简短参考写法，保留已有内容。选题理由可以给备选观点，由我们选择。",
        "来源只能引用我们已经提供的观察或抱怨。没有来源证据时，只能给明确标为「待验证猜测」的示例，或注明未知。不要虚构经历、原话或事实。",
        "最后给出一段供我们编辑并重新发送的补充草稿。只在对话里给建议，不保存、不确认。",
      ].join("\n"));
      if (!sent) setSupplementStatus("未能发送补充请求，请查看对话状态后重试。");
    } catch {
      setSupplementStatus("未能发送补充请求，请重试。");
    } finally {
      supplementRequest.current = false;
      setSupplementPending(false);
    }
  };
  const picker = needsSupplement && !edit ? {
    ...controller,
    canStart: canSupplement,
    start: requestSupplement,
    pending: supplementPending,
    status: supplementStatus || (action?.occupied ? "请先处理输入框里的草稿或附件。" : "提供初步想法后，可请 AI 给出缺项的参考写法。"),
  } : controller;
  const adopt = (theme: string, provenance: AidtCandidateProvenance) => {
    if (!latest.current.source || provenance.sourceKey !== latest.current.source) throw new Error("AIDT_CANDIDATE_SOURCE_CHANGED");
    return save({ source: provenance.sourceKey, provenance, direction: theme.slice(0, 120), theme }, true);
  };
  const save = async (choice = edit, confirm = false) => {
    const edit = choice;
    if (!edit || saving || (!confirm && running) || edit.source !== source || !edit.direction.trim() || !edit.theme.trim()) return;
    setSaving(true); setStatus("");
    const abort = new AbortController(); savingRequest.current = abort;
    try {
      const { stage: saved } = await readAidtStage(projectId, 1, sessionToken, abort.signal);
      if (!live.current || abort.signal.aborted) return;
      if (!saved || sourceKey(saved, entityId) !== edit.source || latest.current.source !== edit.source) { setStatus("来源版本已改变，本地文字保留。请核对最新命题后再保存。"); return; }
      const directionId = edit.provenance ? "ai-" + edit.provenance.requestId : "group-" + crypto.randomUUID();
      const next = updateAidtProblemEntity(saved.content.draft, entityId, old => {
        const directions = readAidtProblemDirections(old.fields.problemDirections);
        const fields: Record<string, string> = { ...old.fields, rewrittenTheme: edit.theme.trim(), focus: edit.direction.trim(), problemDirectionId: directionId,
          problemDirections: JSON.stringify([...directions.filter(item => item.id !== directionId), { id: directionId, title: edit.direction.trim(), source: edit.provenance || (confirm && local?.items?.includes(edit.theme)) ? "ai" : "group" }]),
        };
        if (edit.provenance) fields[AIDT_PROBLEM_CANDIDATE_SOURCE_FIELD] = JSON.stringify({ rewrittenTheme: edit.theme.trim(), messageId: edit.provenance.messageId, threadId: edit.provenance.threadId, requestId: edit.provenance.requestId, kind: "ai-assisted-student-edited" });
        else delete fields[AIDT_PROBLEM_CANDIDATE_SOURCE_FIELD];
        delete fields.roundCompletion; delete fields.problemReflectionConfirmed;
        return { ...old, fields };
      });
      if ((next.fields["problemDraft:" + entityId]?.length ?? 0) > 6000) { setStatus("当前问题记录已接近容量，请先精简候选和反思；本地文字保留。"); return; }
      const draft = confirm ? await confirmAidtProblemSelection({ ...saved, content: StageContent.parse({ ...saved.content, draft: next }) }, entityId) : next;
      await saveAidtStage({ projectId, stageId: 1, expectedRevision: saved.revision, operationId: crypto.randomUUID(), content: StageContent.parse({ ...saved.content, draft }), sourceStageRevisions: saved.sourceStageRevisions }, sessionToken, abort.signal);
      if (!live.current || abort.signal.aborted) return;
      setEdit(null); setStatus(confirm ? "本步已确认" : "问题草稿已保存，尚未确认本轮。请核对方向与反思，再使用本轮确认操作。"); onRefresh();
    } catch { if (live.current && !abort.signal.aborted) setStatus("草稿未保存，文字仍保留。请核对权限或版本冲突后重试。"); }
    finally { if (live.current) setSaving(false); }
  };
  const local = fallback?.source === source ? fallback : null;
  const choices = picker.candidates.length ? picker.candidates : local?.items ?? [];
  const retry = local?.error || (readyKey && requested.current === readyKey && !local && !controller.active && !choices.length && controller.status);
  const showGenerate = !readyKey || (current.fields.rewrittenTheme && !choices.length && !local && !retry);
  if (current.fields.roundCompletion) return <p><strong>已选命题：</strong>{current.fields.rewrittenTheme}</p>;
  if ((!source && !(needsSupplement && current.fields.initial) && !canSupplement && !edit && !supplementPending && !supplementStatus)) return null;
  return <div className="space-y-3">
    {!edit && <section aria-label="聚焦本轮研究命题" className="space-y-3">
      {choices.length > 0 && <p>可以从三个角度研究。请比较后点选一个作为本轮命题。</p>}
      {choices.map((theme, index) => <article key={index} className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <p className="whitespace-pre-wrap break-words"><strong>候选命题 {index + 1}：</strong>{theme}</p>
        <Button type="button" size="sm" disabled={saving || (picker.candidates.length > 0 && picker.busy)} onClick={() => {
          if (picker.candidates.length) void picker.adopt(adopt, index);
          else if (source) void save({source, direction:theme.slice(0,120), theme:theme.slice(0,650)}, true);
        }}>选用命题 {index + 1}</Button>
      </article>)}
      {showGenerate && <Button type="button" size="sm" variant="outline" disabled={!picker.canStart} onClick={() => void picker.start()}>{picker.pending ? "整理中…" : "AI 提供命题候选"}</Button>}
      {retry ? <Button type="button" disabled={!controller.canStart} onClick={() => { setFallback(null); void controller.start(); }}>重新生成候选命题</Button>
        : local && !local.items ? <p role="status">全局模型未返回可用候选，正在使用本地模型。</p>
        : !choices.length && picker.status && <p role="status">{picker.status}</p>}
    </section>}
    {source && !edit && <Button type="button" size="sm" variant="outline" onClick={() => {
      setEdit({ source, direction: "", theme: current.fields.initial ?? "" }); setStatus("");
    }}>自拟研究命题</Button>}
    {edit && <section className="space-y-3 rounded-xl border border-border p-4" aria-label={edit.provenance ? "命题候选的可编辑草稿" : "小组自拟命题"}><p className="text-12 text-muted-foreground">{edit.provenance ? "比较候选角度，再用小组自己的话写下本轮命题。" : "用小组自己的话写下研究方向和本轮命题。"}</p>
      <label className="block text-13">本轮选择的研究方向<input className="mt-1 w-full rounded-control border border-border bg-background p-2" value={edit.direction} maxLength={120} disabled={saving} onChange={event => { const direction = event.currentTarget.value; setEdit(old => old ? { ...old, direction } : old); }} /></label>
      <label className="block text-13">学生重写命题<textarea className="mt-1 w-full rounded-control border border-border bg-background p-2" rows={3} value={edit.theme} maxLength={650} disabled={saving} onChange={event => { const theme = event.currentTarget.value; setEdit(old => old ? { ...old, theme } : old); }} /></label>
      {edit.source !== source && <p role="status" className="text-12">来源已更新，本地草稿仍保留。请先核对当前版本。</p>}
      <div className="flex gap-2"><Button variant="primary" type="button" size="sm" disabled={saving || running || edit.source !== source || !edit.direction.trim() || !edit.theme.trim()} onClick={() => void save()}>{saving ? "保存中…" : "保存本步草稿"}</Button><Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setEdit(null)}>保留已保存内容，放弃此草稿</Button></div>
    </section>}
    {status && <p role="status" className="text-12">{status}</p>}
  </div>;
}
