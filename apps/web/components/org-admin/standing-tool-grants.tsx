"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StateShell, type UiState } from "@/components/state/state-shell";
import { ApiError } from "@/lib/api-client";
import {
  listStandingToolGrants, revokeStandingToolGrant, type StandingToolGrantsOut,
} from "@/lib/live-org-admin";

/**
 * 「长期工具授权」区块（issue #3068）——挂在 `/org-admin/profile`（组织资料）下方。
 *
 * ## 它修的是什么
 *
 * 用户在审批卡片上点「以后都允许」，服务端写下一条组织级、跨 run、无过期的授权，此后
 * 同组织所有同类调用被自动放行。而在本区块之前，**仓里没有任何界面能看见或收回它**——
 * 卡片文案却写着「可在下次弹出时改选拒绝以撤销」，可那个弹层再也不会出现。
 * 一次点击 = 永久且不可达。这里是那句文案现在指向的真实入口。
 *
 * ## 为什么在「组织资料」而不是新开一个左栏入口
 *
 * 授权面是整个组织，和组织资料同一层身份（都是组织配置、都是组织 admin 面），所以复用
 * 这一屏、不新增导航项：新增一项要同时改 `AdminModuleKey` / `ADMIN_NAV_COUNT_SOURCES` /
 * `nav-reachability.config.json` 与几处枚举了全部屏的测试，改动面比它解决的问题大。
 *
 * ## 空态是有意义的，不是"没做"
 *
 * 一个从没点过「以后都允许」的组织在这里看到的空清单，正是"当前没有任何长期授权在生效"
 * 这条事实本身——它与"这个功能不存在"是两件事，所以有独立文案，不是隐藏区块。
 */
export function StandingToolGrantsSection({ onBusyChange }: { onBusyChange?: (busy: boolean) => void }): JSX.Element {
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<UiState>("loading");
  const [rows, setRows] = React.useState<StandingToolGrantsOut>([]);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<"missing" | "failed" | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");

  const filteredRows = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.toolName.toLowerCase().includes(q)
        || (r.grantedByUserId ?? "").toLowerCase().includes(q),
    );
  }, [rows, searchQuery]);

  const active = React.useRef(false);
  const load = React.useCallback(async () => {
    setState("loading");
    try {
      setRows(await listStandingToolGrants());
      setState("default");
    } catch (cause) {
      // 非 admin 打开这一屏看到的是真实的 403 → "无权限"，不是被隐藏的空白。
      setState(cause instanceof ApiError && cause.status === 403 ? "denied" : "dep-failed");
    }
  }, []);

  React.useEffect(() => {
    active.current = true;
    void load();
    return () => { active.current = false; };
  }, [load]);

  const revoke = async (grantId: string) => {
    if (busyId) return;
    setBusyId(grantId);
    onBusyChange?.(true);
    setError(null);
    try {
      await revokeStandingToolGrant(grantId);
    } catch (cause) {
      if (active.current) {
        setError(cause instanceof ApiError && cause.status === 404 ? "missing" : "failed");
      }
    }
    // The list endpoint uses the current session. Never follow a completed write into another session.
    if (!active.current) return;
    await load();
    if (active.current) {
      setBusyId(null);
      onBusyChange?.(false);
    }
  };

  return (
    <section className="flex flex-col gap-3" data-testid="standing-tool-grants">
      <div className="flex items-center gap-2">
        <ShieldCheck aria-hidden className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-14 font-semibold">{t("orgProfile.grantsTitle")}</h2>
      </div>
      <p className="text-12 text-muted-foreground">
        {t("orgProfile.grantsHelp")}
      </p>
      <StateShell
        state={state}
        denial={{ layer: "organization", reason: t("orgProfile.grantsDenied") }}
        depFailure={{ what: t("orgProfile.grantsList"), retry: () => void load() }}
      >
        {rows.length === 0 ? (
          <p data-testid="standing-tool-grants-empty" className="text-12 text-muted-foreground">
            {t("orgProfile.grantsEmpty")}
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {(rows.length > 3 || searchQuery !== "") && (
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={locale === "zh-CN" ? "按工具名或授权人搜索…" : "Filter by tool or approver…"}
                aria-label={locale === "zh-CN" ? "搜索长期工具授权" : "Filter standing tool grants"}
                data-testid="standing-tool-grants-search"
                className="max-w-xs"
              />
            )}
            {filteredRows.length === 0 && <p role="status">{t("orgControlsRedesign.noMatches")}</p>}
            <ul className="flex flex-col gap-2">
            {filteredRows.map((row) => (
              <li
                key={row.grantId}
                data-testid="standing-tool-grant-row"
                className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-border p-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5 break-all">
                  <span className="text-13 font-medium">{row.toolName}</span>
                  <span className="text-11 text-muted-foreground">
                    {row.grantedByUserId ? t("orgProfile.approver", { userId: row.grantedByUserId }) : t("orgProfile.missingApprover")}
                    {` · ${new Date(row.grantedAt).toLocaleString(locale)}`}
                  </span>
                </div>
                <Button
                  variant="destructive"
                  aria-label={`${t(busyId === row.grantId ? "orgProfile.revoking" : "orgProfile.revoke")} · ${row.toolName}`}
                  data-testid="standing-tool-grant-revoke"
                  disabled={busyId !== null}
                  onClick={() => void revoke(row.grantId)}
                >
                  {busyId === row.grantId ? t("orgProfile.revoking") : t("orgProfile.revoke")}
                </Button>
              </li>
            ))}
          </ul>
          </div>
        )}
        {error ? <p role="alert" className="text-12 text-destructive">{t(error === "missing" ? "orgProfile.grantMissing" : "orgProfile.revokeFailed")}</p> : null}
      </StateShell>
    </section>
  );
}
