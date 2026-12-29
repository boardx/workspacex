"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WorkflowActionButton, WorkflowActionBar } from "@/components/research-studio/research-workflow-actions";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TagField, commitDraft } from "@/components/ui/tag-input";
import { tagInputLimits, personalRealtimeTranscription } from "@repo/contracts";
const NAME_TIMESTAMP = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

const NAME_LIMIT = personalRealtimeTranscription.operations.createPersonalTranscription.in.shape.name.maxLength;
const TAG_LIMITS = tagInputLimits(personalRealtimeTranscription.operations.createPersonalTranscription.in.shape.tags);


const SCENARIO_PRESET_ITEMS = [
  { id: "general_meeting", labelKey: "rec.scenario.general_meeting", tagZh: "会议", tagEn: "meeting" },
  { id: "user_interview", labelKey: "rec.scenario.user_interview", tagZh: "访谈", tagEn: "interview" },
  { id: "workshop_brainstorm", labelKey: "rec.scenario.workshop_brainstorm", tagZh: "共创", tagEn: "workshop" },
  { id: "quick_memo", labelKey: "rec.scenario.quick_memo", tagZh: "速记", tagEn: "memo" },
] as const;

export interface NewTranscriptionDraft {
  readonly name: string;
  readonly tags: readonly string[];
}

