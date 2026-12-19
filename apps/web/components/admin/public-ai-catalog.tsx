"use client";
import { MissingSkill } from "@repo/contracts/ai-catalog-admin";
import type { z } from "zod";
import { ApiError } from "@/lib/api-client";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import * as React from "react";
import { useSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import {
  disableTenantEntry,
  enablePublicAiCatalog,
  listPublicAiCatalog,
  type AiCatalogEntry,
  type AiCatalogKind,
  type AiCatalogPage,
} from "@/lib/ai-catalog-admin";
import { AiCatalogList } from "./ai-catalog-list";
import { Button } from "@/components/ui/button";

export function PublicAiCatalog({ kind, tabs }: { kind: AiCatalogKind; tabs?: React.ReactNode }) {
  const { session, identity } = useSession();
  if (!session) return null;
  return (
    <PublicCatalogScope
      key={`${session.currentOrgId}:${session.userId}:${kind}`}
      orgId={session.currentOrgId}
      token={session.sessionToken}
      kind={kind}
      tabs={tabs}
      canEnable={identity?.orgRole === "admin"}
    />
  );
}
function PublicCatalogScope({
  orgId,
  token,
  kind,
  canEnable,
  tabs,
}: {
  tabs?: React.ReactNode;
  orgId: string;
  token: string;
  kind: AiCatalogKind;
  canEnable: boolean;
}) {
  const { t } = useI18n();
  const [page, setPage] = React.useState<AiCatalogPage>({
    entries: [],
    nextCursor: null,
  });
  const [status, setStatus] = React.useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [selected, setSelected] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [dependencies, setDependencies] = React.useState<{
    agent: string;
    pins: z.infer<typeof MissingSkill>[];
  } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState(false);
  const [refresh, setRefresh] = React.useState(0);
  const generation = React.useRef(0);
  const invalidateRequests = React.useCallback(() => {
    generation.current++;
  }, []);
  const keys = React.useRef(new Map<string, string>());
  const keyOf = (row: AiCatalogEntry) =>
    `${row.orgId}:${row.entityType ?? row.kind}:${row.id}`;
  React.useEffect(() => {
    const request = ++generation.current;
    setStatus("loading");
    setDependencies(null);
    setError(null);
    setNotice(false);
    setBusy(false);
    void listPublicAiCatalog(orgId, kind).then(
      (result) => {
        if (generation.current === request) {
          setPage(result);
          setSelected(key => result.entries.some(row => keyOf(row) === key) ? key : null);
          setStatus("ready");
        }
      },
      () => {
        if (generation.current === request) {
          setError(t("aiCatalog.failed"));
          setStatus("error");
        }
      },
    );
    return invalidateRequests;
    // Locale changes do not refetch data or invalidate pending writes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, token, kind, refresh]);
  async function more() {
    if (!page.nextCursor || busy) return;
    const request = generation.current;
    setError(null);
    setBusy(true);
    try {
      const next = await listPublicAiCatalog(orgId, kind, page.nextCursor);
      if (request === generation.current)
        setPage((current) => {
          const entries = new Map(current.entries.map(row => [keyOf(row), row]));
          for (const row of next.entries) entries.set(keyOf(row), row);
          return {
            entries: [...entries.values()],
            nextCursor: next.nextCursor === page.nextCursor ? null : next.nextCursor,
          };
        });
    } catch (failure) {
      if (request === generation.current)
        setError(aiCatalogFailureText(failure, t));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  async function enable(row: AiCatalogEntry, disable = false) {
    if (!canEnable || !row.versionId || busy) return;
    const request = generation.current;
    setBusy(true);
    setError(null);
    const operation = `${keyOf(row)}:${row.versionId}`;
    let idempotencyKey = keys.current.get(operation);
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID();
      keys.current.set(operation, idempotencyKey);
    }
    try {
      if (disable) await disableTenantEntry(orgId, row);
      else await enablePublicAiCatalog(orgId, row, idempotencyKey);
      keys.current.delete(operation);
      if (request !== generation.current) return;
      setPage((current) => ({
        ...current,
        entries: current.entries.map((entry) =>
          keyOf(entry) === keyOf(row)
            ? { ...entry, enabled: !disable, tenantEnabled: !disable }
            : entry,
        ),
      }));
      setDependencies(null);
      setNotice(true);
    } catch (failure) {
      if (request !== generation.current) return;
      if (
        !disable &&
        row.kind === "agent" &&
        failure instanceof ApiError &&
        failure.reasonCode === "CATALOG_DEPENDENCIES_REQUIRE_INSTALLATION"
      ) {
        const pins = MissingSkill.array().safeParse(
          (failure.raw as { missingSkills?: unknown } | null)?.missingSkills,
        );
        if (pins.success && pins.data.length) {
          setDependencies({ agent: keyOf(row), pins: pins.data });
          setNotice(false);
          return;
        }
      }
      setDependencies(null);
      setError(aiCatalogFailureText(failure, t));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  async function enableDependency(pin: z.infer<typeof MissingSkill>) {
    if (!canEnable || busy) return;
    const request = generation.current;
    setBusy(true);
    setError(null);
    const operation = JSON.stringify(["skill", pin.id, pin.versionId]);
    const key = keys.current.get(operation) ?? crypto.randomUUID();
    keys.current.set(operation, key);
    try {
      await enablePublicAiCatalog(
        orgId,
        { kind: "skill", id: pin.id, versionId: pin.versionId },
        key,
      );
      if (request !== generation.current) return;
      keys.current.delete(operation);
      setDependencies(
        (current) =>
          current && {
            ...current,
            pins: current.pins.filter(
              (row) => row.id !== pin.id || row.versionId !== pin.versionId,
            ),
          },
      );
    } catch (failure) {
      if (request === generation.current)
        setError(aiCatalogFailureText(failure, t));
    } finally {
      if (request === generation.current) setBusy(false);
    }
  }
  return (
    <>
      <AiCatalogList
        tabs={tabs}
        kind={kind}
        currentOrgId={orgId}
        statusOf={row => t(row.enabled
          ? "aiCatalog.stateEnabled"
          : row.tenantEnabled ? "aiCatalog.upgradeAvailable" : "aiCatalog.stateDisabled"
        )}
        prefix={`public-${kind}`}
        description={t("aiCatalog.publicIntro")}
        status={
          status === "error"
            ? { kind: "error", message: error ?? t("aiCatalog.failed") }
            : { kind: status }
        }
        rows={page.entries}
        keyOf={keyOf}
        selectedKey={selected}
        onSelect={setSelected}
        onRefresh={() => setRefresh((n) => n + 1)}
        notices={
          <>
            {error && status !== "error" ? <p role="alert">{error}</p> : null}
            {notice ? (
              <p role="status">{t("aiCatalog.operationDone")}</p>
            ) : null}
          </>
        }
        renderDetail={(row) => (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-12 text-muted-foreground">
              <dt>{t("aiCatalog.version")}</dt>
              <dd>{row.versionId ?? "—"}</dd>
            </dl>
            {canEnable &&
              dependencies?.agent === keyOf(row) && (
                <div className="space-y-2">
                  <p role="status">{t(dependencies.pins.length ? "aiCatalog.enableRequiredSkills" : "aiCatalog.pinsReady")}</p>
                  {dependencies.pins.map((pin) => (
                    <div
                      key={pin.versionId}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span>
                        {pin.name} · {pin.versionId}
                      </span>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => void enableDependency(pin)}
                      >
                        {t("aiCatalog.enablePinnedSkill")}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            {row.enabled ? (
              <p>{t("aiCatalog.enabled")}</p>
            ) : canEnable ? (
              <Button
                disabled={busy || !row.versionId}
                onClick={() => void enable(row)}
              >
                {t(
                  busy
                    ? "aiCatalog.enabling"
                    : row.tenantEnabled
                      ? "aiCatalog.upgrade"
                      : "aiCatalog.enable",
                )}
              </Button>
            ) : (
              <p>{t(row.tenantEnabled ? "aiCatalog.adminUpgrade" : "aiCatalog.adminEnable")}</p>
            )}
            {canEnable && (row.tenantEnabled || row.enabled) && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void enable(row, true)}
              >
                {t("aiCatalog.disable")}
              </Button>
            )}
          </>
        )}
      />
      {status === "ready" && page.nextCursor ? (
        <Button variant="outline" disabled={busy} onClick={() => void more()}>
          {t("aiCatalog.more")}
        </Button>
      ) : null}
    </>
  );
}
