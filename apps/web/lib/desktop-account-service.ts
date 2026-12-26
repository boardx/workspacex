"use client";

import * as React from "react";
import { CLOUD_REGION_ORIGINS } from "@repo/contracts/deployment";
import { getStoredSessionToken } from "./api-client";
import { useIsLocalEdition } from "./edition";

// Only the gateway maps service names to upstreams. Never accept a destination from a URL or form.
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

async function readAccountService(): Promise<AccountService | null> {
  const response = await fetch("/_core/mode", { cache: "no-store", credentials: "omit" });
  if (response.status === 404) return null; // Local web deployment without a desktop gateway.
  if (!response.ok) throw new Error("account_service_unavailable");
  const mode = await response.json();
  if (mode?.ok !== true) throw new Error("account_service_unavailable");
  if (mode.cloud_region_selectable !== true) return null;
  const region = SERVICES.find(key => key === mode.cloud_region);
  if (!region || mode.regions?.[region] !== mode.cloud_origin) throw new Error("account_service_mismatch");
  for (const key of SERVICES) {
    const url = new URL(mode.regions[key]);
    if (url.protocol !== "https:" || url.origin !== mode.regions[key]) throw new Error("invalid_account_service");
  }
  return { region, origin: mode.cloud_origin, regions: mode.regions };
}

// Do not allow another login window to change the upstream during sign-in or session installation.
async function withServiceLock<T>(run: () => Promise<T>): Promise<T> {
  if (navigator.locks?.request) return navigator.locks.request("wsx.desktop-account-service", run);
  return run();
}

export function useDesktopAccountService() {
  const local = useIsLocalEdition();
  const [service, setService] = React.useState<AccountService | null>(null);
  const [pending, setPending] = React.useState(local);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!local) return;
    let active = true;
    void readAccountService().then(current => {
      if (active) setService(current);
    }).catch(() => {
      if (active) setFailed(true);
    }).finally(() => {
      if (active) setPending(false);
    });
    return () => { active = false; };
  }, [local]);

  async function select(region: string) {
    if (!service || pending || !SERVICES.some(key => key === region)) return;
    setPending(true);
    setFailed(false);
    try {
      await withServiceLock(async () => {
        if (getStoredSessionToken()) throw new Error("sign_out_first");
        const response = await fetch("/_core/mode", {
          method: "POST",
          credentials: "omit",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cloud_region: region }),
        });
        if (!response.ok) throw new Error("account_service_not_saved");
        const current = await readAccountService();
        if (!current || current.region !== region || current.origin !== service.regions[current.region]) {
          throw new Error("account_service_mismatch");
        }
        setService(current);
      });
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  async function stillSignedOutHere() {
    if (!service) return false;
    const current = await readAccountService().catch(() => null);
    if (getStoredSessionToken() || current?.region !== service.region || current.origin !== service.origin) {
      setFailed(true);
      return false;
    }
    return true;
  }

  async function signIn(run: () => Promise<void>) {
    if (!service) return run();
    return withServiceLock(async () => {
      if (await stillSignedOutHere()) await run();
    });
  }

  return { service, pending, failed, select, signIn, choices: SERVICES, scanWechat: wechatScanner(service), stillSignedOutHere };
}
