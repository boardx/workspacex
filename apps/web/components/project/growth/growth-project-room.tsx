"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, FileText, Mic, Send, Square, Users } from "lucide-react";
import { useAsrDraft } from "@/lib/use-asr-draft";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { WorkspaceXWordmark } from "@/components/shell/workspacex-logo";
import { useOptionalSession } from "@/components/session/session-provider";
import { agentDisplayName, listAgentDirectory, type AgentDirectoryCard } from "@/lib/agent-directory";
import type { Locale } from "@/lib/i18n/locale";
import {
  ATTACHMENT_MIME_ALLOWLIST, createMessage, createThread, listMessages, listThreadArtifacts,
  listThreads, uploadAttachment, type DurableMessage, type ListThreadArtifactsOut, type ListThreadsOut, type ThreadCard,
} from "@/lib/live-chat";
import { growthHandoffCards, growthHandoffChatHref, growthHandoffPrompt, growthHandoffTitle } from "./growth-room-records";
import { GrowthRoomTrials } from "./growth-room-trials";
import { GROWTH_STEPS, growthCopy, type GrowthStep } from "./growth-worksheet";

type RoomProps = {
  projectId: string;
  step: GrowthStep;
  board?: { id: string; title: string; href: string };
  sharedBoardHref?: string;
  locale: Locale;
  readOnly: boolean;
  onPrepareSticky?: (text: string, trigger: HTMLElement) => void;
};

const control = "w-full rounded-md border border-input bg-background px-3 py-2 text-14 text-foreground";

export function GrowthProjectRoom(props: RoomProps) {
  const session = useOptionalSession()?.session;
  if (!session?.sessionToken || !session.userId || !session.currentOrgId) return null;
  return <ProjectRoom key={JSON.stringify([props.projectId, session.currentOrgId, session.userId, session.sessionToken])} {...props} token={session.sessionToken} />;
}

