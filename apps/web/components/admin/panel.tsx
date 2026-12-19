"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { AlertTriangle, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function restoreTrigger(event: Event, target?: HTMLElement | null) {
  if (!target?.isConnected || target.matches(":disabled")) return;
  event.preventDefault();
  target.focus();
}

/**
 * 后台共用叠层原语 —— 让「配置 / 看工具 / 查看调用链 / 注册…」这些按钮点开有真东西。
 *
 * ⚠ 已有原型只画按钮不接线（死控件）。这里把面板、危险动作二次确认、乐观反馈三件套
 *   收敛成可复用件，各屏只写内容，不各自重造一套叠层。
 * F01 迁移：内部改用 `components/ui/dialog.tsx`（Radix Dialog + Portal），调用方 props
 *   不变——Esc 关闭 / 点遮罩关闭 / Tab 焦点陷阱 / 深色模式从此与全站其它弹层一致，
 *   不再各业务屏各写一份「fixed inset-0 + 手动 onClick 遮罩」。
 */

export function AdminModal({
  title, subtitle, onClose, children, footer, testid, width = "md", returnFocusRef,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testid: string;
  width?: "md" | "lg";
  /** Async dialogs can open after the original trigger has been temporarily disabled. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        data-testid={testid}
        closeTestId={`${testid}-close`}
        onCloseAutoFocus={event => restoreTrigger(event, returnFocusRef?.current)}
        className={cn(
          "flex max-h-[85vh] flex-col gap-0 p-0",
          width === "lg" ? "max-w-2xl" : "max-w-lg",
        )}
      >
        <DialogHeader className="gap-0.5 border-b border-border p-4 pb-3">
          <DialogTitle>{title}</DialogTitle>
          {subtitle && <DialogDescription>{subtitle}</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <DialogFooter className="mt-0 border-t border-border p-3">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

export function AdminDrawer({
  title, subtitle, onClose, children, footer, testid, width = "md", returnFocusRef,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testid: string;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  /** `lg` 给内容多的实体面板（skill 契约 + 门禁、MCP 工具清单）；缺省 `md` 与从前一致。 */
  width?: "md" | "lg";
}) {
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        data-testid={testid}
        closeTestId={`${testid}-close`}
        onCloseAutoFocus={event => restoreTrigger(event, returnFocusRef?.current)}
        className={cn(
          "inset-y-0 left-auto right-0 top-auto h-full max-h-full w-full",
          width === "lg" ? "max-w-2xl" : "max-w-md",
          "translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 p-0",
        )}
      >
        <DialogHeader className="gap-0.5 border-b border-border p-4 pb-3">
          <DialogTitle className="text-14">{title}</DialogTitle>
          {subtitle && <DialogDescription className="text-11">{subtitle}</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <DialogFooter className="mt-0 border-t border-border p-3">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}

/**
 * 危险动作二次确认（批准发布 / 放行评审 / 解除 legal hold / 撤销删除）。
 * 不是孤零零的红按钮：列出影响范围 + 可选强制填理由（写审计）。
 */
export function ConfirmDialog({
  title, testid, impact, confirmLabel, tone = "primary",
  requireReason = false, reasonPlaceholder, onCancel, onConfirm,
}: {
  title: string;
  testid: string;
  impact: React.ReactNode;
  confirmLabel: string;
  tone?: "primary" | "destructive";
  requireReason?: boolean;
  reasonPlaceholder?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = React.useState("");
  const canConfirm = !requireReason || reason.trim().length >= 4;
  return (
    <AdminModal
      testid={testid}
      title={title}
      onClose={onCancel}
      footer={
        <>
          <Button size="sm" variant="ghost" onClick={onCancel} data-testid={`${testid}-cancel`}>{t("common.cancel")}</Button>
          <Button
            size="sm"
            variant={tone}
            disabled={!canConfirm}
            onClick={onConfirm}
            data-testid={`${testid}-confirm`}
            title={canConfirm ? undefined : t("controls.reasonBeforeConfirm")}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 p-3">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div className="min-w-0 text-12">{impact}</div>
        </div>
        {requireReason && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${testid}-reason`} className="text-12 font-medium">{t("controls.auditReason")}</label>
            <textarea
              id={`${testid}-reason`}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
              placeholder={reasonPlaceholder}
              data-testid={`${testid}-reason`}
              className="rounded-md border border-border bg-card px-2.5 py-1.5 text-12 text-card-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        )}
      </div>
    </AdminModal>
  );
}

/**
 * 乐观反馈行（导出 / 生成报告等）。role="status" 让人（与读屏器）看到「动作被接住了」。
 * ⚠ 这不是 StateShell 的 `saved`（那是七态之一）；这是默认态里动作的即时确认。
 */
export function Toast({
  message, testid, onDismiss,
}: {
  message: string | null;
  testid: string;
  onDismiss: () => void;
}) {
  const { t } = useI18n();
  React.useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDismiss, 5000);
    return () => clearTimeout(t);
  }, [message, onDismiss]);
  if (!message) return null;
  return (
    <div
      role="status"
      data-testid={testid}
      className="fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-2 rounded-lg border border-border bg-card p-3 shadow-lg"
    >
      <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success" />
      <p className="text-12">{message}</p>
      <Button size="icon" variant="ghost" onClick={onDismiss} aria-label={t("controls.dismissNotification")} data-testid={`${testid}-close`}>
        <X aria-hidden className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

/** 后台面板里的通用文本输入（成对 bg+fg、焦点环、禁用态 token）。app/ 层才强制用 components/ui，此处在 components/ 内。 */
export function Field({
  label, id, ...props
}: { label: string; id: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-11 font-medium text-muted-foreground">{label}</label>
      <input
        id={id}
        className="h-8 rounded-md border border-border bg-card px-2.5 text-12 text-card-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground"
        {...props}
      />
    </div>
  );
}

/** 键值只读行（看定义 / 看配置 / 调用链用）。 */
export function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 py-1">
      <span className="w-24 shrink-0 text-11 text-muted-foreground">{k}</span>
      <span className="min-w-0 flex-1 text-12">{v}</span>
    </div>
  );
}
