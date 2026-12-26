"use client";

import * as React from "react";
import { Avatar } from "@/components/ui/avatar";
import { initialsOf } from "@/lib/home-format";
import { fetchAvatarObjectUrl } from "@/lib/live-identity";
import type { ProjectListItem } from "@/lib/live-projects";
import { useI18n } from "@/lib/i18n/provider";

type Member = NonNullable<ProjectListItem["members"]>[number];

function MemberAvatar({ member }: { member: Member }) {
  const [image, setImage] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!member.avatarArtifactId) return;
    let active = true;
    let objectUrl: string | undefined;
    void fetchAvatarObjectUrl("/identity/me/avatar/" + encodeURIComponent(member.avatarArtifactId)).then(url => {
      if (!active) return URL.revokeObjectURL(url);
      objectUrl = url;
      setImage(url);
    }).catch(() => {});
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [member.avatarArtifactId]);
  return <span title={member.displayName} aria-label={member.displayName} role="img">
    <Avatar src={image} initials={initialsOf(member.displayName)} onError={() => setImage(null)} className="ring-2 ring-card" />
  </span>;
}

export function ProjectMemberAvatarStack({ members, limit = 5 }: { members: readonly Member[]; limit?: number }) {
  const overflow = members.slice(limit);
  return <span className="flex shrink-0 items-center -space-x-1">
    {members.slice(0, limit).map(member => <MemberAvatar key={JSON.stringify([member.userId, member.avatarArtifactId])} member={member} />)}
    {overflow.length > 0 && <span className="rounded-full bg-muted px-2 py-1 ring-2 ring-card" title={overflow.map(member => member.displayName).join(", ")}>+{overflow.length}</span>}
  </span>;
}

export function ProjectMemberAvatars({ members }: { members: Member[] }) {
  const { t } = useI18n();
  return <div className="flex w-full items-center justify-between gap-2 border-t border-border-subtle pt-3">
    <span>{t("projects.memberCount", { count: members.length })}</span>
    <ProjectMemberAvatarStack members={members} />
  </div>;
}
