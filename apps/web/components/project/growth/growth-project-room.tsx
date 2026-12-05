"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
    void listAgentDirectory({ locale }).then(items => {
      if (active) setAgents(items.filter(agent => agent.readiness === "ready"));
    }).catch(() => { if (active) setAgentsError(true); });
    return () => { active = false; };
  }, [locale, readOnly, revision]);

  return (
    <section id="project-digital-room" className="flex scroll-mt-4 flex-col gap-4" aria-label={zh ? "数字人项目室" : "Digital teammate project room"} data-testid="growth-project-room">
      <div className="rounded-container border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <WorkspaceXWordmark className="h-5 w-auto" />
            <h3 className="text-16 font-semibold">{zh ? "数字人项目室" : "Digital teammate project room"}</h3>
          </div>
          {!readOnly && board && <Button asChild size="sm" variant="outline"><Link href={`/studio/board/${encodeURIComponent(board.id)}/digital-human`}>{zh ? "在同一块白板试用语音" : "Try voice on this board"}</Link></Button>}
        </div>
        {!readOnly && threads?.capabilities.includes("thread.mutate") && (
          <HandoffForm key={step} projectId={projectId} step={step} board={board} sharedBoardHref={sharedBoardHref} locale={locale}
            agents={agents} token={token} onSent={() => setRevision(value => value + 1)} />
        )}
        {!readOnly && agentsError && <p role="status" className="text-13 text-muted-foreground">{zh ? "数字人目录暂不可用。" : "The teammate directory is unavailable."}</p>}
      </div>
      <section id="project-stage-results" className="scroll-mt-4 rounded-container border border-border bg-card p-4 sm:p-5" data-testid="growth-stage-results">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-16 font-semibold">{zh ? "阶段成果与交接" : "Stage deliverables and handoffs"}</h3>
          <Button type="button" variant="ghost" size="sm" onClick={() => setRevision(value => value + 1)}>{zh ? "刷新交接" : "Refresh handoffs"}</Button>
        </div>
        {threadsError && <p role="status" className="mb-3 text-13 text-muted-foreground">{zh ? "暂时无法读取项目交接。" : "Project handoffs are unavailable."}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {GROWTH_STEPS.map(stage => (
            <details key={stage} open={stage === step ? true : undefined} className="min-w-0 rounded-container border border-border p-3" data-testid={`growth-result-${stage}`}>
              <summary className="cursor-pointer text-14 font-medium">{templates[stage].label} · {templates[stage].output}</summary>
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

function HandoffForm({ projectId, step, board, sharedBoardHref, locale, token, agents, onSent }: Omit<RoomProps, "readOnly" | "onPrepareSticky"> & {
  token: string; agents: readonly AgentDirectoryCard[]; onSent: () => void;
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
  const attempt = useRef<{
    text: string; agentId: string; file?: File; clientMessageId: string; thread?: string; attachmentId?: string;
  }>();
  const selected = agents.find(agent => agent.agentId === agentId);

  async function dispatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selected || !task.trim()) return;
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
              <option value="">{agents.length ? (zh ? "选择数字人" : "Choose a teammate") : (zh ? "暂无可用数字人" : "No teammates available")}</option>
              {agents.map(agent => <option key={agent.agentId} value={agent.agentId}>{agentDisplayName(agent, locale)} · {agent.roleLabel}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-13 font-medium">
            {zh ? "交代一件事" : "What should they work on?"}
            <textarea className={control} rows={3} required maxLength={1800} value={task} onChange={event => setTask(event.target.value)}
              placeholder={zh ? "比如，根据客服访谈草拟首响改善的验证方案，并写清还缺什么证据。" : "For example, draft a response-time experiment and name the evidence we still need."} />
          </label>
          <details className="text-13">
            <summary className="cursor-pointer font-medium">{zh ? "线下工作坊 · 附现场材料" : "In-person workshop · Attach evidence"}</summary>
            <label className="mt-2 grid gap-1 text-12 text-muted-foreground">
              {zh ? "选择已获准共享的现场照片或文件。提交后，项目成员可以在原对话中查看。" : "Choose an authorized workshop photo or document. Project teammates can open it in the conversation after you send."}
              <input ref={fileInput} className={control} type="file" accept={ATTACHMENT_MIME_ALLOWLIST.join(",")} onChange={event => setFile(event.target.files?.[0])} />
            </label>
          </details>
          {location && <p className="text-12 text-muted-foreground">{zh ? "走查位置" : "Walkthrough location"} · {location}</p>}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || !selected || !task.trim()}>{busy ? (zh ? "正在交代…" : "Sending…") : (zh ? "交给数字人 · 项目内共享" : "Assign in shared project chat")}</Button>
          {receipt && <Link href={receipt} className="text-13 text-primary underline" data-testid="growth-room-receipt">{zh ? "已收到委托 · 打开对话" : "Assignment received · Open conversation"}</Link>}
        </div>
        {failed && <p role="alert" className="text-13 text-destructive">{zh ? "未能确认委托。原样重试会续用本次发送记录。" : "Assignment could not be confirmed. Retry unchanged to resume this attempt."}</p>}
      </form>
      <div className="mt-4"><GrowthRoomTrials locale={locale} location={location} onLocation={setLocation} /></div>
    </>
  );
}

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
      const [page, artifacts] = await Promise.all([listMessages(card.id, { limit: 50 }, token), listThreadArtifacts(card.id, projectId, token)]);
      setPreview({ message: page.messages.filter(message => message.authorKind === "agent").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0], artifacts: artifacts.items });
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
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <Link href={growthHandoffChatHref(projectId, card.id)} className="text-primary underline">{zh ? "打开对话接手" : "Continue in conversation"}</Link>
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
