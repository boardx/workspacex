"use client";

/**
 * 「这一屏的数字是示例，不是你的数据」——独立发布的本地版必须说这句话（#3872 R10）。
 *
 * Canonical zh-CN copy (single source in shellRuntimeBilingualZhCN["shell.prototypeData.notice"]):
 * 这一屏展示的是示例数据，不是你工作区里的内容——上面的数量、比例和名称都不反映你的实际情况。
 */
import { FlaskConical } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { shellRuntimeBilingualZhCN } from "@/lib/i18n/namespaces/shell-runtime-bilingual";

export const PROTOTYPE_DATA_NOTICE = shellRuntimeBilingualZhCN["shell.prototypeData.notice"];

export const PROTOTYPE_DATA_ROUTES = ["/tpl", "/asset-governance"] as const;

export function PrototypeDataBanner({ className }: { className?: string }): JSX.Element {
  const { t } = useI18n();
  return (
    <div
      data-testid="prototype-data-banner"
      role="note"
      className={`flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 ${className ?? ""}`}
    >
      <FlaskConical aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
      <p className="text-11 leading-relaxed text-muted-foreground">{t("shell.prototypeData.notice")}</p>
    </div>
  );
}
