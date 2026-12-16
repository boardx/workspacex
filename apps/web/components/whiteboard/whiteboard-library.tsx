'use client';
import { useI18n } from "@/lib/i18n/provider";
import { RESOURCE_GRID_CLASS, RESOURCE_PAGE_CLASS, ResourcePageHeader } from "@/components/ui/resource-card";
import { ResourceCard, ResourceCardTags } from '@/components/ui/resource-card';
import { FormEvent, useCallback, useEffect, useRef, useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, Grid2X2, List, Plus, Search, Tag, X } from 'lucide-react';
import { whiteboard as C } from '@repo/contracts';
import { BoardCardAction, BoardCardMenu } from './board-card-menu';
import dynamic from 'next/dynamic';
import { BoardCreateDialog } from './board-create-dialog';
import { TagFilterBar } from '@/components/ui/tag-filter-bar';
import { BoardTagManager } from './board-tag-manager';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api-client';
import * as api from '@/lib/live-whiteboard';
import {
  createGuestWhiteboard,
  deleteGuestWhiteboard,
  isGuestBoardId,
  loadGuestWhiteboards,
  renameGuestWhiteboard,
  toGuestBoardSummary,
} from '@/lib/guest-whiteboard-persistence';
import { BoardThumbnail, BoardThumbnailQueue } from './board-thumbnail';
import { useOptionalSession } from '@/components/session/session-provider';
import { isGuestModeActive } from '@/lib/onboarding/user-journey';
import { RESERVED_STATE_TESTID } from '@/lib/ui-state';

const BoardCoverDialog = dynamic(() => import('./board-cover-dialog').then(module => module.BoardCoverDialog), { ssr: false });

type TranslateFn = ReturnType<typeof useI18n>["t"];
type Failure = { kind: 'denied' | 'dep-failed' | 'invalid'; message: string };
type BoardDialog = { action: Exclude<BoardCardAction, 'tags' | 'archive' | 'restore' | 'cover'>; board: api.Board } | null;
type PendingTagRequest<T> = { key: string; requestId: string; payload: T };
type PendingDuplicate = { requestId: string; targetName: string };
const EDITOR_PATH = (id: string, guest = false) =>
  `/studio/board/${encodeURIComponent(id)}${guest || isGuestBoardId(id) ? '?guest=1' : ''}`;
function failure(error: unknown, t: TranslateFn): Failure {
  if (error instanceof ApiError && [401, 403, 404].includes(error.status)) return { kind: 'denied', message: t("wb.library.errDenied") };
  if (error instanceof ApiError && [400, 409, 412].includes(error.status)) return { kind: 'invalid', message: t("wb.library.errInvalid") };
  return { kind: 'dep-failed', message: t("wb.library.errDepFailed") };
}
function isAbort(error: unknown) { return error instanceof DOMException && error.name === 'AbortError'; }
function isDefiniteRejection(error: unknown) { return error instanceof ApiError && [400, 403, 404, 409, 412].includes(error.status); }

