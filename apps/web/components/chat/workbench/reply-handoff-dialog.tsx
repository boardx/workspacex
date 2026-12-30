"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FolderOpen, MessagesSquare, Presentation } from "lucide-react";
import { projectResearchHref, withProjectId } from "@/components/project/project-links";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n/provider";
import {
  boardDraft,
  loadTargets,
  prepareTransfer,
  validTeamText,
  type Destination,
  type Scope,
  type Target,
} from "./reply-handoff-transfer";

const destinations = [
  { id: "board", label: "白板", en: "Board", icon: Presentation },
  { id: "project", label: "项目", en: "Project", icon: FolderOpen },
  { id: "team", label: "团队消息", en: "Team", icon: MessagesSquare },
] as const;

type Props = Scope & { text: string; projectId: string | null; visible: boolean };
type Step = "edit" | "review" | "busy" | "failed" | "done";

function audienceHint(destination: Destination, target: Target | undefined, zh: boolean) {
  if (destination === "board")
    return zh
      ? "新建一块独立白板，不自动分享。可在白板中邀请成员。"
      : "Create a board without sharing it. Invite others from the board.";
  if (destination === "project")
    return zh
      ? "新建白板并关联项目。内容可能作为项目证据供成员查看，白板编辑权限单独管理。"
      : "A new board will be linked to the project. Members may see the notes as project evidence. Board editing permissions stay separate.";
  if (target?.audience === "public_channel")
    return zh
      ? "公开频道中的消息可能被其他工作区成员看到。"
      : "Other workspace members may see this public channel message.";
  if (target?.audience === "private_channel")
    return zh ? "私密频道的成员可以看到这条消息。" : "Members of this private channel will see the message.";
  if (target?.audience === "direct") return zh ? "仅发送给所选私聊对象。" : "Send only to the selected person.";
  return zh
    ? "选一个已加入的频道或最近的私聊。确认前不会发送。"
    : "Choose a joined channel or recent chat. Nothing is sent until you confirm.";
}

function failureHint(stage: ReturnType<typeof prepareTransfer>["stage"], zh: boolean) {
  switch (stage) {
    case "audience":
      return zh
        ? "无法确认频道可见范围，请重新选择并核对。"
        : "Channel visibility could not be confirmed. Review the recipient again.";
    case "send":
      return zh ? "发送结果未确认。可核对会话后重试。" : "Delivery is unconfirmed. Check the conversation or retry.";
    case "create":
      return zh ? "创建结果未确认。请重试。" : "Board creation is unconfirmed. Retry to check.";
    case "write":
      return zh
        ? "已创建白板，便签写入未确认。重试会使用同一白板。"
        : "Board created. Retry saving the notes to this board.";
    case "link":
      return zh
        ? "便签已保存，项目关联未确认。请检查项目权限后重试。"
        : "Notes saved. Check project access and retry linking.";
  }
}