function ProjectRoom({ projectId, step, board, sharedBoardHref, locale, readOnly, onPrepareSticky, token }: RoomProps & { token: string }) {
  const zh = locale === "zh-CN";
  const templates = growthCopy(locale).steps;
  const [threads, setThreads] = useState<ListThreadsOut>();
  const [agents, setAgents] = useState<readonly AgentDirectoryCard[]>([]);
  const [threadsError, setThreadsError] = useState(false);
  const [agentsError, setAgentsError] = useState(false);
  const [agentsLoading, setAgentsLoading] = useState(!readOnly);
  const [revision, setRevision] = useState(0);
  const cards = threads?.groups.flatMap(group => group.cards) ?? [];
  useEffect(() => {
    const controller = new AbortController();
    setThreadsError(false);
    void listThreads(projectId, { filter: "project" }, token, controller.signal)
      .then(result => { if (!controller.signal.aborted) setThreads(result); })
      .catch(() => { if (!controller.signal.aborted) { setThreads(undefined); setThreadsError(true); } });
    return () => controller.abort();
  }, [projectId, token, revision]);
  useEffect(() => {
    if (readOnly) return;
    let active = true;
    setAgentsError(false);
    setAgentsLoading(true);
    void listAgentDirectory({ locale }).then(items => {
      if (active) setAgents(items.filter(agent => agent.readiness === "ready"));
    }).catch(() => { if (active) setAgentsError(true); })
      .finally(() => { if (active) setAgentsLoading(false); });
    return () => { active = false; };
  }, [locale, readOnly, revision]);

  return (
    <section id="project-digital-room" className="flex scroll-mt-4 flex-col gap-4" aria-label={zh ? "数字人项目室" : "Digital teammate project room"} data-testid="growth-project-room">
      <div className="overflow-hidden rounded-container border border-border bg-card">
        <div className="border-b border-border bg-accent/40 px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Users aria-hidden className="size-4 shrink-0 text-primary" />
              <h3 className="text-16 font-semibold">{zh ? "数字人协作" : "Digital teammate"}</h3>
            </div>
            <WorkspaceXWordmark className="h-4 w-auto shrink-0" />
          </div>
          <p className="mt-1 text-12 text-muted-foreground">{zh ? "语音或文字交代，确认后组员可接手。" : "Dictate or type an assignment. Share it for the team to pick up."}</p>
        </div>
        <div className="p-4">
        {!readOnly && threads?.capabilities.includes("thread.mutate") && (
          <HandoffForm key={step} projectId={projectId} step={step} board={board} sharedBoardHref={sharedBoardHref} locale={locale}
            agents={agents} agentsLoading={agentsLoading} token={token} onSent={() => setRevision(value => value + 1)} />
        )}
        {!readOnly && board && sharedBoardHref && <details className="mt-3 text-12 text-muted-foreground">
          <summary className="cursor-pointer">{zh ? "通话选项" : "Call options"}</summary>
          <Link className="mt-2 inline-block text-primary underline" href={`/studio/board/${encodeURIComponent(board.id)}/digital-human?${new URLSearchParams({ returnTo: sharedBoardHref })}`}>{zh ? "打开实时通话" : "Open a live call"}</Link>
        </details>}
        {!threads && !threadsError && <p role="status" className="text-13 text-muted-foreground">{zh ? "正在读取项目协作权限…" : "Checking project access…"}</p>}
        {!readOnly && agentsError && <p role="status" className="text-13 text-muted-foreground">
          {zh ? "暂时无法读取数字人。" : "Teammates are unavailable."}{" "}
          <Button variant="ghost" size="sm" onClick={() => setRevision(value => value + 1)}>{zh ? "重试" : "Retry"}</Button>
        </p>}
        </div>
      </div>
      <section id="project-stage-results" className="scroll-mt-4 rounded-container border border-border bg-card p-4" data-testid="growth-stage-results">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-16 font-semibold"><FileText aria-hidden className="size-4 text-primary" />{zh ? "阶段成果与交接" : "Stage deliverables and handoffs"}</h3>
          <Button type="button" variant="ghost" size="sm" onClick={() => setRevision(value => value + 1)}>{zh ? "刷新交接" : "Refresh handoffs"}</Button>
        </div>
        {threadsError && <p role="status" className="mb-3 text-13 text-muted-foreground">{zh ? "暂时无法读取项目交接。" : "Project handoffs are unavailable."}</p>}
        <div className="grid gap-2">
          {GROWTH_STEPS.map(stage => (
            <details key={stage} open={stage === step ? true : undefined} className={`min-w-0 rounded-card border border-border p-3 ${stage === step ? "bg-accent/30" : "bg-background"}`} data-testid={`growth-result-${stage}`}>
              <summary className="cursor-pointer break-words text-13 font-medium">{templates[stage].label} · {templates[stage].output}
                {threads && <span className="ml-2 text-12 font-normal text-muted-foreground">{growthHandoffCards(cards, stage).length || ""}</span>}
              </summary>
              <p className="my-2 text-12 text-muted-foreground">{templates[stage].fields}</p>
              {threads && (growthHandoffCards(cards, stage).length > 0
                ? growthHandoffCards(cards, stage).map(card => <HandoffRecord key={card.id} card={card} projectId={projectId} token={token} locale={locale} onPrepareSticky={onPrepareSticky} />)
                : <p className="text-12 text-muted-foreground">{zh ? "这个阶段还没有共享交接。" : "No shared handoffs yet."}</p>)}
            </details>
          ))}
        </div>
      </section>
    </section>
  );
}

