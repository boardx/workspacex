"use client";
import {
  skillCatalogDescription,
  skillCatalogTitle,
} from "@/lib/skill-catalog-copy";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import { Bot, Boxes } from "lucide-react";
import * as React from "react";
import { useSession } from "@/components/session/session-provider";
import { usePlatformAccess } from "@/lib/live-platform-access";
import { useI18n } from "@/lib/i18n/provider";
import {
  authorCatalog,
  type CatalogAudience,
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
import { CatalogOrganizationPicker } from "./catalog-organization-picker";
import {
  CatalogPublicationReviews,
  CatalogReviewAudit,
} from "./catalog-publication-reviews";
import { EntityCatalog } from "./entity-catalog";
import { AdminModal } from "./panel";
import { PlatformLegacySkillActions } from "./platform-legacy-skill-actions";
import { AiCatalogDefinitionForm } from "./ai-catalog-definition-form";
import { isAvatarKey } from "@/lib/interview-expert-avatar";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

export function PlatformAiCatalog({ kind }: { kind: AiCatalogKind }) {
  const { session } = useSession();
  const access = usePlatformAccess(session?.userId ?? null);
  const { t } = useI18n();
  if (!session || !access?.platformOperator)
    return (
      <p className="p-6" role="status">
        {t("aiCatalog.platformDenied")}
      </p>
    );
  return (
    <PlatformCatalogScope
      key={`${session.userId}:${kind}`}
      kind={kind}
      token={session.sessionToken}
    />
  );
}
export function PlatformCatalogScope({
  orgId,
  kind,
  token,
}: {
  kind: AiCatalogKind;
  token: string;
  orgId?: string;
}) {
  const { t } = useI18n();
  const author = React.useMemo(
    () => (orgId ? authorCatalog(orgId) : null),
    [orgId],
  );
  const [audience, setAudience] = React.useState<CatalogAudience["audience"]>(
    orgId ? "internal" : "all",
  );
  const [targets, setTargets] = React.useState<string[]>([]);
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
  const [reviewsOpen, setReviewsOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<AiCatalogDetail | null>(null);
  const [disableEntry, setDisableEntry] = React.useState<AiCatalogEntry | null>(
    null,
  );
  const [creating, setCreating] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [refresh, setRefresh] = React.useState(0);
  const generation = React.useRef(0);
  const invalidateRequests = React.useCallback(() => {
    generation.current++;
  }, []);
  const keyOf = (row: AiCatalogEntry) =>
    `${row.entityType ?? row.kind}:${row.id}`;
  React.useEffect(() => {
    const request = ++generation.current;
    setStatus("loading");
    setSelected(null);
    setEditing(null);
    setCreating(false);
    setBusy(false);
    setError(null);
    void (author?.list ?? listPlatformAiCatalog)(kind).then(
      (result) => {
        if (request === generation.current) {
          setPage(result);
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
  }, [kind, token, refresh]);
  const moreRequest = React.useRef<number | null>(null);
  async function more() {
    if (!page.nextCursor || busy || moreRequest.current === generation.current)
      return;
    const cursor = page.nextCursor;
    moreRequest.current = generation.current;
    const request = generation.current;
    setBusy(true);
    try {
      const result = await (author?.list ?? listPlatformAiCatalog)(
        kind,
        page.nextCursor,
      );
      if (request === generation.current)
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
    } catch (failure) {
      if (request === generation.current)
        setError(aiCatalogFailureText(failure, t));
    } finally {
      if (moreRequest.current === request) moreRequest.current = null;
      if (request === generation.current) setBusy(false);
    }
  }
  async function edit(row: AiCatalogEntry) {
    const request = generation.current;
    setBusy(true);
    setError(null);
    try {
      const result = await (author?.detail ?? getPlatformAiCatalogEntry)(row);
      if (request === generation.current) setEditing(result);
    } catch (failure) {
      if (request === generation.current)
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
      if (current)
        await (author?.update ?? updatePlatformAiCatalogEntry)(
          current.entry,
          definition,
        );
      else await (author?.create ?? createPlatformAiCatalogEntry)(definition);
      if (request !== generation.current) return;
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
    if (busy) return;
    const request = generation.current;
    setBusy(true);
    setError(null);
    try {
      const publication = {
        audience,
        ...(audience === "organizations" ? { targetOrgIds: targets } : {}),
      };
      if (author) await author.publish(row, publication);
      else if (action === "publish")
        await setPlatformAiCatalogState(row, action, publication);
      else await setPlatformAiCatalogState(row, action);
      if (request === generation.current) {
        if (action === "disable") setDisableEntry(null);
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
  return (
    <div className="space-y-5 p-4 md:p-6">
      {!orgId && <div className="flex gap-2 border-b pb-2">
        <Button aria-pressed={!reviewsOpen} variant={reviewsOpen ? "outline" : "primary"} onClick={() => setReviewsOpen(false)}>{t(kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle")}</Button>
        <Button aria-pressed={reviewsOpen} variant={reviewsOpen ? "primary" : "outline"} onClick={() => setReviewsOpen(true)}>{t("aiCatalog.reviews")}</Button>
      </div>}
      {reviewsOpen && !orgId ? <CatalogPublicationReviews kind={kind} /> : <EntityCatalog
        rowList
        prefix={`${orgId ? "org-author" : "platform"}-${kind}`}
        title={t(
          kind === "agent" ? "aiCatalog.agentTitle" : "aiCatalog.skillTitle",
        )}
        description={orgId ? undefined : t("aiCatalog.platformIntro")}
        status={
          status === "error"
            ? { kind: "error", message: error ?? t("aiCatalog.failed") }
            : { kind: status }
        }
        rows={page.entries}
        keyOf={keyOf}
        searchTextOf={(row) =>
          `${row.name} ${kind === "skill" ? skillCatalogTitle(row.name, row.workSkillId) : ""} ${kind === "skill" ? (skillCatalogDescription(row.workSkillId, row.description) ?? "") : row.description}`
        }
        tagsOf={() => []}
        selectedKey={selected}
        onSelect={(key) => {
          setSelected(key);
          setTargets([]);
          setAudience(orgId ? "internal" : "all");
        }}
        onRefresh={() => setRefresh((n) => n + 1)}
        emptyState={<p>{t("aiCatalog.empty")}</p>}
        headerActions={
          <Button onClick={() => setCreating(true)}>
            {t("aiCatalog.new")}
          </Button>
        }
        notices={
          <>
            {error && !disableEntry ? <p role="alert">{error}</p> : null}
            {notice ? <p role="status">{t(notice)}</p> : null}
          </>
        }
        renderCard={(row) => ({
          title:
            kind === "skill"
              ? skillCatalogTitle(row.name, row.workSkillId)
              : row.name,
          description:
            kind === "skill"
              ? skillCatalogDescription(row.workSkillId, row.description)
              : row.description.trim().toLowerCase() === kind
                ? undefined
                : row.description || undefined,
          leading:
            row.avatarUrl || isAvatarKey(row.avatarKey ?? null) ? (
              <Avatar
                initials={row.name.slice(0, 1)}
                src={row.avatarUrl}
                avatarKey={row.avatarKey}
                className="h-10 w-10"
              />
            ) : kind === "agent" ? <Bot aria-hidden /> : <Boxes aria-hidden />,
          actions: <span className="text-12">{t(row.reviewStatus === "pending" ? "aiCatalog.pending" : row.published ? "aiCatalog.published" : "aiCatalog.draft")}</span>,
        })}
        detailTitle={(row) =>
          kind === "skill"
            ? skillCatalogTitle(row.name, row.workSkillId)
            : row.name
        }
        renderDetail={(row) => (
          <div className="space-y-4">
            <p>
              {kind === "skill"
                ? skillCatalogDescription(row.workSkillId, row.description)
                : row.description}
            </p>
            <dl className="text-12 text-muted-foreground">
              <dt>{t("aiCatalog.publicationStatus")}</dt>
              <dd>
                {t(row.published ? "aiCatalog.published" : "aiCatalog.draft")}
                {row.published && row.hasDraft ? (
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
              <dd>
                {t(
                  row.enabled
                    ? "aiCatalog.stateEnabled"
                    : "aiCatalog.stateDisabled",
                )}
              </dd>
              <dt>{t("aiCatalog.id")}</dt>
              <dd>{row.id}</dd>
              <dt>{t("aiCatalog.version")}</dt>
              <dd>{row.versionId}</dd>
            </dl>
            {row.reviewAudit && <CatalogReviewAudit audit={row.reviewAudit} />}
            {(row.authoredByMe !== false ||
              row.entityType === "skill-contract") && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void edit(row)}
                >
                  {t(
                    row.entityType === "skill-contract"
                      ? "aiCatalog.details"
                      : "aiCatalog.edit",
                  )}
                </Button>
                {row.entityType !== "skill-contract" ? (
                  <>
                    <select
                      aria-label={t("aiCatalog.target")}
                      value={audience}
                      onChange={(event) =>
                        setAudience(
                          event.target.value as CatalogAudience["audience"],
                        )
                      }
                    >
                      {orgId && (
                        <option value="internal">
                          {t("aiCatalog.organization")}
                        </option>
                      )}
                      <option value="all">
                        {t(
                          orgId
                            ? "aiCatalog.submitGlobal"
                            : "aiCatalog.allOrganizations",
                        )}
                      </option>
                      {!orgId && (
                        <option value="organizations">
                          {t("aiCatalog.selectedOrgs")}
                        </option>
                      )}
                    </select>
                    {audience === "organizations" && (
                      <CatalogOrganizationPicker
                        value={targets}
                        onChange={setTargets}
                      />
                    )}
                    <Button
                      disabled={
                        busy ||
                        !row.enabled ||
                        (audience === "organizations" && !targets.length)
                      }
                      onClick={() => void changeState(row, "publish")}
                    >
                      {t(
                        orgId && audience === "all"
                          ? "aiCatalog.submitGlobal"
                          : "aiCatalog.publish",
                      )}
                    </Button>
                    {!orgId && row.enabled ? (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setError(null);
                          setDisableEntry(row);
                        }}
                      >
                        {t("aiCatalog.disable")}
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <p>{t("aiCatalog.legacy")}</p>
                )}
              </div>
            )}
          </div>
        )}
      />}
      {!reviewsOpen && status === "ready" && page.nextCursor ? (
        <Button variant="outline" disabled={busy} onClick={() => void more()}>
          {t("aiCatalog.more")}
        </Button>
      ) : null}

      {disableEntry ? (
        <AdminModal
          title={t("aiCatalog.confirmDisableTitle")}
          subtitle={t("aiCatalog.confirmDisableDescription")}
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
              ? skillCatalogTitle(disableEntry.name, disableEntry.workSkillId)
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
          title={t(
            editing?.definition.kind === "skill-contract"
              ? "aiCatalog.details"
              : editing
                ? "aiCatalog.edit"
                : "aiCatalog.new",
          )}
          testid="ai-catalog-editor"
          onClose={() => {
            if (!busy) {
              setCreating(false);
              setEditing(null);
            }
          }}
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
              busy={busy}
              onSave={(definition) => void save(definition)}
              onCancel={() => {
                setCreating(false);
                setEditing(null);
              }}
            />
          )}
          {error ? (
            <p role="alert" className="p-4">
              {error}
            </p>
          ) : null}
        </AdminModal>
      ) : null}
    </div>
  );
}
