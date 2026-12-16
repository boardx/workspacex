"use client";

/**
 * #458 —— Agent / Skill 目录的写入口。
 *
 * ## 这里没有权限判断
 *
 * 调用方按缓存下来的 `orgRole` 决定要不要挂载这些控件，那只是**降噪**：
 * 少给非管理员看一堆点了必然失败的按钮。真正的拒绝在服务端
 * （`POST /capabilities/mutate` → `mutateCapability`：401 / 403 / 404），
 * 而这些控件的责任是把服务端的裁决**如实显示出来**——包括「客户端以为自己是管理员、
 * 服务端已经降权」这种时间差，那时用户必须看到 403 的 reasonCode，
 * 而不是一个看起来成功了的界面。
 *
 * ## 没有乐观更新
 *
 * mutate 成功后不把返回的 listing 塞进本地数组，而是让调用方重新 GET 一次目录。
 * 乐观插入的失效方式很安静：服务端出于可见性把这条记录挡在目录外，
 * 界面却一直显示它，直到用户下次刷新才发现「刚建的东西不见了」。
 */
import * as React from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/files/overlay";
import { ApiError } from "@/lib/api-client";
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import { useI18n } from "@/lib/i18n/provider";
import {
  addCapability,
  disableCapability,
  updateCapability,
  type CapabilityKind,
  type CapabilityListing,
  type DisableMode,
  type MutateCapabilityResult,
  type VisibilityScope,
} from "@/lib/live-capabilities";

/** 服务端说了什么就显示什么。`reasonCode` 优先——它是分层的，HTTP 状态码不是。 */
export function describeMutateError(error: unknown, locale: Locale = "zh-CN"): string {
  if (error instanceof ApiError) return error.reasonCode ?? `HTTP ${error.status}`;
  if (error instanceof Error) return error.message;
  return translate(locale, "bilingualR13R14.common.unknownError");
}

// ⚠ `focus-visible:outline-none` 必须与 `focus-visible:ring-*` **同一行**：
//    lint-design 的 U7b 是逐行 grep 的，拆到两行会被判成「消除了焦点环却没给替代」。
const SELECT_CLASS =
  "h-8 w-full appearance-none rounded-md border border-input bg-card px-2.5 text-13 " +
  "text-card-foreground transition-all duration-200 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
  "disabled:bg-disabled disabled:text-disabled-foreground";

export interface MutateContext {
  readonly orgId: string;
  readonly kind: CapabilityKind;
  readonly prefix: string;
  readonly singular: string;
  /** 重新读取目录。返回 false = 读取没成功，界面必须说出来而不是假装刷新过。 */
  onMutated(result: MutateCapabilityResult): Promise<boolean>;
}

/* ───────────────────────────── 新增 ───────────────────────────── */

