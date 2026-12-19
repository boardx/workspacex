"use client";

import {
  skillCatalogDescription,
  skillCatalogTitle,
  skillSourceLabel,
  skillStatusLabel,
  skillVisibilityLabel,
} from "@/lib/skill-catalog-copy";
import type { Locale } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import { ResourceCardTags } from "@/components/ui/resource-card";
import { dedupeTags } from "@/lib/tag-utils";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { SkillWrite } from "@repo/contracts/ai-catalog-admin";
import { authorCatalog } from "@/lib/ai-catalog-admin";
import { aiCatalogFailureText } from "@/lib/ai-catalog-failure";
import { localizedText } from "@/lib/entity-localization";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Building2, Plus } from "lucide-react";
import { useSession } from "@/components/session/session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api-client";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { currentOrganizationLabel } from "@/lib/org-display";
import { SkillUrlImportPanel } from "@/components/admin/skill-url-import-panel";
import { SkillEntryPoints, isEntryManaged, isHiddenPlatformSkill } from "@/components/skill/skill-entry-points";
/**
 * G3（2026-08-14，人类原话：「新建skill应该弹出来一个新的popup界面」）—— 复用
 * `components/files/overlay.tsx` 的 `Modal`：这不是 `components/ui/` 底下的组件，
 * 但它是本仓**实际上**被当成通用 Dialog 原语在用的那一个（`chat-composer-attachments
 * .tsx` / `agent-runtime/chat-screen.tsx` / `tpl/parts.tsx` 等互不相关的模块都在复用
 * 它），`components/ui/` 目前没有任何 Dialog/Modal 组件——不新造第二套弹窗机制。
 */
import { Modal } from "@/components/files/overlay";
import { EntityCatalog, CardActions, tagOf, tagSlug, type CatalogTag } from "@/components/admin/entity-catalog";
import { KV } from "@/components/admin/panel";
import {
  getSkillDetail,
  listSkills,
  reviewSkillVersion,
  runSecurityScan,
  submitSkillForReview,
  type RunSecurityScanOut,
  type SkillDetail,
  type SkillListItem,
} from "@/lib/live-skill";
import {
  GUEST_CORE_SKILLS,
  fetchGuestSkillsWithLocalCoreFallback,
  forkGuestSkillFromTemplate,
  getGuestSkillDetail,
  isGuestQueryParamActive,
  runSkillTrialWithFallback,
} from "@/lib/guest-skills-agents-store";

/**
 * G2/G6（2026-08-14，人类实测：点开一张「从外部 URL 导入的 skill」卡片报
 * `详情读取失败：SKILL_NOT_FOUND（HTTP 404）`）—— 真根因：
 *
 * `GET /skills`（`listSkills`）已经在 #662 合并了两套互不相通的数据模型
 * （声明式契约 `skill_contracts`，与运行时唯一真读的 `skills`/`skill_versions`/
 * `skill_version_files`——见 `pg-skill-url-import-repository.ts` 文件头「模型 A/B」）,
 * 但 `GET /skills/:skillId`（`getSkillDetail`）**没有跟着合并**——它只读
 * `skill_contracts`（`get-skill-detail.ts` → `scopeOf` → `loadDetail`，`pg-skill
 * -contract-repository.ts:314-320` 逐字 `FROM skill_contracts`）。URL 导入 /
 * starter-pack 导入的 skill 只在 `skills` 表里有行，`loadDetail` 对它们恒返回
 * `null` ⇒ `SKILL_NOT_FOUND`——这不是权限问题，也不是这一条记录坏了，是
 * **这一类记录的详情端口从来没有实现过**（#598「A/B 不收敛」的已知债，本轮不
 * 收敛那道墙）。
 *
 * 与其继续摆一个必然 404 的「查看契约」，这里给这批行换一个**真实可达**的入口：
 * 「编辑源码」，导到 `catalog` 屏（`CapabilityCatalogScreen` kind="skill"）的
 * `AgSkillEditor`——它读写的正是 `skills`/`skill_versions`/`skill_version_files`
 * 本身（`PgAssetFileRepository`，#785/#933），不经过 `skill_contracts`，因此对这批
 * 行是**真的**能打开、能看源文件、能编辑。
 *
 * ⚠ 判据是 `duty` 这个既有字段的取值，**不是新契约字段**——本轮唯一允许的契约变更
 *   是 G5 的 `tags`（见 PR 描述）。`pg-skill-contract-repository.ts` 的 `listAll()`
 *   对每一行「`skills` 表来源」的记录都写死同一句 `duty`（`WAVE2_BACKED_DUTY_MARKER`
 *   这个前缀），跟它是通过 URL 导入还是 starter-pack 导入无关——两者都在 `skills` 表
 *   里有行，都能用 `AgSkillEditor` 打开，用同一个信号完全够用。
 *   ⚠ 改这句文案时**两处必须一起改**（后端 `pg-skill-contract-repository.ts` 那一行 +
 *   这个常量），否则这条判定悄悄失效——两边都不引用对方，是故意的（前端不能 import
 *   `apps/api/src`），所以只能靠这条注释与两边的字面量一致来维持。
 */
const WAVE2_BACKED_DUTY_MARKER = "查看/编辑源码请点卡片上的「编辑源码」";

function isSourceFileBacked(row: SkillListItem): boolean {
  return row.duty.includes(WAVE2_BACKED_DUTY_MARKER);
}
function descriptionOf(row: SkillListItem, locale: Locale = "zh-CN"): string | undefined {
  const matchingDisplay = row.display?.requestedLocale === locale ? row.display : (locale === "zh-CN" ? row.display : undefined);
  return skillCatalogDescription(
    row.workSkillId,
    isSourceFileBacked(row) ? row.taskDescription : localizedText(matchingDisplay, "duty", row.duty),
    locale,
  );
}


