"use client";
import { useEffect } from "react";
import { auth } from "@repo/contracts";
import { useSession } from "@/components/session/session-provider";
import { LOCAL_SESSION_HASH_KEY, parseLocalSessionHash } from "@/lib/local-session-handoff";
import { useEdition, useGuestPreview } from "@/lib/edition";
import { sanitizeReturnTo } from "@/lib/return-to";

interface DesktopSessionBridge {
  consumeLocalSession?: () => Promise<unknown>;
}

/**
 * 清理旧客户端拼在登录链接中的本地会话（仅隔离预览环境保留 URL fragment 交接）；
 * Electron 本地桌面端通过受 `trustedLocalPage` 保护的 `contextBridge` 一次性 IPC 交接首启本地会话（D-PB-01 Option A）。
 */
export function LocalSessionHandoff({ next }: { next?: string }) {
  const session = useSession();
  const edition = useEdition();
  const guestPreview = useGuestPreview();
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.startsWith(`#${LOCAL_SESSION_HASH_KEY}=`)) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      if (guestPreview) {
        const login = parseLocalSessionHash(hash);
        if (login) {
          void session.startSession(login).then(() => {
            window.location.assign(sanitizeReturnTo(next));
          }).catch(() => undefined);
        }
      }
      return;
    }

    if (edition !== "local") return;
    const bridge = (window as unknown as { workspaceXDesktop?: DesktopSessionBridge }).workspaceXDesktop;
    if (typeof bridge?.consumeLocalSession === "function") {
      void bridge.consumeLocalSession()
        .then((raw) => {
          if (!raw) return;
          const parsed = auth.operations.login.out.safeParse(raw);
          if (!parsed.success) return;
          return session.startSession(parsed.data).then(() => {
            window.location.assign(sanitizeReturnTo(next));
          });
        })
        .catch(() => undefined);
      return;
    }

    // Tauri 2 + workspacex-core (v0.3.59+) strict offline auto-handoff into 我的本地工作区
    if (typeof fetch !== "function") return;
    void Promise.resolve(fetch("/_core/mode", { cache: "no-store", credentials: "omit" }))
      .then((res) => (res && res.ok ? res.json() : null))
      .then(async (mode: { ok?: boolean; strict_offline?: boolean } | null) => {
        if (!mode || mode.ok !== true || mode.strict_offline !== true) return;
        const loginRes = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: "me@local.workspacex", password: "strict-offline-placeholder" }),
        });
        if (!loginRes || !loginRes.ok) return;
        const raw = await loginRes.json();
        const parsed = auth.operations.login.out.safeParse(raw);
        if (!parsed.success) return;
        await session.startSession(parsed.data);
        window.location.assign(sanitizeReturnTo(next));
      })
      .catch(() => undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);
  return null;
}
