"use client";
import { project as projectContract } from "@repo/contracts";
import { AidtProjectFields } from "./aidt-form-dialog";
import styles from "./aidt-group-form.module.css";
import { AidtCoverPicker } from "./aidt-cover-picker";
import { Input } from "@/components/ui/input";
import * as React from "react";
import { CreateProjectForm } from "@/components/project/create-project-form";
import { useSession } from "@/components/session/session-provider";
import { isAidtModuleEnabled } from "@/features/aidt/lib/aidt-module-config";
import { aidtHref, isAidtProject } from "@/features/aidt/lib/project-aidt";
import { useI18n } from "@/lib/i18n/provider";
import { createProject, findProject } from "@/lib/live-projects";

/** Module-local profile orchestration; the shared form only owns native form controls. */
export function AidtCreateProjectForm({ cancel, courseTags = [], onPendingChange }: {
  cancel: React.ReactNode;
  courseTags?: readonly string[];
  onPendingChange?: (pending: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const [cover, setCover] = React.useState("");
  const [generating, setGenerating] = React.useState(false);
  const [courseTag, setCourseTag] = React.useState("");
  const listId = React.useId();
  const { session, identity } = useSession();
  const scope = JSON.stringify([session?.userId, session?.currentOrgId, session?.sessionToken, identity?.orgRole]);
  const lifecycle = React.useRef({ scope, generation: 0 });
  if (lifecycle.current.scope !== scope) lifecycle.current = { scope, generation: lifecycle.current.generation + 1 };
  const generation = lifecycle.current.generation;
  const mounted = React.useRef(true);
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [created, setCreated] = React.useState<{ scope: string; generation: number; id: string } | null>(null);
  const savedProject = created?.scope === scope && created.generation === generation ? created : null;
  const create = React.useCallback(async (input: Parameters<typeof createProject>[0]) => {
    const current = () => mounted.current && lifecycle.current.scope === scope && lifecycle.current.generation === generation && isAidtModuleEnabled();
    if (!current() || !session?.userId || !session.currentOrgId || !session.sessionToken || input.orgId !== session.currentOrgId) return null;
    onPendingChange?.(true);
    try {
      const out = savedProject ?? await createProject({ ...input, profile: "aidt", ...(cover ? { aidtCover: cover } : {}), ...(courseTag.trim() ? { courseTag: courseTag.trim() } : {}) });
      if (!current()) return null;
      setCreated({ scope, generation, id: out.id });
      const project = await findProject(input.orgId, out.id);
      if (!current()) return null;
      if (!project || project.id !== out.id || !isAidtProject(project) || project.status !== "active") throw new Error("Created AIDT project metadata is unavailable");
      return out;
    } catch (error) {
      if (!current()) return null;
      throw error;
    } finally {
      if (current()) onPendingChange?.(false);
    }
  }, [scope, generation, savedProject, session, courseTag, cover, onPendingChange]);
  if (!isAidtModuleEnabled()) return <section role="status" data-testid="aidt-create-disabled"><p>{t("aidtHost.home.moduleDisabled")}</p>{cancel}</section>;
  if (!session?.userId || !session.currentOrgId || !session.sessionToken) return <section role="status" data-testid="aidt-create-identity-required"><p>{t("aidtHost.home.loginRequired")}</p>{cancel}</section>;
  return <CreateProjectForm key={scope} className={styles["project-form"]} footerClassName={styles.footer}
    additionalBusy={generating} renderFields={(nameField, disabled, name) =>
      <AidtProjectFields cover={
        <AidtCoverPicker variant="project" name={name} en={locale === "en"} value={cover}
          onChange={setCover} disabled={disabled} onBusy={setGenerating} />
      }>
        {nameField}
        <label className="flex flex-col gap-1.5">
          <span>{t("aidtHost.createForm.courseTagOptional")}</span>
          <Input list={listId} value={courseTag} onChange={event => setCourseTag(event.target.value)}
            maxLength={projectContract.AIDT_COURSE_TAG_MAX}
            placeholder={t("aidtHost.createForm.courseTagPlaceholder")} disabled={disabled} />
          <datalist id={listId}>{courseTags.map(tag => <option key={tag} value={tag} />)}</datalist>
        </label>
      </AidtProjectFields>}
    cancel={cancel} createProjectAction={create} createdHref={aidtHref} nameLabel={t("aidtHost.createForm.groupName")}
    namePlaceholder={t("aidtHost.createForm.groupNamePlaceholder")} nameLocked={savedProject !== null}
    submitLabel={savedProject ? t("aidtHost.createForm.retryOpenGroup") : t("aidtHost.createForm.createGroup")}
    failurePrefix={savedProject ? t("aidtHost.createForm.receiptPrefix") : undefined} />;
}
