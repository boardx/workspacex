"use client";

import * as React from "react";
import { MissingSkill } from "@repo/contracts/ai-catalog-admin";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import {
  disableTenantEntry,
  enablePublicAiCatalog,
  type AiCatalogEntry,
} from "@/lib/ai-catalog-admin";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import { useI18n } from "@/lib/i18n/provider";

/** The catalog owns this state so changing selection does not lose a pending write. */
export function useCatalogEnablement() {
  const [dependencies, setDependencies] = React.useState<{
    agent: string;
    pins: z.infer<typeof MissingSkill>[];
  } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState(false);
  const keys = React.useRef(new Map<string, string>());
  const generation = React.useRef(0);
  React.useEffect(() => () => {
    generation.current++;
  }, []);
  return {
    dependencies, setDependencies, busy, setBusy, error, setError,
    notice, setNotice, keys, generation,
  };
}

type Enablement = ReturnType<typeof useCatalogEnablement>;

export function CatalogEnablementNotices({ state }: { state: Enablement }) {
  const { t } = useI18n();
  return (
    <>
      {state.error && <p role="alert">{state.error}</p>}
      {state.notice && <p role="status">{t("aiCatalog.operationDone")}</p>}
    </>
  );
}

export function CatalogEnablementControls({
  orgId, row, canEnable, onChanged, state, hideVersion, disabled = false,
}: {
  orgId: string;
  row: AiCatalogEntry;
  canEnable: boolean;
  onChanged: (enabled: boolean) => void;
  state: Enablement;
  hideVersion?: boolean;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const {
    dependencies, setDependencies, setBusy, setError, setNotice, keys, generation,
  } = state;
  const busy = disabled || state.busy;
  const canInstall = canEnable && !row.libraryOnly;
  const canDisable = canEnable && (row.tenantEnabled || (!row.libraryOnly && row.enabled));
  const operation = JSON.stringify([orgId, row.kind, row.id, row.versionId]);
  async function enable(disable = false) {
    if (!(disable ? canDisable : canInstall) || !row.versionId || busy) return;
    const request = generation.current;
    setBusy(true);
    setError(null);
    setNotice(false);
    try {
      if (disable) await disableTenantEntry(orgId, row);
      else {
        const key = keys.current.get(operation) ?? crypto.randomUUID();
        keys.current.set(operation, key);
        await enablePublicAiCatalog(orgId, row, key);
      }
      if (request !== generation.current) return;
      keys.current.delete(operation);
      setDependencies(null);
      setNotice(true);
      onChanged(!disable);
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
          setDependencies({ agent: operation, pins: pins.data });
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
    if (!canInstall || busy) return;
    const request = generation.current;
    setBusy(true);
    setError(null);
    const dependency = JSON.stringify([orgId, "skill", pin.id, pin.versionId]);
    try {
      const key = keys.current.get(dependency) ?? crypto.randomUUID();
      keys.current.set(dependency, key);
      await enablePublicAiCatalog(
        orgId,
        { kind: "skill", id: pin.id, versionId: pin.versionId },
        key,
      );
      if (request !== generation.current) return;
      keys.current.delete(dependency);
      setDependencies(current =>
        current?.agent === operation
          ? {
              ...current,
              pins: current.pins.filter(
                item => item.id !== pin.id || item.versionId !== pin.versionId,
              ),
            }
          : current,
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
      {!hideVersion && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-12 text-muted-foreground">
          <dt>{t("aiCatalog.version")}</dt>
          <dd>{row.versionId ?? "—"}</dd>
        </dl>
      )}
      {canInstall && dependencies?.agent === operation && (
        <div className="space-y-2">
          <p role="status">{t(dependencies.pins.length ? "aiCatalog.enableRequiredSkills" : "aiCatalog.pinsReady")}</p>
          {dependencies.pins.map((pin) => (
            <div key={pin.versionId} className="flex flex-wrap items-center gap-2">
              <span>{pin.name} · {pin.versionId}</span>
              <Button variant="outline" disabled={busy} onClick={() => void enableDependency(pin)}>
                {t("aiCatalog.enablePinnedSkill")}
              </Button>
            </div>
          ))}
        </div>
      )}
      {row.libraryOnly ? null : row.enabled ? (
        <p>{t("aiCatalog.enabled")}</p>
      ) : canEnable ? (
        <Button disabled={busy || !row.versionId} onClick={() => void enable()}>
          {t(state.busy ? "aiCatalog.enabling" : row.tenantEnabled ? "aiCatalog.upgrade" : "aiCatalog.enable")}
        </Button>
      ) : (
        <p>{t(row.tenantEnabled ? "aiCatalog.adminUpgrade" : "aiCatalog.adminEnable")}</p>
      )}
      {canDisable && (
        <Button variant="outline" disabled={busy || !row.versionId} onClick={() => void enable(true)}>
          {t("aiCatalog.disable")}
        </Button>
      )}
    </>
  );
}
