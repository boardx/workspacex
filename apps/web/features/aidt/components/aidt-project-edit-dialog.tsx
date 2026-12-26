"use client";

import * as React from "react";
import { project } from "@repo/contracts";
import { PROJECT_NAME_MAX_LENGTH } from "@/components/project/create-project-form";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { AidtFormDialogContent, AidtProjectFields } from "./aidt-form-dialog";
import styles from "./aidt-group-form.module.css";
import { Input } from "@/components/ui/input";
import { commitDraft, TagField } from "@/components/ui/tag-input";
import { ApiError } from "@/lib/api-client";
import { httpFailureText } from "@/lib/http-failure-text";
import { useI18n } from "@/lib/i18n/provider";
import { updateAidtProject } from "../lib/aidt-course-client";
import type { AidtCourseActor, AidtCourseGroup } from "../lib/aidt-course-context";
import { AidtCoverPicker } from "./aidt-cover-picker";

export type AidtProjectEditor = { actor: AidtCourseActor; onSaved: () => void };
type Props = AidtProjectEditor & {
  item: AidtCourseGroup["project"];
  courseTags: readonly string[];
  trigger: HTMLButtonElement;
  onClose: () => void;
};

export function AidtProjectEditDialog({ actor, item, courseTags, trigger, onClose, onSaved }: Props) {
  const { t, locale } = useI18n();
  const [name, setName] = React.useState(item.name);
  const [cover, setCover] = React.useState(item.aidtCover ?? "");
  const [tags, setTags] = React.useState<readonly string[]>(() => project.readAidtCourseTags(item.tags));
  const [draft, setDraft] = React.useState("");
  const [preparing, setPreparing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");
  const request = React.useRef<AbortController | null>(null);
  React.useEffect(() => () => request.current?.abort(), []);
  // The server owns the AIDT profile marker and all unrelated project tags.
  const limits = {
    maxTags: project.PROJECT_TAGS_MAX - item.tags.filter(tag => !project.isAidtCourseTag(tag)).length,
    maxTagLength: project.AIDT_COURSE_TAG_MAX,
  };

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || preparing || !name.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setError("");
    try {
      await updateAidtProject({ ...actor, signal: controller.signal }, {
        projectId: item.id, name: name.trim(), aidtCover: cover || null,
        courseTags: [...commitDraft(tags, draft, limits)],
      });
      if (controller.signal.aborted) return;
      onClose();
      onSaved();
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure instanceof ApiError ? httpFailureText(failure.status, locale) : t("projects.unexpectedError"));
      request.current = null;
      setSaving(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !request.current) onClose(); }}>
    <AidtFormDialogContent title={t("projects.edit")} description={item.name} hideClose={saving}
      onCloseAutoFocus={event => { event.preventDefault(); trigger.focus(); }}>
      <form onSubmit={save} className={styles["project-form"]}>
        <AidtProjectFields cover={
          <AidtCoverPicker variant="project" name={name} en={locale === "en"} value={cover} onChange={setCover}
            disabled={saving} onBusy={setPreparing} />
        }>
          <label className="flex flex-col gap-1.5">
            <span>{t("aidtHost.createForm.groupName")}</span>
            <Input required autoFocus maxLength={PROJECT_NAME_MAX_LENGTH} value={name} disabled={saving}
              className="h-10 text-16" onChange={event => setName(event.target.value)} />
          </label>
          <TagField label={t("aidtHost.createForm.courseTagOptional")} testIdPrefix="aidt-project-course"
            value={tags} onChange={setTags} draft={draft} onDraftChange={setDraft} disabled={saving}
            knownTags={draft.trim() ? new Map(courseTags.map(tag => [tag, 0])) : undefined} {...limits} />
        </AidtProjectFields>
        {error && <p role="alert" className="px-6 pb-3 text-13 text-destructive">{error}</p>}
        <footer className={styles.footer}>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={saving || preparing || !name.trim()}>
            {t(saving ? "common.saving" : "common.save")}
          </Button>
        </footer>
      </form>
    </AidtFormDialogContent>
  </Dialog>;
}
