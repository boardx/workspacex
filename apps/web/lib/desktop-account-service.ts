"use client";

import * as React from "react";
import { CLOUD_REGION_ORIGINS } from "@repo/contracts/deployment";
import { ApiError, getStoredSessionToken } from "./api-client";
import { useIsLocalEdition } from "./edition";

// Only the gateway maps service names to upstreams. Never accept a destination from a URL or form.
const MODE_TIMEOUT_MS = 8000;
const SERVICES = ["cn", "us", "devapp"] as const;
type Service = (typeof SERVICES)[number];

interface AccountService {
  region: Service;
  origin: string;
  regions: Record<Service, string>;
}

type ScanCommand = (cmd: "wechat_login_code") => Promise<string | null>;

function wechatScanner(service: AccountService | null) {
  // Session replacement requires a cross-window lock. Leave email available
  // on older webviews without starting a scan they cannot finish.
  if (service?.region !== "cn" || service.origin !== CLOUD_REGION_ORIGINS.cn ||
      typeof navigator.locks?.request !== "function") return null;
  const bridge = (window as Window & { __TAURI__?: { core?: { invoke?: ScanCommand } } }).__TAURI__;
  const invoke = bridge?.core?.invoke;
  return typeof invoke === "function" ? () => invoke("wechat_login_code") : null;
}

type AccountMode =
  | ({ kind: "selectable" } & AccountService)
  | { kind: "recover"; regions: AccountService["regions"] }
  | { kind: "fixed"; origin: string }
  | null;

async function readAccountMode(): Promise<AccountMode> {
  const response = await fetch("/_core/mode", {
    cache: "no-store", credentials: "omit", signal: AbortSignal.timeout?.(MODE_TIMEOUT_MS),
  });
  // Only standalone local web deployments can legitimately lack the desktop gateway.
  if (response.status === 404 && !("__TAURI__" in window || "__TAURI_INTERNALS__" in window)) return null;
  if (!response.ok) throw new Error("account_service_unavailable");
  const mode = await response.json();
  if (mode?.ok === true && mode?.strict_offline === true) return null;
  if (mode?.ok !== true || typeof mode.cloud_region_selectable !== "boolean" ||
      typeof mode.cloud_origin !== "string" || !mode.cloud_origin) throw new Error("account_service_unavailable");
  if (!mode.cloud_region_selectable && mode.cloud_region_recoverable !== true) {
    return { kind: "fixed", origin: mode.cloud_origin };
  }
  for (const key of SERVICES) {
    const url = new URL(mode.regions[key]);
    if (url.protocol !== "https:" || url.origin !== mode.regions[key]) throw new Error("invalid_account_service");
  }
  // The region label on a temporary gateway is stale. Require an explicit selection, even for CN.
  if (!mode.cloud_region_selectable) return { kind: "recover", regions: mode.regions };
  const region = SERVICES.find(key => key === mode.cloud_region);
  if (!region || mode.regions[region] !== mode.cloud_origin) throw new Error("account_service_mismatch");
  return { kind: "selectable", region, origin: mode.cloud_origin, regions: mode.regions };
}

function sameService(previous: AccountMode, next: AccountMode) {
  if (previous?.kind === "fixed") return next?.kind === "fixed" && previous.origin === next.origin;
  return previous?.kind === "selectable" && next?.kind === "selectable" &&
    previous.region === next.region && previous.origin === next.origin;
}

// Do not allow another login window to change the upstream during sign-in or session installation.
async function withServiceLock<T>(run: () => Promise<T>): Promise<T> {
  if (navigator.locks?.request) return navigator.locks.request("wsx.desktop-account-service", run);
  return run();
}

export function useDesktopAccountService() {
  const local = useIsLocalEdition();
  const [mode, setMode] = React.useState<AccountMode>(null);
  const service = mode?.kind === "selectable" ? mode : null;
  const regions = mode && "regions" in mode ? mode.regions : null;
  const [pending, setPending] = React.useState(local);
  const [failed, setFailed] = React.useState(false);
  const [sessionChanged, setSessionChanged] = React.useState(false);

  function markFailed() {
    setSessionChanged(Boolean(getStoredSessionToken()));
    setFailed(true);
  }

  React.useEffect(() => {
    if (!local) return;
    let active = true;
    void readAccountMode().then(current => {
      if (active) setMode(current);
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setPending(false);
    });
    return () => { active = false; };
  }, [local]);

  async function refresh(clearSecret: () => void) {
    if (!local || pending) return;
    setPending(true);
    try {
      await withServiceLock(async () => {
        const current = await readAccountMode();
        // A previously verified picker must never silently degrade to unchecked login.
        if (!current || (current.kind === "fixed" && mode && !sameService(mode, current))) {
          throw new Error("account_service_mismatch");
        }
        if (getStoredSessionToken()) throw new Error("sign_out_first");
        if (!sameService(mode, current)) clearSecret();
        setMode(current);
        setSessionChanged(false);
        setFailed(false);
      });
    } catch {
      markFailed();
    } finally {
      setPending(false);
    }
  }

  async function select(region: string) {
    if (!regions || pending || !SERVICES.some(key => key === region)) return;
    setPending(true);
    try {
      await withServiceLock(async () => {
        if (getStoredSessionToken()) throw new Error("sign_out_first");
        const response = await fetch("/_core/mode", {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cloud_region: region }),
          signal: AbortSignal.timeout?.(MODE_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error("account_service_not_saved");
        const current = await readAccountMode();
        if (getStoredSessionToken() || current?.kind !== "selectable" ||
            current.region !== region || current.origin !== regions[current.region]) {
          throw new Error("account_service_mismatch");
        }
        setMode(current);
        setSessionChanged(false);
        setFailed(false);
      });
    } catch {
      markFailed();
    } finally {
      setPending(false);
    }
  }

  async function stillSignedOutHere() {
    const current = await readAccountMode().catch(() => null);
    if (getStoredSessionToken() || !sameService(mode, current)) {
      markFailed();
      return false;
    }
    return true;
  }

  async function withVerifiedService(run: (expectedAccountOrigin?: string) => Promise<void>) {
    if (pending || failed || mode?.kind === "recover") return false;
    if (!mode) {
      await run();
      return true;
    }
    return withServiceLock(async () => {
      if (!(await stillSignedOutHere())) return false;
      // Another gateway client can switch services between the GET and the POST.
      try {
        await run(mode.origin);
        return true;
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 409 && error.reasonCode === "ACCOUNT_SERVICE_CHANGED")) throw error;
        markFailed();
        return false;
      }
    });
  }

  return {
    service, regions, pending, failed, sessionChanged, hasGateway: mode !== null, needsSelection: mode?.kind === "recover",
    refresh, select, withVerifiedService, choices: SERVICES, scanWechat: wechatScanner(service), stillSignedOutHere,
  };
}
