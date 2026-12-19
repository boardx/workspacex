"use client";

import * as React from "react";
import { Plug, ShieldAlert, Wrench } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n/provider";
import { ApiError } from "@/lib/api-client";
import {
  discoverRemoteMcpTools,
  type DiscoveredMcpTool,
  type DiscoverRemoteMcpToolsOut,
} from "@/lib/live-mcp-admin";

/**
 * issue #1852 —— MCP 后台第一条真实链路：填一个远程 MCP HTTP/SSE 服务器端点
 * （+ 可选鉴权 token）→ 提交 → 后端用官方 SDK 真的连上去、发现真实工具列表 → 展示。
 *
 * 发现成功会更新清单。这里只校验 URL 格式，出站地址和授权策略始终由服务端裁决。
 */
type Result =
  | { readonly status: "idle" }
  | { readonly status: "submitting" }
  | { readonly status: "success"; readonly out: DiscoverRemoteMcpToolsOut }
  | { readonly status: "error"; readonly reasonCode: string };

const SIDE_EFFECT_TONE: Record<DiscoveredMcpTool["sideEffect"], "primary" | "warning" | "danger"> = {
  只读: "primary",
  对外发送: "warning",
  写入外部: "danger",
};

const scopeLabel = {
  全体成员: "mcpDiscover.all", 仅某团队: "mcpDiscover.team", 仅项目负责人: "mcpDiscover.owner",
  需人工确认每次: "mcpDiscover.confirm", 未开放: "mcpDiscover.blocked",
} as const;
const effectLabel = { 只读: "mcpDiscover.read", 对外发送: "mcpDiscover.send", 写入外部: "mcpDiscover.write" } as const;

export function discoverErrorKey(reasonCode: string) {
  if (reasonCode === "MCP_ENDPOINT_HOST_NOT_PUBLIC") return "mcpDiscover.host";
  return reasonCode === "REQUEST_TIMEOUT" ? "mcpDiscover.timeout" : "mcpDiscover.failed";
}

export function endpointIssue(value: string) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !value.toLowerCase().startsWith("https://")) return "mcpDiscover.invalidUrl";
    if (url.username || url.password) return "mcpDiscover.privateUrl";
    return null;
  } catch {
    return "mcpDiscover.invalidUrl";
  }
}

