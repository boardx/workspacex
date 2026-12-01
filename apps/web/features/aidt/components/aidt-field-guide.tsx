"use client";

import * as React from "react";
import { ArrowRight, Check, Pencil } from "lucide-react";
import { AIDT_GUIDE_FIELDS, AIDT_GUIDE_HANDOFF, parseAidtStoryboard, type AidtGuideCommand, type AidtGuideField, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { PROBLEM_SOURCE_OPTIONS } from "@repo/contracts/aidt-workshop/aidt-problem-reflection";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api-client";
import { requestAidtGuide, type AidtGuideScope } from "../lib/live-aidt-guide";

type Props = AidtGuideScope & {
  readOnly: boolean;
  artifactRevision?: number;
  onArtifactChanged: () => void;
  onProgressChanged?: () => void;
};

type Edit = { field: AidtGuideField; revision: number; value: string };

export function AidtFieldGuide(props: Props) {
  const { projectId, stageId, entityId, sessionToken } = props;
  return <GuideSession key={JSON.stringify([projectId, stageId, entityId, sessionToken])} {...props} />;
}

function GuideSession({ projectId, stageId, entityId, sessionToken, readOnly, artifactRevision, onArtifactChanged, onProgressChanged }: Props) {
  const scope = React.useMemo(() => ({ projectId, stageId, entityId, sessionToken }), [projectId, stageId, entityId, sessionToken]);
  const [state, setState] = React.useState<AidtGuideState>();
  const [edit, setEdit] = React.useState<Edit>();
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [retry, reload] = React.useReducer((n: number) => n + 1, 0);
  const write = React.useRef<AbortController | null>(null);
  const pending = React.useRef<AidtGuideCommand | null>(null);
  const labelId = React.useId();
  const inputId = React.useId();
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const fields: readonly AidtGuideField[] = AIDT_GUIDE_FIELDS[stageId];
  const field = edit?.field ?? state?.currentField;
  const reviewing = !!state?.proposal && !edit;
  const draftValue = edit?.value ?? state?.suggestedValue ?? "";
  const sourceLabels = field?.id === "problemSources" ? draftValue.split(/[、,，;；／/\n]+/u).map(value => value.trim()) : [];
  const sourceSelected = (option: typeof PROBLEM_SOURCE_OPTIONS[number]) => sourceLabels.includes(option.label) || sourceLabels.includes(option.value);
  const latestRead = React.useRef<AbortController | null>(null);

  React.useEffect(() => () => write.current?.abort(), []);
  React.useEffect(() => {
    const controller = new AbortController();
    latestRead.current = controller;
    setLoading(true);
    void requestAidtGuide(scope, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setState(result);
        setError("");
      }
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(guideError(cause, "暂时无法读取本步进度。"));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [scope, retry, artifactRevision]);

  function changeField(selected: AidtGuideField, value: string) {
    if (!state || readOnly || busy) return;
    setEdit({ field: selected, revision: state.revision, value });
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function submit(action: "propose" | "confirm") {
    if (!field || !state || loading || write.current || readOnly) return;
    const value = draftValue.trim();
    if (action === "propose" && (!value || (edit && edit.revision !== state.revision))) return;
    if (stageId === 5 && field.id === "storyboard" && !parseAidtStoryboard(action === "propose" ? value : state.proposal?.value)) {
      setError("请逐行填写九格情节。使用编号时请按 1 至 9 排列。");
      return;
    }
    const old = pending.current;
    const repeated = old?.action === action && old.expectedRevision === state.revision && old.fieldId === field.id
      && (old.action === "confirm" || old.value === value);
    const op = { operationId: repeated ? old.operationId : crypto.randomUUID(), expectedRevision: state.revision, fieldId: field.id };
    const command: AidtGuideCommand = action === "confirm" ? { ...op, action } : { ...op, action, value };
    const controller = new AbortController();
    write.current = controller;
    pending.current = command;
    latestRead.current?.abort();
    setBusy(true);
    setError("");
    try {
      const result = await requestAidtGuide(scope, controller.signal, command);
      if (!controller.signal.aborted) {
        pending.current = null;
        setState(result);
        setEdit(undefined);
        if (result.artifactRevision !== state.artifactRevision) onArtifactChanged();
        onProgressChanged?.();
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(guideError(cause, "提交结果尚未核实，可以重试或重新读取。"));
        if (cause instanceof ApiError && cause.status === 409) reload();
      }
    } finally {
      if (!controller.signal.aborted) { setBusy(false); write.current = null; }
    }
  }

  const confirmed = fields.filter(item => !!state?.confirmed[item.id]);
  const stale = edit && edit.revision !== state?.revision;
  return <section aria-labelledby={labelId} data-testid="aidt-field-guide" aria-busy={busy}
    className="mx-auto my-3 w-full max-w-3xl rounded-container border border-border bg-card p-4 text-card-foreground sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={labelId} className="text-14 font-semibold">{reviewing ? "请核对这一项" : field ? "当前要确认的信息" : "本步信息"}</h2>
      {confirmed.length > 0 && <span className="text-12 text-muted-foreground">已确认 {confirmed.length} 项</span>}
    </div>
    {error && <div role="alert" className="mt-2 text-13">{error} <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={reload}>重新读取</Button></div>}
    {!state && loading && <p role="status" className="mt-2 text-13">正在读取小组进度…</p>}
    {field && state && <div className="mt-3 space-y-2">
      <label htmlFor={!reviewing && !readOnly ? inputId : undefined} className="block font-semibold">{field.label}</label>
      <p className="text-13 text-muted-foreground">{field.prompt}</p>
      {reviewing ? <>
        <blockquote className="whitespace-pre-wrap break-words border-l-2 border-border pl-3 text-14" data-testid="aidt-guide-proposal">{state.proposal?.value}</blockquote>
        {!readOnly && <div className="flex gap-2">
          <Button type="button" size="sm" disabled={busy || loading} onClick={() => void submit("confirm")}>确认并继续<ArrowRight aria-hidden className="size-4" /></Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy || loading} onClick={() => changeField(field, state.proposal!.value)}>修改</Button>
        </div>}
      </> : readOnly ? <p className="text-13 text-muted-foreground">等待小组编辑者填写。</p> : <>
        {stageId === 1 && field.id === "problemSources" && <div role="group" aria-label="选择问题来源，可多选" className="flex flex-wrap gap-2">
          {PROBLEM_SOURCE_OPTIONS.map(option => {
            const selected = sourceSelected(option);
            return <Button key={option.value} type="button" size="sm" variant={selected ? "primary" : "outline"} aria-pressed={selected}
              disabled={busy || loading || !!stale} onClick={() => {
                const next = PROBLEM_SOURCE_OPTIONS.filter(item => item.value === option.value ? !selected : sourceSelected(item));
                changeField(field, next.map(item => item.label).join("、"));
              }}>{option.label}</Button>;
          })}
        </div>}
        <Textarea id={inputId} ref={inputRef} rows={field.id === "storyboard" ? 9 : 2} maxLength={field.maxLength} value={draftValue}
          disabled={busy} onChange={event => setEdit({ field, revision: edit?.revision ?? state.revision, value: event.target.value })} />
        {stale && <p role="status" className="text-13">小组记录已更新。<Button type="button" variant="ghost" size="sm" onClick={() => setEdit(undefined)}>查看最新记录</Button></p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" disabled={busy || loading || !draftValue.trim() || !!stale} onClick={() => void submit("propose")}>提交本项</Button>
          {edit && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setEdit(undefined)}>取消修改</Button>}
        </div>
      </>}
    </div>}
    {state && !field && <p role="status" className="mt-3 text-14">{state.waitingFor ?? AIDT_GUIDE_HANDOFF[stageId]}</p>}
    {confirmed.length > 0 && state && <details className="mt-3 border-t border-border pt-2 text-13">
      <summary className="cursor-pointer text-muted-foreground">查看已确认的信息</summary>
      <dl className="mt-2 space-y-3">{confirmed.map(item => <div key={item.id}>
        <dt className="flex items-center gap-1 font-medium"><Check aria-hidden className="size-3.5" />{item.label}</dt>
        <dd className="whitespace-pre-wrap break-words">{state.confirmed[item.id]}</dd>
        {!readOnly && <Button type="button" size="sm" variant="ghost" aria-label={`修改${item.label}`}
          disabled={busy || loading || !!state.proposal} onClick={() => changeField(item, state.confirmed[item.id]!)}><Pencil aria-hidden className="size-3" />修改</Button>}
      </div>)}</dl>
    </details>}
  </section>;
}

function guideError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 403) return "当前账号没有本步操作权限。";
    if (error.status === 409) return "请核对小组最新进度和前序成果，再提交本项。";
    if (error.status === 404) return "当前工作坊中的这份材料已不可用。";
    if (error.status === 400 || error.status === 422) return "这项内容暂时无法保存。请修改后按本项提示重新提交。";
  }
  return fallback;
}