function HandoffForm({ projectId, step, board, sharedBoardHref, locale, token, agents, agentsLoading, onSent }: Omit<RoomProps, "readOnly" | "onPrepareSticky"> & {
  token: string; agents: readonly AgentDirectoryCard[]; agentsLoading: boolean; onSent: () => void;
}) {
  const zh = locale === "zh-CN";
  const [agentId, setAgent] = useState("");
  const [task, setTask] = useState("");
  const [file, setFile] = useState<File>();
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [receipt, setReceipt] = useState<string>();
  const fileInput = useRef<HTMLInputElement>(null);
  const taskInput = useRef<HTMLTextAreaElement>(null);
  const voice = useAsrDraft({
    sessionToken: token,
    getBaseText: () => task,
    onTranscript: (value) => setTask(value.slice(0, 1800)),
  });
  const voiceActive = voice.connecting || voice.listening || voice.stopping;
  const attempt = useRef<{
    text: string; agentId: string; file?: File; clientMessageId: string; thread?: string; attachmentId?: string;
  }>();
  const selected = agents.find(agent => agent.agentId === agentId);

  async function dispatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || voiceActive || !selected || !task.trim()) return;
    const text = growthHandoffPrompt(step, locale, task.trim(), location, board?.title, sharedBoardHref);
    const previous = attempt.current;
    const current = previous?.text === text && previous.agentId === selected.agentId && previous.file === file
      ? previous : { text, agentId: selected.agentId, file, clientMessageId: crypto.randomUUID() };
    attempt.current = current;
    setBusy(true);
    setFailed(false);
    setReceipt(undefined);
    try {
      const thread = current.thread ?? (await createThread({
        projectId, groupId: null, visibilityScope: "plenary",
        title: growthHandoffTitle(step, task.trim()),
      }, token)).threadId;
      if (!thread) throw new Error("Missing project conversation");
      current.thread = thread;
      if (current.file && !current.attachmentId) current.attachmentId = (await uploadAttachment(thread, current.file, token)).id;
      await createMessage(thread, {
        text: current.text, agentId: current.agentId, clientMessageId: current.clientMessageId,
        ...(current.attachmentId ? { attachmentIds: [current.attachmentId] } : {}),
      }, token);
      attempt.current = undefined;
      setReceipt(growthHandoffChatHref(projectId, thread, current.agentId));
      setTask("");
      setFile(undefined);
      setLocation("");
      if (fileInput.current) fileInput.current.value = "";
      onSent();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className="flex flex-col gap-3" onSubmit={dispatch}>
        <fieldset disabled={busy} className="grid gap-3">
          <label className="grid gap-1 text-13 font-medium">
            {zh ? "委托给" : "Assign to"}
            <select className={control} value={selected?.agentId ?? ""} onChange={event => setAgent(event.target.value)} data-testid="growth-room-agent">
              <option value="">{agentsLoading ? (zh ? "正在读取数字人…" : "Loading teammates…") : agents.length ? (zh ? "选择数字人" : "Choose a teammate") : (zh ? "暂无可用数字人" : "No teammates available")}</option>
              {agents.map(agent => <option key={agent.agentId} value={agent.agentId}>{agentDisplayName(agent, locale)}{agent.roleLabel ? ` · ${agent.roleLabel}` : ""}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-13 font-medium">
            {zh ? "交代一件事" : "What should they work on?"}
            <Textarea ref={taskInput} className="min-h-24 resize-y text-14" rows={3} required maxLength={1800} value={task} readOnly={voiceActive} onChange={event => setTask(event.target.value)} aria-describedby="growth-voice-help"
              placeholder={zh ? "比如，根据客服访谈草拟首响改善的验证方案，并写清还缺什么证据。" : "For example, draft a response-time experiment and name the evidence we still need."} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant={voice.listening ? "secondary" : "outline"} size="sm" disabled={voice.connecting || voice.stopping || voice.status === "unsupported"}
              data-testid="growth-room-voice" onClick={voice.listening ? voice.stop : voice.start}>
              {voice.listening ? <Square aria-hidden className="size-3" /> : <Mic aria-hidden className="size-4" />}
              {voice.connecting ? (zh ? "正在连接…" : "Connecting…") :
                voice.stopping ? (zh ? "正在完成转写…" : "Finishing transcript…") :
                voice.listening ? (zh ? `结束录音 · ${voice.elapsedSeconds}s` : `Stop recording · ${voice.elapsedSeconds}s`) :
                voice.error ? (zh ? "重试语音" : "Retry voice") : (zh ? "语音交代" : "Dictate assignment")}
            </Button>
            {voiceActive && <Button type="button" variant="ghost" size="sm" onClick={voice.cancel}>{zh ? "取消录音" : "Cancel recording"}</Button>}
          </div>
          <p id="growth-voice-help" className="text-12 text-muted-foreground" role="status">
            {voice.listening ? (zh ? "正在听。转写会出现在上方。" : "Listening. Your transcript appears above.") :
              voice.status === "unsupported" ? (zh ? "这个浏览器暂不支持采音，可以直接输入。" : "This browser cannot record. Type your assignment above.") :
              (zh ? "语音转为可编辑的文字，确认后才共享。" : "Review and edit the transcript before sharing.")}
          </p>
          {voice.error && <div role="alert" className="rounded-md border border-border bg-muted/40 p-2 text-12">
            <p>{voice.error}</p>
            <Button type="button" variant="ghost" size="sm" onClick={() => taskInput.current?.focus()}>{zh ? "继续用文字" : "Continue typing"}</Button>
          </div>}
          <details className="border-t border-border pt-2 text-13">
            <summary className="cursor-pointer font-medium">{zh ? "线下工作坊 · 附现场材料" : "In-person workshop · Attach evidence"}</summary>
            <label className="mt-2 grid gap-1 text-12 text-muted-foreground">
              {zh ? "选择已获准共享的现场照片或文件。提交后，项目成员可以在原对话中查看。" : "Choose an authorized workshop photo or document. Project teammates can open it in the conversation after you send."}
              <input ref={fileInput} className={control} type="file" accept={ATTACHMENT_MIME_ALLOWLIST.join(",")} onChange={event => setFile(event.target.files?.[0])} />
            </label>
          </details>
          {location && <p className="text-12 text-muted-foreground">{zh ? "走查位置" : "Walkthrough location"} · {location}</p>}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || voiceActive || !selected || !task.trim()}><Send aria-hidden className="size-4" />{busy ? (zh ? "正在交代…" : "Sending…") : (zh ? "交给数字人 · 项目内共享" : "Assign in shared project chat")}</Button>
          {receipt && <div role="status" className="flex items-center gap-1 text-13 text-primary">
            <Check aria-hidden className="size-4" />
            <Link href={receipt} className="underline" data-testid="growth-room-receipt">{zh ? "已共享 · 打开对话" : "Shared · Open conversation"}</Link>
          </div>}
        </div>
        {failed && <p role="alert" className="text-13 text-destructive">{zh ? "未能确认委托。原样重试会续用本次发送记录。" : "Assignment could not be confirmed. Retry unchanged to resume this attempt."}</p>}
      </form>
      <div className="mt-3"><GrowthRoomTrials locale={locale} location={location} onLocation={setLocation} /></div>
    </>
  );
}

