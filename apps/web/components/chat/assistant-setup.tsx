"use client";

import { useState } from "react";
import { Bot, Check, Copy, Loader2, RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { OfficialOfferState } from "./chat-task-workbench-capability-picker";

/** Shown in the composer while the actual selectable catalog is empty. The server still owns automatic routing. */
export function AssistantSetup({
  official,
  admin,
  organization,
  refresh,
}: {
  official: OfficialOfferState;
  admin: boolean;
  organization: string;
  refresh?: (() => void) | undefined;
}) {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const { offer, enabling, progress, resultCards, errorKey } = official;
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState<"idle" | "copied" | "manual">("idle");
  const request = zh
    ? `请帮忙检查 WorkSpaceX「${organization}」的 AI 助手。当前没有可选助手，请在组织管理中启用并发布一个可用的助手。`
    : `Please check AI assistants in WorkSpaceX (${organization}). There are no selectable assistants. Please enable and publish one in organization settings.`;
  const canEnable = admin && offer?.canEnable && offer.pending.length > 0;
  const checking = resultCards !== null && resultCards !== undefined;
  const title = zh ? "为组织启用官方助手" : "Enable official assistants";
  const step = progress && progress.labelKey ? t(progress.labelKey) : t("chatPicker.enabling");
  return (
    <div
      data-testid="copilotkit-v2-no-agents-hint"
      className="mx-1 flex flex-col gap-1 rounded-xl bg-muted px-3 py-2 text-12 text-card-foreground"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span role="status" className="inline-flex min-w-0 flex-1 items-center gap-1.5 [flex-basis:13rem]">
          {enabling ? (
            <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Bot className="size-4 shrink-0" aria-hidden />
          )}
          {enabling
            ? step + (progress ? ` · ${progress.step}/${progress.total}` : "")
            : checking
              ? zh
                ? "已请求启用，正在等待助手出现在列表中。"
                : "Activation requested. Waiting for the assistant list to update."
              : admin
                ? zh
                  ? "还没有可选助手，先写下你的问题。"
                  : "No assistants to select yet. You can still draft a question."
                : zh
                  ? "暂无可选助手，可以请组织管理员启用。"
                  : "Ask an administrator to enable an assistant."}
        </span>
        {canEnable && offer && !checking && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button type="button" variant="primary" size="sm" disabled={enabling} data-testid="first-ai-setup">
                {zh ? "启用助手" : "Set up AI"}
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md overflow-y-auto">
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {zh
                  ? `将为「${organization}」的成员导入以下助手及所需的技能与工作流。不会发送当前草稿。`
                  : `Import these assistants, skills and workflows for members of ${organization}. Your draft will stay unsent.`}
              </DialogDescription>
              <ul className="grid gap-2 rounded-xl bg-muted p-3 text-13">
                {offer.pending.map((role) => (
                  <li className="flex min-w-0 items-center gap-2 break-words" key={role.roleRef}>
                    <Check className="size-4 shrink-0 text-primary" aria-hidden />
                    {role.name}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" type="button" onClick={() => setOpen(false)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="primary"
                  type="button"
                  disabled={enabling}
                  data-testid="first-ai-confirm"
                  onClick={() => {
                    setOpen(false);
                    official.enable();
                  }}
                >
                  {zh ? `确认启用 ${offer.pending.length} 位助手` : `Enable assistants (${offer.pending.length})`}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
        {!admin && (
          <Button
            size="sm"
            variant="outline"
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(request);
                setCopy("copied");
              } catch {
                setCopy("manual");
              }
            }}
          >
            <Copy className="size-3.5" aria-hidden />
            {copy === "copied" ? (zh ? "已复制" : "Copied") : zh ? "复制申请" : "Copy request"}
          </Button>
        )}
        {refresh && (
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={enabling}
            data-testid="first-ai-refresh"
            onClick={() => {
              refresh();
              if (admin) official.retryOffer?.();
            }}
          >
            <RefreshCw className="size-3.5" aria-hidden />
            {zh ? "重新检查" : "Check again"}
          </Button>
        )}
      </div>
      {copy === "manual" && (
        <p className="select-all" role="status">
          {request}
        </p>
      )}
      {errorKey && (
        <p role="alert" className="text-destructive">
          {t(errorKey)}
        </p>
      )}
      {admin && official.offerFailed && (
        <p role="alert">
          {zh ? "暂时无法读取可启用的助手，请重新检查。" : "Could not load available assistants. Check again."}
        </p>
      )}
      {admin && !enabling && (
        <a
          href="/org-admin/agent?screen=manage"
          target="_blank"
          rel="noreferrer noopener"
          className="self-start py-1 text-muted-foreground underline underline-offset-2"
        >
          {zh ? "在新标签页管理组织助手" : "Manage assistants in a new tab"}
        </a>
      )}
    </div>
  );
}
