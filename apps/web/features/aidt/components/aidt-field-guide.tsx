"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUp, Check, Loader2 } from "lucide-react";
import { AIDT_GUIDE_FIELDS, aidtObservationGuideField, aidtGuideDisplayValue, type AidtGuideCommand, type AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { Button } from "@/components/ui/button";
import { chatComposerAction, chatComposerInput, chatComposerSurface } from "@/components/chat/chat-composer-style";
import { ApiError } from "@/lib/api-client";
import { requestAidtGuide, type AidtGuideScope } from "../lib/live-aidt-guide";
import { AIDT_STEPS } from "../lib/project-aidt";
import { isAidtArtifactConfirmation } from "../lib/aidt-guide-confirmation";

import { AidtInterviewQuestionList } from "./aidt-interview-guide-export";
import { useAidtInterviewMaterialChat, type AidtInterviewMaterialChatOptions } from "./use-aidt-interview-material-chat";

type Props = AidtGuideScope & {
  readOnly: boolean;
  interviewMaterials?: AidtInterviewMaterialChatOptions;
  artifactRevision?: number;
  artifactConfirmed?: boolean;
  testMaterialsConfirmed?: boolean;
  onConfirmTestMaterials?: (state: AidtGuideState, signal: AbortSignal) => Promise<void>;
  verificationConfirmed?: boolean;
  onConfirmVerification?: (state: AidtGuideState, signal: AbortSignal) => Promise<void>;
  workshopHref?: string;
  entityTitle?: string;
  expectedOutput?: string;
  onGenerate?: (state: AidtGuideState, signal: AbortSignal) => Promise<void>;
  onArtifactChanged: (write?: { before: number; after: number }) => void;
  onProgressChanged?: () => void;
};

const outputNames = { 1: "问题方向卡", 2: "发现卡", 3: "定义卡", 4: "点子描述单", 5: "原型展示板", 6: "测试迭代记录", 7: "小组研究报告" } as const;

export function AidtFieldGuide(props: Props) {
  const { projectId, stageId, entityId, sessionToken } = props;
  return <GuideSession key={JSON.stringify([projectId, stageId, entityId, sessionToken])} {...props} />;
}

function GuideSession({ projectId, stageId, entityId, sessionToken, readOnly, artifactRevision, artifactConfirmed,
  entityTitle, expectedOutput, interviewMaterials, onGenerate, onArtifactChanged, onProgressChanged,
  verificationConfirmed, onConfirmVerification, workshopHref, testMaterialsConfirmed, onConfirmTestMaterials }: Props) {
  const scope = React.useMemo(() => ({ projectId, stageId, entityId, sessionToken }), [projectId, stageId, entityId, sessionToken]);
  const materials = useAidtInterviewMaterialChat(interviewMaterials);
  const [state, setState] = React.useState<AidtGuideState>();
  const [draft, setDraft] = React.useState("");
  const [error, setError] = React.useState("");
  const [reading, setReading] = React.useState(true);
  const [busy, setBusy] = React.useState<"message" | "generate" | "verification" | "materials" | null>(null);
  const [retry, reload] = React.useReducer((n: number) => n + 1, 0);
  const operation = React.useRef<AbortController | null>(null);
  const lastCommand = React.useRef<Extract<AidtGuideCommand, { action: "message" }> | null>(null);
  const latestRead = React.useRef<AbortController | null>(null);
  const scrollArea = React.useRef<HTMLDivElement>(null);
  const follow = React.useRef(true);
  const heading = React.useId();
  const step = AIDT_STEPS.find(item => item.id === stageId);
  const output = expectedOutput || outputNames[stageId];
  const exchanges = state?.exchanges;
  const restoredArtifact = artifactConfirmed && !exchanges?.length;
  const lastReply = exchanges?.at(-1)?.assistant.trim();
  const needsPrompt = state?.currentField && lastReply && !state.proposal && !state.waitingFor
    && !lastReply.includes(state.currentField.prompt);
  const interview = stageId === 2;
  const outline = interview && state?.currentField?.id === "interviewQuestions";
  const activity = materials.observation ? "观察计划" : "访谈提纲";
  const introduction = materials.observation
    ? "先说你想观察谁、想弄清什么。我们一起确定观察重点。去现场后，把实际看到的行为记下来，回到这里提交记录、核对出处，整理出观察发现卡。"
    : "先说你想访谈谁、想弄清什么。我会和你一起拟问题。确认提纲后，带着问题做访谈，再回到这里提交真实记录、核对原话，整理出发现卡。";
  const outlineReminder = outline && !restoredArtifact && !!exchanges?.length && (state.proposal?.fieldId === "interviewQuestions"
    ? (!lastReply?.includes(state.proposal.value) || !lastReply.includes("回复")) && `待核对的${activity}：\n${state.proposal.value}\n可以直接告诉我怎么改，或回复“确认${activity}”。`
    : !lastReply?.includes(state.currentField!.prompt) && state.currentField!.prompt);
  const ready = state?.phase === "ready" && !state.waitingFor;
  const pendingTestMaterials = stageId === 6 && Boolean(onConfirmTestMaterials) && !testMaterialsConfirmed
    && ["testGoal", "testTask", "testQuestions", "testObservation"].every(field => Boolean(state?.confirmed[field]?.trim()));
  const pendingVerification = stageId === 5 && Boolean(onConfirmVerification) && !verificationConfirmed;

  React.useEffect(() => {
    const refresh = () => { if (!operation.current) reload(); };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      operation.current?.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, []);
  React.useEffect(() => {
    const controller = new AbortController();
    latestRead.current = controller;
    setReading(true);
    void requestAidtGuide(scope, controller.signal).then(result => {
      if (!controller.signal.aborted) { setState(result); setError(""); }
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setState(undefined);
        setError(guideError(cause, "暂时无法读取这张卡片的对话。"));
      }
    }).finally(() => { if (!controller.signal.aborted) setReading(false); });
    return () => controller.abort();
  }, [scope, retry, artifactRevision]);
  React.useEffect(() => {
    const area = scrollArea.current;
    if (area && follow.current) area.scrollTop = area.scrollHeight;
  }, [state, busy, error, materials.prompt, artifactRevision]);

  async function submit(action: "message" | "generate" | "verification" | "materials") {
    if (!state || operation.current || materials.busy || readOnly) return;
    const value = draft.trim();
    if (action === "message" && !value) return;
    const typedMaterials = action === "message" && /^(?:确认测试材料|确认)[。！!]?$/u.test(value);
    if (typedMaterials && pendingTestMaterials) action = "materials";
    if (action === "materials" && (!pendingTestMaterials || !onConfirmTestMaterials || reading || (value && !typedMaterials))) return;
    const typedVerification = action === "message" && /^(?:确认验证问题|确认)[。！!]?$/u.test(value);
    if (typedVerification && pendingVerification && ready) action = "verification";
    if (action === "verification" && (!pendingVerification || !onConfirmVerification || !ready || reading || (value && !typedVerification))) return;
    const typedConfirmation = action === "message" && isAidtArtifactConfirmation(value, output);
    if (typedConfirmation && ready && !artifactConfirmed) action = "generate";
    if (action === "generate" && (pendingTestMaterials || pendingVerification || (!typedConfirmation && reading) || !onGenerate || !ready || (value && !typedConfirmation) || artifactConfirmed)) return;
    const controller = new AbortController();
    operation.current = controller;
    latestRead.current?.abort();
    setReading(false);
    follow.current = true;
    setBusy(action);
    setError("");
    try {
      if (action === "materials" && onConfirmTestMaterials) {
        await onConfirmTestMaterials(state, controller.signal);
        if (!controller.signal.aborted) { setDraft(""); lastCommand.current = null; onArtifactChanged(); }
      } else if (action === "verification" && onConfirmVerification) {
        await onConfirmVerification(state, controller.signal);
        if (!controller.signal.aborted) { setDraft(""); lastCommand.current = null; onArtifactChanged(); }
      } else if (action === "generate" && onGenerate) {
        await onGenerate(state, controller.signal);
        if (!controller.signal.aborted) { setDraft(""); onArtifactChanged(); }
      } else {
        if (interviewMaterials && !outline && await materials.handleMessage(value)) {
          if (!controller.signal.aborted) { setDraft(""); lastCommand.current = null; reload(); }
          return;
        }
        if (value.length > 2000) {
          setError("这条消息超过了 2000 字。可以分几次发送，较长的现场记录可以作为原件附上。");
          return;
        }
        // Replay an uncertain delivery even if a background read has advanced the revision.
        const previous = lastCommand.current;
        const command = previous?.value === value ? previous
          : { action: "message" as const, value, expectedRevision: state.revision, ...(interview && { expectedArtifactRevision: state.artifactRevision }), operationId: crypto.randomUUID() };
        lastCommand.current = command;
        const result = await requestAidtGuide(scope, controller.signal, command);
        if (controller.signal.aborted) return;
        latestRead.current?.abort();
        setReading(false);
        setState(result);
        setDraft("");
        lastCommand.current = null;
        if (result.artifactRevision !== state.artifactRevision) {
          onArtifactChanged({ before: state.artifactRevision, after: result.artifactRevision });
        } else {
          onProgressChanged?.();
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError((action === "generate" || action === "verification" || action === "materials" || interviewMaterials && !(cause instanceof ApiError)) && cause instanceof Error ? cause.message : guideError(cause, "暂未收到回复。可以重试这条消息，或重新读取对话。"));
        if (cause instanceof ApiError && cause.reasonCode === "AIDT_STAGE_READONLY") {
          lastCommand.current = null;
          setState(undefined);
          try {
            const current = await requestAidtGuide(scope, controller.signal);
            if (!controller.signal.aborted) { setState(current); onArtifactChanged(); }
          } catch {
            if (!controller.signal.aborted) setState(undefined);
          }
        } else if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) setState(undefined);
        if (cause instanceof ApiError && cause.status === 409) {
          lastCommand.current = null;
          reload();
        }
      }
    } finally {
      if (!controller.signal.aborted) { operation.current = null; setBusy(null); }
    }
  }

  return <section aria-labelledby={heading} data-testid="aidt-field-guide" className="flex h-full min-h-0 flex-col">
    <div ref={scrollArea} className="min-h-0 flex-1 overflow-y-auto" onScroll={event => {
      const area = event.currentTarget;
      follow.current = area.scrollHeight - area.scrollTop - area.clientHeight < 64;
    }}>
      <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-5 sm:px-6" data-testid="aidt-guide-transcript">
        <header className="space-y-2">
          <h2 id={heading} className="text-16 font-semibold">{entityTitle || step?.title || "总结归档"}</h2>
          <p className="text-14 leading-relaxed">{interview ? introduction : step?.summary ?? "回顾前六步已经确认的成果，梳理团队分工、实施进展和研究证据。"}</p>
          <p className="text-13 text-muted-foreground">{artifactConfirmed ? "已保存的成果可以在产物面板查看。" : "确认后生成" + output + "。"}</p>
        </header>
        {state && <>
          {exchanges?.map((exchange, index) => <div key={index} className="space-y-4">
            <p aria-label="你的消息" className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-muted px-4 py-2 text-14">{exchange.student}</p>
            <p aria-label="引导回复" className="whitespace-pre-wrap break-words text-14 leading-relaxed">{exchange.assistant}</p>
          </div>)}
          {!restoredArtifact && !exchanges?.length && !state.waitingFor && (state.proposal ?
            <p className="whitespace-pre-wrap text-14">上次讨论到{state.currentField?.label}。你们留下了「{state.proposal.value}」。这句话准确吗？可以直接告诉我怎么改。</p>
            : state.currentField && <div className="space-y-1 text-14"><p>{state.currentField.prompt}</p>
              {state.suggestedValue && <p className="whitespace-pre-wrap text-muted-foreground">已有记录写的是「{state.suggestedValue}」。你也可以补充或更正。</p>}</div>)}
          {outlineReminder && <p className="whitespace-pre-wrap text-14">{outlineReminder}</p>}
          {!outline && needsPrompt && <p className="text-14 leading-relaxed">{state.currentField?.prompt}</p>}
          {interview && state.confirmed.interviewQuestions && <details className="rounded-lg border border-border px-4 py-3 text-13" data-testid="aidt-approved-outline">
            <summary className="cursor-pointer font-medium">已确认的{activity}</summary>
            <div className="pt-3"><AidtInterviewQuestionList adopted={state.confirmed.interviewQuestions} observation={materials.observation} /></div>
          </details>}
          {!outline && materials.transcript}
          {!restoredArtifact && state.waitingFor && !materials.prompt && <p role="status" className="text-14">{state.waitingFor}</p>}
          {(ready || pendingTestMaterials || (!exchanges?.length && Object.keys(state.confirmed).length > 0)) &&
            <details key={ready ? "ready" : "restored"} open={ready || pendingTestMaterials || undefined} className="rounded-lg border border-border px-4 py-3 text-13">
              <summary className="cursor-pointer font-medium">{ready ? "核对本次整理的内容" : "已保存的讨论要点"}</summary>
              <dl className="mt-3 space-y-2">{AIDT_GUIDE_FIELDS[stageId].filter(field => state.confirmed[field.id] && field.id !== "interviewQuestions").map(field =>
                <div key={field.id}><dt className="text-muted-foreground">{materials.observation ? aidtObservationGuideField(field).label : field.label}</dt><dd className="whitespace-pre-wrap break-words">{aidtGuideDisplayValue(field.id, state.confirmed[field.id]!)}</dd></div>)}</dl>
            </details>}
          {pendingTestMaterials && !readOnly && <p role="status" className="text-14">核对上面的测试任务、问题和观察计划后，在输入框回复“确认测试材料”。这些是计划，尚不代表已经完成测试。</p>}
          {stageId === 5 && verificationConfirmed && workshopHref && <div className="space-y-2 text-14">
            <p>验证问题已确认。接下来保存并确认文字设计，再制作并核对实际原型图片。</p>
            <Link href={workshopHref} className="text-primary underline">继续制作原型</Link>
          </div>}
          {pendingVerification && ready && !readOnly ? <p role="status" className="text-14">核对上面的验证目标后，在输入框回复“确认验证问题”，也可以继续补充或修改。</p>
            : artifactConfirmed ? <p role="status" className="flex items-center gap-2 text-13"><Check aria-hidden className="size-4" />已生成{output}</p>
            : ready && !pendingTestMaterials && onGenerate && !readOnly && <div className="space-y-3">
              <p role="status" className="text-14">核对上面的内容后，在输入框回复“确认生成{output}”，也可以告诉我哪里要改。</p>
              {!interview && <Button type="button" variant="primary" data-testid="aidt-guide-confirm" disabled={Boolean(busy) || reading || Boolean(draft.trim())}
                onClick={() => void submit("generate")}>{busy === "generate" ? "正在生成…" : "确认并生成" + output}</Button>}
            </div>}
        </>}
        {!state && reading && <p role="status" className="text-13 text-muted-foreground">正在读取这张卡片的对话…</p>}
        {busy === "message" && <div role="status" className="space-y-3"><p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-muted px-4 py-2 text-14">{draft}</p><p className="text-13 text-muted-foreground">正在整理你的消息…</p></div>}
        {error && <div role="alert" className="text-13">{error} <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={reload}>重新读取</Button></div>}
      </div>
    </div>
    {!readOnly && state && <form aria-label="卡片对话" onSubmit={event => { event.preventDefault(); void submit("message"); }} className="mx-auto w-full max-w-3xl px-4 pb-3 pt-2 sm:px-6">
      {!outline && materials.composerTools}
      <div className={chatComposerSurface + " flex items-end gap-2 p-2 focus-within:ring-1 focus-within:ring-ring"}>
        <textarea aria-label="消息内容" data-testid="copilotkit-v2-input" placeholder="回答、提问或补充你的想法…" rows={2} maxLength={interviewMaterials ? undefined : 2000}
          className={chatComposerInput + " flex-1"} value={busy === "message" ? "" : draft} readOnly={Boolean(busy) || materials.busy}
          onChange={event => setDraft(event.target.value)} onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
              event.preventDefault(); void submit("message");
            }
          }} />
        <Button type="submit" aria-label="发送消息" data-testid="copilotkit-v2-send" variant="primary" size="icon" className={chatComposerAction}
          disabled={Boolean(busy) || materials.busy || !draft.trim()}>{busy === "message" ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <ArrowUp aria-hidden className="size-4" />}</Button>
      </div>
    </form>}
  </section>;
}

function guideError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 402) return "当前可用额度不足，恢复额度后可以重发这条消息。";
    if (error.reasonCode === "AIDT_STAGE_SOURCE_STALE") return "上一步的成果已有新版本，请回到步骤目录核对引用。";
    if (error.reasonCode === "AIDT_STAGE_PREREQUISITE") return "请先完成前序步骤的成果确认，再回到这张卡片。";
    if (error.reasonCode === "AIDT_STAGE_READONLY") return "当前步骤暂不能提交。请核对原件的读取权限、共享授权和摘录校对状态；项目或组织已归档、冻结时也会暂停写入。";
    if (error.status === 403) return "当前账号没有这张卡片的操作权限。";
    if (error.status === 409) return "小组进度已变化。请核对最新对话后重试。";
    if (error.status === 404) return "这张卡片已不可用。";
    if (error.status === 400 || error.status === 422) return "这条消息暂时无法保存。请核对内容后重试。";
  }
  return fallback;
}
