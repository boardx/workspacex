"use client";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import * as React from "react";
import { useSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import {
  listPublicAiCatalog,
  type AiCatalogEntry,
  type AiCatalogKind,
  type AiCatalogPage,
} from "@/lib/ai-catalog-admin";
import { AiCatalogList } from "./ai-catalog-list";
import {
  CatalogEnablementControls,
  CatalogEnablementNotices,
  useCatalogEnablement,
} from "./catalog-enablement-actions";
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
  const enablement = useCatalogEnablement();
  const { busy, setBusy, error, setError, setNotice, setDependencies, generation } = enablement;
  const [refresh, setRefresh] = React.useState(0);
  const invalidateRequests = React.useCallback(() => {
    generation.current++;
  }, [generation]);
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
        notices={status !== "error" && <CatalogEnablementNotices state={enablement} />}
        renderDetail={(row) => (
          <CatalogEnablementControls
            orgId={orgId}
            row={row}
            canEnable={canEnable}
            state={enablement}
            onChanged={enabled => {
              setPage((current) => ({
                ...current,
                entries: current.entries.map((entry) =>
                  keyOf(entry) === keyOf(row)
                    ? { ...entry, enabled, tenantEnabled: enabled }
                    : entry,
                ),
              }));
            }}
          />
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
