'use client';
import { useI18n } from "@/lib/i18n/provider";
import { useRef, useState } from 'react';
import { whiteboard as C } from '@repo/contracts';
import { Plus, Tag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import * as api from '@/lib/live-whiteboard';
import { ApiError } from '@/lib/api-client';

type Props = { open: boolean; tags: api.BoardTag[]; tagsUnavailable: boolean; onRetryTags(): void; onTag(tag: api.BoardTag): void; onClose(notice: string): void; onCreated(board: api.Board): void; onRestoreFocus(): void };
const definite = (cause: unknown) => cause instanceof ApiError && [400, 401, 403, 404, 409, 412].includes(cause.status);
const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every(id => b.includes(id));

/** Keep uncertain requests across closing/reopening; a retry must never create another board. */
export function BoardCreateDialog({ open, tags, tagsUnavailable, onRetryTags, onTag, onClose, onCreated, onRestoreFocus }: Props) {
  const { t } = useI18n();
  const [name, setName] = useState<string | null>(null), [selected, setSelected] = useState<string[]>([]), [search, setSearch] = useState('');
  const [pending, setPending] = useState<api.CreateBoardInput | null>(null), [created, setCreated] = useState<api.Board | null>(null);
  const [pendingTag, setPendingTag] = useState<{ requestId: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const inFlight = useRef(false), nameInput = useRef<HTMLInputElement>(null), confirmButton = useRef<HTMLButtonElement>(null);
  const frozen = !!pending || !!created;
  const close = () => {
    if (inFlight.current) return;
    onClose(created ? t("wb.createDialog.createdTagsPending") : pending ? t("wb.createDialog.createPending") : '');
    if (!pending && !created && !pendingTag) { setName(null); setSelected([]); setSearch(''); setError(''); }
  };
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const matchingTag = tags.find(tag => tag.name.toLocaleLowerCase() === normalizedSearch);
  const addTag = async () => {
    if (inFlight.current || frozen) return;
    const input = pendingTag ?? { requestId: crypto.randomUUID(), name: search.trim() };
    if (!C.BoardTagName.safeParse(input.name).success) { setError(t("wb.library.errTagNameLength")); return; }
    inFlight.current = true; setBusy(true); setError(''); setPendingTag(input);
    try { const tag = await api.createBoardTag(input); onTag(tag); setSelected(value => [...new Set([...value, tag.id])]); setPendingTag(null); setSearch(''); }
    catch (cause) { if (definite(cause)) setPendingTag(null); setError(t("wb.createDialog.tagCreateFailed")); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const submit = async () => {
    if (inFlight.current || pendingTag) return;
    if (!frozen && search.trim()) { setError(t("wb.createDialog.tagInputIncomplete")); return; }
    if (!C.Board.shape.name.safeParse((name ?? t("englishCleanup.untitledBoard")).trim()).success) { setError(t("wb.library.errBoardNameLength")); return; }
    inFlight.current = true; setBusy(true); setError('');
    let board = created;
    try {
      if (!board) {
        const input = pending ?? { requestId: crypto.randomUUID(), name: (name ?? t("englishCleanup.untitledBoard")).trim() }; setPending(input);
        try { board = await api.createBoard(input); setCreated(board); setPending(null); }
        catch (cause) { if (definite(cause)) setPending(null); throw cause; }
      } else {
        // An earlier PATCH may have committed despite a lost response. Read before retrying.
        const current = await api.getBoard(board.id);
        if (!sameTags(current.tagIds, selected) && current.tagsRevision !== board.tagsRevision) {
          setError(t("wb.createDialog.tagsConflict")); return;
        }
        board = current;
      }
      if (selected.length && !sameTags(board.tagIds, selected)) board = await api.updateBoard(board.id, { tagIds: selected, expectedTagsRevision: board.tagsRevision });
      onCreated(board);
    } catch { setError(board ? t("wb.createDialog.tagsSaveUnconfirmed") : t("wb.createDialog.createUnconfirmed")); }
    finally { inFlight.current = false; setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={next => { if (!next) close(); }}><DialogContent data-testid="board-create-dialog" className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto motion-reduce:transition-none sm:max-w-lg" onOpenAutoFocus={event => { event.preventDefault(); if (frozen) confirmButton.current?.focus(); else { nameInput.current?.focus(); nameInput.current?.select(); } }} onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }} onInteractOutside={event => { if (busy) event.preventDefault(); }}>
    <DialogHeader><DialogTitle>{t("englishCleanup.newBoard")}</DialogTitle><DialogDescription>{t("englishCleanup.boardDialog")}</DialogDescription></DialogHeader>
    <form className="space-y-5" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <div className="space-y-2"><label htmlFor="new-board-name" className="text-14 font-medium">{t("englishCleanup.boardName")}</label><Input id="new-board-name" ref={nameInput} data-testid="board-create-name" value={name ?? t("englishCleanup.untitledBoard")} onChange={event => setName(event.target.value)} maxLength={200} disabled={busy || frozen} className="min-h-11" /></div>
      <fieldset disabled={busy || frozen || !!pendingTag} className="space-y-3"><legend className="mb-2 flex items-center gap-2 text-14 font-medium"><Tag className="size-4" aria-hidden />{t("englishCleanup.tags")} <span className="font-normal text-muted-foreground">{t("englishCleanup.tagLimit")}</span></legend>
        {tagsUnavailable && <div role="status" className="text-13">{t("englishCleanup.tagsUnavailable")}<Button type="button" variant="ghost" onClick={onRetryTags}>{t("englishCleanup.retryLoad")}</Button></div>}
        <Input aria-label={t("englishCleanup.tagSearch")} placeholder={t("englishCleanup.tagSearch")} maxLength={40} value={pendingTag?.name ?? search} disabled={!!pendingTag || busy || frozen} onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || !search.trim()) return;
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            event.preventDefault();
            if (!matchingTag) return;
            if (!selected.includes(matchingTag.id) && !C.BoardTagIds.safeParse([...selected, matchingTag.id]).success) return;
            setSelected(value => value.includes(matchingTag.id) ? value : [...value, matchingTag.id]);
            setSearch(''); setError('');
          }} />
        <div className="flex max-h-40 flex-wrap gap-2 overflow-auto">{tags.filter(tag => tag.name.toLocaleLowerCase().includes(normalizedSearch)).map(tag => <label key={tag.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-border px-3 text-14"><input type="checkbox" checked={selected.includes(tag.id)} disabled={!selected.includes(tag.id) && selected.length >= 20} onChange={event => { setSelected(value => event.target.checked ? [...value, tag.id] : value.filter(id => id !== tag.id)); setSearch(''); }} />{tag.name}</label>)}</div>
        {(!pendingTag && search.trim() && !matchingTag) && <Button type="button" variant="outline" className="min-h-11" disabled={busy || frozen || selected.length >= 20} onClick={() => void addTag()}><Plus className="mr-1 size-4" aria-hidden />{t("englishCleanup.addTag", { name: search.trim() })}</Button>}
        <p className="text-12 text-muted-foreground">{t("englishCleanup.selectedTags", { count: selected.length })}</p>
      </fieldset>
      {pendingTag && <div className="space-y-2 rounded-control border border-border p-3 text-13"><p>{t("wb.createDialog.pendingTagNotice", { name: pendingTag.name })}</p><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={() => void addTag()}>{t("wb.createDialog.retryAddTag")}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => { setPendingTag(null); setSearch(''); setError(''); }}>{t("wb.createDialog.skipTagContinue")}</Button></div></div>}
      {error && <p role="alert" data-testid="board-create-error" className="rounded-control border border-destructive p-3 text-13">{error}</p>}
      <DialogFooter><Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={close}>{created ? t("englishCleanup.keepBoard") : t("englishCleanup.cancel")}</Button><Button ref={confirmButton} type="submit" className="min-h-11" variant="primary" data-testid="board-create-confirm" disabled={busy || !!pendingTag}>{busy ? t("englishCleanup.saving") : created ? t("englishCleanup.retrySaveOpen") : pending ? t("englishCleanup.retryCreateOpen") : t("englishCleanup.createOpen")}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}
