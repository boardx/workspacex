"use client";
import { skillCatalogTitle } from "@/lib/skill-catalog-copy";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import { Check, Copy, Upload, Plus } from "lucide-react";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import {
  authorCatalog,
  type CatalogAudience,
  type OrganizationCatalogView,
  createPlatformAiCatalogEntry,
  getPlatformAiCatalogEntry,
  listPlatformAiCatalog,
  setPlatformAiCatalogState,
  updatePlatformAiCatalogEntry,
  type AiCatalogDetail,
  type AiCatalogEntry,
  type AiCatalogKind,
  type AiCatalogPage,
  type AiCatalogWrite,
} from "@/lib/ai-catalog-admin";
import { Publish } from "@repo/contracts/ai-catalog-admin";
import { CatalogOrganizationPicker, type CatalogTarget } from "./catalog-organization-picker";
import { CatalogReviewAudit } from "./catalog-publication-reviews";
import { CatalogLoadMore } from "./catalog-load-more";
import { CatalogEnablementControls, CatalogEnablementNotices, useCatalogEnablement } from "./catalog-enablement-actions";
import { AiCatalogList, catalogAvailability } from "./ai-catalog-list";
import { availabilityLabels } from "./entity-catalog";
import { AdminModal } from "./panel";
import { PlatformLegacySkillActions } from "./platform-legacy-skill-actions";
import { AiCatalogDefinitionForm } from "./ai-catalog-definition-form";
import { Button } from "@/components/ui/button";

