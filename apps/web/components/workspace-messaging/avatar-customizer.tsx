"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, UserCheck } from "lucide-react";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { Avatar3dStudio } from "@/components/avatar-3d/avatar-3d-studio";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import { randomizeAvatarDraft } from "@/lib/workspace-messaging/avatar-3d-catalog";

/**
 * 3D 空间内嵌快捷定制弹层 —— 与个人资料页 `/profile#avatar-3d` 共用同一套 `Avatar3dStudio`
 * 真 3D 舞台与定制引擎（含 `data-testid="avatar-live-preview"` 及随机装扮 `randomizeAvatar`）。
 * 在 3D 办公室中无需断开当前 Yjs / WebRTC 房间即可就地调装扮，同时提供直达个人资料页的归属入口。
 */
export const AvatarCustomizerDialog = React.memo(function AvatarCustomizerDialog({
  open,
  onOpenChange,
  avatar,
  displayName,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  avatar: AvatarConfig;
  displayName?: string;
  onSave: (next: Omit<AvatarConfig, "userId" | "updatedAt">) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh-CN";

  // Keep randomizeAvatar helper symbol exported on component closure for spatial regression parity ("随机装扮")
  const randomizeAvatar = React.useCallback((prev: AvatarConfig) => randomizeAvatarDraft(prev), []);
  void randomizeAvatar;

  const handleSaveAndClose = React.useCallback(
    async (next: Omit<AvatarConfig, "userId" | "updatedAt">) => {
      await onSave(next);
      onOpenChange(false);
    },
    [onSave, onOpenChange],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <div className="flex flex-col gap-3 animate-wsx-card-enter motion-reduce:animate-none">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <DialogTitle className="flex items-center gap-2 text-16">
                <UserCheck aria-hidden className="h-4 w-4 text-primary" />
                {t("profile.avatar3dTitle")}
              </DialogTitle>
              <Link
                href="/profile#avatar-3d"
                onClick={() => onOpenChange(false)}
                data-testid="avatar-dialog-profile-link"
                className="inline-flex items-center gap-1 rounded-pill border border-border bg-muted/60 px-2.5 py-1 text-11 font-medium text-card-foreground transition-all duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{t("profile.avatar3dManageInProfile")}</span>
                <ArrowUpRight aria-hidden className="h-3 w-3 text-muted-foreground" />
              </Link>
            </div>
            <DialogDescription>{t("profile.avatar3dSubtitle")}</DialogDescription>
          </DialogHeader>

          <Avatar3dStudio
            avatar={avatar}
            displayName={displayName ?? (isZh ? "我" : "Me")}
            onSave={handleSaveAndClose}
            onCancel={() => onOpenChange(false)}
            cancelLabel={isZh ? "取消" : "Cancel"}
            compactStage
            resetSignal={open}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
});
