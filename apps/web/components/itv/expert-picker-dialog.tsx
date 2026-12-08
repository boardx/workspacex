"use client";
import { interviewCategoryText } from "@/lib/interview-category-text";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ExpertAvatarEditor } from "@/components/itv/expert-avatar";
import {
  MOCK_DIGITAL_EXPERTS,
} from "@/lib/mock/digital-expert-personas";

export interface ExpertPickerItem {
  readonly expertId: string;
  readonly displayName: string;
  readonly role: string;
  readonly category: string;
  readonly bio: string;
}

export function ExpertPickerDialog({
  open,
  selectedExpertIds,
  onOpenChange,
  onConfirm,
  experts = MOCK_DIGITAL_EXPERTS,
  description,
}: {
  open: boolean;
  selectedExpertIds: readonly string[];
  onOpenChange: (open: boolean) => void;
  onConfirm: (expertIds: readonly string[]) => void;
  experts?: readonly ExpertPickerItem[];
  description?: string;
}) {
 const { t, locale } = useI18n();
  const pickerId = React.useId();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<string | null>(null);
  const [pendingIds, setPendingIds] = React.useState<readonly string[]>(selectedExpertIds);

  const selectionKey = JSON.stringify(selectedExpertIds);
  React.useEffect(() => {
    if (!open) return;
    setPendingIds(JSON.parse(selectionKey) as string[]);
    setQuery("");
    setCategory(null);
  }, [open, selectionKey]);

  const normalizedQuery = query.trim().toLocaleLowerCase("zh-CN");
  const categories = Array.from(new Set(experts.map(expert => expert.category)));
  const activeCategory = category && categories.includes(category) ? category : null;
  const filteredExperts = experts.filter((expert) => {
    if (activeCategory && expert.category !== activeCategory) return false;
    if (!normalizedQuery) return true;
    return `${expert.displayName} ${expert.role} ${expert.bio} ${interviewCategoryText(expert.category, locale)}`.toLocaleLowerCase("zh-CN").includes(normalizedQuery);
  });
  const original = new Set(selectedExpertIds);
  const available = new Set(experts.map(expert => expert.expertId));
  const currentIds = pendingIds.filter(id => original.has(id) || available.has(id));
  const selected = new Set(currentIds);
  const addedCount = currentIds.filter((expertId) => !original.has(expertId)).length;

  function toggle(expertId: string, checked: boolean) {
    if (original.has(expertId)) return;
    setPendingIds((current) => checked
      ? Array.from(new Set([...current, expertId]))
      : current.filter((id) => id !== expertId));
  }

  function close() {
    onOpenChange(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-background-foreground/35 backdrop-blur-sm" />
        <Dialog.Content
          data-testid="itv-expert-picker-dialog"
          onOpenAutoFocus={event => {
            if (searchRef.current) {
              event.preventDefault();
              searchRef.current.focus();
            }
          }}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[min(88vh,760px)] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <header className="flex items-start justify-between gap-4 border-b border-border p-6">
            <div>
              <Dialog.Title className="text-2xl font-semibold">{t("itv.picker.title")}</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm text-muted-foreground">{description ?? t("itv.picker.description")}</Dialog.Description>
            </div>
            <Dialog.Close asChild><Button type="button" variant="ghost" size="icon" aria-label={t("itv.picker.close")}><X className="size-4" aria-hidden /></Button></Dialog.Close>
          </header>

          <div className="grid min-h-0 flex-1 grid-rows-[auto_auto_1fr] gap-4 p-6">
            <label className="relative block">
              <Search aria-hidden className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input ref={searchRef} aria-label={t("itv.picker.search")} data-testid="itv-expert-picker-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("itv.picker.placeholder")} className="h-10 pl-9" />
            </label>
            <div className="flex gap-2 overflow-x-auto pb-1">
              <CategoryButton active={activeCategory === null} onClick={() => setCategory(null)}>{t("itv.picker.all")}</CategoryButton>
              {categories.map((value) => <CategoryButton key={value} active={activeCategory === value} onClick={() => setCategory(value)}>{interviewCategoryText(value, locale)}</CategoryButton>)}
            </div>
            <div className="min-h-0 overflow-y-auto rounded-xl border border-border">
              {filteredExperts.length ? <ul className="divide-y divide-border">{filteredExperts.map((expert) => {
                const isOriginal = original.has(expert.expertId);
                const isChecked = selected.has(expert.expertId);
                return <li key={expert.expertId} style={{ overflowWrap: "anywhere" }} className="flex items-start gap-3 p-4 transition-colors hover:bg-muted/40">
                  <Checkbox
                    id={`${pickerId}-${expert.expertId}`}
                    aria-label={t("itv.picker.select", { name: expert.displayName })}
                    checked={isChecked}
                    disabled={isOriginal}
                    onChange={(event) => toggle(expert.expertId, event.currentTarget.checked)}
                  />
                  <ExpertAvatarEditor expertId={expert.expertId} displayName={expert.displayName} compact />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><label htmlFor={`${pickerId}-${expert.expertId}`} className="cursor-pointer font-bold">{expert.displayName}</label><span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">{interviewCategoryText(expert.category, locale)}</span>{isOriginal && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Check className="size-3" aria-hidden />{t("itv.picker.added")}</span>}</div>
                    <p className="mt-1 text-xs text-muted-foreground">{expert.role}</p>
                    <p className="mt-2 line-clamp-2 text-xs leading-5 text-muted-foreground">{expert.bio}</p>
                  </div>
                </li>;
              })}</ul> : <div className="grid min-h-48 place-items-center p-8 text-sm text-muted-foreground">{t("itv.picker.empty")}</div>}
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
            <p className="text-xs text-muted-foreground">{t("itv.picker.count", { current: selectedExpertIds.length, added: addedCount })}</p>
            <div className="flex gap-3"><Button type="button" variant="outline" onClick={close}>{t("itv.cancel")}</Button><Button data-testid="itv-expert-picker-confirm" type="button" variant="primary" disabled={!addedCount} onClick={() => { onConfirm(currentIds); close(); }}>{t("itv.picker.confirm")}</Button></div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CategoryButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={active ? "shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs text-primary-foreground" : "shrink-0 rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-background-foreground"}>{children}</button>;
}
