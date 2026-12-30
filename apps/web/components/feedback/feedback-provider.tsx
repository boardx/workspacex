"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import Link from "next/link";
import { useOptionalSession } from "@/components/session/session-provider";
import type { FeedbackTarget } from "@/lib/live-feedback";
import { FeedbackDialog } from "./feedback-dialog";
import { FloatingFeedbackButton } from "./floating-feedback-button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/**
 * FB-2 —— 根布局提供唯一的反馈弹层。独立渲染的壳层与预览页仍可自行提供上下文。
 *
 * ## 为什么是一个 context 而不是「每个按钮自带一个弹层」
 *
 * 反馈入口有三处（导航图标栏 / <md 顶栏 / chat 里每个 agent·skill 一个按钮），
 * 而 chat 那一处的数量随线程内容变化——每个按钮自带弹层意味着一个线程里可能挂着
 * 十几个隐藏的 dialog 节点，且「同时打开两个」变成一个需要防的状态。
 * 一个实例 + 一个 `openFeedback(target, label)` 让入口数量与弹层数量脱钩。
 *
 * ## 为什么 `useFeedback()` 在没有 Provider 时**抛错**而不是返回 no-op
 *
 * 返回 no-op 会让「按钮在，点了什么都不发生」变成一个可能的产品状态——
 * 而本束第一条纪律就是不许留那种按钮。抛错让它在开发期第一次点击时就炸。
 * 需要「可能没有 Provider」的调用点用 `useOptionalFeedback()`，那是显式的选择。
 */

export interface FeedbackOpenRequest {
  readonly target: FeedbackTarget;
  /** 目标的显示名。产品级传 null；agent/skill 传当时看到的名字，弹层原样显示 */
  readonly targetLabel: string | null;
  /** Explicit triage entry only; all existing entries retain mine. */
  readonly afterSubmit?: "inbox";
  readonly onDraftSaved?: (draftId: string) => void;
}

interface FeedbackContextValue {
  openFeedback(request: FeedbackOpenRequest): void;
  readonly savedInboxId: string | null;
}

const FeedbackContext = React.createContext<FeedbackContextValue | null>(null);

export function useFeedback(): FeedbackContextValue {
  const ctx = React.useContext(FeedbackContext);
  if (ctx === null) {
    throw new Error("useFeedback 需要 FeedbackProvider —— 没有它的话反馈按钮点了不会有任何反应");
  }
  return ctx;
}

/** 给「壳层之外也可能被渲染」的组件用（如原型页里的独立面板）。 */
export function useOptionalFeedback(): FeedbackContextValue | null {
  return React.useContext(FeedbackContext);
}

interface FeedbackProviderProps {
  children: React.ReactNode;
  floating?: boolean;
}

export function FeedbackProvider(props: FeedbackProviderProps) {
  const parent = useOptionalFeedback();
  return parent ? <>{props.children}</> : <FeedbackHost {...props} />;
}

function FeedbackHost({ children, floating }: FeedbackProviderProps) {
  const { t } = useI18n();
  const auth = useOptionalSession();
  const session = auth?.session;
  const receiptKey = session == null ? null : `feedback-saved-inbox-id:${encodeURIComponent(session.userId)}:${encodeURIComponent(session.currentOrgId)}`;
  const [savedInboxId, setSavedInboxId] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<FeedbackOpenRequest | null>(null);
  const [loginRequired, setLoginRequired] = React.useState(false);
  React.useEffect(() => {
    // The root survives sign-out and organization changes. Never carry pending images across them.
    setOpen(null);
    setLoginRequired(false);
    setSavedInboxId(null);
    if (receiptKey !== null) {
      try { setSavedInboxId(window.sessionStorage.getItem(receiptKey)); } catch { /* Receipt still works in memory. */ }
    }
  }, [receiptKey]);
  const rememberSaved = (id: string | null) => {
    setSavedInboxId(id);
    try {
      if (receiptKey === null) return;
      if (id === null) window.sessionStorage.removeItem(receiptKey);
      else window.sessionStorage.setItem(receiptKey, id);
    } catch { /* Storage is optional; never repeat the saved POST. */ }
  };

  const value = React.useMemo<FeedbackContextValue>(
    () => ({ openFeedback: (request) => setOpen(request), savedInboxId }),
    [savedInboxId],
  );

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {floating && open === null && !loginRequired && (
        <FloatingFeedbackButton onOpen={() => {
          if (auth && auth.status !== "authenticated") setLoginRequired(true);
          else setOpen({ target: { kind: "product" }, targetLabel: null });
        }} />
      )}
      {loginRequired && (
        <Dialog open onOpenChange={setLoginRequired}>
          <DialogContent>
            <DialogTitle>{t("feedbackOverlay.heading.product")}</DialogTitle>
            <DialogDescription>{t("feedbackOverlay.signInHint")}</DialogDescription>
            <Link className="text-13 text-primary underline" href="/login" onClick={() => setLoginRequired(false)}>
              {t("account.goToLogin")}
            </Link>
          </DialogContent>
        </Dialog>
      )}
      {savedInboxId !== null && (
        <div role="status" className="fixed bottom-24 right-4 z-50 max-w-md rounded-md border border-border bg-card p-3 text-12 shadow-lg print:hidden" data-testid="feedback-saved-receipt">
          {t("feedbackOverlay.saved", { id: savedInboxId })}
          <Link href={`/platform-admin/inbox?open=${encodeURIComponent(savedInboxId)}`}>{t("feedbackOverlay.open")}</Link>
          {t("feedbackOverlay.tail")}
          <button type="button" onClick={() => rememberSaved(null)} aria-label={t("feedbackOverlay.dismiss")} className="ml-2">{t("feedbackOverlay.close")}</button>
        </div>
      )}
      {open !== null && (
        <FeedbackDialog
          key={receiptKey}
          target={open.target}
          targetLabel={open.targetLabel}
          afterSubmit={open.afterSubmit}
          onDraftSaved={open.onDraftSaved ? id => {
            setOpen(null);
            open.onDraftSaved?.(id);
          } : undefined}
          onSubmitted={open.afterSubmit === "inbox" ? rememberSaved : undefined}
          onClose={() => setOpen(null)}
        />
      )}
    </FeedbackContext.Provider>
  );
}
