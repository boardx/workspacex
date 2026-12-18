"use client";
import * as React from "react";
import { Share2, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import {
  describeShareFailure, fetchProjectShareTargets, shareClaimToProject, unshareClaimFromProject, type ProjectShareTargets,
} from "@/lib/knowledge-graph-share-api";

type Target = ProjectShareTargets["targets"][number];
type Status = { readonly kind: "ok" | "error"; readonly message: string } | null;

/**
 * phase-18 S10（issue #4367）——个人记忆上的「分享到项目…」。/brain 的长期记忆列表与对话右栏的来源抽屉共用。
 */
export function ShareToProject({ claimId, testIdPrefix = "share" }: { claimId: string; testIdPrefix?: string }) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [open, setOpen] = React.useState(false);
  const [data, setData] = React.useState<ProjectShareTargets | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState<Status>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const fresh = await fetchProjectShareTargets(claimId);
      setData(fresh);
      setSelected((cur) => (cur !== null && fresh.targets.some((t) => t.projectId === cur) ? cur : fresh.targets[0]?.projectId ?? null));
    } catch (e) {
      setData(null);
      setStatus({ kind: "error", message: describeShareFailure(e) });
    } finally {
      setLoading(false);
    }
  }, [claimId]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setStatus(null);
      void load();
    }
  };

  const target: Target | null = data?.targets.find((t) => t.projectId === selected) ?? null;

  const act = async (kind: "share" | "unshare", t: Target) => {
    setBusy(true);
    setStatus(null);
    try {
      if (kind === "share") {
        await shareClaimToProject(claimId, t.projectId);
        setStatus({
          kind: "ok",
          message: isZh
            ? `已分享到「${t.name}」。项目成员现在能看到它，项目对话里也会用到它。`
            : `Shared to “${t.name}”. Project members can now view and recall it in project chats.`,
        });
      } else {
        await unshareClaimFromProject(claimId, t.projectId);
        setStatus({
          kind: "ok",
          message: isZh
            ? `已从「${t.name}」撤回。你的个人记忆原件还在。`
            : `Revoked from “${t.name}”. Your personal memory copy remains intact.`,
        });
      }
      await load();
    } catch (e) {
      setStatus({ kind: "error", message: describeShareFailure(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="xs" variant="ghost" onClick={() => onOpenChange(true)} data-testid={`${testIdPrefix}-open`}>
        <Share2 aria-hidden className="mr-1 h-3 w-3" />
        {isZh ? "分享到项目…" : "Share to project…"}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent data-testid={`${testIdPrefix}-dialog`} closeTestId={`${testIdPrefix}-close`}>
          <DialogHeader>
            <DialogTitle>{isZh ? "分享到项目" : "Share to Project"}</DialogTitle>
            <DialogDescription>
              {isZh
                ? "分享后，项目里会多一份副本，标明「由你分享自个人记忆」。你的个人记忆原件不受影响，随时可以撤回。"
                : "Creates a derived copy in the target project attributed to you. Your personal memory stays untouched and you can revoke sharing anytime."}
            </DialogDescription>
          </DialogHeader>

          {data !== null && data.statement ? (
            <blockquote className="rounded-md border border-border-subtle bg-panel px-3 py-2 text-13" data-testid={`${testIdPrefix}-statement`}>
              {data.statement}
            </blockquote>
          ) : null}

          {loading && data === null ? (
            <p className="text-12 text-muted-foreground" aria-busy="true" data-testid={`${testIdPrefix}-loading`}>
              {isZh ? "读取你的项目…" : "Loading your projects…"}
            </p>
          ) : data !== null && data.targets.length === 0 ? (
            <p className="text-12 text-muted-foreground" data-testid={`${testIdPrefix}-no-targets`}>
              {isZh
                ? "你还没有可以分享进去的项目（要是项目成员；只能查看的观察者、已归档的项目不行）。"
                : "No eligible active projects found (requires non-observer membership in an active project)."}
            </p>
          ) : data !== null ? (
            <div className="flex flex-col gap-3">
              <fieldset className="flex flex-col gap-1" aria-label={isZh ? "选择项目" : "Select project"}>
                <legend className="mb-1 text-11 font-semibold text-muted-foreground">
                  {isZh ? "选择项目" : "Select Project"}
                </legend>
                {data.targets.map((t) => (
                  <label
                    key={t.projectId}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-border px-2 py-1.5 text-13 transition-colors duration-base hover:bg-muted"
                    data-testid={`${testIdPrefix}-target-${t.projectId}`}
                  >
                    <input
                      type="radio"
                      name={`${testIdPrefix}-${claimId}-project`}
                      checked={selected === t.projectId}
                      onChange={() => { setSelected(t.projectId); setStatus(null); }}
                    />
                    <span className="min-w-0 flex-1 truncate">{t.name}</span>
                    {t.sharedClaimId !== null ? (
                      <Badge tone="primary" data-testid={`${testIdPrefix}-shared-${t.projectId}`}>
                        {isZh ? "已分享" : "Shared"}
                      </Badge>
                    ) : null}
                  </label>
                ))}
              </fieldset>

              {target !== null ? (
                <section className="flex flex-col gap-1.5 rounded-md border border-border-subtle bg-muted p-2" data-testid={`${testIdPrefix}-audience`}>
                  <p className="flex items-center gap-1 text-12">
                    <Users aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
                    {isZh
                      ? `${target.sharedClaimId !== null ? "现在能看到它的人" : "确认后能看到它的人"}：「${target.name}」的全部 ${target.audienceCount} 位成员`
                      : `${target.sharedClaimId !== null ? "Currently visible to" : "Will be visible to"}: all ${target.audienceCount} members of “${target.name}”`}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {target.audience.map((m) => (
                      <span key={m.userId} className="rounded border border-border bg-card px-1.5 py-0.5 text-11" data-testid={`${testIdPrefix}-audience-member`}>
                        {m.displayName}
                      </span>
                    ))}
                    {target.audienceCount > target.audience.length ? (
                      <span className="text-11 text-muted-foreground">
                        {isZh ? `等 ${target.audienceCount} 人` : `+${target.audienceCount - target.audience.length} more`}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-11 text-muted-foreground">
                    {isZh ? "项目里的对话回答问题时也会用到它。项目外的人看不到。" : "Available for recall inside this project's conversations. Invisible outside the project."}
                  </p>
                </section>
              ) : null}
            </div>
          ) : null}

          {status !== null ? (
            <p
              role={status.kind === "error" ? "alert" : "status"}
              className={status.kind === "error" ? "text-12 text-destructive" : "text-12 text-background-foreground"}
              data-testid={`${testIdPrefix}-${status.kind === "error" ? "error" : "status"}`}
            >
              {status.message}
            </p>
          ) : null}

          <DialogFooter>
            {target !== null && target.sharedClaimId !== null ? (
              <Button size="sm" variant="destructive" disabled={busy} onClick={() => void act("unshare", target)} data-testid={`${testIdPrefix}-revoke`}>
                {isZh ? "撤回分享" : "Revoke Share"}
              </Button>
            ) : (
              <Button size="sm" variant="primary" disabled={busy || target === null} onClick={() => target !== null && void act("share", target)} data-testid={`${testIdPrefix}-confirm`}>
                {isZh ? "确认分享" : "Confirm Share"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