/**
 * #520 —— `/skill` 的 Skill 库屏，**接真实后端**（#459 / PR #518 的 `SkillController`）。
 *
 * 它只画后端**真的能给出**的东西：`SkillListItem` 的七个字段，加上 `getSkillDetail`
 * 返回的契约三件套与门禁结论。没有调用量、没有 token 额度、没有满意度百分比、
 * 没有待审核队列 —— 那些的后端本波次全部不存在，画出来就是第二份会漂移的假事实。
 * 七屏原型（含这些内容）仍在 `screen=library-prototype`，标着「原型 · mock」。
 *
 * ## 三处刻意的设计，都会被门控盯着
 *
 * ① **空态是真实空态**。`listSkills` 返回 `[]` 时这里显示「还没有」，**不生成示例 skill**
 *    （契约 A1/V10 逐字）。
 *
 * ② **失败态回显后端真实错误信封**：`reasonCode（HTTP <status>）`，不糊成「加载失败」。
 *    糊成一句话之后，权限、校验、重名三种失败在界面上就再也分不开了。
 *
 * ③ **F192（design-delta `skill-model-a-b-convergence` 选项②）之后**：「完全新建
 *    （契约表单）」入口已下线，`POST /skills` 对任何请求都返回 `410 Gone`——本屏不再
 *    有走这条路径的乐观插入。`pending`/`PendingRow` 这套「乐观行单独存一处、按
 *    `afterRequest` 世代号清除」的机制原是为它准备的（#861），现在只被门禁审核
 *    （`GatePanel` 的 `onStatusChanged`）复用，为**已存在**的行做乐观状态更新——
 *    机制本身未变，只是新增行的来源变成了「导入」（`SkillUrlImportPanel` 的
 *    `onImported` 接的是真实 `load()`，走的是重读服务端而不是乐观插入）。
 *
 * ## 本屏**没有**的入口
 *
 * 停用（`POST /skills/:skillId/disable`）本波次必然被拒（无引用清单生产者，且状态机
 * 没有 `草稿 → 已停用` 这条边），所以这里不摆那个按钮 —— 摆一个注定失败的按钮，
 * 比没有按钮更糟。发布 / 试跑 / 审核同理：它们的用例没有 HTTP 边界。
 */

type LoadState =
  | { readonly orgId: string; readonly status: "loading" }
  | { readonly orgId: string; readonly status: "error"; readonly message: string }
  | { readonly orgId: string; readonly status: "ready"; readonly rows: readonly SkillListItem[] };

export function SkillCatalogLive() {
  const { session, identity } = useSession();
  const { locale, t } = useI18n();
  // A guest link cannot override an authenticated management session.
  const isGuestLocal = session?.sessionToken
    ? isGuestLocalSession(session.sessionToken)
    : isGuestQueryParamActive();
  const orgId = session?.currentOrgId ?? (isGuestLocal ? "guest-local-org" : null);

  if (orgId === null) {
    return (
      <div
        data-testid="skill-catalog-signed-out"
        className="rounded-lg border border-dashed border-border py-10 text-center text-12 text-muted-foreground"
      >
        {t("bilingualR13R14.skill.live.signedOut")}
      </div>
    );
  }

  return (
    <Catalog
      key={orgId}
      orgId={orgId}
      orgName={isGuestLocal ? t("bilingualR13R14.skill.live.guestOrgName") : currentOrganizationLabel(identity?.org.name, locale)}
      canManage={isGuestLocal || identity?.orgRole === "admin"}
      isGuestLocal={isGuestLocal}
    />
  );
}

/**
 * 一行「已经创建成功、但还没被任何一次服务端读取确认过」的乐观插入。
 *
 * `afterRequest` ＝ 插入时**已经发出**的最后一次读取的编号。清除规则只有一条：
 * **编号更大的读取**（＝创建之后才发起的那些）才能抹掉它。
 *   · 创建**之前**就在飞的那次（编号相等）不能 —— 它的响应早于这次创建，
 *     里面不可能有这一行，用它覆盖等于用过期事实否定刚发生的事。这就是 #861 的 bug。
 *   · 刷新按钮 / `page.reload()` 触发的读取编号更大 ⇒ 照常抹掉。#520 的反证
 *     「没落库的那行刷新后就没了」靠的正是这一条，两条一起才是完整的行为。
 */
interface PendingRow {
  readonly afterRequest: number;
  readonly row: SkillListItem;
}

/**
 * 点开一张「查看契约」卡片后面板里要读的详情——`getSkillDetail` 的返回按 skillId 记，
 * 与 `selectedKey` 分开：面板打开是一件事，详情读没读到是另一件事（G2/G6 那类 404
 * 要能在面板里如实显示，而不是让面板打不开）。
 */
type DetailState =
  | { readonly skillId: string; readonly status: "loading" }
  | { readonly skillId: string; readonly status: "error"; readonly message: string }
  | { readonly skillId: string; readonly status: "ready"; readonly detail: SkillDetail };

