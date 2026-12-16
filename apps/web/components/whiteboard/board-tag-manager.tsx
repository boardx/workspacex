'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n/provider';
import { Input } from '@/components/ui/input';
import { whiteboard as C } from '@repo/contracts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Board, BoardTag } from '@/lib/live-whiteboard';

export function BoardTagManager({ board, tags, busy, onClose, onSave }: { board: Board; tags: BoardTag[]; busy: boolean; onClose: () => void; onSave: (tagIds: string[]) => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const visibleTags = tags.filter(tag => tag.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const [selected, setSelected] = useState(board.tagIds);
  useEffect(() => setSelected(board.tagIds), [board]);
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent data-testid="board-tags-dialog">
    <DialogHeader><DialogTitle>{t("wb.tagManager.title", { name: board.name })}</DialogTitle><DialogDescription>{t("wb.tagManager.desc")}</DialogDescription></DialogHeader>
    {tags.length > 1 && <Input type="search" aria-label={t("englishCleanup.findBoardTag")} placeholder={t("englishCleanup.findBoardTag")} value={query} onChange={event => setQuery(event.target.value)}/>}
    <div className="grid max-h-64 gap-2 overflow-auto py-1">{tags.length === 0 ? <p className="text-13 text-muted-foreground">{t("wb.tagManager.empty")}</p> : visibleTags.length === 0 ? <p role="status" className="text-13 text-muted-foreground">{t("englishCleanup.noBoardTagsMatch")}</p> : visibleTags.map(tag => <label key={tag.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-border px-3 text-14 transition-colors duration-base hover:bg-muted"><input type="checkbox" checked={selected.includes(tag.id)} disabled={busy || (!selected.includes(tag.id) && !C.BoardTagIds.safeParse([...selected, tag.id]).success)} onChange={() => setSelected(value => value.includes(tag.id) ? value.filter(id => id !== tag.id) : [...value, tag.id])} />{tag.name}</label>)}</div>
    <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("wb.library.cancel")}</Button><Button variant="primary" type="button" data-testid="board-tags-save" disabled={busy} onClick={() => onSave(selected)}>{t("wb.tagManager.save")}</Button></DialogFooter>
  </DialogContent></Dialog>;
}