export function CreateTranscriptionDialog({
  open, onOpenChange, onCreate, knownTags, openerRef, localOnly,
}: {
  open: boolean;
  localOnly?: boolean;
  openerRef?: React.RefObject<HTMLElement>;
  onOpenChange: (open: boolean) => void;
  onCreate: (draft: NewTranscriptionDraft) => void | Promise<void>;
  /** 已有标签词表（`标签 → 用量`），给输入框做建议；不给就没有建议。 */
  knownTags?: ReadonlyMap<string, number>;
}) {
  const { t, locale } = useI18n();
  const [selectedScenario, setSelectedScenario] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const nameTouched = React.useRef(false);
  const openedAt = React.useRef<Date | null>(null);
  React.useEffect(() => {
    if (!open) {
      nameTouched.current = false;
      openedAt.current = null;
      return;
    }
    openedAt.current ??= new Date();
    if (!nameTouched.current) setName(t("rec.create.default", { timestamp: NAME_TIMESTAMP.format(openedAt.current) }));
  }, [open, t]);
  const [tags, setTags] = React.useState<readonly string[]>([]);
  const [tagDraft, setTagDraft] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const pending = React.useRef(false);
  const [submitError, setSubmitError] = React.useState(false);
  const errorRef = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => { if (submitError) errorRef.current?.focus(); }, [submitError]);
  const opener = React.useRef<HTMLElement | null>(null);
  const nameInput = React.useRef<HTMLInputElement | null>(null);
  const created = React.useRef(false);
  React.useLayoutEffect(() => {
    if (open && !nameTouched.current && nameInput.current === document.activeElement) nameInput.current?.select();
  }, [open, name]);

  const invalid = nameTouched.current && !name.trim();
  const submittedTags = commitDraft(tags, tagDraft, TAG_LIMITS);

  function reset() {
    nameTouched.current = false;
    openedAt.current = null;
    setSelectedScenario(null);
    setName("");
    setTags([]);
    setTagDraft("");
    setSubmitError(false);
  }

  function changeOpen(next: boolean) {
    onOpenChange(next);
    if (!next) reset();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextName = name.trim();
    if (!nextName || pending.current) return;
    pending.current = true;
    nameTouched.current = true;
    setSubmitting(true);
    setSubmitError(false);
    try {
      await onCreate({ name: nextName, tags: submittedTags });
      created.current = true;
      changeOpen(false);
    } catch {
      setSubmitError(true);
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={next => { if (!pending.current) changeOpen(next); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-background-foreground/35 backdrop-blur-sm animate-in fade-in" />
        <Dialog.Content
          data-testid="rec-create-dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            created.current = false;
            opener.current = openerRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
            nameInput.current?.focus();
            if (!nameTouched.current) nameInput.current?.select();
          }}
          onCloseAutoFocus={(event) => {
            // This controlled dialog has no Radix Trigger. Cancel restores the
            // actual opener; successful creation leaves navigation focus alone.
            event.preventDefault();
            const target = opener.current;
            if (!created.current && target?.isConnected && !target.matches(":disabled,[aria-disabled=true]") && !target.closest("[hidden],[inert]") && target.matches("button:not(:disabled),a[href],input:not(:disabled),[tabindex]:not([tabindex='-1'])")) target.focus();
            opener.current = null;
          }}
          className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-card p-5 text-card-foreground shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <Dialog.Title className="text-20 font-semibold tracking-tight">{t("rec.create.title")}</Dialog.Title>
              <Dialog.Description className="text-13 leading-5 text-muted-foreground">{t(localOnly ? "rec.history.localGuide" : "rec.create.description")}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button type="button" size="icon" variant="ghost" disabled={submitting} aria-label={t("rec.create.close")}>
                <X aria-hidden className="h-4 w-4" />
              </Button>
            </Dialog.Close>
          </div>

          <form className="mt-4 flex flex-col gap-4" aria-busy={submitting} onSubmit={submit}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
            }}>
            <div className="flex flex-col gap-1.5" data-testid="rec-scenario-presets">
              <span className="text-12 font-medium text-muted-foreground">{t("rec.scenario.label")}</span>
              <div className="flex flex-wrap gap-1.5">
                {SCENARIO_PRESET_ITEMS.map((preset) => {
                  const presetTag = locale === "zh-CN" ? preset.tagZh : preset.tagEn;
                  const active = selectedScenario === preset.id;
                  return (
                    <Button
                      key={preset.id}
                      type="button"
                      size="xs"
                      disabled={submitting}
                      variant={active ? "primary" : "outline"}
                      data-testid={`rec-scenario-${preset.id.replace(/_/g, "-")}`}
                      onClick={() => {
                        setSubmitError(false);
                        setSelectedScenario(preset.id);
                        setTags((prev) =>
                          prev.includes(presetTag) || prev.length >= (TAG_LIMITS.maxTags ?? 5)
                            ? prev
                            : [...prev, presetTag],
                        );
                        if (!nameTouched.current) {
                          const ts = NAME_TIMESTAMP.format(openedAt.current ?? new Date());
                          setName(`${t(preset.labelKey)} ${ts}`.slice(0, NAME_LIMIT ?? 100));
                        }
                      }}
                    >
                      {t(preset.labelKey)}
                    </Button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="rec-create-name" className="text-13 text-card-foreground">{t("rec.create.name")}</Label>
                <span data-testid="rec-create-name-count" className="text-12 tabular-nums text-muted-foreground">{name.length}/{NAME_LIMIT}</span>
              </div>
              <Input
                id="rec-create-name"
                data-testid="rec-create-name"
                value={name}
                disabled={submitting}
                required
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? "rec-create-empty-name" : undefined}
                maxLength={NAME_LIMIT ?? undefined}
                placeholder={t("rec.create.placeholder")}
                ref={nameInput}
                onChange={(event) => { setSubmitError(false); nameTouched.current = true; setName(event.target.value); }}
                className="h-10 aria-invalid:border-destructive"
              />
              {invalid && <div className="flex flex-wrap items-center justify-between gap-1 text-12">
                <span id="rec-create-empty-name" role="alert" className="text-destructive">{t("rec.create.emptyName")}</span>
                <Button variant="ghost" size="xs" type="button" onClick={() => {
                  nameTouched.current = false;
                  setName(t("rec.create.default", { timestamp: NAME_TIMESTAMP.format(openedAt.current ?? new Date()) }));
                  nameInput.current?.focus();
                }}>{t("rec.create.restore")}</Button>
              </div>}
            </div>

            <div className="flex flex-col gap-2">
              <TagField
                value={tags}
                onChange={next => { setSubmitError(false); setTags(next); }}
                draft={tagDraft}
                onDraftChange={next => { setSubmitError(false); setTagDraft(next); }}
                disabled={submitting}
                knownTags={knownTags}
                {...TAG_LIMITS}
                testIdPrefix="rec-create-tag"
              />
              {submittedTags.length > tags.length && <p className="text-12 text-muted-foreground">{t("rec.create.draft")}</p>}
            </div>
            {submitError && <p role="alert" tabIndex={-1} ref={errorRef} className="rounded-md border border-destructive/30 p-3 text-13 text-destructive">{t("rec.create.failed")}</p>}
            <WorkflowActionBar placement="footer" className="mt-0 border-t border-border-subtle pt-4">
              <WorkflowActionButton data-testid="rec-create-cancel" disabled={submitting} type="button" variant="outline" onClick={() => changeOpen(false)}>
                {t("common.cancel")}
              </WorkflowActionButton>
              <WorkflowActionButton data-testid="rec-create-submit" type="submit" variant="primary" loading={submitting} disabled={!name.trim() || submitting}>
                {submitting ? t("rec.create.creating") : t("rec.create.open")}
              </WorkflowActionButton>
            </WorkflowActionBar>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
