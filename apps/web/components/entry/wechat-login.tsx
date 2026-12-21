"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/session/session-provider";
import { apiRequest } from "@/lib/api-client";
import type { LoginOut } from "@/lib/auth";
import { recordLoginAccountHint } from "@/lib/login-identity-hint";
import { sanitizeReturnTo } from "@/lib/return-to";

const storageKey = "workspacex.wechat.login";

export function WechatLogin({ appId, next }: { appId: string; next?: string }) {
  const session = useSession();
  const started = useRef(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has("state") || !params.has("code") || started.current) return;
    started.current = true;
    const pending = sessionStorage.getItem(storageKey);
    sessionStorage.removeItem(storageKey);
    history.replaceState(null, "", location.pathname);
    void (async () => {
      const saved = JSON.parse(pending ?? "null");
      if (!saved || saved.state !== params.get("state") || Date.now() > saved.expiresAt) {
        throw new Error("Expired authorization");
      }
      const result = await apiRequest<LoginOut>("/auth/wechat/login", {
        method: "POST", body: { code: params.get("code") }, sessionToken: null,
      });
      recordLoginAccountHint({ userId: result.userId, method: "wechat", email: null });
      await session.startSession(result);
      location.assign(sanitizeReturnTo(saved.next));
    })().catch(() => setError(true));
  }, [session]);

  return <div>
    <Button type="button" variant="outline" className="h-11 w-full gap-2 rounded-lg border-success/30 bg-success/5 text-foreground transition-colors hover:border-success/50 hover:bg-success/10" onClick={() => {
      const state = crypto.randomUUID();
      sessionStorage.setItem(storageKey, JSON.stringify({ state, next, expiresAt: Date.now() + 600000 }));
      const url = new URL("https://open.weixin.qq.com/connect/qrconnect");
      url.search = new URLSearchParams({
        appid: appId, redirect_uri: location.origin + "/login", response_type: "code",
        scope: "snsapi_login", state,
      }).toString();
      url.hash = "wechat_redirect";
      location.assign(url.href);
    }}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="#07a956">
        <path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.122V8.89c-.135-.01-.27-.027-.407-.032zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z" />
      </svg>
      微信扫码登录
    </Button>
    {error && <p role="alert">微信授权失败，请重新扫码。</p>}
  </div>;
}