export function ManagedAiCatalog({
  orgId,
  kind,
  draftsOnly,
  orgView,
  tabs,
}: {
  tabs?: React.ReactNode;
  kind: AiCatalogKind;
  orgId: string | null;
  draftsOnly: boolean;
  orgView?: OrganizationCatalogView;
}) {
  const { t, locale } = useI18n();
  const author = React.useMemo(
    () => (orgId === null ? null : authorCatalog(orgId)),
    [orgId],
  );
  const [audience, setAudience] = React.useState<CatalogAudience["audience"]>(
    orgId ? "internal" : "all",
  );
  const [targets, setTargets] = React.useState<CatalogTarget[]>([]);
  const publication = Publish.safeParse({
    audience,
    ...(audience === "organizations" ? { targetOrgIds: targets.map(org => org.orgId) } : {}),
  });
  const [page, setPage] = React.useState<AiCatalogPage>({
    entries: [],
    nextCursor: null,
  });
  const [status, setStatus] = React.useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<
    "aiCatalog.saved" | "aiCatalog.operationDone" | "aiCatalog.submitted" | null
  >(null);
  const [refresh, setRefresh] = React.useState(0);
  const [importing, setImporting] = React.useState(false);
  function statusOf(row: AiCatalogEntry) {
    if ((orgId !== null || draftsOnly) && row.kind === "agent" && row.hasDraft) return t("aiCatalog.pendingVersion");
    if (row.reviewStatus === "pending") return t("aiCatalog.pending");
    if (row.published && row.hasDraft) return t("aiCatalog.newDraft");
    if (row.published) return t("aiCatalog.published");
    return t(row.reviewStatus === "rejected" ? "aiCatalog.returned" : "aiCatalog.draft");
  }
  const [selected, setSelected] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<AiCatalogDetail | null>(null);
  const [publishEntry, setPublishEntry] = React.useState<AiCatalogEntry | null>(null);
  const [disableEntry, setDisableEntry] = React.useState<AiCatalogEntry | null>(
    null,
  );
  const [creating, setCreating] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [discarding, setDiscarding] = React.useState(false);
  const [catalogBusy, setBusy] = React.useState(false);
  const [pagination, setPagination] = React.useState<
    { state: "idle" | "loading" } | { state: "error"; message: string }
  >({ state: "idle" });
  const enablement = useCatalogEnablement();
  // A successful enablement reloads the catalog and closes any open editor.
  const busy = catalogBusy || enablement.busy;
  const generation = React.useRef(0);
  const detailRequest = React.useRef(0);
  const createdKey = React.useRef<string | null>(null);
  const selectEntry = React.useCallback((key: string | null) => {
    createdKey.current = null;
    detailRequest.current++;
    setSelected(key);
    setPublishEntry(null);
    setDisableEntry(null);
    setTargets([]);
    setAudience(orgId ? "internal" : "all");
  }, [orgId]);
  const loadPage = React.useCallback((cursor?: string) => {
    if (author) return author.list(kind, cursor, orgView);
    if (draftsOnly) return listPlatformAiCatalog(kind, cursor, "drafts");
    return cursor ? listPlatformAiCatalog(kind, cursor) : listPlatformAiCatalog(kind);
  }, [author, kind, draftsOnly, orgView]);
  // Never carry a selected publication target across tabs.
  React.useEffect(() => {
    selectEntry(null);
  }, [draftsOnly, selectEntry]);
  const invalidateRequests = React.useCallback(() => {
    generation.current++;
  }, []);
  const keyOf = (row: AiCatalogEntry) =>
    `${row.entityType ?? row.kind}:${row.id}`;
  React.useEffect(() => {
    const request = ++generation.current;
    setStatus("loading");
    setPagination({ state: "idle" });
    // Preserve selection by key on refresh, but never reuse a previous version's publish scope.
    setAudience(orgId ? "internal" : "all");
    setTargets([]);
    setEditing(null);
    setCreating(false);
    setBusy(false);
    setDirty(false);
    setDiscarding(false);
    setError(null);
    void loadPage().then(
      (result) => {
        if (request === generation.current) {
          setPage(result);
          // A new draft may be on a later page. Keep its key, never inject an
          // unlisted row from the create response into this scoped catalog.
          const created = createdKey.current;
          createdKey.current = null;
          setSelected(key => key === created || result.entries.some(row => keyOf(row) === key) ? key : null);
          setStatus("ready");
        }
      },
      () => {
        if (request === generation.current) {
          setError(t("aiCatalog.failed"));
          setStatus("error");
        }
      },
    );
    return invalidateRequests;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadPage, refresh, invalidateRequests]);
  const moreRequest = React.useRef<number | null>(null);
  async function more() {
    if (!page.nextCursor || busy || moreRequest.current === generation.current)
      return;
    const cursor = page.nextCursor;
    setPagination({ state: "loading" });
    moreRequest.current = generation.current;
    const request = generation.current;
    setBusy(true);
    try {
      const result = await loadPage(cursor);
      if (request === generation.current) {
        setPagination({ state: "idle" });
        setPage((current) => {
          const entries = new Map(
            current.entries.map((row) => [keyOf(row), row]),
          );
          for (const row of result.entries) entries.set(keyOf(row), row);
          return {
            entries: [...entries.values()],
            nextCursor: result.nextCursor === cursor ? null : result.nextCursor,
          };
        });
      }
    } catch (failure) {
      if (request === generation.current)
        setPagination({ state: "error", message: aiCatalogFailureText(failure, t) });
    } finally {
      if (moreRequest.current === request) moreRequest.current = null;
      if (request === generation.current) setBusy(false);
    }
  }
  const [preview, setPreview] = React.useState<AiCatalogDetail | null>(null);
  const dialogTrigger = React.useRef<HTMLButtonElement | null>(null);
  async function edit(row: AiCatalogEntry, trigger: HTMLButtonElement, readOnly = false) {
    if (busy) return;
    dialogTrigger.current = trigger;
    const request = generation.current;
    const ticket = ++detailRequest.current;
    setBusy(true);
    setError(null);
    try {
      const result = await (author?.detail ?? getPlatformAiCatalogEntry)(row);
      if (request !== generation.current || ticket !== detailRequest.current) return;
      if (readOnly) setPreview(result);
      else setEditing(result);
    } catch (failure) {
      if (request === generation.current && ticket === detailRequest.current)
        setError(aiCatalogFailureText(failure, t));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  async function save(definition: AiCatalogWrite) {
    if (busy) return;
    const request = generation.current;
    const current = editing;
    if (current?.definition.kind === "skill-contract") return;
    setBusy(true);
    setError(null);
    try {
      const saved = current
        ? await (author?.update ?? updatePlatformAiCatalogEntry)(current.entry, definition)
        : await (author?.create ?? createPlatformAiCatalogEntry)(definition);
      if (request !== generation.current) return;
      if (!current) {
        const key = keyOf(saved);
        selectEntry(key);
        createdKey.current = key;
      }
      setEditing(null);
      setCreating(false);
      setNotice("aiCatalog.saved");
      setRefresh((n) => n + 1);
    } catch (failure) {
      if (request === generation.current)
        setError(aiCatalogFailureText(failure, t));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  async function changeState(
    row: AiCatalogEntry,
    action: "publish" | "disable",
  ) {
    if (busy || !row.authoredByMe || (author && action === "disable")) return;
    const request = generation.current;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (action === "publish") {
        if (!publication.success) return;
        if (author) await author.publish(row, publication.data);
        else await setPlatformAiCatalogState(row, action, publication.data);
      } else await setPlatformAiCatalogState(row, action);
      if (request === generation.current) {
        if (action === "disable") setDisableEntry(null);
        else setPublishEntry(null);
        setNotice(
          orgId && audience === "all"
            ? "aiCatalog.submitted"
            : "aiCatalog.operationDone",
        );
        setRefresh((n) => n + 1);
      }
    } catch (failure) {
      if (request === generation.current)
        setError(aiCatalogFailureText(failure, t));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  function closeEditor() {
    setCreating(false);
    setEditing(null);
    setDirty(false);
    setDiscarding(false);
    setError(null);
  }
  function requestClose() {
    if (busy) return;
    // A rapid Escape can reach the parent while the confirmation gains focus.
    // In either dialog, dismiss only the confirmation and keep the form mounted.
    if (discarding) setDiscarding(false);
    else if (dirty) setDiscarding(true);
    else closeEditor();
  }
  function openEditor(trigger: HTMLButtonElement, fromFile: boolean) {
    if (busy) return;
    dialogTrigger.current = trigger;
    setImporting(fromFile);
    setCreating(true);
    setError(null);
    setNotice(null);
  }
  const platformAgent = orgId === null && kind === "agent";
  function publishButton(row: AiCatalogEntry) {
    return (
      <Button
        variant="primary"
        disabled={busy || !row.enabled || (!platformAgent && !publication.success)}
        onClick={() => { setError(null); setPublishEntry(row); }}
      >
        {t(author && audience === "all" ? "aiCatalog.submitGlobal" : "aiCatalog.publish")}
      </Button>
    );
  }
  function publicationFields(action?: React.ReactNode) {
    const label = t(platformAgent ? "aiCatalog.publicationAudience" : "aiCatalog.target");
    return (
      <>
        <p className="text-12 font-medium">{label}</p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="h-9 min-w-0 max-w-full flex-1 rounded-control border bg-background px-3 text-13"
            aria-label={label}
            disabled={busy}
            value={audience}
            onChange={event => setAudience(event.target.value as CatalogAudience["audience"])}
          >
            {author && <option value="internal">{t("aiCatalog.organization")}</option>}
            <option value="all">{t(author ? "aiCatalog.submitGlobal" : "aiCatalog.allOrganizations")}</option>
            {!author && <option value="organizations">{t("aiCatalog.selectedOrgs")}</option>}
          </select>
          {action}
        </div>
        {!author && audience === "organizations" && (
          <>
            <CatalogOrganizationPicker value={targets} onChange={setTargets} />
            {!publication.success && <p role="status" className="text-12 text-muted-foreground">
              {t(targets.length ? "aiCatalog.checkTargets" : "aiCatalog.chooseTarget")}
            </p>}
          </>
        )}
      </>
    );
  }
  const rows = draftsOnly
    ? page.entries.filter(row => {
        if (!row.authoredByMe) return false;
        // An Agent may have a newer, private draft while its frozen version is under review.
        if (row.kind === "agent" && row.hasDraft) return true;
        return row.reviewStatus !== "pending" && (!row.published || row.hasDraft);
      })
    : page.entries;
  return (
    <>
      <AiCatalogList
        tabs={tabs}
        hideAuthorFilter={draftsOnly}
        key={draftsOnly ? "drafts" : "manage"}
        kind={kind}
        currentOrgId={orgId}
        statusOf={statusOf}
        prefix={`${orgId ? "org-author" : "platform"}-${kind}`}
        description={t(orgId ? "aiCatalog.orgIntro" : "aiCatalog.platformIntro")}
        status={
          status === "error"
            ? { kind: "error", message: error ?? t("aiCatalog.failed") }
            : { kind: status }
        }
        rows={rows}
        keyOf={keyOf}
        selectedKey={selected}
        onSelect={selectEntry}
        onRefresh={() => setRefresh((n) => n + 1)}
        emptyLabel={draftsOnly
          ? t(page.nextCursor ? "aiCatalog.noLoadedDrafts" : "aiCatalog.noDrafts")
          : t(orgId ? "aiCatalog.orgEmpty" : "aiCatalog.platformEmpty", {
              kind: kind === "agent" ? "Agent" : "Skill",
            })}
        headerActions={
          <>
            <Button variant="outline" disabled={busy} onClick={event => openEditor(event.currentTarget, true)}>
              <Upload aria-hidden className="size-4" />{t("aiCatalog.import")}
            </Button>
            <Button variant="primary" disabled={busy} onClick={event => openEditor(event.currentTarget, false)}>
              <Plus aria-hidden className="size-4" />{t("aiCatalog.new")}
            </Button>
          </>
        }
        notices={
          <>
            {error && status !== "error" && !publishEntry && !disableEntry && !creating && !editing ? <p role="alert">{error}</p> : null}
            <CatalogEnablementNotices state={enablement} />
            {notice ? <p role="status">{t(notice)}</p> : null}
          </>
        }
        renderDetail={(row) => (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 border-y py-4 text-13 text-muted-foreground [&>dd]:break-all [&>dd]:text-right [&>dd]:font-medium [&>dd]:text-foreground">
              <dt>{t("aiCatalog.publicationStatus")}</dt>
              <dd>
                {t(row.published ? "aiCatalog.published" : "aiCatalog.draft")}
                {row.hasDraft && (row.published || row.kind === "agent") ? (
                  <span className="ml-2">{t("aiCatalog.pendingVersion")}</span>
                ) : null}
              </dd>
              {row.reviewStatus && (
                <>
                  <dt>{t("aiCatalog.reviews")}</dt>
                  <dd>
                    {t(
                      row.reviewStatus === "pending"
                        ? "aiCatalog.pending"
                        : row.reviewStatus === "approved"
                          ? "aiCatalog.approved"
                          : "aiCatalog.returned",
                    )}
                  </dd>
                </>
              )}
              <dt>{t("aiCatalog.availabilityStatus")}</dt>
              <dd>{t(availabilityLabels[catalogAvailability(row)])}</dd>
              <dt>{t("aiCatalog.id")}</dt>
              <dd><EntryIdentifier key={row.id} value={row.id} label={t("aiCatalog.id")} /></dd>
              <dt>{t("aiCatalog.version")}</dt>
              <dd>{row.versionId ? <EntryIdentifier key={row.versionId} value={row.versionId} label={t("aiCatalog.version")} /> : "—"}</dd>
            </dl>
            {orgId && (row.libraryOnly ? row.tenantEnabled && row.versionId : row.scope === "public" || row.offer) && (
              <CatalogEnablementControls
                state={enablement}
                disabled={catalogBusy || creating || !!editing || !!publishEntry || !!disableEntry}
                orgId={orgId}
                row={row.offer ? { ...row, ...row.offer } : row}
                canEnable
                hideVersion={!row.offer || row.offer.versionId === row.versionId}
                onChanged={() => setRefresh(n => n + 1)}
              />
            )}
            {row.libraryOnly || (orgId && row.scope === "public") ? null : row.entityType === "skill-contract" ? (
              <>
                <p className="text-13 text-muted-foreground">{t("aiCatalog.legacy")}</p>
                <Button variant="outline" disabled={busy} onClick={event => void edit(row, event.currentTarget)}>
                  {t("aiCatalog.details")}
                </Button>
              </>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={busy} onClick={event => void edit(row, event.currentTarget, true)}>
                    {t("aiCatalog.viewBody")}
                  </Button>
                  {row.authoredByMe && (
                    <Button variant="outline" disabled={busy} onClick={event => void edit(row, event.currentTarget)}>
                      {t("aiCatalog.edit")}
                    </Button>
                  )}
                  {platformAgent && row.authoredByMe && publishButton(row)}
                  {!author && row.authoredByMe && row.enabled && (
                    <Button
                      className="ml-auto text-destructive"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setError(null);
                        setDisableEntry(row);
                      }}
                    >
                      {t("aiCatalog.disable")}
                    </Button>
                  )}
                </div>
                {row.authoredByMe && (!platformAgent || !row.enabled) && (
                  <div className="space-y-2 border-t pt-4">
                    {!row.enabled && <p className="text-13 text-muted-foreground">{t("aiCatalog.disabledHint")}</p>}
                    {!platformAgent && publicationFields(publishButton(row))}
                  </div>
                )}
              </>
            )}
            {row.reviewAudit && <CatalogReviewAudit audit={row.reviewAudit} />}
          </>
        )}
        listFooter={status === "ready" && page.nextCursor ? (
          <CatalogLoadMore
            cursor={page.nextCursor}
            automatic={!error && pagination.state !== "error"}
            busy={busy}
            loading={pagination.state === "loading"}
            failure={pagination.state === "error" ? pagination.message : undefined}
            onLoad={more}
          />
        ) : null}
      />

      {preview && (
        <AdminModal title={preview.entry.name} testid="catalog-preview" onClose={() => setPreview(null)}
          returnFocusRef={dialogTrigger} width="lg">
          <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap break-words p-4 text-13">
            {preview.definition.kind === "agent" ? preview.definition.input.instructions : preview.definition.kind === "skill" ? preview.definition.input.content : preview.definition.input.declaration?.promptTemplate ?? preview.definition.input.description}
          </pre>
        </AdminModal>
      )}
      {publishEntry && (
        <AdminModal
          title={t("aiCatalog.publishScope")}
          testid="ai-catalog-publish-confirmation"
          onClose={() => { if (!busy) { setPublishEntry(null); setError(null); } }}
          footer={
            <>
              <Button variant="outline" disabled={busy} onClick={() => { setPublishEntry(null); setError(null); }}>
                {t("aiCatalog.cancel")}
              </Button>
              <Button variant="primary" disabled={busy || !publication.success} onClick={() => void changeState(publishEntry, "publish")}>
                {t("aiCatalog.confirmSubmit")}
              </Button>
            </>
          }
        >
          <p className="break-words font-medium">
            {kind === "skill" ? skillCatalogTitle(publishEntry.name, publishEntry.workSkillId, locale) : publishEntry.name}
          </p>
          {platformAgent && (
            <fieldset className="mt-3 min-w-0 space-y-2" disabled={busy}>
              {publicationFields()}
            </fieldset>
          )}
          <p className="mt-2 text-14 text-muted-foreground">
            {audience === "organizations"
              ? t("aiCatalog.selectedImpact", { count: targets.length })
              : t(audience === "internal" ? "aiCatalog.internalImpact" : author ? "aiCatalog.reviewImpact" : "aiCatalog.globalImpact")}
          </p>
          {publishEntry.versionId && (
            <p className="mt-2 break-all text-12 text-muted-foreground">{t("aiCatalog.version")} · {publishEntry.versionId}</p>
          )}
          {audience === "organizations" && (
            <ul className="mt-3 divide-y rounded-control border text-13">
              {targets.map(({ name, orgId: id }) => (
                <li key={id} className="break-all p-2">{name}<span className="block text-12 text-muted-foreground">{id}</span></li>
              ))}
            </ul>
          )}
          {error && <p role="alert" className="mt-3 text-destructive">{error}</p>}
        </AdminModal>
      )}
      {disableEntry ? (
        <AdminModal
          title={t("aiCatalog.confirmDisableTitle")}
          subtitle={platformAgent ? undefined : t("aiCatalog.confirmDisableDescription")}
          testid="ai-catalog-disable-confirmation"
          onClose={() => {
            if (!busy) {
              setDisableEntry(null);
              setError(null);
            }
          }}
          footer={
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setDisableEntry(null);
                  setError(null);
                }}
              >
                {t("aiCatalog.cancel")}
              </Button>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void changeState(disableEntry, "disable")}
              >
                {t("aiCatalog.confirmDisable")}
              </Button>
            </>
          }
        >
          <p className="font-medium">
            {kind === "skill"
              ? skillCatalogTitle(disableEntry.name, disableEntry.workSkillId, locale)
              : disableEntry.name}
          </p>
          {disableEntry.versionId ? (
            <p>
              {t("aiCatalog.version")}: {disableEntry.versionId}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="mt-3 text-destructive">
              {error}
            </p>
          ) : null}
        </AdminModal>
      ) : null}
      {creating || editing ? (
        <AdminModal
          title={creating && importing ? t(kind === "agent" ? "aiCatalog.importAgent" : "aiCatalog.importSkill") : t(
            editing?.definition.kind === "skill-contract"
              ? "aiCatalog.details"
              : editing
                ? "aiCatalog.edit"
                : kind === "agent" ? "aiCatalog.createAgent" : "aiCatalog.createSkill",
          )}
          testid="ai-catalog-editor"
          onClose={requestClose}
          returnFocusRef={dialogTrigger}
          width="lg"
        >
          {editing?.definition.kind === "skill-contract" ? (
            <div className="space-y-3">
              <p>{t("aiCatalog.legacy")}</p>
              <p>{editing.definition.input.description}</p>
              {!orgId && editing.definition.input.versionId ? (
                <PlatformLegacySkillActions
                  key={editing.definition.input.versionId}
                  versionId={editing.definition.input.versionId}
                  versionState={editing.definition.input.versionState ?? null}
                  onChanged={() => {
                    setEditing(null);
                    setNotice("aiCatalog.operationDone");
                    setRefresh((value) => value + 1);
                  }}
                />
              ) : null}
              <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-md bg-muted p-4 text-12">
                {JSON.stringify(editing.definition.input, null, 2)}
              </pre>
            </div>
          ) : (
            <AiCatalogDefinitionForm
              key={editing ? keyOf(editing.entry) : `new:${kind}`}
              kind={kind}
              initial={editing?.definition}
              importing={creating && importing}
              busy={busy}
              onSave={(definition) => void save(definition)}
              onCancel={requestClose}
              onDirtyChange={setDirty}
            />
          )}
          {discarding && (
            <AdminModal
              title={t("aiCatalog.discardTitle")}
              testid="ai-catalog-discard-confirmation"
              onClose={() => setDiscarding(false)}
              footer={<>
                <Button variant="outline" onClick={() => setDiscarding(false)}>{t("aiCatalog.continueEditing")}</Button>
                <Button variant="destructive" onClick={closeEditor}>{t("aiCatalog.discard")}</Button>
              </>}
            >
              <p className="text-14">{t("aiCatalog.discardHint")}</p>
            </AdminModal>
          )}
          {error ? (
            <p role="alert" className="p-4 text-destructive">
              {error}
            </p>
          ) : null}
        </AdminModal>
      ) : null}
    </>
  );
}