export function CapabilityCreatePanel({ ctx }: { ctx: MutateContext }) {
  const { locale, t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [scope, setScope] = React.useState<VisibilityScope>("org-wide");
  const [ownerTeamId, setOwnerTeamId] = React.useState("");
  /**
   * #619：`kind === "agent"` 时必填——服务端 `mutateCapability` 的 add 分支
   * 与数据库 `capability_listings_agent_needs_abbr_duty` CHECK 都会拒绝空值，
   * 这里本地先挡一次给出字段级提示，同 `ownerTeamId`/`team-only` 那条的分工：
   * 真正的保证在服务端与数据库。
   */
  const [abbr, setAbbr] = React.useState("");
  const [duty, setDuty] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const isAgent = ctx.kind === "agent";

  const reset = () => {
    setName("");
    setScope("org-wide");
    setOwnerTeamId("");
    setAbbr("");
    setDuty("");
    setError(null);
  };

  const submit = async () => {
    const trimmedName = name.trim();
    const trimmedTeam = ownerTeamId.trim();
    const trimmedAbbr = abbr.trim();
    const trimmedDuty = duty.trim();
    if (!trimmedName) {
      setError(t("bilingualR13R14.capMutate.nameRequired"));
      return;
    }
    // 与契约的 superRefine 同一条规则：「仅某团队可见」却没说是哪个团队，
    // 不是更严的规则，是无法回答的规则。本地先挡一次只是为了给出字段级提示，
    // 服务端与数据库的 CHECK 才是保证——这里放行也不会写坏数据。
    if (scope === "team-only" && !trimmedTeam) {
      setError(t("bilingualR13R14.capMutate.teamRequired"));
      return;
    }
    // #619：agent 目录条目缺 abbr/duty 会在服务端 400——本地先说清楚缺哪个字段。
    if (isAgent && (!trimmedAbbr || !trimmedDuty)) {
      setError(t("bilingualR13R14.capMutate.abbrDutyRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await addCapability(ctx.orgId, ctx.kind, {
        name: trimmedName,
        scope,
        ...(scope === "team-only" ? { ownerTeamId: trimmedTeam } : {}),
        ...(isAgent ? { abbr: trimmedAbbr, duty: trimmedDuty } : {}),
      });
      const refreshed = await ctx.onMutated(result);
      if (!refreshed) return;
      setOpen(false);
      reset();
    } catch (e) {
      setError(describeMutateError(e, locale));
    } finally {
      setBusy(false);
    }
  };

  const addLabel = isAgent
    ? t("bilingualR13R14.capMutate.addListing")
    : t("bilingualR13R14.capMutate.addSingular", { singular: ctx.singular });

  /**
   * 2026-09-02：新增表单收进弹窗（同 Skill 库「新建 skill 应该弹出来一个新的 popup 界面」
   * 与 Agent 屏「新建/导入不能摆在主界面顶部」两条既有裁决）——触发按钮常驻目录头部，
   * 弹窗开着时它仍在（不因打开而消失、不让头部跳动）。testid 与提交逻辑一字未动。
   */
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        data-testid={`${ctx.prefix}-create`}
      >
        <Plus aria-hidden className="h-3.5 w-3.5" />
        {addLabel}
      </Button>
      {open ? <CreateModal /> : null}
    </>
  );

  function CreateModal() {
  return (
    <Modal
      title={addLabel}
      subtitle={t("bilingualR13R14.capMutate.createSubtitle")}
      onClose={() => {
        setOpen(false);
        reset();
      }}
      testid={`${ctx.prefix}-create-modal`}
    >
      <div className="flex flex-col gap-3">
        {isAgent ? (
          /*
            issue #1745 次要问题 2——`/admin/agent` 同时有「新建 / 导入 Agent」（写
            `agents`/`agent_versions`，走 `createAgent`）与这个「新增目录条目」（直接
            INSERT `capability_listings`，没有任何可执行定义背书）。两者此前界面上没有
            任何区分，用户随机点中后者建出来的"agent"能进 chat 编制选择器，但一发消息
            就是 422 `AGENT_NOT_FOUND`。这里做"界面消歧"，不下线这个入口。
          */
          <p className="text-12 text-muted-foreground" data-testid={`${ctx.prefix}-create-agent-caveat`}>
            {t("bilingualR13R14.capMutate.agentCaveat")}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-12">
            <span>{t("bilingualR13R14.capCatalog.kvName")}</span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
              autoComplete="off"
              data-testid={`${ctx.prefix}-create-name`}
            />
          </label>
          <label className="flex flex-col gap-1 text-12">
            <span>{t("bilingualR13R14.skill.live.kvVisibility")}</span>
            <select
              className={SELECT_CLASS}
              value={scope}
              disabled={busy}
              onChange={(e) => setScope(e.target.value as VisibilityScope)}
              data-testid={`${ctx.prefix}-create-scope`}
            >
              <option value="org-wide">{t("bilingualR13R14.capCatalog.scopeOrgWide")}</option>
              <option value="team-only">{t("bilingualR13R14.capCatalog.scopeTeamOnly")}</option>
            </select>
          </label>
          {scope === "team-only" ? (
            <label className="flex flex-col gap-1 text-12 sm:col-span-2">
              <span>{t("bilingualR13R14.capMutate.ownerTeamId")}</span>
              <Input
                value={ownerTeamId}
                onChange={(e) => setOwnerTeamId(e.target.value)}
                disabled={busy}
                autoComplete="off"
                data-testid={`${ctx.prefix}-create-owner-team`}
              />
            </label>
          ) : null}
          {isAgent ? (
            <>
              <label className="flex flex-col gap-1 text-12">
                <span>{t("bilingualR13R14.capCatalog.kvInitials")}</span>
                <Input
                  value={abbr}
                  onChange={(e) => setAbbr(e.target.value)}
                  disabled={busy}
                  autoComplete="off"
                  placeholder={t("bilingualR13R14.capMutate.abbrPlaceholder")}
                  data-testid={`${ctx.prefix}-create-abbr`}
                />
              </label>
              <label className="flex flex-col gap-1 text-12 sm:col-span-2">
                <span>{t("bilingualR13R14.capMutate.dutyLabel")}</span>
                <Input
                  value={duty}
                  onChange={(e) => setDuty(e.target.value)}
                  disabled={busy}
                  autoComplete="off"
                  placeholder={t("bilingualR13R14.capMutate.dutyPlaceholder")}
                  data-testid={`${ctx.prefix}-create-duty`}
                />
              </label>
            </>
          ) : null}
        </div>

        {error ? (
          <p
            data-testid={`${ctx.prefix}-create-error`}
            className="text-12 text-destructive"
          >
            {t("bilingualR13R14.capMutate.createFailed", { error })}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              reset();
            }}
          >
            {t("bilingualR13R14.common.cancel")}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() => void submit()}
            data-testid={`${ctx.prefix}-create-submit`}
          >
            {busy ? t("bilingualR13R14.capMutate.submitting") : t("bilingualR13R14.capMutate.confirmCreate")}
          </Button>
        </div>
      </div>
    </Modal>
  );
  }
}

/* ───────────────────────────── 更新 ───────────────────────────── */

export function CapabilityEditForm({
  ctx, row, onClose, extra, compact = false,
}: {
  ctx: MutateContext;
  row: CapabilityListing;
  onClose(): void;
  /**
   * #1971 —— 人类截图实测反馈：`/admin/skill/[id]` 全屏编辑页里，名称/可见范围两个
   * 字段各占一行、字号偏大，挤占了文件树/代码编辑器的空间。`compact` 时把它们压成
   * 一条小字号单行（`仅团队可见` 展开出的团队 ID 字段仍单独换行，本就是少数情形）。
   * 默认 `false`——`/admin/agent/[id]` 不传，布局不变。
   */
  compact?: boolean;
  /**
   * #848 —— 挂在表单下方的、按 kind 定制的额外区块（目前只有 skill 目录用它挂
   * 「内容（文件树 / 代码）」面板）。
   *
   * ⚠ 刻意做成**注入**而不是在这里直接 `import` skill 内容编辑器：那个编辑器复用的
   * `AgSkillEditor`（`asset-governance/ag-screens.tsx`）为了保留 `/asset-governance`
   * 原型路由的七态演示，传递性依赖 `lib/mock/asset-governance.ts`。本文件被
   * `capability-catalog-screen.tsx` 同时用在 `/admin/agent` 与 `/admin/skill` 两条路由上，
   * 而 `agent-admin-route-no-mock.test.ts`（#458）机械断言 `/admin/agent` 的整棵依赖树
   * 不含任何 `lib/mock/**` 边——在这里静态 `import` 一次，哪怕只在 `kind === "skill"`
   * 时才渲染，那条边在**依赖图**里也已经存在，会把 `/admin/agent` 一起拖下水
   * （`walk()` 走的是 import 语句，不是运行时分支）。调用方（`skill-screen.tsx`）
   * 自己决定要不要传，`agent-screen.tsx` 不传，图就干净。
   */
  extra?: React.ReactNode;
}) {
  const { locale, t } = useI18n();
  const [name, setName] = React.useState(row.name);
  const [scope, setScope] = React.useState<VisibilityScope>(row.scope);
  // ⚠ 刻意**不预填**：`CapabilityListing` 是 `.strict()` 的，里面根本没有 `ownerTeamId`
  //   ——F15 把「归属哪个团队」留在服务端的 `facts` 里，不随目录下发。
  //   于是这里只能空着让管理员重新指定；填一个猜出来的值会把「我不知道」
  //   伪装成「就是这个团队」。契约的这个洞已在 issue #458 的评论里报给契约主人。
  const [ownerTeamId, setOwnerTeamId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const id = `${ctx.prefix}-row-${row.id}`;

  const save = async () => {
    const trimmedName = name.trim();
    const trimmedTeam = ownerTeamId.trim();
    if (!trimmedName) {
      setError(t("bilingualR13R14.capMutate.nameRequired"));
      return;
    }
    if (scope === "team-only" && !trimmedTeam) {
      setError(t("bilingualR13R14.capMutate.teamRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await updateCapability(ctx.orgId, ctx.kind, {
        id: row.id,
        name: trimmedName,
        scope,
        ...(scope === "team-only" ? { ownerTeamId: trimmedTeam } : {}),
      });
      const refreshed = await ctx.onMutated(result);
      if (!refreshed) return;
      onClose();
    } catch (e) {
      setError(describeMutateError(e, locale));
    } finally {
      setBusy(false);
    }
  };

  if (compact) {
    return (
      <div className="flex w-full min-h-0 flex-1 flex-col gap-1.5" data-testid={`${id}-compact-form`}>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            autoComplete="off"
            data-testid={`${id}-name`}
            aria-label={t("bilingualR13R14.capCatalog.kvName")}
            className="h-7 max-w-[220px] text-11"
          />
          <select
            className={SELECT_CLASS.replace("h-8", "h-7").replace("text-13", "text-11") + " w-auto"}
            value={scope}
            disabled={busy}
            onChange={(e) => setScope(e.target.value as VisibilityScope)}
            data-testid={`${id}-scope`}
            aria-label={t("bilingualR13R14.skill.live.kvVisibility")}
          >
            <option value="org-wide">{t("bilingualR13R14.capCatalog.scopeOrgWide")}</option>
            <option value="team-only">{t("bilingualR13R14.capCatalog.scopeTeamOnly")}</option>
          </select>
          <div className="ml-auto flex items-center gap-1.5">
            <Button size="xs" variant="ghost" disabled={busy} onClick={onClose}>
              {t("bilingualR13R14.common.cancel")}
            </Button>
            <Button variant="primary" size="xs" disabled={busy} onClick={() => void save()} data-testid={`${id}-save`}>
              {busy ? t("bilingualR13R14.capMutate.saving") : t("bilingualR13R14.capMutate.save")}
            </Button>
          </div>
        </div>
        {scope === "team-only" ? (
          <label className="flex flex-col gap-1 text-11">
            <span>{t("bilingualR13R14.capMutate.ownerTeamId")}</span>
            <Input
              value={ownerTeamId}
              onChange={(e) => setOwnerTeamId(e.target.value)}
              disabled={busy}
              autoComplete="off"
              data-testid={`${id}-owner-team`}
              className="h-7 max-w-[280px] text-11"
            />
          </label>
        ) : null}
        {error ? (
          <p data-testid={`${id}-error`} className="text-11 text-destructive">
            {t("bilingualR13R14.capMutate.updateFailed", { error })}
          </p>
        ) : null}
        {extra}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-12">
          <span>{t("bilingualR13R14.capCatalog.kvName")}</span>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            autoComplete="off"
            data-testid={`${id}-name`}
          />
        </label>
        <label className="flex flex-col gap-1 text-12">
          <span>{t("bilingualR13R14.skill.live.kvVisibility")}</span>
          <select
            className={SELECT_CLASS}
            value={scope}
            disabled={busy}
            onChange={(e) => setScope(e.target.value as VisibilityScope)}
            data-testid={`${id}-scope`}
          >
            <option value="org-wide">{t("bilingualR13R14.capCatalog.scopeOrgWide")}</option>
            <option value="team-only">{t("bilingualR13R14.capCatalog.scopeTeamOnly")}</option>
          </select>
        </label>
        {scope === "team-only" ? (
          <label className="flex flex-col gap-1 text-12 sm:col-span-2">
            <span>{t("bilingualR13R14.capMutate.ownerTeamId")}</span>
            <Input
              value={ownerTeamId}
              onChange={(e) => setOwnerTeamId(e.target.value)}
              disabled={busy}
              autoComplete="off"
              data-testid={`${id}-owner-team`}
            />
          </label>
        ) : null}
      </div>
      {error ? (
        <p data-testid={`${id}-error`} className="text-12 text-destructive">
          {t("bilingualR13R14.capMutate.updateFailed", { error })}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          {t("bilingualR13R14.common.cancel")}
        </Button>
        <Button variant="primary" size="sm" disabled={busy} onClick={() => void save()} data-testid={`${id}-save`}>
          {busy ? t("bilingualR13R14.capMutate.saving") : t("bilingualR13R14.capMutate.save")}
        </Button>
      </div>
      {extra}
    </div>
  );
}

/* ───────────────────────────── 停用 ───────────────────────────── */

/**
 * D-U5 的确认卡。
 *
 * ⚠ 「N 个进行中的调用会被中断」这句话**只能在停用完成后说**，因为服务端在停用之前
 * 才数得准（`mutateCapability` 里那段注释解释了为什么计数必须发生在应用 mode 之前），
 * 而这个计数是随响应回来的。这里不预先猜一个数字——猜出来的数字会让管理员
 * 以为自己是在有信息的情况下做的选择。
 */
export function CapabilityDisableDialog({
  ctx, row, onClose, onFailed,
}: {
  ctx: MutateContext;
  row: CapabilityListing;
  onClose(): void;
  onFailed(message: string): void;
}) {
  const { locale, t } = useI18n();
  const [mode, setMode] = React.useState<DisableMode>("interrupt");
  const [busy, setBusy] = React.useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      const result = await disableCapability(ctx.orgId, ctx.kind, row.id, mode);
      await ctx.onMutated(result);
      onClose();
    } catch (e) {
      onFailed(describeMutateError(e, locale));
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-warning/30">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle aria-hidden className="h-4 w-4 text-muted-foreground" />
          {t("bilingualR13R14.capMutate.disableTitle", { name: row.name })}
        </CardTitle>
        <CardDescription>
          {t("bilingualR13R14.capMutate.disableDesc")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-12 sm:max-w-xs">
          <span>{t("bilingualR13R14.capMutate.inFlightLabel")}</span>
          <select
            className={SELECT_CLASS}
            value={mode}
            disabled={busy}
            onChange={(e) => setMode(e.target.value as DisableMode)}
            data-testid={`${ctx.prefix}-disable-mode`}
          >
            <option value="interrupt">{t("bilingualR13R14.capMutate.modeInterrupt")}</option>
            <option value="drain">{t("bilingualR13R14.capMutate.modeDrain")}</option>
          </select>
        </label>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {t("bilingualR13R14.common.cancel")}
          </Button>
          <Button variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => void confirm()}
            data-testid={`${ctx.prefix}-disable-confirm`}
          >
            {busy ? t("bilingualR13R14.capMutate.disabling") : t("bilingualR13R14.capMutate.confirmDisable")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