export function McpRemoteDiscoverPanel({ onDiscovered }: { readonly onDiscovered?: () => void }) {
  const { t } = useI18n();
  const [serverId, setServerId] = React.useState("");
  const [endpoint, setEndpoint] = React.useState("");
  const [authToken, setAuthToken] = React.useState("");
  const [result, setResult] = React.useState<Result>({ status: "idle" });

  const submitting = result.status === "submitting";
  const issue = endpointIssue(endpoint.trim());
  const canSubmit = serverId.trim() !== "" && endpoint.trim() !== "" && !issue && !submitting;
  const pending = React.useRef(false);

  const submit = async () => {
    if (!canSubmit || pending.current) return;
    pending.current = true;
    setResult({ status: "submitting" });
    setAuthToken("");
    try {
      const out = await discoverRemoteMcpTools({
        serverId: serverId.trim(),
        endpoint: endpoint.trim(),
        authToken: authToken.trim() === "" ? null : authToken.trim(),
      });
      setResult({ status: "success", out });
      // ⚠ issue #1928：发现成功即已落库（`discoverRemoteMcpTools` 用例落库在网关调用
      //   之后、返回之前），所以这里通知父组件刷新是安全的——不会刷出一个还没写完的半截行。
      onDiscovered?.();
    } catch (failure) {
      // ⚠ 如实显示服务端的 reasonCode，不翻译成「连接失败，请重试」——
      //   `MCP_ENDPOINT_HOST_NOT_PUBLIC`（SSRF 门）与 `MCP_SERVER_UNREACHABLE`
      //   （握手失败）与 `REQUEST_TIMEOUT`（10s 内没答完）要用户做的事完全不同。
      const reasonCode = failure instanceof ApiError ? (failure.reasonCode ?? `http_${failure.status}`) : "UNKNOWN";
      setResult({ status: "error", reasonCode });
    } finally {
      pending.current = false;
    }
  };

  return (
    <Card data-testid="admin-mcp-remote-discover-panel">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <Plug aria-hidden className="h-4 w-4 text-primary" />
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-13">{t("mcpDiscover.title")}</CardTitle>
            <CardDescription className="text-11">
              {t("mcpDiscover.intro")}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pt-0">
        <form className="space-y-3" aria-busy={submitting}
          onChange={() => setResult({ status: "idle" })}
          onSubmit={event => { event.preventDefault(); void submit(); }}>
        <div className="grid min-w-0 gap-3">
          <label className="flex flex-col gap-1 text-11" htmlFor="mcp-remote-server-id">
            <span className="text-muted-foreground">{t("mcpDiscover.id")}</span>
            <Input
              id="mcp-remote-server-id"
              placeholder={t("mcpDiscover.idHint")} required spellCheck={false}
              value={serverId}
              onChange={(e) => { setServerId(e.target.value); setAuthToken(""); }}
              disabled={submitting}
              data-testid="admin-mcp-remote-server-id"
            />
          </label>
          <label className="flex flex-col gap-1 text-11 sm:col-span-1" htmlFor="mcp-remote-endpoint">
            <span className="text-muted-foreground">{t("mcpDiscover.url")}</span>
            <Input
              id="mcp-remote-endpoint"
              placeholder="https://mcp.example.com/sse"
              required inputMode="url" spellCheck={false} autoCapitalize="none"
              aria-invalid={!!issue} aria-describedby={issue ? "mcp-endpoint-error" : undefined}
              value={endpoint}
              onChange={(e) => { setEndpoint(e.target.value); setAuthToken(""); }}
              disabled={submitting}
              data-testid="admin-mcp-remote-endpoint"
            />
          </label>
          {issue && <p className="text-12 text-destructive" id="mcp-endpoint-error" role="alert">{t(issue)}</p>}
          <label className="flex flex-col gap-1 text-11" htmlFor="mcp-remote-auth-token">
            <span className="text-muted-foreground">{t("mcpDiscover.auth")}</span>
            <Input
              id="mcp-remote-auth-token"
              type="password" autoComplete="off" spellCheck={false} autoCapitalize="none"
              placeholder="Bearer token"
              value={authToken}
              onChange={(e) => setAuthToken(e.target.value)}
              disabled={submitting}
              data-testid="admin-mcp-remote-auth-token"
            />
          </label>
        </div>

        <div>
          <Button
            size="sm"
            variant="primary"
            disabled={!canSubmit}
            type="submit"
            data-testid="admin-mcp-remote-discover-submit"
          >
            {t(submitting ? "mcpDiscover.pending" : "mcpDiscover.submit")}
          </Button>
        </div>

        </form>
        {result.status === "error" && (
          <div
            className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5"
            role="alert" data-testid="admin-mcp-remote-discover-error"
          >
            <ShieldAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
            <div className="flex flex-col gap-0.5">
              <span className="font-mono text-11 font-medium text-destructive">{result.reasonCode}</span>
              <span className="text-10 text-muted-foreground">{t(discoverErrorKey(result.reasonCode))}</span>
            </div>
          </div>
        )}

        {result.status === "success" && (
          <div className="flex flex-col gap-1.5" data-testid="admin-mcp-remote-discover-tools">
            <p className="text-12 text-muted-foreground" role="status">
              {result.out.tools.length ? t("mcpDiscover.count", { count: result.out.tools.length }) : t("mcpDiscover.empty")}
            </p>
            {result.out.removed.length > 0 && <p className="break-all text-12 text-warning">
              {t("mcpDiscover.removed")} · {result.out.removed.join(", ")}
            </p>}
            {result.out.signatureChanged.length > 0 && <p className="break-all text-12">
              {t("mcpDiscover.changed")} · {result.out.signatureChanged.join(", ")}
            </p>}
            {result.out.tightenedByCapRecheck.map(change => <p key={change.toolFullName} className="break-all text-12 text-warning">
              {t("mcpDiscover.tightened")} · {change.toolFullName} · {t(scopeLabel[change.fromAuthScope])} → {t(scopeLabel[change.toAuthScope])}
            </p>)}
            {result.out.tools.map((tool) => (
              <div
                key={tool.fullName}
                className="flex flex-col gap-0.5 rounded-md border border-border-subtle bg-panel p-2.5"
                data-testid="admin-mcp-remote-discover-tool-row"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Wrench aria-hidden className="h-3 w-3 text-muted-foreground" />
                  <span className="break-all font-mono text-12 font-medium">{tool.fullName}</span>
                  {result.out.added.includes(tool.fullName) && <Badge tone="primary">{t("mcpDiscover.added")}</Badge>}
                  <Badge tone={SIDE_EFFECT_TONE[tool.sideEffect]}>{t(effectLabel[tool.sideEffect])}</Badge>
                  <Badge tone="outline">{t(scopeLabel[tool.authScope])}</Badge>
                </div>
                <p className="break-all font-mono text-11 text-muted-foreground">{tool.signature}</p>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
