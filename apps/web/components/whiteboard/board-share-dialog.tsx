'use client';

import { useI18n } from "@/lib/i18n/provider";
import { useEffect, useRef, useState } from 'react';
import { useOptionalSession } from '@/components/session/session-provider';
import { listOrgMembers, type ListOrgMembersOut } from '@/lib/live-org-admin';
import { listBoardMembers, putBoardMember, type BoardMember } from '@/lib/live-whiteboard';

const ROLE_LABEL_KEYS: Record<BoardMember['role'], "wb.share.roleViewer" | "wb.share.roleCommenter" | "wb.share.roleEditor"> = {
  viewer: 'wb.share.roleViewer',
  commenter: 'wb.share.roleCommenter',
  editor: 'wb.share.roleEditor',
};
import { Link2, Users } from 'lucide-react';
import { whiteboard as C } from '@repo/contracts';
import { apiRequest } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

const days = C.BOARD_SHARE_TTL_MS / 86_400_000;

export function BoardShareDialog({ boardId, canManage }: { boardId: string; canManage?: boolean }) {
  if (!canManage) return null;
  return <ManagedBoardShareDialog key={boardId} boardId={boardId} />;
}

type ShareLink = { url: string; expiresAt: string };

function ManagedBoardShareDialog({ boardId }: { boardId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button data-testid="board-share-open" aria-label={t("wb.share.openAria")} title={t("wb.share.openAria")} className="min-h-11 min-w-11 shrink-0 gap-2 rounded-xl" variant="primary">
      <Users className="h-4 w-4" /><span className="hidden md:inline">{t("wb.share.openShort")}</span>
    </Button></DialogTrigger>
    <BoardShareContent boardId={boardId} open={open} />
  </Dialog>;
}

function BoardShareContent({ boardId, open }: { boardId: string; open: boolean }) {
  const { locale, t } = useI18n();
  const session = useOptionalSession()?.session;
  const [link, setLink] = useState<ShareLink | null>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | { expired: true }>('');
  const [clipboardFailed, setClipboardFailed] = useState(false);
  const [expirationTick, setExpirationTick] = useState(0);
  const linkField = useRef<HTMLInputElement>(null);
  const expiresAt = link ? Date.parse(link.expiresAt) : null;
  const expired = expiresAt !== null && expiresAt <= Date.now();

  useEffect(() => {
    if (!open || expiresAt === null || expired) return;
    const delay = Math.min(2_147_483_647, Math.max(1, expiresAt - Date.now()));
    const timer = window.setTimeout(() => setExpirationTick(tick => tick + 1), delay);
    return () => window.clearTimeout(timer);
  }, [open, expiresAt, expired, expirationTick]);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setError('');
      setClipboardFailed(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !clipboardFailed) return;
    linkField.current?.focus();
    linkField.current?.select();
  }, [open, clipboardFailed]);

  async function copyShareLink(createNew = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setCopied(false);
    setClipboardFailed(false);
    try {
      let current = link;
      if (!current || createNew) {
        const result = C.CreatedBoardShare.parse(await apiRequest(C.sharePaths.create.replace(':boardId', encodeURIComponent(boardId)), { method: 'POST' }));
        current = { url: `${window.location.origin}/share/board/${encodeURIComponent(result.token)}`, expiresAt: result.expiresAt };
        setLink(current);
      }
      if (Date.parse(current.expiresAt) <= Date.now()) {
        setError({ expired: true });
        return;
      }
      try {
        await navigator.clipboard.writeText(current.url);
        setCopied(true);
      } catch {
        setClipboardFailed(true);
      }
    } catch {
      setError(t("wb.share.generateFailed"));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <DialogContent data-testid="board-share-dialog">
    <DialogTitle>{t("wb.share.openAria")}</DialogTitle>
    <DialogDescription>{t("wb.share.desc", { days })}</DialogDescription>
    {link && !expired && <label className="grid gap-1 text-13">{t("wb.share.readOnlyLink")}
      <input ref={linkField} className="w-full rounded-md border border-border bg-background p-2" readOnly value={link.url} onFocus={event => event.currentTarget.select()} />
      <span className="text-muted-foreground">{t("wb.share.expiresAt", { time: new Date(link.expiresAt).toLocaleString(locale === "en" ? "en-US" : "zh-CN") })}</span>
    </label>}
    {expired && <p role="status">{t("englishCleanup.boardMenuShareExpired")}</p>}
    {error && (typeof error === "string" || !expired) && <p role="alert">{typeof error === "string" ? error : t("englishCleanup.boardMenuShareExpired")}</p>}
    {clipboardFailed && !expired && <p role="alert">{t("englishCleanup.boardMenuManualCopy")}</p>}
    {copied && !expired && <p role="status">{t("wb.share.copied")}</p>}
    <Button data-testid="board-share-copy" disabled={busy || expired} onClick={() => void copyShareLink()}>
      <Link2 className="mr-2 h-4 w-4" />{busy ? t("englishCleanup.boardMenuShareBusy") : link ? t("englishCleanup.boardMenuCopyCurrent") : t("englishCleanup.boardMenuShareGenerate")}
    </Button>
    {link && <Button variant={expired ? "primary" : "outline"} disabled={busy} onClick={() => void copyShareLink(true)}>{t("englishCleanup.boardMenuCopyNew")}</Button>}
    {session && <details className="border-t border-border pt-3">
      <summary className="cursor-pointer text-13">{t("wb.share.manageOrgAccess")}</summary>
      <MemberAccess key={JSON.stringify([session.currentOrgId, session.userId])} boardId={boardId}
        orgId={session.currentOrgId} ownerId={session.userId} />
    </details>}
  </DialogContent>;
}

function MemberAccess({ boardId, orgId, ownerId }: {
  boardId: string; orgId?: string; ownerId?: string;
}) {
  const { t } = useI18n();
  const [members, setMembers] = useState<BoardMember[]>();
  const [directory, setDirectory] = useState<ListOrgMembersOut['members']>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<BoardMember['role']>('viewer');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void listBoardMembers(boardId).then(items => {
      if (active) setMembers(items);
    }).catch(() => {
      if (active) setLoadError(t("wb.share.loadMembersError"));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [boardId, t]);

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    void listOrgMembers(orgId).then(({ members: items }) => {
      if (active) setDirectory(items.filter(member => member.userId !== ownerId && member.status === 'active'));
    }).catch(() => {
      if (active) setLoadError(t("wb.share.loadOrgError"));
    });
    return () => { active = false; };
  }, [orgId, ownerId, t]);

  async function grant() {
    if (saving || !members || !directory?.some(member => member.userId === userId)) return;
    const member = { userId, role };
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await putBoardMember(boardId, member);
      setMembers(current => [...(current ?? []).filter(item => item.userId !== userId), member]);
      setNotice(t("wb.share.grantSaved"));
    } catch {
      setError(t("wb.share.grantFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      {loading && <p role="status">{t("wb.share.loadingMembers")}</p>}
      {loadError && <p role="alert">{loadError}</p>}
      {members && <p className="text-13 text-muted-foreground">{t("wb.share.authorizedCount", { count: members.length })}</p>}
      {orgId && members && directory && (directory.length ? (
        <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void grant(); }}>
          <label className="grid gap-1">{t("wb.share.orgMemberLabel")}
            <select className="h-10 rounded-md border border-border bg-background px-2" value={userId} disabled={saving} onChange={event => {
              const selectedId = event.target.value;
              setUserId(selectedId);
              setRole(members.find(member => member.userId === selectedId)?.role ?? 'viewer');
              setNotice('');
              setError('');
            }}>
              <option value="">{t("wb.share.selectMember")}</option>
              {directory.map(member => <option key={member.userId} value={member.userId}>{member.displayName ? `${member.displayName} · ${member.email}` : member.email}</option>)}
            </select>
          </label>
          <label className="grid gap-1">{t("wb.share.boardPermissionLabel")}
            <select className="h-10 rounded-md border border-border bg-background px-2" value={role} disabled={saving} onChange={event => {
              setRole(event.target.value as BoardMember['role']);
              setNotice('');
            }}>
              {(Object.keys(ROLE_LABEL_KEYS) as Array<BoardMember['role']>).map(value => <option key={value} value={value}>{t(ROLE_LABEL_KEYS[value])}</option>)}
            </select>
          </label>
          <Button variant="primary" type="submit" disabled={!userId || saving}>{saving ? t("wb.share.saving") : t("wb.share.savePermission")}</Button>
        </form>
      ) : <p className="text-13 text-muted-foreground">{t("wb.share.noOrgMembers")}</p>)}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
