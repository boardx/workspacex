"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TagField, commitDraft } from "@/components/ui/tag-input";
import { useI18n } from "@/lib/i18n/provider";
import { tagInputLimits, research } from "@repo/contracts";
const TAG_LIMITS = tagInputLimits(research.GuidedResearchMetadata.shape.tags);

export interface GuidedResearchCreateDraft {
  readonly title: string;
  readonly tags: readonly string[];
}

export function CreateGuidedResearchDialog({
  open,
  onOpenChange,
  onContinue,
  knownTags,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onContinue: (draft: GuidedResearchCreateDraft) => void;
  /** Known tag vocabulary used for tag autocomplete suggestions. */
  knownTags?: ReadonlyMap<string, number>;
}) {
  const { t } = useI18n();
  const defaultName = React.useRef(t("studioSuite.research.create.untitled"));
  const [title, setTitle] = React.useState(defaultName.current);
  const [tags, setTags] = React.useState<readonly string[]>([]);
  const [tagDraft, setTagDraft] = React.useState("");

  React.useEffect(() => {
    if (!open) {
      defaultName.current = t("studioSuite.research.create.untitled");
      setTitle(defaultName.current);
    }
  }, [open, t]);

  function reset() {
    defaultName.current = t("studioSuite.research.create.untitled");
    setTitle(defaultName.current);
    setTags([]);
    setTagDraft("");
  }

  function changeOpen(next: boolean) {
    onOpenChange(next);
    if (!next) reset();
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextTitle = title.trim();
    if (!nextTitle) return;
    const submittedTags = commitDraft(tags, tagDraft, TAG_LIMITS);
    onContinue({ title: nextTitle, tags: submittedTags });
    changeOpen(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-background-foreground/35 backdrop-blur-sm animate-in fade-in" />
        <Dialog.Content
          data-testid="research-create-dialog"
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-card p-7 text-card-foreground shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <Dialog.Title className="text-20 font-semibold tracking-tight">{t("studioSuite.research.create.title")}</Dialog.Title>
              <Dialog.Description className="text-12 text-muted-foreground">{t("studioSuite.research.create.description")}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button type="button" size="icon" variant="ghost" aria-label={t("studioSuite.research.create.close")}><X className="h-4 w-4" aria-hidden /></Button>
            </Dialog.Close>
          </div>

          <form className="mt-6 flex flex-col gap-5" onSubmit={submit}>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="research-create-name" className="text-13">{t("studioSuite.research.create.name")}</Label>
                <span className="text-11 text-muted-foreground">{title.length}/100</span>
              </div>
              <Input
                id="research-create-name"
                data-testid="research-create-name"
                value={title}
                maxLength={100}
                placeholder={t("studioSuite.research.create.placeholder")}
                autoFocus
                onChange={(event) => setTitle(event.target.value)}
                className="h-10"
              />
            </div>

            <div className="flex flex-col gap-2">
              <TagField
                value={tags}
                onChange={setTags}
                draft={tagDraft}
                onDraftChange={setTagDraft}
                knownTags={knownTags}
                {...TAG_LIMITS}
                testIdPrefix="research-create-tag"
              />
            </div>

            <div className="mt-2 flex justify-end gap-3">
              <Button asChild type="button" variant="ghost" size="lg" className="mr-auto"><a href="/research/new">{t("studioSuite.research.create.direct")}</a></Button>
              <Button type="button" variant="outline" size="lg" className="min-w-24" onClick={() => changeOpen(false)}>{t("studioSuite.research.create.cancel")}</Button>
              <Button data-testid="research-create-submit" type="submit" variant="primary" size="lg" className="min-w-28" disabled={!title.trim()}>{t("studioSuite.research.create.submit")}</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