export function WhiteboardLibrary() {
  const { locale, t } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const router = useRouter();
  const session = useOptionalSession()?.session;
  const isGuestLocal = session?.sessionToken === 'guest-local-offline' || isGuestModeActive();
  const currentOrgId = session?.currentOrgId, userId = session?.userId;
  const thumbnailQueue = useMemo(() => currentOrgId && userId ? new BoardThumbnailQueue() : null, [currentOrgId, userId]);
  const [items, setItems] = useState<api.Board[]>([]), [tags, setTags] = useState<api.BoardTag[]>([]);
  const [query, setQuery] = useState(''), [debouncedQuery, setDebouncedQuery] = useState(''), [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [untagged, setUntagged] = useState(false);
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived'>('active'), [view, setView] = useState<'grid' | 'list'>('grid');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [guestCreateOpen, setGuestCreateOpen] = useState(false);
  const [guestBoardName, setGuestBoardName] = useState(() => t("wb.library.untitledLocalBoard"));
  const [dialogName, setDialogName] = useState(''), [tagName, setTagName] = useState('');
  const [tagEdits, setTagEdits] = useState<Record<string, string>>({}), [deletingTagId, setDeletingTagId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<BoardDialog>(null), [tagBoard, setTagBoard] = useState<api.Board | null>(null), [showTagCatalog, setShowTagCatalog] = useState(false);
  const [coverBoard, setCoverBoard] = useState<api.Board | null>(null);
  const [busy, setBusy] = useState(false), [loadingBoards, setLoadingBoards] = useState(true), [loaded, setLoaded] = useState(false), [error, setError] = useState<Failure | null>(null), [listError, setListError] = useState<Failure | null>(null), [tagError, setTagError] = useState<Failure | null>(null), [notice, setNotice] = useState('');
  const [reloadBoards, setReloadBoards] = useState(0), [reloadTags, setReloadTags] = useState(0);
  const [pendingTagCreate, setPendingTagCreate] = useState<PendingTagRequest<{ name: string }> | null>(null), pendingTagCreateRef = useRef<PendingTagRequest<{ name: string }> | null>(null);
  const pendingTagRenames = useRef(new Map<string, PendingTagRequest<{ name: string; expectedRevision: number }>>()), pendingTagDeletes = useRef(new Map<string, PendingTagRequest<{ expectedRevision: number }>>());
  const [, renderPendingTags] = useState(0), [, renderPendingDuplicates] = useState(0), pendingMutation = useRef<{ key: string; requestId: string } | null>(null);
  const pendingDuplicates = useRef(new Map<string, PendingDuplicate>());
  const returnFocus = useRef<HTMLElement | null>(null), createInput = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const filtered = Boolean(query.trim() || selectedTags.length || untagged);
  const clearFilters = () => {
    setQuery(''); setDebouncedQuery(''); setSelectedTags([]); setUntagged(false);
    searchInput.current?.focus();
  };
  const boardSequence = useRef(0), tagSequence = useRef(0);
  const querySignature = `${debouncedQuery}\u0000${selectedTags.join(',')}\u0000${archiveFilter}\u0000${untagged}`;
  const listSnapshot = useRef<{ signature: string; query: string; tagIds: string[]; untagged: boolean; archived: 'active' | 'archived' }>({ signature: querySignature, query: '', tagIds: [], untagged: false, archived: 'active' });

  useEffect(() => { const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250); return () => window.clearTimeout(timer); }, [query]);
  useEffect(() => {
    if (isGuestLocal) {
      const localBoards = loadGuestWhiteboards(window.localStorage)
        .map(toGuestBoardSummary)
        .filter(b => !debouncedQuery || b.name.toLowerCase().includes(debouncedQuery.toLowerCase()));
      setItems(localBoards);
      setNextCursor(null);
      setLoadingBoards(false);
      setLoaded(true);
      setListError(null);
      return;
    }
    const sequence = ++boardSequence.current, controller = new AbortController();
    const snapshot = { signature: querySignature, query: debouncedQuery, tagIds: [...selectedTags], untagged, archived: archiveFilter };
    setLoadingBoards(true); setListError(null); setNextCursor(null);
    void api.listBoards({ query: snapshot.query || undefined, tagIds: snapshot.tagIds, untagged: snapshot.untagged ? 'true' : 'false', archived: snapshot.archived, limit: 30 }, controller.signal).then(result => {
      if (sequence !== boardSequence.current) return;
      listSnapshot.current = snapshot; setItems(result.items); setNextCursor(result.nextCursor); setLoaded(true);
    }).catch(cause => { if (sequence === boardSequence.current && !isAbort(cause)) setListError(failure(cause, tRef.current)); }).finally(() => { if (sequence === boardSequence.current) setLoadingBoards(false); });
    return () => controller.abort();
  }, [archiveFilter, debouncedQuery, isGuestLocal, querySignature, reloadBoards, selectedTags, untagged]);
  useEffect(() => {
    if (isGuestLocal) return;
    const sequence = ++tagSequence.current, controller = new AbortController(); setTagError(null);
    void api.listBoardTags(controller.signal).then(catalog => { if (sequence === tagSequence.current) setTags(catalog); }).catch(cause => { if (sequence === tagSequence.current && !isAbort(cause)) setTagError(failure(cause, tRef.current)); });
    return () => controller.abort();
  }, [isGuestLocal, reloadTags]);
  const run = useCallback(async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null); setNotice('');
    try { await work(); } catch (cause) { setError(failure(cause, t)); }
    finally { setBusy(false); }
  }, [busy, t]);
  const restoreFocus = () => window.requestAnimationFrame(() => (returnFocus.current?.isConnected ? returnFocus.current : createInput.current)?.focus());
  const closeDialog = () => {
    setDialog(null); setTagBoard(null); setCoverBoard(null); setShowTagCatalog(false); setDialogName('');
    restoreFocus();
  };
  const loadMore = () => void run(async () => {
    if (!nextCursor) return;
    const snapshot = listSnapshot.current, cursor = nextCursor, sequence = boardSequence.current;
    const result = await api.listBoards({ query: snapshot.query || undefined, tagIds: snapshot.tagIds, untagged: snapshot.untagged ? 'true' : 'false', archived: snapshot.archived, limit: 30, cursor });
    if (sequence !== boardSequence.current || snapshot.signature !== listSnapshot.current.signature) return;
    setItems(value => { const byId = new Map(value.map(item => [item.id, item])); result.items.forEach(item => byId.set(item.id, item)); return [...byId.values()]; }); setNextCursor(result.nextCursor);
  });
  const updateLocal = (board: api.Board) => setItems(value => value.map(item => item.id === board.id ? board : item));
  const reportLifecycleConflict = () => {
    pendingMutation.current = null;
    setError({ kind: 'invalid', message: t("wb.library.errLifecycleConflict") });
    setDialog(null); setLoadingBoards(true); setReloadBoards(value => value + 1); restoreFocus();
  };
  const immediate = (board: api.Board, action: 'archive' | 'restore', trigger: HTMLElement) => {
    returnFocus.current = trigger;
    void run(async () => { try { await api.updateBoard(board.id, { archived: action === 'archive', expectedLifecycleRevision: board.lifecycleRevision }); }
      catch (cause) { if (cause instanceof ApiError && cause.status === 409) { reportLifecycleConflict(); return; } throw cause; }
      setNotice(action === 'archive' ? t("wb.library.noticeArchived") : t("wb.library.noticeRestored")); setReloadBoards(value => value + 1); restoreFocus(); });
  };
  const openAction = (board: api.Board, action: BoardCardAction, trigger: HTMLElement) => {
    setError(null);
    if (action === 'archive' || action === 'restore') return immediate(board, action, trigger);
    returnFocus.current = trigger;
    if (action === 'cover') setCoverBoard(board);
    else if (action === 'tags') setTagBoard(board);
    else { setDialog({ action, board }); setDialogName(action === 'duplicate' ? pendingDuplicates.current.get(board.id)?.targetName ?? t("wb.library.copyName", { name: board.name }) : board.name); }
  };
  const mutateBoard = () => {
    if (!dialog) return;
    const { action, board } = dialog;
    const duplicateExisting = action === 'duplicate' ? pendingDuplicates.current.get(board.id) : undefined;
    if (action !== 'delete' && !C.Board.shape.name.safeParse(duplicateExisting?.targetName ?? dialogName).success) return setError({ kind: 'invalid', message: t("wb.library.errBoardNameLength") });
    if (isGuestLocal) {
      if (action === 'rename') {
        const updated = renameGuestWhiteboard(window.localStorage, board.id, dialogName.trim());
        if (updated) updateLocal(toGuestBoardSummary(updated));
        setNotice(t("wb.library.noticeLocalRenamed"));
      } else if (action === 'delete') {
        deleteGuestWhiteboard(window.localStorage, board.id);
        setItems(value => value.filter(item => item.id !== board.id));
        setNotice(t("wb.library.noticeLocalDeleted"));
      } else if (action === 'duplicate') {
        const dup = createGuestWhiteboard(window.localStorage, dialogName.trim());
        setItems(value => [toGuestBoardSummary(dup), ...value]);
        setNotice(t("wb.library.noticeLocalDuplicated"));
      }
      closeDialog();
      restoreFocus();
      return;
    }
    void run(async () => {
      if (action === 'rename') updateLocal(await api.updateBoard(board.id, { name: dialogName.trim() }));
      if (action === 'duplicate') {
        const existing = pendingDuplicates.current.get(board.id), pending = existing ?? { requestId: crypto.randomUUID(), targetName: dialogName.trim() };
        if (!existing) { pendingDuplicates.current.set(board.id, pending); renderPendingDuplicates(value => value + 1); }
        try { await api.duplicateBoard(board.id, pending); pendingDuplicates.current.delete(board.id); renderPendingDuplicates(value => value + 1); }
        catch (cause) { if (isDefiniteRejection(cause)) { pendingDuplicates.current.delete(board.id); renderPendingDuplicates(value => value + 1); } throw cause; }
      }
      if (action === 'delete') {
        const key = `delete:${board.id}:${board.lifecycleRevision}`;
        if (pendingMutation.current?.key !== key) pendingMutation.current = { key, requestId: crypto.randomUUID() };
        try { await api.deleteBoard(board.id, { requestId: pendingMutation.current.requestId, confirmation: 'PERMANENTLY_DELETE', expectedLifecycleRevision: board.lifecycleRevision }); pendingMutation.current = null; }
        catch (cause) { if (cause instanceof ApiError && cause.status === 409) { reportLifecycleConflict(); return; } if (isDefiniteRejection(cause)) pendingMutation.current = null; throw cause; }
      }
      setNotice(action === 'duplicate' ? t("wb.library.noticeDuplicated") : action === 'delete' ? t("wb.library.noticeDeleted") : t("wb.library.noticeRenamed")); closeDialog(); setReloadBoards(value => value + 1); restoreFocus();
    });
  };
  const saveTags = (board: api.Board, tagIds: string[]) => void run(async () => {
    updateLocal(await api.updateBoard(board.id, { tagIds, expectedTagsRevision: board.tagsRevision })); setNotice(t("wb.library.noticeTagsSaved")); closeDialog();
  });
  const createTag = (event: FormEvent) => {
    event.preventDefault();
    const existing = pendingTagCreateRef.current;
    if (!existing && !C.BoardTagName.safeParse(tagName).success) return setError({ kind: 'invalid', message: t("wb.library.errTagNameLength") });
    const pending = existing ?? { key: `create:${tagName.trim()}`, requestId: crypto.randomUUID(), payload: { name: tagName.trim() } };
    if (!existing) { pendingTagCreateRef.current = pending; setPendingTagCreate(pending); }
    void run(async () => { try { const tag = await api.createBoardTag({ requestId: pending.requestId, ...pending.payload }); pendingTagCreateRef.current = null; setPendingTagCreate(null); setTags(value => [...value.filter(item => item.id !== tag.id), tag].sort((a, b) => a.name.localeCompare(b.name))); setTagName(''); setNotice(t("wb.library.noticeTagCreated")); }
      catch (cause) { if (isDefiniteRejection(cause)) { pendingTagCreateRef.current = null; setPendingTagCreate(null); } throw cause; } });
  };
  const saveTagName = (tag: api.BoardTag) => {
    const existing = pendingTagRenames.current.get(tag.id), name = (tagEdits[tag.id] ?? tag.name).trim();
    if (!existing && !C.BoardTagName.safeParse(name).success) return setError({ kind: 'invalid', message: t("wb.library.errTagNameLength") });
    const pending = existing ?? { key: `rename:${tag.id}:${tag.revision}:${name}`, requestId: crypto.randomUUID(), payload: { name, expectedRevision: tag.revision } };
    if (!existing) { pendingTagRenames.current.set(tag.id, pending); renderPendingTags(value => value + 1); }
    void run(async () => { try { const next = await api.renameBoardTag(tag.id, { requestId: pending.requestId, ...pending.payload }); pendingTagRenames.current.delete(tag.id); renderPendingTags(value => value + 1); setTags(value => value.map(item => item.id === next.id ? next : item)); setNotice(t("wb.library.noticeTagRenamed")); }
      catch (cause) { if (isDefiniteRejection(cause)) { pendingTagRenames.current.delete(tag.id); renderPendingTags(value => value + 1); } throw cause; } });
  };
  const removeTag = (tag: api.BoardTag) => {
    if (deletingTagId !== tag.id) { setDeletingTagId(tag.id); return; }
    const existing = pendingTagDeletes.current.get(tag.id), pending = existing ?? { key: `delete:${tag.id}:${tag.revision}`, requestId: crypto.randomUUID(), payload: { expectedRevision: tag.revision } };
    if (!existing) { pendingTagDeletes.current.set(tag.id, pending); renderPendingTags(value => value + 1); }
    void run(async () => { try { await api.deleteBoardTag(tag.id, { requestId: pending.requestId, ...pending.payload }); pendingTagDeletes.current.delete(tag.id); renderPendingTags(value => value + 1); setTags(value => value.filter(item => item.id !== tag.id)); setSelectedTags(value => value.filter(id => id !== tag.id)); setDeletingTagId(null); setNotice(t("wb.library.noticeTagDeleted")); }
      catch (cause) { if (isDefiniteRejection(cause)) { pendingTagDeletes.current.delete(tag.id); setDeletingTagId(null); renderPendingTags(value => value + 1); } throw cause; } });
  };
  const dialogDuplicate = dialog?.action === 'duplicate' ? pendingDuplicates.current.get(dialog.board.id) : undefined;

  const mutationError = error && <div data-testid={error.kind === 'invalid' ? 'err-board-form' : RESERVED_STATE_TESTID[error.kind]} role="alert" className="flex items-center justify-between rounded-control bg-destructive p-3 text-13 text-destructive-foreground"><span>{error.message}</span><Button size="icon" variant="ghost" aria-label={t("englishCleanup.closeError")} onClick={() => setError(null)}><X className="size-4" /></Button></div>;
  return <main data-testid="whiteboard-library" className="min-h-full bg-background">
    <div className={`${RESOURCE_PAGE_CLASS} space-y-6`}>
      <ResourcePageHeader title={t("navigation.whiteboard")} description={t("englishCleanup.boardIntro")} action={
        <Button
          ref={createInput}
          type="button"
          data-testid="board-create"
          variant="primary"
          disabled={busy}
          onClick={() => {
            if (isGuestLocal) {
              setGuestBoardName(t("wb.library.untitledLocalBoard"));
              setGuestCreateOpen(true);
            } else {
              setShowCreate(true);
            }
          }}
        >
          <Plus className="size-4" aria-hidden />{t("englishCleanup.newBoard")}
        </Button>
      } />
      {!dialog && mutationError}
      {listError && <div data-testid="board-list-error" role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-destructive p-3 text-13 text-destructive-foreground"><span>{listError.message}</span><Button data-testid="board-list-retry" variant="outline" onClick={() => setReloadBoards(value => value + 1)}>{t("englishCleanup.retryBoard")}</Button></div>}
      {tagError && <div data-testid="board-tags-error" role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border p-3 text-13"><span>{t("englishCleanup.tagError")}</span><Button data-testid="board-tags-retry" variant="outline" onClick={() => setReloadTags(value => value + 1)}>{t("englishCleanup.retryTags")}</Button></div>}
      {notice && <p data-testid={RESERVED_STATE_TESTID.success} role="status" className="rounded-control bg-success-tint px-3 py-2 text-13 text-success-tint-foreground">{notice}</p>}
      <section aria-label={t("englishCleanup.boardFilters")} className="space-y-3 border-b border-border-subtle pb-3"><div className="flex flex-wrap items-center gap-2"><label className="relative min-w-0 basis-full sm:basis-auto sm:flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><span className="sr-only">{t("englishCleanup.searchBoard")}</span><Input ref={searchInput} data-testid="board-search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t("englishCleanup.searchBoard")} className="pl-9" /></label><div className="flex rounded-control border border-border p-1"><Button data-testid="board-filter-active" size="sm" variant={archiveFilter === 'active' ? 'primary' : 'ghost'} aria-pressed={archiveFilter === 'active'} onClick={() => setArchiveFilter('active')}>{t("englishCleanup.active")}</Button><Button data-testid="board-filter-archived" size="sm" variant={archiveFilter === 'archived' ? 'primary' : 'ghost'} aria-pressed={archiveFilter === 'archived'} onClick={() => setArchiveFilter('archived')}><Archive className="mr-1 size-4" aria-hidden />{t("englishCleanup.archived")}</Button></div><Button variant="outline" data-testid="board-tag-catalog" onClick={event => { returnFocus.current = event.currentTarget; setShowTagCatalog(true); }}><Tag className="mr-1 size-4" aria-hidden />{t("englishCleanup.manageTags")}</Button><div className="flex rounded-control border border-border p-1"><Button size="icon" variant={view === 'grid' ? 'primary' : 'ghost'} aria-label={t("englishCleanup.grid")} aria-pressed={view === 'grid'} onClick={() => setView('grid')}><Grid2X2 className="size-4" /></Button><Button size="icon" variant={view === 'list' ? 'primary' : 'ghost'} aria-label={t("englishCleanup.list")} aria-pressed={view === 'list'} onClick={() => setView('list')}><List className="size-4" /></Button></div></div>
        <div><TagFilterBar
          prefix="board-filter"
          business={t("englishCleanup.boardNoun")}
          tags={tags.map(tag => ({ tag: tag.id, label: tag.name }))}
          selected={selectedTags}
          allActive={selectedTags.length === 0 && !untagged}
          onChange={next => { setUntagged(false); setSelectedTags([...next]); }}
          extras={<><Button size="sm" variant={untagged ? 'primary' : 'outline'} aria-pressed={untagged} data-testid="board-filter-untagged" onClick={() => { setSelectedTags([]); setUntagged(true); }}>{t("englishCleanup.untagged")}</Button>{tags.length === 0 && <span className="text-13 text-muted-foreground">{t("englishCleanup.noTags")}</span>}</>}
        /></div>
      </section>
      {(loadingBoards || busy) && <p data-testid={RESERVED_STATE_TESTID.loading} role="status" className="py-4 text-center text-14 text-muted-foreground">{t("englishCleanup.syncBoards")}</p>}
      {loaded && !loadingBoards && !listError && items.length === 0 && <section data-testid={RESERVED_STATE_TESTID.empty} className="rounded-container border border-dashed border-border py-20 text-center"><h2 className="text-20 font-semibold">{filtered ? t("englishCleanup.noBoardsMatch") : archiveFilter === 'archived' ? t("englishCleanup.noArchived") : t("englishCleanup.firstBoard")}</h2><p className="mt-2 text-14 text-muted-foreground">{filtered ? t("englishCleanup.adjustFilters") : t("englishCleanup.openEditor")}</p>{filtered && <Button variant="outline" className="mt-4" onClick={clearFilters}>{t("englishCleanup.clearBoardFilters")}</Button>}</section>}
      {items.length > 0 && <div aria-busy={loadingBoards} className={view === 'grid' ? RESOURCE_GRID_CLASS : 'grid gap-3'}>{items.map(board => <ResourceCard
        key={board.id}
        testId={`board-card-${board.id}`}
        layout={view}
        media={view === 'grid' ? <BoardThumbnail boardId={board.id} name={board.name} coverRegion={board.coverRegion} revisionHint={`${board.updatedAt}:${reloadBoards}`} queue={thumbnailQueue} /> : undefined}
        titleHref={EDITOR_PATH(board.id, isGuestLocal)}
        titleLinkTestId={`board-open-${board.id}`}
        title={board.name}
        meta={`${board.archived ? t("wb.library.metaArchivedPrefix") : ''}${t("wb.library.metaUpdated", { date: new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', { month: 'short', day: 'numeric' }).format(new Date(board.updatedAt)) })} · ${board.role === 'owner' ? t("wb.library.roleOwner") : board.role === 'editor' ? t("wb.library.roleEditor") : t("wb.library.roleViewer")}`}
        menu={<BoardCardMenu board={board} disabled={busy || loadingBoards} onAction={(action, trigger) => openAction(board, action, trigger)} />}
        tags={<ResourceCardTags tags={[...new Set(board.tagIds.map(id => tags.find(tag => tag.id === id)?.name ?? t("wb.library.unknownTag")))]} />}
      />)}</div>}
      {!busy && !loadingBoards && !listError && nextCursor && <div className="flex justify-center"><Button variant="outline" data-testid="board-load-more" onClick={loadMore}>{t("englishCleanup.loadMore")}</Button></div>}
    </div>
    {!isGuestLocal && <BoardCreateDialog open={showCreate} tags={tags} tagsUnavailable={!!tagError} onRetryTags={() => setReloadTags(value => value + 1)} onTag={tag => setTags(value => [...value.filter(item => item.id !== tag.id), tag])} onRestoreFocus={() => createInput.current?.focus()} onClose={message => { setShowCreate(false); setNotice(message); setReloadBoards(value => value + 1); }} onCreated={board => router.push(EDITOR_PATH(board.id))} />}
    {isGuestLocal && guestCreateOpen && (
      <Dialog open onOpenChange={open => { if (!open) { setGuestCreateOpen(false); restoreFocus(); } }}>
        <DialogContent data-testid="guest-board-create-dialog">
          <DialogHeader>
            <DialogTitle>{t("englishCleanup.newBoard")}</DialogTitle>
            <DialogDescription>{t("wb.library.guestCreateDesc")}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              const trimmed = guestBoardName.trim() || t("wb.library.untitledLocalBoard");
              const created = createGuestWhiteboard(window.localStorage, trimmed);
              setGuestCreateOpen(false);
              setReloadBoards(v => v + 1);
              router.push(EDITOR_PATH(created.id, true));
            }}
          >
            <Input
              autoFocus
              aria-label={t("wb.library.localBoardNameAria")}
              data-testid="guest-board-create-name"
              value={guestBoardName}
              maxLength={200}
              onChange={event => setGuestBoardName(event.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => { setGuestCreateOpen(false); restoreFocus(); }}>{t("wb.library.cancel")}</Button>
              <Button type="submit" variant="primary" data-testid="guest-board-create-confirm">{t("wb.library.createAndOpen")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    )}
    {coverBoard && <BoardCoverDialog board={coverBoard} busy={busy} onClose={closeDialog} error={error?.message} onSave={region => void run(async () => {
      const saved = await api.updateBoardCover(coverBoard.id, region);
      updateLocal(saved);
      closeDialog();
      setNotice(region ? t("wb.library.noticeCoverSaved") : t("wb.library.noticeCoverReset"));
    })} />}
    {tagBoard && <BoardTagManager board={tagBoard} tags={tags} busy={busy} onClose={closeDialog} onSave={tagIds => saveTags(tagBoard, tagIds)} />}
    {dialog && <Dialog open onOpenChange={open => { if (!open && !busy) closeDialog(); }}><DialogContent data-testid={`board-${dialog.action}-dialog`}><DialogHeader><DialogTitle>{dialog.action === 'rename' ? t("wb.library.renameTitle") : dialog.action === 'duplicate' ? t("wb.library.duplicateTitle") : t("wb.library.deleteTitle")}</DialogTitle><DialogDescription>{dialog.action === 'delete' ? t("wb.library.deleteDesc") : dialog.action === 'duplicate' ? t("wb.library.duplicateDesc") : t("wb.library.renameDesc")}</DialogDescription></DialogHeader>{dialog.action !== 'delete' && <Input autoFocus aria-label={t("wb.library.boardNameAria")} data-testid="board-dialog-name" value={dialogDuplicate?.targetName ?? dialogName} maxLength={200} disabled={busy || !!dialogDuplicate} onChange={event => setDialogName(event.target.value)} />}{mutationError}<DialogFooter><Button variant="outline" disabled={busy} onClick={closeDialog}>{t("wb.library.cancel")}</Button><Button data-testid="board-dialog-confirm" variant={dialog.action === 'delete' ? 'destructive' : 'primary'} disabled={busy} onClick={mutateBoard}>{dialog.action === 'delete' ? t("wb.library.confirmDelete") : dialogDuplicate ? t("wb.library.retryCreateNamed", { name: dialogDuplicate.targetName }) : dialog.action === 'duplicate' ? t("wb.library.confirmDuplicate") : t("wb.library.save")}</Button></DialogFooter></DialogContent></Dialog>}
    {showTagCatalog && <Dialog open onOpenChange={open => { if (!open && !busy) closeDialog(); }}><DialogContent data-testid="board-tag-catalog-dialog"><DialogHeader><DialogTitle>{t("wb.library.orgTagsTitle")}</DialogTitle><DialogDescription>{t("wb.library.orgTagsDesc")}</DialogDescription></DialogHeader><form className="flex gap-2" onSubmit={createTag}><Input aria-label={t("wb.library.tagName")} data-testid="board-tag-name" value={pendingTagCreate?.payload.name ?? tagName} maxLength={40} disabled={busy || !!pendingTagCreate} onChange={event => setTagName(event.target.value)} placeholder={t("wb.library.tagName")}/><Button variant="primary" type="submit" data-testid="board-tag-create" disabled={busy}>{pendingTagCreate ? t("wb.library.retryCreateNamed", { name: pendingTagCreate.payload.name }) : t("wb.library.create")}</Button></form><ul className="max-h-64 space-y-2 overflow-auto">{tags.map(tag => { const renamePending = pendingTagRenames.current.get(tag.id), deletePending = pendingTagDeletes.current.get(tag.id); return <li key={tag.id} className="flex min-h-11 flex-wrap items-center gap-2 rounded-control border border-border p-2"><Input aria-label={t("wb.library.tagItemAria", { name: tag.name })} value={renamePending?.payload.name ?? tagEdits[tag.id] ?? tag.name} maxLength={40} disabled={busy || !!renamePending || !!deletePending} onChange={event => setTagEdits(value => ({ ...value, [tag.id]: event.target.value }))}/><Button size="sm" variant="outline" disabled={busy || !!deletePending || (!renamePending && (tagEdits[tag.id] ?? tag.name).trim() === tag.name)} onClick={() => saveTagName(tag)}>{renamePending ? t("wb.library.retryNamed", { name: renamePending.payload.name }) : t("wb.library.rename")}</Button><Button size="sm" variant={deletingTagId === tag.id ? 'destructive' : 'ghost'} disabled={busy || !!renamePending} onClick={() => removeTag(tag)}>{deletePending ? t("wb.library.retryDelete") : deletingTagId === tag.id ? t("wb.library.confirmDeleteTag") : t("wb.library.delete")}</Button></li>; })}</ul><DialogFooter><Button onClick={closeDialog}>{t("wb.library.done")}</Button></DialogFooter></DialogContent></Dialog>}
  </main>;
}