function EntryIdentifier({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const identifier = React.useRef<HTMLElement>(null);
  const [result, setResult] = React.useState<"copied" | "failed" | null>(null);
  React.useEffect(() => {
    if (!result) return;
    const timer = window.setTimeout(() => setResult(null), 2400);
    return () => window.clearTimeout(timer);
  }, [result]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult("copied");
    } catch {
      // Only select while this entry still owns focus. A delayed clipboard rejection
      // must not replace text the user started selecting elsewhere.
      const code = identifier.current;
      if (code && code.parentElement?.contains(document.activeElement)) {
        window.getSelection()?.selectAllChildren(code);
      }
      setResult("failed");
    }
  }
  return (
    <span className="flex min-w-0 flex-wrap items-center justify-end gap-1">
      <code ref={identifier} className={result === "failed" ? "min-w-0 flex-1 select-all break-all" : "min-w-0 flex-1 truncate"} title={value}>{value}</code>
      <button type="button" className="inline-flex size-8 shrink-0 items-center justify-center rounded-control transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={t("aiCatalog.copy", { label })} aria-label={t("aiCatalog.copy", { label })} onClick={() => void copy()}>
        {result === "copied" ? <Check aria-hidden className="size-3.5 text-success" /> : <Copy aria-hidden className="size-3.5" />}
      </button>
      {result && <span role="status" className={result === "copied" ? "sr-only" : "text-destructive"}>{t(result === "copied" ? "aiCatalog.copied" : "aiCatalog.copyFailed")}</span>}
    </span>
  );
}