export default function HandoffDialog({ orgId, userId, bearer, text: initialText, projectId, visible }: Props) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const [destination, setDestination] = useState<Destination>("board");
  const [text, setText] = useState(initialText);
  const [title, setTitle] = useState(zh ? "AI 回答便签" : "Notes from AI");
  const [step, setStep] = useState<Step>("edit");
  const [targets, setTargets] = useState<Target[] | "loading" | "error">("loading");
  const [selection, setSelection] = useState("");
  const [revision, refresh] = useState(0);
  const attempt = useRef<ReturnType<typeof prepareTransfer> | null>(null);
  const previous = useRef<{
    destination: Destination;
    id: string | undefined;
    audience: Target["audience"];
    title: string;
    body: string;
  } | null>(null);
  const pending = useRef(false);
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    if (!visible || destination === "board" || step !== "edit") return;
    const controller = new AbortController();
    setTargets("loading");
    void loadTargets({ orgId, userId, bearer }, destination, zh, controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setTargets(items);
        setSelection((previous) => (items.some((i) => i.value === previous) ? previous : ""));
      })
      .catch(() => {
        if (!controller.signal.aborted) setTargets("error");
      });
    return () => controller.abort();
  }, [destination, orgId, userId, bearer, visible, step, zh, revision]);

  const busy = step === "busy";
  const success = step === "done";
  const failed = step === "failed";
  const team = destination === "team";
  const project = destination === "project";
  const target =
    destination !== "board" && Array.isArray(targets) ? targets.find((item) => item.value === selection) : undefined;
  const targetLabel = project
    ? zh
      ? "选择项目"
      : "Select project"
    : zh
      ? "选择频道或私聊"
      : "Select a channel or chat";
  const draft = team ? null : boardDraft(title, text);
  const lines = draft?.lines;
  const body = lines?.join("\n") ?? text.trim();
  const valid = Boolean(body && (destination === "board" || target) && (team ? validTeamText(body) : lines));
  const previewTitle = team ? target?.label : project ? `${target?.label} · ${title.trim()}` : title.trim();
  const noteCount = lines?.length ?? 0;
  const feedback = team
    ? validTeamText(body)
      ? ""
      : zh
        ? "消息限 1 至 10,000 个字符"
        : "Enter 1 to 10,000 characters"
    : draft?.error === "title"
      ? zh
        ? "白板名称限 1 至 200 个字符"
        : "Use 1 to 200 characters for the name"
      : draft?.error === "length"
        ? zh
          ? "每行最多 20,000 个字符"
          : "Limit each line to 20,000 characters"
        : draft?.error === "lines"
          ? zh
            ? "请输入 1 至 100 个非空行"
            : "Enter 1 to 100 non-empty lines"
          : zh
            ? `每个非空行生成一张可编辑便签，共 ${noteCount} 张`
            : `One editable note per non-empty line · ${noteCount} total`;

  const boardId = attempt.current?.boardId;
  const href =
    team && target
      ? `/workspace/messages?${new URLSearchParams({ room: target.value })}`
      : boardId
        ? withProjectId(`/studio/board/${encodeURIComponent(boardId)}`, success && project ? target?.value : null)
        : null;

  function pick(next: Destination) {
    if (next === destination) return;
    setSelection(next === "project" && projectId ? projectId : "");
    setTargets("loading");
    setDestination(next);
  }

  async function confirm() {
    if (pending.current || !valid || (step !== "review" && !failed)) return;
    pending.current = true;
    setStep("busy");
    try {
      const scope = { orgId, userId, bearer };
      // Editing then reviewing an unchanged payload must also reuse its original retry keys.
      const last = previous.current;
      if (
        !last ||
        last.destination !== destination ||
        last.id !== target?.value ||
        last.audience !== target?.audience ||
        (!team && last.title !== title.trim()) ||
        last.body !== body
      ) {
        attempt.current = null;
        previous.current = { destination, id: target?.value, audience: target?.audience, title: title.trim(), body };
      }
      if (team && target) {
        attempt.current ??= prepareTransfer(scope, { destination: "team", target, text: body });
      } else if (!team && lines) {
        attempt.current ??= prepareTransfer(scope, { destination, target: target ?? null, lines, title: title.trim() });
      }
      if (!attempt.current) throw new Error("Missing target");
      await attempt.current.run(() => active.current);
      if (active.current) setStep("done");
    } catch {
      if (active.current) setStep("failed");
    } finally {
      pending.current = false;
    }
  }

  const openDestination = href ? (
    <Button asChild variant={success ? "primary" : "outline"} className="min-h-10">
      <Link href={href} prefetch={false}>
        {team ? (zh ? "打开会话" : "Open chat") : zh ? "打开白板" : "Open board"}
      </Link>
    </Button>
  ) : null;

  return (
    <DialogContent
      className="max-h-[85dvh] gap-3 overflow-y-auto p-4 sm:max-w-lg sm:p-6 [&>*]:shrink-0"
      hideClose={busy}
      onEscapeKeyDown={(e) => {
        if (busy) e.preventDefault();
      }}
      onInteractOutside={(e) => {
        if (busy) e.preventDefault();
      }}
    >
      <DialogTitle className="pr-8">
        {step === "edit"
          ? zh
            ? "用这条回答继续协作"
            : "Collaborate on this reply"
          : success
            ? zh
              ? "已完成"
              : "Done"
            : zh
              ? "核对内容与去向"
              : "Review content and destination"}
      </DialogTitle>
      <DialogDescription className="break-words">
        {success
          ? previewTitle
          : zh
            ? "只使用下方文字，不附带对话记录或文件。"
            : "Only the text below is included. No chat history or files."}
      </DialogDescription>
      {step === "edit" ? (
        <>
          <div className="grid grid-cols-3 gap-1" role="group" aria-label={zh ? "去向" : "Destination"}>
            {destinations.map(({ id, label, en, icon: Icon }) => (
              <Button
                key={id}
                type="button"
                variant={destination === id ? "primary" : "outline"}
                className="h-auto min-h-11 min-w-0 flex-wrap gap-1 px-1"
                aria-pressed={destination === id}
                data-testid={`reply-handoff-${id}`}
                onClick={() => pick(id)}
              >
                <Icon aria-hidden className="size-4" />
                {zh ? label : en}
              </Button>
            ))}
          </div>
          {destination !== "board" &&
            (targets === "loading" ? (
              <span role="status" className="text-13">
                {zh ? "加载中…" : "Loading…"}
              </span>
            ) : targets === "error" || !targets.length ? (
              <div className="flex flex-wrap items-center gap-2 text-13" role="status">
                {targets === "error"
                  ? zh
                    ? "加载失败"
                    : "Could not load destinations"
                  : project
                    ? zh
                      ? "暂无可写入的通用项目"
                      : "No writable general projects"
                    : zh
                      ? "暂无可用频道或私聊"
                      : "No joined channels or chats"}
                <Button type="button" variant="outline" onClick={() => refresh((v) => v + 1)}>
                  {zh ? "重新加载" : "Reload"}
                </Button>
                {targets !== "error" && (
                  <Button asChild variant="outline">
                    <Link href={project ? "/projects" : "/workspace/messages"}>
                      {project ? (zh ? "查看项目" : "Projects") : zh ? "查看消息" : "Messages"}
                    </Link>
                  </Button>
                )}
              </div>
            ) : (
              <Select
                options={targets}
                value={selection}
                onValueChange={setSelection}
                aria-label={targetLabel}
                className="h-10 w-full min-w-0"
                placeholder={targetLabel}
                data-testid="reply-handoff-target"
              />
            ))}
          {!team && (
            <label className="grid gap-1 text-13">
              {zh ? "白板名称" : "Board name"}
              <Input
                data-testid="reply-handoff-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-10"
              />
            </label>
          )}
          <label className="grid min-w-0 gap-1 text-13">
            {team ? (zh ? "消息正文" : "Message") : zh ? "便签内容" : "Notes"}
            <Textarea
              data-testid="reply-handoff-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="min-h-28 resize-y text-14"
              rows={5}
            />
          </label>
          {feedback && (
            <span role="status" className="text-12 text-muted-foreground">
              {feedback}
            </span>
          )}
        </>
      ) : success ? (
        <p role="status" data-testid="reply-handoff-result" className="text-14">
          {team
            ? zh
              ? "消息已发送"
              : "Message sent"
            : project
              ? zh
                ? "便签已保存，白板已关联项目"
                : "Notes saved and board linked to the project"
              : zh
                ? "便签已保存到新白板"
                : "Notes saved to a new board"}
        </p>
      ) : (
        <div className="grid min-w-0 gap-2 break-words text-14">
          <strong>{previewTitle}</strong>
          <div
            className="max-h-[32dvh] overflow-y-auto whitespace-pre-wrap rounded-control bg-muted p-3"
            tabIndex={0}
            data-testid="reply-handoff-preview"
          >
            {body}
          </div>
          {failed && (
            <p role="alert" className="text-destructive">
              {failureHint(attempt.current?.stage ?? (team ? "send" : "create"), zh)}
            </p>
          )}
        </div>
      )}
      {!success && <p className="text-13 text-muted-foreground">{audienceHint(destination, target, zh)}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {success ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => {
                attempt.current = null;
                setStep("edit");
              }}
            >
              {zh ? "继续协作" : "Collaborate again"}
            </Button>
            {project && target && (
              <Button asChild variant="outline" className="min-h-10">
                <Link href={projectResearchHref(target.value, "whiteboard")}>{zh ? "查看项目" : "View project"}</Link>
              </Button>
            )}
            {openDestination}
          </>
        ) : step === "edit" ? (
          <>
            <DialogClose asChild>
              <Button type="button" variant="outline" className="min-h-10">
                {zh ? "取消" : "Cancel"}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="primary"
              className="min-h-10"
              data-testid="reply-handoff-review"
              disabled={!valid}
              onClick={() => setStep("review")}
            >
              {zh ? "核对内容" : "Review"}
            </Button>
          </>
        ) : (
          <>
            {failed && openDestination}
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              disabled={busy}
              onClick={() => setStep("edit")}
            >
              {zh ? "返回编辑" : "Edit"}
            </Button>
            <Button
              type="button"
              variant="primary"
              className="min-h-10"
              data-testid="reply-handoff-confirm"
              disabled={busy || !valid || (failed && attempt.current?.stage === "audience")}
              onClick={() => void confirm()}
            >
              {busy
                ? zh
                  ? "正在处理…"
                  : "Working…"
                : failed
                  ? zh
                    ? "重试"
                    : "Retry"
                  : team
                    ? zh
                      ? "确认发送"
                      : "Send message"
                    : project
                      ? zh
                        ? "创建并关联项目"
                        : "Create and link"
                      : zh
                        ? "创建白板"
                        : "Create board"}
            </Button>
          </>
        )}
      </div>
    </DialogContent>
  );
}