function Catalog({
  orgId,
  orgName,
  canManage,
  isGuestLocal = false,
}: {
  orgId: string;
  orgName: string;
  canManage: boolean;
  isGuestLocal?: boolean;
}) {
  const { locale, t } = useI18n();
  /**
   * 「编辑源码」目的地——人类反馈（2026-08-17）：点击「编辑」应该打开一个新的界面，
   * 不是在当前列表页里内联展开。直接指向独立页面（`/admin/skill/[id]`，`CapabilityEditPage`）。
   *
   * 人类实测反馈（2026-08-30）：「返回」此前写死回 `/skill?screen=catalog`——从**这个**
   * 屏点「编辑源码」进去，点「返回」却跳到了另一个屏。把这个屏自己当前的 URL 编码进
   * `?from=`，`CapabilityEditPage` 优先用它——见 `capability-edit-page.tsx` 的头注。
   */
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const currentUrl = query === "" ? pathname : `${pathname}?${query}`;

  function editSourceHref(skillId: string): string {
    return `${pathname.startsWith("/org-admin/") ? "/org-admin" : "/platform-admin"}/skill/${skillId}?from=${encodeURIComponent(currentUrl)}`;
  }

  const generation = React.useRef(0);
  const currentOrgId = React.useRef(orgId);
  currentOrgId.current = orgId;
  const [state, setState] = React.useState<LoadState>({ orgId, status: "loading" });
  const [pending, setPending] = React.useState<readonly PendingRow[]>([]);
  const [creating, setCreating] = React.useState(false);
  const [createMode, setCreateMode] = React.useState<CreateMode>(isGuestLocal ? "market" : "import");
  const [notice, setNotice] = React.useState<React.ReactNode>(null);
  const [savingFork, setSavingFork] = React.useState(false);
  const createTrigger = React.useRef<HTMLButtonElement>(null);
  const draftLink = React.useRef<HTMLAnchorElement>(null);
  const [selectedKey, setSelectedKey] = React.useState<string | null>(null);
  const [detailState, setDetailState] = React.useState<DetailState | null>(null);

  async function saveTemplate(name: string, description: string, content: string) {
    setSavingFork(true);
    try {
      await authorCatalog(orgId).create({
        kind: "skill",
        input: { name, description, content, stableName: `skill-${crypto.randomUUID()}` },
      });
      setCreating(false);
      setNotice(<>
        {t("aiCatalog.saved")}{" "}
        <Link ref={draftLink} href="/org-admin/skill?screen=drafts" className="underline" data-testid="skill-fork-drafts">
          {t("aiCatalog.myDrafts")}
        </Link>
      </>);
    } finally {
      setSavingFork(false);
    }
  }

  /** Returns whether the catalog refresh succeeded. */
  const load = React.useCallback(async (): Promise<boolean> => {
    if (currentOrgId.current !== orgId) return false;
    const request = ++generation.current;
    setState({ orgId, status: "loading" });
    if (isGuestLocal) {
      const guestRows = await fetchGuestSkillsWithLocalCoreFallback(locale);
      if (request !== generation.current || currentOrgId.current !== orgId) return false;
      setState({ orgId, status: "ready", rows: guestRows });
      setPending((prev) => prev.filter((p) => p.afterRequest >= request));
      return true;
    }
    try {
      const rows = await listSkills(orgId, locale);
      if (request !== generation.current || currentOrgId.current !== orgId) return false;
      setState({ orgId, status: "ready", rows });
      setPending((prev) => prev.filter((p) => p.afterRequest >= request));
      return true;
    } catch (error) {
      if (request !== generation.current || currentOrgId.current !== orgId) return false;
      setState({ orgId, status: "error", message: describeError(error, locale) });
      return false;
    }
  }, [orgId, locale, isGuestLocal]);

  React.useEffect(() => {
    setCreating(false);
    setCreateMode(isGuestLocal ? "market" : "import");
    setNotice(null);
    setSelectedKey(null);
    setDetailState(null);
    setPending([]);
    void load();
    return () => {
      generation.current += 1;
    };
  }, [load, isGuestLocal]);

  // 渲染期就按组织收口：effect 在 paint 之后才跑，只靠它会让新组织短暂继承旧组织的行。
  const visibleState: LoadState = React.useMemo(
    () => (state.orgId === orgId ? state : { orgId, status: "loading" }),
    [state, orgId],
  );
  const serverRows = React.useMemo(
    () => (visibleState.status === "ready" ? visibleState.rows : []),
    [visibleState],
  );
  /**
   * 服务端结果 ＋ 尚未被确认的乐观行。同一个 `skillId` 以**服务端那份**为准 ——
   * 真实创建的那一行被下一次读取带回来时，这里换成服务端的版本，而不是并排两行。
   */
  const rows = React.useMemo<readonly SkillListItem[]>(() => {
    const confirmedIds = new Set(serverRows.map((r) => r.skillId));
    return [
      ...pending.filter((p) => !confirmedIds.has(p.row.skillId)).map((p) => p.row),
      ...serverRows,
    ];
  }, [pending, serverRows]);

  /**
   * backlog E6：平台 skill 按 `skillEntryPoints` 分进三个场景入口，不再平铺在网格里；
   * 底层能力默认折叠。输入关键词时搜索本组织的所有可见行，清空后恢复原来的浏览偏好。
   */
  const [showHidden, setShowHidden] = React.useState(false);
  const hiddenCount = React.useMemo(() => rows.filter(isHiddenPlatformSkill).length, [rows]);
  const gridRows = React.useMemo<readonly SkillListItem[]>(
    () => rows.filter((r) => !isEntryManaged(r) || (showHidden && isHiddenPlatformSkill(r))),
    [rows, showHidden],
  );

  /**
   * 标签 = 三个既有封闭枚举（来源 / 状态 / 可见范围，后端真实返回、卡片上本来就画成
   * Badge）＋ G5 的自由 `tags`。纯前端本地过滤，零后端改动——同从前的 chip 过滤条，
   * 只是不再按维度分三行，而是同画布模板库一样汇总成一条、每个后跟数量。
   */
  const tagsOf = React.useCallback((row: SkillListItem): readonly CatalogTag[] => [
    tagOf(row.source, skillSourceLabel(row.source, locale)),
    tagOf(row.status, skillStatusLabel(row.status, locale)),
    tagOf(row.visibility, skillVisibilityLabel(row.visibility, locale)),
    ...(row.tags ?? []).map((tag) => ({ key: `tag-${tagSlug(tag)}`, label: tag })),
  ], [locale]);
  const searchTextOf = React.useCallback(
    (row: SkillListItem): string => {
      const matchingDisplay = row.display?.requestedLocale === locale ? row.display : (locale === "zh-CN" ? row.display : undefined);
      return [row.name, localizedText(matchingDisplay, "name", skillCatalogTitle(row.name, row.workSkillId, locale)), row.skillId, descriptionOf(row, locale), ...(row.tags ?? [])].join(" ");
    },
    [locale],
  );

  const selectedRow = selectedKey === null ? null : (rows.find((r) => r.skillId === selectedKey) ?? null);
  // G2/G6：`skills` 表来源的行在 `skill_contracts` 里没有记录，`getSkillDetail` 必 404——
  // 这类行的面板只显示列表字段 + 「编辑源码」，不发一个注定失败的详情请求。
  const selectedNeedsDetail = selectedRow !== null && !isSourceFileBacked(selectedRow);

  React.useEffect(() => {
    if (selectedKey === null || !selectedNeedsDetail) {
      setDetailState(null);
      return;
    }
    if (isGuestLocal || selectedKey.startsWith("guest-")) {
      const localDetail = getGuestSkillDetail(selectedKey, locale);
      if (localDetail) {
        setDetailState({ skillId: selectedKey, status: "ready", detail: localDetail });
        return;
      }
    }
    let cancelled = false;
    setDetailState({ skillId: selectedKey, status: "loading" });
    getSkillDetail(selectedKey, locale)
      .then((detail) => {
        if (!cancelled) setDetailState({ skillId: selectedKey, status: "ready", detail });
      })
      .catch((error) => {
        if (cancelled) return;
        const localFallback = getGuestSkillDetail(selectedKey, locale);
        if (localFallback) {
          setDetailState({ skillId: selectedKey, status: "ready", detail: localFallback });
          return;
        }
        setDetailState({ skillId: selectedKey, status: "error", message: describeError(error, locale) });
      });
    return () => {
      cancelled = true;
    };
  }, [selectedKey, selectedNeedsDetail, locale, isGuestLocal]);

  function onStatusChanged(skillId: string, status: SkillListItem["status"]) {
    /**
     * ⚠ **乐观更新，不重读服务端** —— 与创建那条（文件头第 ③ 条）同一个理由，
     *   而这里更要紧：#552 的反证要打在**刷新**这个接缝上。把状态落库那一步
     *   摘掉之后，界面收到的 200 与真实成功一模一样，这一行会照常显示成
     *   「已启用」；只有 `page.reload()` 之后才露馅。
     *   若这里改成「审核后立刻重读列表」，反证会红在刷新**之前**——
     *   那样它考验的是「请求有没有到服务端」，根本没考验到落库。
     */
    setState((prev) =>
      prev.orgId === orgId && prev.status === "ready"
        ? {
            ...prev,
            rows: prev.rows.map((r) => (r.skillId === skillId ? { ...r, status } : r)),
          }
        : prev,
    );
    // 刚建出来、还没被任何一次读取确认的那一行也在这里 —— 漏掉它，
    // 「建完直接走门禁」这条路径上状态徽标会停在「草稿」不动。
    setPending((prev) =>
      prev.map((p) =>
        p.row.skillId === skillId ? { ...p, row: { ...p.row, status } } : p,
      ),
    );
  }

  return (
    <EntityCatalog<SkillListItem>
      prefix="skill-catalog"
      rootTestId="skill-catalog-live"
      title={t("bilingualR13R14.skill.live.title")}
      description={isGuestLocal
        ? t("bilingualR13R14.skill.live.guestDescription")
        : t("bilingualR13R14.skill.live.description")}
      eyebrow={
        <div className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-inverse text-inverse-foreground">
            <Building2 aria-hidden className="h-4 w-4" />
          </span>
          <div className="flex flex-col">
            <span className="text-14 font-semibold">{orgName}</span>
            <span className="font-mono text-10 text-muted-foreground">{t("bilingualR13R14.skill.live.orgId", { orgId })}</span>
          </div>
          <Badge tone="outline">
            {isGuestLocal
              ? t("bilingualR13R14.skill.live.guestLocalBadge")
              : t("bilingualR13R14.skill.live.organization")}
          </Badge>
        </div>
      }
      headerActions={canManage ?
        <Button
          ref={createTrigger}
          size="sm"
          variant="primary"
          onClick={() => {
            setNotice(null);
            setCreating((v) => !v);
          }}
          data-testid="skill-create-open"
        >
          <Plus aria-hidden className="h-3.5 w-3.5" /> {t("bilingualR13R14.skill.live.createSkill")}
        </Button> : null
      }
      notices={
        <>
          {notice ? (
            <p role="status" data-testid="skill-catalog-notice" className="text-12 text-muted-foreground">
              {notice}
            </p>
          ) : null}
          {rows.length > 0 && <SkillEntryPoints rows={rows} hrefOf={(row) => editSourceHref(row.skillId)} />}
          {hiddenCount > 0 ? (
            <Checkbox
              checked={showHidden}
              onChange={(e) => setShowHidden(e.target.checked)}
              data-testid="skill-show-hidden"
              label={t("bilingualR13R14.skill.live.showHidden", { count: hiddenCount })}
            />
          ) : null}
        </>
      }
      status={
        visibleState.status === "ready" || rows.length > 0
          ? { kind: "ready" }
          : visibleState.status === "error"
            ? { kind: "error", message: visibleState.message }
            : { kind: "loading" }
      }
      rows={gridRows}
      searchRows={rows}
      keyOf={(row) => row.skillId}
      searchTextOf={searchTextOf}
      tagsOf={tagsOf}
      renderCard={(row) => {
        const matchingDisplay = row.display?.requestedLocale === locale ? row.display : (locale === "zh-CN" ? row.display : undefined);
        return {
          title: localizedText(matchingDisplay, "name", skillCatalogTitle(row.name, row.workSkillId, locale)),
          subtitle: `${skillSourceLabel(row.source, locale)} · ${skillVisibilityLabel(row.visibility, locale)}`,
          badges: <Badge tone={row.status === "已启用" ? "primary" : "neutral"}>{skillStatusLabel(row.status, locale)}</Badge>,
          description: descriptionOf(row, locale),
          tags: (row.tags ?? []).length > 0 ? <ResourceCardTags tags={dedupeTags(row.tags ?? [])} testId="skill-catalog-tags" /> : undefined,
          meta: (
            <span>
              {t("bilingualR13R14.skill.live.satisfaction")}{" "}
              {row.satisfaction === null ? t("bilingualR13R14.skill.live.insufficientSamples") : `${Math.round(row.satisfaction * 100)}%`}
            </span>
          ),
          actions: (
            <CardActions>
              {isSourceFileBacked(row) ? (canManage ?
                <Button asChild size="xs" variant="ghost" data-testid="skill-catalog-edit-source">
                  <a href={editSourceHref(row.skillId)}>{t("bilingualR13R14.skill.live.editSource")}</a>
                </Button> : null
              ) : (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedKey(row.skillId)}
                  data-testid="skill-catalog-detail"
                >
                  {t("bilingualR13R14.skill.live.viewContract")}
                </Button>
              )}
            </CardActions>
          ),
        };
      }}
      onRefresh={() => void load()}
      emptyState={
        rows.length > 0
          ? t("bilingualR13R14.skill.live.emptyOnlyPlatform")
          : t("bilingualR13R14.skill.live.emptyAll")
      }
      searchPlaceholder={t("bilingualR13R14.skill.live.searchPlaceholder")}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      detailTestId="skill-detail-panel"
      detailWidth="lg"
      detailTitle={(row) => {
        const matchingDisplay = row.display?.requestedLocale === locale ? row.display : (locale === "zh-CN" ? row.display : undefined);
        return localizedText(matchingDisplay, "name", skillCatalogTitle(row.name, row.workSkillId, locale));
      }}
      detailSubtitle={(row) => `${skillSourceLabel(row.source, locale)} · ${skillStatusLabel(row.status, locale)} · ${row.skillId}`}
      renderDetail={(row) => (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col divide-y divide-border-subtle">
            {descriptionOf(row, locale) ? <KV k={t("bilingualR13R14.skill.live.kvDuty")} v={descriptionOf(row, locale)} /> : null}
            <KV k={t("bilingualR13R14.skill.live.kvVisibility")} v={skillVisibilityLabel(row.visibility, locale)} />
            <KV k={t("bilingualR13R14.skill.live.kvCurrentVersion")} v={row.currentVersionId ?? t("bilingualR13R14.skill.live.noActiveVersion")} />
            <KV k={t("bilingualR13R14.skill.live.satisfaction")} v={row.satisfaction === null ? t("bilingualR13R14.skill.live.insufficientSamples") : `${Math.round(row.satisfaction * 100)}%`} />
            {(row.tags ?? []).length > 0 ? <KV k={t("bilingualR13R14.skill.live.kvTags")} v={(row.tags ?? []).join(locale === "en" ? ", " : "、")} /> : null}
          </div>
          {isSourceFileBacked(row) && canManage ? (
            <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-panel p-3">
              <p className="text-11 text-muted-foreground">
                {t("bilingualR13R14.skill.live.sourceBackedNote")}
              </p>
            </div>
          ) : null}
          {detailState?.skillId === row.skillId && detailState.status === "loading" ? (
            <p data-testid="skill-detail-loading" className="text-11 text-muted-foreground">{t("bilingualR13R14.skill.live.readingContract")}</p>
          ) : null}
          {detailState?.skillId === row.skillId && detailState.status === "error" ? (
            <p data-testid="skill-detail-error" className="text-12 text-destructive">
              {t("bilingualR13R14.skill.live.detailReadFailed", { message: detailState.message })}
            </p>
          ) : null}
          {detailState?.skillId === row.skillId && detailState.status === "ready" ? (
            <DetailBody detail={detailState.detail} onStatusChanged={onStatusChanged} />
          ) : null}
          <p className="text-10 text-muted-foreground">
            {t("bilingualR13R14.skill.live.noDeleteNote")}
          </p>
        </div>
      )}
    >
      {creating && canManage ? (
        <Modal
          title={t("bilingualR13R14.skill.live.modalTitle")}
          subtitle={t("bilingualR13R14.skill.live.modalSubtitleV2")}
          onClose={() => { if (!savingFork) setCreating(false); }}
          onCloseAutoFocus={(event) => {
            const target = draftLink.current ?? createTrigger.current;
            if (!target || isGuestLocal) return;
            event.preventDefault();
            target.focus();
          }}
          testid="skill-create-modal"
          width="lg"
        >
          <fieldset disabled={savingFork} className="flex min-w-0 flex-col gap-3" data-testid="skill-create-launcher">
            <CreateModeTabs mode={createMode} onChange={setCreateMode} />
            {createMode === "import" ? (
              <SkillUrlImportPanel key={orgId} onImported={load} />
            ) : null}
            {createMode === "market" ? (
              <CatalogTemplateForkPanel
                saving={savingFork}
                saveToOrganization={isGuestLocal ? undefined : saveTemplate}
                onForked={(created) => {
                  const afterRequest = generation.current;
                  setPending((prev) => [{ afterRequest, row: created }, ...prev]);
                  setState((prev) =>
                    prev.orgId === orgId && prev.status === "ready"
                      ? { ...prev, rows: [created, ...prev.rows.filter((r) => r.skillId !== created.skillId)] }
                      : prev,
                  );
                  setNotice(t("bilingualR13R14.skill.live.forkSavedNotice", { name: created.name }));
                  setCreating(false);
                  setSelectedKey(created.skillId);
                }}
              />
            ) : null}
          </fieldset>
        </Modal>
      ) : null}
    </EntityCatalog>
  );
}

