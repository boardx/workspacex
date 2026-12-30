"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, Box } from "lucide-react";
import { workspaceSpatial3d as S } from "@repo/contracts";
import type { AvatarConfig } from "@repo/contracts/workspace-spatial-3d";
import { Avatar3dStudio } from "@/components/avatar-3d/avatar-3d-studio";
import { useI18n } from "@/lib/i18n/provider";
import {
  isAvatarDraftDirty,
  loadMyAvatarProfile,
  saveMyAvatarProfile,
  subscribeAvatar3dUpdated,
} from "@/lib/workspace-messaging/avatar-3d-catalog";

export interface ProfileAvatar3dSectionProps {
  readonly sessionToken?: string | null;
  readonly userId?: string | null;
  readonly displayName: string;
  readonly onSaved?: (saved: AvatarConfig) => void;
}

/**
 * `/profile#avatar-3d` —— 个人资料页下的正式 3D Avatar 空间化身定制工作坊。
 * 与上方 2D 图片头像同属个人身份资产，单源读写 `AvatarConfig`（云端 API + 本地 IndexedDB），
 * 并通过浏览器事件总线实时同步至所有打开的 3D 办公空间与 3D 会议室。
 */
export function ProfileAvatar3dSection({
  sessionToken,
  userId,
  displayName,
  onSaved,
}: ProfileAvatar3dSectionProps) {
  const { t } = useI18n();
  const [avatar, setAvatar] = React.useState<AvatarConfig>(() =>
    S.AvatarConfig.parse({ userId: userId || undefined }),
  );

  React.useEffect(() => {
    let cancelled = false;
    void loadMyAvatarProfile({ sessionToken, userId }).then((loaded) => {
      if (cancelled) return;
      setAvatar((prev) =>
        isAvatarDraftDirty(prev, loaded) || prev.updatedAt !== loaded.updatedAt ? loaded : prev,
      );
    });
    const unsubscribe = subscribeAvatar3dUpdated((updated) => {
      if (!cancelled) setAvatar(updated);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionToken, userId]);

  const handleSave = React.useCallback(
    async (next: Omit<AvatarConfig, "userId" | "updatedAt">) => {
      const saved = await saveMyAvatarProfile({ sessionToken, userId }, next);
      setAvatar(saved);
      onSaved?.(saved);
    },
    [sessionToken, userId, onSaved],
  );

  return (
    <section
      id="avatar-3d"
      data-testid="profile-avatar-3d-section"
      className="flex flex-col gap-4 rounded-lg border border-border bg-panel p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Box aria-hidden className="h-4 w-4 text-primary" />
            <h2 className="text-14 font-semibold text-card-foreground">
              {t("profile.avatar3dTitle")}
            </h2>
          </div>
          <p className="text-12 text-muted-foreground">
            {t("profile.avatar3dSubtitle")}
          </p>
        </div>

        <Link
          href="/workspace/messages"
          data-testid="profile-avatar-3d-open-space"
          className="inline-flex items-center gap-1 rounded-pill border border-border bg-background px-2.5 py-1 text-11 font-medium text-card-foreground transition-all duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{t("profile.avatar3dTrySpace")}</span>
          <ArrowUpRight aria-hidden className="h-3 w-3 text-muted-foreground" />
        </Link>
      </div>

      <Avatar3dStudio
        avatar={avatar}
        displayName={displayName}
        onSave={handleSave}
      />
    </section>
  );
}
