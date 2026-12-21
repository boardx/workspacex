"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { TagField, commitDraft } from "@/components/ui/tag-input";
import type { TagInputLimits } from "@repo/contracts";

export type HistoryMetadata = { name: string; tags: readonly string[] };

export function StudioMetadataDialog({ nameField, business, prefix, open, initialName, initialTags, knownTags, tagLimits, onOpenChange, onSave, onCloseAutoFocus }: {
  nameField?: { limit: number; requiredMessage: string };
  business: string; prefix: string; open: boolean; initialName: string; initialTags: readonly string[]; knownTags?: ReadonlyMap<string, number>; tagLimits: TagInputLimits;
  onCloseAutoFocus?: (event: Event) => void;
  onOpenChange: (open: boolean) => void; onSave: (draft: HistoryMetadata) => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = React.useState(initialName);
  const [tags, setTags] = React.useState<readonly string[]>([...initialTags]);
  const [draft, setDraft] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const busy = React.useRef(false);
  const failureRef = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => { if (failed) failureRef.current?.focus(); }, [failed]);
  const invalid = Boolean(nameField && !name.trim());
  const initialTagsKey = JSON.stringify(initialTags);
  React.useEffect(() => {
    if (open) { setName(initialName); setTags(JSON.parse(initialTagsKey) as string[]); setDraft(""); setFailed(false); }
  }, [open, initialName, initialTagsKey]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy.current || !name.trim()) return;
    busy.current = true; setSaving(true); setFailed(false);
    try { await onSave({ name: name.trim(), tags: commitDraft(tags, draft, tagLimits) }); onOpenChange(false); }
    catch { setFailed(true); }
    finally { busy.current = false; setSaving(false); }
  }
  return <Dialog open={open} onOpenChange={value => { if (!busy.current) onOpenChange(value); }}><DialogContent hideClose={saving} onCloseAutoFocus={onCloseAutoFocus} data-testid={`${prefix}-edit-dialog`} className="w-[calc(100%-2rem)] max-w-md overflow-y-auto p-6">
    <DialogTitle>{t("studio.editTitle", { business })}</DialogTitle><DialogDescription>{t("studio.editDescription")}</DialogDescription>
    <form onSubmit={save} className="mt-4 space-y-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`${prefix}-edit-name`}>{t("studio.name", { business })}</Label>
          {nameField && <span className="text-12 tabular-nums text-muted-foreground">{name.length}/{nameField.limit}</span>}
        </div>
        <Input autoFocus id={`${prefix}-edit-name`} data-testid={`${prefix}-edit-name`} maxLength={nameField?.limit ?? 100}
          aria-invalid={invalid || undefined} aria-describedby={invalid ? `${prefix}-invalid-name` : undefined}
          disabled={saving} value={name} onChange={event => { setFailed(false); setName(event.target.value); }} />
        {invalid && <p id={`${prefix}-invalid-name`} role="alert" className="text-12 text-destructive">{nameField?.requiredMessage}</p>}
      </div>
      <TagField value={tags} onChange={value => { setFailed(false); setTags(value); }} draft={draft} onDraftChange={value => { setFailed(false); setDraft(value); }} knownTags={knownTags} disabled={saving} {...tagLimits} testIdPrefix={`${prefix}-edit-tag`} />
      {failed && <p role="alert" tabIndex={-1} ref={failureRef} data-testid={`${prefix}-edit-error`} className="text-12 text-destructive">{t("studio.saveFailed")}</p>}
      <div className="flex justify-end gap-3"><Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button><Button type="submit" variant="primary" data-testid={`${prefix}-edit-submit`} disabled={saving || !name.trim()}>{t(saving ? "studio.saving" : "studio.save")}</Button></div>
    </form>
  </DialogContent></Dialog>;
}

export function StudioDeleteDialog({ business, prefix, name, description, open, onOpenChange, onConfirm, onCloseAutoFocus }: {
  business: string; prefix: string; name: string; description: string; open: boolean;
  onCloseAutoFocus?: (event: Event) => void;
  onOpenChange: (open: boolean) => void; onConfirm: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const failureRef = React.useRef<HTMLParagraphElement>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const busy = React.useRef(false);
  React.useEffect(() => { if (open) setFailed(false); }, [open]);
  React.useEffect(() => { if (failed) failureRef.current?.focus(); }, [failed]);
  async function remove() {
    if (busy.current) return;
    busy.current = true; setDeleting(true); setFailed(false);
    try { await onConfirm(); onOpenChange(false); } catch { setFailed(true); }
    finally { busy.current = false; setDeleting(false); }
  }
  return <Dialog open={open} onOpenChange={value => { if (!busy.current) onOpenChange(value); }}><DialogContent hideClose={deleting} onCloseAutoFocus={onCloseAutoFocus} data-testid={`${prefix}-delete-dialog`} className="w-[calc(100%-2rem)] max-w-md overflow-y-auto p-6">
    <DialogTitle>{t("studio.deleteTitle", { business })}</DialogTitle><DialogDescription className="break-words">“{name}”{description}</DialogDescription>
    {failed && <p ref={failureRef} tabIndex={-1} role="alert" data-testid={`${prefix}-delete-error`} className="text-12 text-destructive">{t("studio.deleteFailed")}</p>}
    <div className="mt-4 flex justify-end gap-3"><Button variant="outline" disabled={deleting} onClick={() => onOpenChange(false)}>{t("common.cancel")}</Button><Button variant="destructive" disabled={deleting} data-testid={`${prefix}-delete-confirm`} onClick={() => void remove()}>{t(deleting ? "studio.deleting" : "studio.confirmDelete")}</Button></div>
  </DialogContent></Dialog>;
}

export function StudioHistoryManagement({ business, prefix, id, name, tags, knownTags, tagLimits, deleteDescription, onSave, onDelete }: {
  business: string; prefix: string; id: string; name: string; tags: readonly string[]; knownTags?: ReadonlyMap<string, number>; tagLimits: TagInputLimits; deleteDescription: string;
  onSave: (draft: HistoryMetadata) => void | Promise<void>; onDelete: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [mode, setMode] = React.useState<"edit" | "delete" | null>(null);
  return <><DropdownMenu.Root><DropdownMenu.Trigger asChild><Button variant="ghost" size="icon" aria-label={t("studio.moreActions", { name })} data-testid={`${prefix}-history-actions-${id}`}><MoreHorizontal className="size-4" aria-hidden /></Button></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content align="end" className="z-50 min-w-32 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md">
    <DropdownMenu.Item data-testid={`${prefix}-history-edit-${id}`} onSelect={() => setMode("edit")} className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-12 transition-colors focus:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Pencil className="size-4" aria-hidden />{t("studio.edit")}</DropdownMenu.Item>
    <DropdownMenu.Item data-testid={`${prefix}-history-delete-${id}`} onSelect={() => setMode("delete")} className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-12 text-destructive transition-colors focus:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Trash2 className="size-4" aria-hidden />{t("studio.delete")}</DropdownMenu.Item>
  </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
    <StudioMetadataDialog business={business} prefix={prefix} open={mode === "edit"} initialName={name} initialTags={tags} knownTags={knownTags} tagLimits={tagLimits} onOpenChange={open => { if (!open) setMode(null); }} onSave={onSave} />
    <StudioDeleteDialog business={business} prefix={prefix} name={name} description={deleteDescription} open={mode === "delete"} onOpenChange={open => { if (!open) setMode(null); }} onConfirm={onDelete} />
  </>;
}