/* ── 新建 Skill 两条路径（F192 之后）────────────────────────────────────
 *
 * 2026-08-13 —— 人类给了两张后台原型截图核对，「新建 Skill」曾长出三条路径
 * （完全新建 / 导入 / 从市场挑一个改）。F192（design-delta
 * `skill-model-a-b-convergence` 选项②，issue #598）之后，**「完全新建」这条
 * 路径已下线**：它写的是模型 B（`skill_contracts`，声明式契约），而模型 B 建出来的
 * skill 运行时读不到、chat 里挂不上（`execute-run.ts` 只读模型 A）——是一条
 * "功能性死路"。`POST /skills`（原 `createSkillDraft` 的路由）现在对任何请求都返回
 * `410 Gone`（`skill.controller.ts`），前端不再摆一个必然被拒的表单。
 *
 * 剩下两条路径，逐条核实过后端能给什么，**只接已经真实存在的后端**：
 *
 *   · **导入** —— `POST /admin/skills/url-imports`（#595，模型 A）真实存在，
 *     `apps/web` 里已经有对应组件 `SkillUrlImportPanel`
 *     （`components/admin/skill-url-import-panel.tsx`，#881 F2）。这是 F192
 *     之后**默认**的 tab——声明式录入并入模型 A 的编辑器工作流（可以先用
 *     starter-pack / URL 导入起步，再用文件编辑器补内容）。
 *   · 复制内置模板时，组织管理员通过组织目录创建私有草稿。访客继续保存在本地。
 *
 * ⚠ 「空白骨架 + 文件浏览器 + 代码编辑器从头写」这条路径在 `asset-governance`
 *   契约里也找不到对应操作：`getAssetDirectory` / `readAssetFile` /
 *   `writeAssetFile` / `createAssetFile` 全部要求一个**已经存在**的 `assetId`
 *   （见 `packages/contracts/src/asset-governance.ts` `getAssetDirectory` 的
 *   `in: { assetKind, assetId }`）——`AgSkillEditor`（`asset-governance` 束，
 *   #933）编辑的是**已建好**的 skill，不能拿它开一个还不存在的新 skill。
 *   缺的是一个「创建只带 SKILL.md 骨架的空白 skill 记录」的后端操作，不是这次
 *   改动能顺手补的契约面（新契约需要单独走 ADR-023 签核），已记录为独立 issue。
 */