const handoffStatus = {
  "zh-CN": { "not-started": "待开始", running: "正在处理", done: "处理完成", failed: "处理失败", paused: "已暂停", cancelled: "已取消", "awaiting-approval": "等待确认" },
  en: { "not-started": "Not started", running: "In progress", done: "Completed", failed: "Failed", paused: "Paused", cancelled: "Cancelled", "awaiting-approval": "Awaiting confirmation" },
} satisfies Record<Locale, Record<ThreadCard["status"], string>>;

function HandoffRecord({ card, projectId, token, locale, onPrepareSticky }: {
  card: ThreadCard; projectId: string; token: string; locale: Locale; onPrepareSticky?: RoomProps["onPrepareSticky"];
}) {
  const zh = locale === "zh-CN";
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<{ message?: DurableMessage; artifacts: ListThreadArtifactsOut["items"] }>();
  async function loadPreview() {
    setLoading(true);
    setFailed(false);
    try {
      const [page, artifacts] = await Promise.all([
        listMessages(card.id, { limit: 50 }, token),
        listThreadArtifacts(card.id, projectId, token).catch(() => null),
      ]);
      setPreview({ message: page.messages.filter(message => message.authorKind === "agent").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0], artifacts: artifacts?.items ?? [] });
    } catch {
      setPreview(undefined);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="mt-2 rounded-md border border-border p-2 text-13" data-testid="growth-handoff">
      <p className="break-words font-medium">{card.title.replace(/^\[G0[1-4]\] /, "")}</p>
      <p className="mt-1 text-12 text-muted-foreground">{handoffStatus[locale][card.status]}</p>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <Link href={growthHandoffChatHref(projectId, card.id, preview?.message?.agentId ?? undefined)} className="text-primary underline">{zh ? "打开对话接手" : "Continue in conversation"}</Link>
        <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={() => void loadPreview()}>{zh ? "查看回稿与版本" : "View draft and versions"}</Button>
        {onPrepareSticky && preview?.message?.text && <Button type="button" variant="outline" size="sm" onClick={event => {
          const draft = preview.message?.text.trim();
          if (draft) onPrepareSticky(draft, event.currentTarget);
        }}>{zh ? "在当前白板预览便签" : "Preview notes on the current board"}</Button>}
      </div>
      {failed && <p role="status">{zh ? "暂时无法读取回稿。" : "The draft is unavailable."}</p>}
      {preview && (
        <>
          <p className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-2 text-12">
            {preview.message?.text || (zh ? "暂未收到数字人回稿。可打开对话查看运行状态。" : "No reply yet. Open the conversation to check the run.")}
          </p>
          {preview.artifacts.length > 0 && <ul className="mt-2 list-inside list-disc break-words text-12">
            {preview.artifacts.map(item => <li key={item.artifactId}>{item.title} · {item.version === null ? (zh ? "草稿" : "Draft") : `v${item.version}`}</li>)}
          </ul>}
        </>
      )}
    </div>
  );
}