type CreateMode = "import" | "market";

function CreateModeTabs({
  mode,
  onChange,
}: {
  mode: CreateMode;
  onChange: (mode: CreateMode) => void;
}) {
  const { t } = useI18n();
  const tabs: readonly { id: CreateMode; label: string }[] = [
    { id: "import", label: t("bilingualR13R14.skill.live.modeImport") },
    { id: "market", label: t("bilingualR13R14.skill.live.modeTemplateFork") },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="skill-create-mode-tabs">
      {tabs.map((tab) => (
        <Button
          key={tab.id}
          size="xs"
          variant={mode === tab.id ? "primary" : "outline"}
          aria-pressed={mode === tab.id}
          onClick={() => onChange(tab.id)}
          data-testid={`skill-create-mode-${tab.id}`}
        >
          {tab.label}
        </Button>
      ))}
    </div>
  );
}

function CatalogTemplateForkPanel({
  onForked,
  saving,
  saveToOrganization,
}: {
  readonly onForked: (created: SkillListItem) => void;
  readonly saving: boolean;
  readonly saveToOrganization?: (name: string, description: string, content: string) => Promise<void>;
}) {
  const { locale, t } = useI18n();
  const [error, setError] = React.useState<string | null>(null);
  const [templateSkillId, setTemplateSkillId] = React.useState<string>(GUEST_CORE_SKILLS[0]!.skillId);
  const selectedSeed = React.useMemo(
    () => GUEST_CORE_SKILLS.find((item) => item.skillId === templateSkillId) ?? GUEST_CORE_SKILLS[0]!,
    [templateSkillId],
  );
  const [name, setName] = React.useState<string>(() =>
    locale === "en" ? `${selectedSeed.name.en} (Custom)` : `${selectedSeed.name.zh}（自定义）`,
  );
  const [promptTemplate, setPromptTemplate] = React.useState<string>(() =>
    locale === "en" ? selectedSeed.promptTemplate.en : selectedSeed.promptTemplate.zh,
  );

  const handleTemplateChange = (nextId: string) => {
    setError(null);
    setTemplateSkillId(nextId);
    const seed = GUEST_CORE_SKILLS.find((item) => item.skillId === nextId) ?? GUEST_CORE_SKILLS[0]!;
    setName(locale === "en" ? `${seed.name.en} (Custom)` : `${seed.name.zh}（自定义）`);
    setPromptTemplate(locale === "en" ? seed.promptTemplate.en : seed.promptTemplate.zh);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (saveToOrganization) {
      if (!name.trim()) return setError(t("aiCatalog.nameRequired"));
      if (!promptTemplate.trim()) return setError(t("aiCatalog.bodyRequired"));
      setError(null);
      try {
        const description = locale === "en" ? selectedSeed.duty.en : selectedSeed.duty.zh;
        await saveToOrganization(name.trim(), description, promptTemplate);
      } catch (failure) {
        setError(aiCatalogFailureText(failure, t));
      }
      return;
    }
    const created = forkGuestSkillFromTemplate(
      {
        templateSkillId,
        name,
        promptTemplate,
      },
      locale,
    );
    onForked(created);
  };

  return (
    <Card data-testid="skill-create-template-fork">
      <CardContent className="flex flex-col gap-3 pt-4">
        <div className="flex flex-col gap-1">
          <p className="text-12 font-medium text-card-foreground">{t("bilingualR13R14.skill.live.forkHeading")}</p>
          <p className="text-11 leading-relaxed text-muted-foreground">
            {t("bilingualR13R14.skill.live.forkHint")}
          </p>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <Field id="skill-fork-template" label={t("bilingualR13R14.skill.live.forkTemplateLabel")}>
            <select
              id="skill-fork-template"
              data-testid="skill-fork-template-select"
              value={templateSkillId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="h-9 rounded-control border border-border bg-background px-2.5 text-12 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {GUEST_CORE_SKILLS.map((seed) => (
                <option key={seed.skillId} value={seed.skillId}>
                  {locale === "en" ? seed.name.en : seed.name.zh}
                </option>
              ))}
            </select>
          </Field>
          <Field id="skill-fork-name" label={t("bilingualR13R14.skill.live.forkNameLabel")}>
            <Input
              id="skill-fork-name"
              maxLength={SkillWrite.shape.name.maxLength!}
              data-testid="skill-fork-name-input"
              value={name}
              placeholder={t("bilingualR13R14.skill.live.forkNamePlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field id="skill-fork-prompt" label={t("bilingualR13R14.skill.live.forkPromptLabel")}>
            <textarea
              id="skill-fork-prompt"
              maxLength={SkillWrite.shape.content.maxLength!}
              data-testid="skill-fork-prompt-input"
              rows={4}
              value={promptTemplate}
              placeholder={t("bilingualR13R14.skill.live.forkPromptPlaceholder")}
              onChange={(e) => setPromptTemplate(e.target.value)}
              className="w-full rounded-control border border-border bg-background px-2.5 py-2 text-12 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </Field>
          {error && <p role="alert" className="text-13 text-destructive">{error}</p>}
          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="primary" data-testid="skill-fork-submit">
              {t(saving ? "aiCatalog.saving" : "bilingualR13R14.skill.live.forkSaveAction")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/* ── 只读详情：`GET /skills/:skillId` 的返回，一字不添 ──────────────────── */

function DetailBody({
  detail,
  onStatusChanged,
}: {
  detail: SkillDetail;
  onStatusChanged: (skillId: string, status: SkillListItem["status"]) => void;
}) {
  const { locale, t } = useI18n();
  const { contract, gateResults } = detail;
  const [trialInput, setTrialInput] = React.useState("");
  const [trialRunning, setTrialRunning] = React.useState(false);
  const [trialError, setTrialError] = React.useState<string | null>(null);
  const [trialOutput, setTrialOutput] = React.useState<string | null>(detail.latestTrialRun?.output ?? null);
  const [trialMode, setTrialMode] = React.useState<"api" | "local-fallback" | null>(null);

  React.useEffect(() => {
    setTrialOutput(detail.latestTrialRun?.output ?? null);
    setTrialError(null);
    setTrialMode(null);
  }, [detail.skill.skillId, detail.latestTrialRun?.output]);

  const handleTrialRun = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = trialInput.trim();
    if (!trimmed) {
      setTrialError(t("bilingualR13R14.skill.live.trialRunInputRequired"));
      return;
    }
    setTrialRunning(true);
    setTrialError(null);
    try {
      const result = await runSkillTrialWithFallback(
        {
          skillId: detail.skill.skillId,
          versionId: detail.currentVersionId ?? detail.skill.currentVersionId ?? detail.skill.skillId,
          sampleInput: trimmed,
          skillName: detail.skill.name,
          promptTemplate: contract.promptTemplate,
        },
        locale,
      );
      setTrialOutput(result.output);
      setTrialMode(result.mode);
    } finally {
      setTrialRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-3" data-testid="skill-detail-contract">
      <Block label={t("bilingualR13R14.skill.live.promptTemplate")} body={contract.promptTemplate} />
      <Block label={t("bilingualR13R14.skill.live.inputSchema")} body={contract.inputSchema} />
      <Block label={t("bilingualR13R14.skill.live.outputSchema")} body={contract.outputSchema} />
      <Block
        label={t("bilingualR13R14.skill.live.dataScope")}
        body={contract.dataScope.length === 0 ? t("bilingualR13R14.skill.live.noDataScope") : contract.dataScope.join(locale === "en" ? ", " : "、")}
      />
      <Block label={t("bilingualR13R14.skill.live.fallbackDeclaration")} body={contract.fallbackDeclaration} />

      <div className="flex flex-wrap items-center gap-2 text-11">
        <span className="text-muted-foreground">{t("bilingualR13R14.skill.live.dualGate")}</span>
        <Badge tone={gateResults.securityScan === null ? "outline" : "primary"}>
          {t("bilingualR13R14.skill.live.securityScan", { status: gateResults.securityScan ?? t("bilingualR13R14.skill.live.notExecuted") })}
        </Badge>
        <Badge tone={gateResults.methodologyReviewPassed ? "primary" : "outline"}>
          {t("bilingualR13R14.skill.live.methodologyReview", {
            status: gateResults.methodologyReviewPassed
              ? t("bilingualR13R14.skill.live.reviewPassed")
              : t("bilingualR13R14.skill.live.reviewNotPassed"),
          })}
        </Badge>
      </div>

      <form
        onSubmit={(e) => void handleTrialRun(e)}
        className="flex flex-col gap-2 rounded-md border border-border-subtle bg-panel p-3"
        data-testid="skill-trial-run-form"
      >
        <Label htmlFor="skill-trial-run-input">{t("bilingualR13R14.skill.live.trialRunTitle")}</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="skill-trial-run-input"
            data-testid="skill-trial-run-input"
            value={trialInput}
            placeholder={t("bilingualR13R14.skill.live.trialRunPlaceholder")}
            onChange={(e) => setTrialInput(e.target.value)}
            disabled={trialRunning}
            className="min-w-0 flex-1"
          />
          <Button
            type="submit"
            size="sm"
            variant="primary"
            disabled={trialRunning}
            data-testid="skill-trial-run-submit"
          >
            {trialRunning
              ? t("bilingualR13R14.skill.live.trialRunRunning")
              : t("bilingualR13R14.skill.live.trialRunSubmit")}
          </Button>
        </div>
        {trialError ? (
          <p role="alert" data-testid="skill-trial-run-error" className="text-11 text-destructive">
            {trialError}
          </p>
        ) : null}
        {trialMode === "local-fallback" ? (
          <p className="text-10 text-muted-foreground">
            {t("bilingualR13R14.skill.live.trialRunLocalNote")}
          </p>
        ) : null}
      </form>

      {trialOutput === null ? (
        <p data-testid="skill-detail-trialrun-empty" className="text-11 text-muted-foreground">
          {t("bilingualR13R14.skill.live.trialRunEmpty")}
        </p>
      ) : (
        <div data-testid="skill-detail-trialrun-output">
          <Block label={t("bilingualR13R14.skill.live.trialRunOutput")} body={trialOutput} />
        </div>
      )}

      <GatePanel detail={detail} onStatusChanged={onStatusChanged} />
    </div>
  );
}

/* ── #552：双重门禁的操作面 ──────────────────────────────────────────── */

/**
 * 扫描 / 提交 / 审核三个动作。
 *
 * ## ⚠ 四个按钮**永远都在**，不按身份藏
 *
 * 「我是不是方法论审核人」是**服务端**的裁决（`skill_reviewer_functions` ＋
 * `domain/skill/review-authorization.ts`）。在这里按身份把「批准」藏起来，
 * 等于把 I-5 那条规则复述第二遍 —— 而它与服务端那份必然有一天不一致，
 * 到那天界面会把一个仍然会被拒的操作显示成不可用，或者更糟，反过来。
 * ⇒ 按钮一直在，越权点下去看到的是**后端真实的错误信封**
 * （`REVIEWER_FUNCTION_MISMATCH（HTTP 403）`），那是使用者真正需要知道的事。
 *
 * ## ⚠ 这里没有「启用」按钮
 *
 * `已启用` 只由「批准」这一次调用在服务端产生。摆一个「启用」按钮就是
 * `SKILLS_FORBIDDEN_ROUTES` 说的那条绕过路径在界面上的样子。
 */
function GatePanel({
  detail,
  onStatusChanged,
}: {
  detail: SkillDetail;
  onStatusChanged: (skillId: string, status: SkillListItem["status"]) => void;
}) {
  /**
   * ⚠ 取的是 `detail.currentVersionId`（**本响应正文所属的那一版**），
   *   不是 `detail.skill.currentVersionId`（＝生效版本，草稿期恒 null）。
   *   两者是两个不同的事实，服务端注释里写了为什么它们各占一处
   *   （`skill.controller.ts` 的 `getSkillDetail` 分支）。
   */
  const { locale, t } = useI18n();
  const versionId = detail.currentVersionId;
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [scan, setScan] = React.useState<RunSecurityScanOut | null>(null);
  const [reason, setReason] = React.useState<string | null>(null);
  const [acked, setAcked] = React.useState<readonly string[]>([]);

  async function act(what: string, run: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const message = await run();
      if (message !== null) setNotice(message);
    } catch (caught) {
      setError(t("skill.review.error", { action: what, error: describeError(caught, locale) }));
    } finally {
      setBusy(false);
    }
  }

  if (versionId === null) {
    // 契约允许它为 null；真出现时说明这个 skill 连一版声明都没有，那不是门禁能处理的事。
    return (
      <p data-testid="skill-gate-no-version" className="text-11 text-muted-foreground">
        {t("skill.review.noVersion")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border-subtle p-3" data-testid="skill-gate-panel">
      <span className="text-10 uppercase tracking-wide text-muted-foreground">
        {t("skill.review.version", { version: versionId })}
      </span>
      <p className="text-11 text-muted-foreground">
        {t("skill.review.help")}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="xs"
          variant="outline"
          disabled={busy}
          data-testid="skill-gate-scan"
          onClick={() =>
            void act(t("skill.review.scan"), async () => {
              const result = await runSecurityScan(versionId);
              setScan(result);
              return t("skill.review.scanResult", { verdict: result.verdict, count: result.findings.length });
            })
          }
        >
          {t("skill.review.scan")}
        </Button>
        <Button
          size="xs"
          variant="primary"
          disabled={busy}
          data-testid="skill-gate-submit"
          onClick={() =>
            void act(t("skill.review.submit"), async () => {
              // `expectedVersion` ＝ 调用方以为这一版此刻处于什么状态（乐观并发）。
              // 草稿屏上它只可能是「草稿」；不匹配时服务端返回 SKILL_VERSION_CHANGED。
              const out = await submitSkillForReview(versionId, "草稿");
              onStatusChanged(detail.skill.skillId, out.status);
              return t("skill.review.submitResult", { status: skillStatusLabel(out.status, locale) });
            })
          }
        >
          {t("skill.review.submit")}
        </Button>
        <Button
          size="xs"
          variant="primary"
          disabled={busy}
          data-testid="skill-gate-approve"
          onClick={() =>
            void act(t("skill.review.approve"), async () => {
              const out = await reviewSkillVersion({
                versionId,
                decision: "approve",
                reason: reason ?? t("skill.review.defaultReason"),
                riskAcks: acked,
              });
              onStatusChanged(detail.skill.skillId, out.skillStatus);
              return t("skill.review.approveResult", { status: skillStatusLabel(out.skillStatus, locale), record: out.reviewRecordId });
            })
          }
        >
          {t("skill.review.approve")}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={busy}
          data-testid="skill-gate-reject"
          onClick={() =>
            void act(t("skill.review.return"), async () => {
              const out = await reviewSkillVersion({
                versionId,
                decision: "reject",
                reason: reason ?? t("skill.review.defaultReason"),
                riskAcks: acked,
              });
              onStatusChanged(detail.skill.skillId, out.skillStatus);
              return t("skill.review.returnResult", { status: skillStatusLabel(out.skillStatus, locale) });
            })
          }
        >
          {t("skill.review.return")}
        </Button>
      </div>

      <Field id="skill-gate-reason" label={t("skill.review.reason")}>
        <Input
          id="skill-gate-reason"
          data-testid="skill-gate-reason"
          value={reason ?? t("skill.review.defaultReason")}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>

      {/* `risk-pending-confirm` 的风险项**逐条**确认；未确认满时服务端判 GATE_NOT_PASSED。 */}
      {scan !== null && scan.findings.length > 0 ? (
        <div className="flex flex-col gap-1.5" data-testid="skill-gate-findings">
          {scan.findings.map((f) => (
            <Checkbox
              key={f.riskItemId}
              data-testid="skill-gate-ack"
              label={locale === "en" ? `${f.kind}: ${f.detail}` : `${f.kind}：${f.detail}`}
              checked={acked.includes(f.riskItemId)}
              onChange={(e) =>
                setAcked((prev) =>
                  e.target.checked
                    ? [...prev, f.riskItemId]
                    : prev.filter((id) => id !== f.riskItemId),
                )
              }
            />
          ))}
        </div>
      ) : null}

      {notice ? (
        <p data-testid="skill-gate-notice" className="text-11 text-muted-foreground">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" data-testid="skill-gate-error" className="text-11 text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Block({ label, body }: { label: string; body: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border-subtle bg-panel p-3">
      <span className="text-10 uppercase tracking-wide text-muted-foreground">{label}</span>
      <pre className="whitespace-pre-wrap font-mono text-11 text-background-foreground">{body}</pre>
    </div>
  );
}

/**
 * 后端**真实**失败信封，不糊成一句「失败了」。
 *
 * ⚠ `reasonCode` 与 HTTP 状态**都要**。只有 reasonCode 时，一个被
 * `all-exceptions.filter.ts` 白名单剥掉码的 409（比如 `SKILL_NAME_CONFLICT`，
 * 见 `skill.controller.ts:344-352`）会显示成空；只有状态码时，422 底下的六种
 * 校验失败又分不开。两者一起才定位得了。
 */
function describeError(error: unknown, locale: Locale = "zh-CN"): string {
  if (error instanceof ApiError) {
    const code = error.reasonCode ?? translate(locale, "bilingualR13R14.skill.live.noReasonCode");
    return translate(locale, "bilingualR13R14.skill.live.errorEnvelope", { code, status: error.status });
  }
  if (error instanceof Error) return error.message;
  return translate(locale, "bilingualR13R14.common.unknownError");
}
