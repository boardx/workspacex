"use client";
import { useI18n } from "@/lib/i18n/provider";
import { navigationLabel } from "@/lib/i18n/navigation";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, BarChart3, BrainCircuit, Cpu, FlaskConical, FolderKanban, Languages, LogOut, MessageSquare, MessageSquarePlus, Play, SlidersHorizontal, User } from "lucide-react";
import { useOptionalFeedback } from "@/components/feedback/feedback-provider";
import { useOptionalSession } from "@/components/session/session-provider";
import { useIsLocalEdition } from "@/lib/edition";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { ThemeToggle } from "./theme-toggle";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { cn } from "@/lib/utils";
import { PERSONAL_BILLING_ENTRY, PERSONAL_FEEDBACK_DRAFTS_ENTRY } from "@/lib/navigation";
import { LocalModelManagerDialog } from "./local-model-manager-button";

const LocalModelTrialDialog = React.lazy(() => import("@/components/models/local-model-trial-dialog"));

/**
 * 左下角头像 → 个人菜单（下拉，2026-08-09 信息架构调整）。
 *
 * F09 起改走 `components/ui/menu.tsx`（Radix DropdownMenu 的别名，见 F01）——此前是手写
 * `open` state + `document.mousedown`/`keydown` 监听 + `role="menu"` 绝对定位 div（F09
 * 盘点发现的 5 处重复实现之一）。焦点陷阱 / Esc 关闭 / 外点关闭 / ↑↓ 导航现在由 Radix
 * 原生提供，行为等价，DOM/testid 不变。
 *
 * 菜单项：
 *   - 个人资料 → `/profile`（不变）
 *   - 个人 Brain → `/brain`——**这是「个人记忆管理」与「个人大脑」合并后的唯一入口**。
 *     仓库里没有独立的「个人记忆」契约/页面，硬造一个会是没有后端支撑的假入口。
 *   - 主题切换 → 见 `theme-toggle.tsx`。选中它不关闭菜单（`onSelect` preventDefault），
 *     与迁移前行为一致（原实现里 ThemeToggle 的 onClick 从不调用 `setOpen(false)`）。
 *   - 退出 → 从顶栏挪过来（原来顶栏单独有一个 `session-logout` 按钮，同一功能不许
 *     两个入口，顶栏那份已删）。`onLogout` 在没有真实 session 的旧版原型页
 *     （`AppShell` 的 `identity` 直传分支）里不存在，此时不渲染这一项。
 */
export function PersonalMenu({
  avatarInitial, onLogout, testIdSuffix = "",
}: { avatarInitial: string; onLogout?: () => void; testIdSuffix?: string }) {
  const { t, locale, setLocale } = useI18n();
  const feedback = useOptionalFeedback();
  const mobile = testIdSuffix === "-mobile";
  const session = useOptionalSession();
  const local = useIsLocalEdition();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [modelDialog, setModelDialog] = React.useState<"manage" | "trial" | null>(null);
  const signedIn = session?.status === "authenticated" && session.session && !isGuestLocalSession(session.session.sessionToken);
  const drafts = PERSONAL_FEEDBACK_DRAFTS_ENTRY;
  const pathname = usePathname();
  const draftsActive = pathname === drafts.href;
  const [open, setOpen] = React.useState(false);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger asChild>
        <button
          type="button"
          ref={trigger}
          data-testid={`rail-profile-menu${testIdSuffix}`}
          aria-label={t("ui.accountMenu")}
          className="mt-2 flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-11 font-medium text-accent-foreground transition-all duration-base hover:bg-accent/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span data-testid={`rail-avatar${testIdSuffix}`} aria-hidden>{avatarInitial}</span>
        </button>
      </MenuTrigger>
      <MenuContent
        side="right"
        align="end"
        sideOffset={8}
        aria-label={t("ui.accountMenu")}
        data-testid={`rail-personal-menu${testIdSuffix}`}
        className={cn("max-h-[var(--radix-dropdown-menu-content-available-height)] w-56 overflow-y-auto",
          local && "focus-visible:ring-0 focus-visible:ring-offset-0")}
      >
        {signedIn && (pathname === "/chat" || pathname?.startsWith("/chat/")) && (
          <MenuLabel className="text-12 text-muted-foreground" data-testid="personal-menu-status">
            {t("shell.onboarding.stage.registered")}
          </MenuLabel>
        )}
        <MenuItem asChild data-testid="personal-menu-profile-item">
          <Link href="/profile" data-testid="personal-menu-profile" className="gap-2">
            <User aria-hidden className="h-3.5 w-3.5" />
            {t("ui.profile")}</Link>
        </MenuItem>
        <MenuItem asChild data-testid="personal-menu-brain-item">
          <Link href="/brain" data-testid="personal-menu-brain" className="gap-2">
            <BrainCircuit aria-hidden className="h-3.5 w-3.5" />
            {t("ui.personalBrain")}</Link>
        </MenuItem>
        {local && (
          <MenuItem data-testid="personal-menu-models" onSelect={() => setModelDialog("manage")} className="gap-2">
            <SlidersHorizontal aria-hidden className="h-3.5 w-3.5" />
            {t("shell.modelManager.menu")}
          </MenuItem>
        )}
        <MenuItem asChild data-testid="personal-menu-usage-item">
          <Link href="/usage" className="gap-2"><BarChart3 aria-hidden className="h-3.5 w-3.5"/>{t("ui.myAiUsage")}</Link>
        </MenuItem>
        {signedIn && (
          <MenuItem asChild>
            <Link href="/status" data-testid="personal-menu-service-status" className="gap-2">
              <Activity aria-hidden className="h-3.5 w-3.5" />
              {t("serviceStatus.title")}
            </Link>
          </MenuItem>
        )}
        <MenuItem asChild data-testid="personal-menu-billing-item">
          <Link href={PERSONAL_BILLING_ENTRY.href} data-testid="personal-menu-billing" className="gap-2">
            <PERSONAL_BILLING_ENTRY.icon aria-hidden className="h-3.5 w-3.5" />
            {t("ui.creditsAndSubscription")}
          </Link>
        </MenuItem>
        {!mobile && feedback && (
          <MenuItem
            data-testid="rail-feedback"
            onSelect={() => feedback.openFeedback({ target: { kind: "product" }, targetLabel: null })}
          >
            <MessageSquarePlus aria-hidden className="size-3.5" />
            {t("ui.sendFeedback")}
          </MenuItem>
        )}
        <MenuItem asChild>
          <Link
            href={drafts.href}
            data-testid="personal-menu-feedback-drafts"
            aria-current={draftsActive ? "page" : undefined}
            className="gap-2 aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground"
          >
            <drafts.icon aria-hidden className="h-3.5 w-3.5" />
            {navigationLabel(drafts.key, drafts.label, t)}
          </Link>
        </MenuItem>
        <MenuSeparator />
        <MenuLabel className="inline-flex items-center gap-1.5" data-testid="personal-menu-beta-label">
          <FlaskConical aria-hidden className="h-3 w-3" />
          {locale === "zh-CN" ? "测试功能" : "Beta Features"}
        </MenuLabel>
        <MenuItem asChild data-testid="personal-menu-beta-messages-item">
          <Link href="/workspace/messages" data-testid="personal-menu-beta-messages" className="gap-2">
            <MessageSquare aria-hidden className="h-3.5 w-3.5" />
            {locale === "zh-CN" ? "消息" : "Messages"}
          </Link>
        </MenuItem>
        <MenuItem asChild data-testid="personal-menu-beta-projects-item">
          <Link href="/projects" data-testid="personal-menu-beta-projects" className="gap-2">
            <FolderKanban aria-hidden className="h-3.5 w-3.5" />
            {locale === "zh-CN" ? "项目" : "Projects"}
          </Link>
        </MenuItem>
        {local && (
          <>
            <MenuSeparator />
            <MenuLabel className="inline-flex items-center gap-1.5" data-testid="personal-menu-trial-label">
              <Play aria-hidden className="size-3" />
              {t("shell.modelTrial.group")}
            </MenuLabel>
            <MenuItem data-testid="personal-menu-model-trial" onSelect={() => setModelDialog("trial")} aria-haspopup="dialog">
              <Cpu aria-hidden className="size-3.5" />
              {t("shell.modelTrial.title")}
            </MenuItem>
          </>
        )}
        <MenuSeparator />
        {!mobile && (
          <MenuItem
            data-testid="rail-language-toggle"
            aria-label={t("shell.languageToggle.ariaLabel")}
            lang={locale === "en" ? "zh-CN" : "en"}
            onSelect={(event) => {
              event.preventDefault();
              setLocale(locale === "en" ? "zh-CN" : "en");
            }}
          >
            <Languages aria-hidden className="size-3.5" />
            {t("common.language")}
            <span className="ml-auto text-12 text-muted-foreground">{locale === "en" ? "中文" : "EN"}</span>
          </MenuItem>
        )}
        <MenuItem asChild onSelect={(e) => e.preventDefault()}>
          <ThemeToggle testId="personal-menu-theme" className="rounded-md" />
        </MenuItem>
        {onLogout && (
          <>
            <MenuSeparator />
            <MenuItem
              data-testid="personal-menu-logout"
              onSelect={() => onLogout()}
              className={cn("text-destructive data-[highlighted]:text-destructive")}
            >
              <LogOut aria-hidden className="h-3.5 w-3.5" />
              {t("account.signOut")}</MenuItem>
          </>
        )}
      </MenuContent>
      {local && modelDialog === "manage" && <LocalModelManagerDialog onClose={() => setModelDialog(null)} />}
      {local && modelDialog === "trial" && (
        <React.Suspense fallback={null}>
          <LocalModelTrialDialog
            onClose={() => setModelDialog(null)}
            onManage={() => setModelDialog("manage")}
            returnFocus={() => trigger.current?.focus()}
          />
        </React.Suspense>
      )}
    </Menu>
  );
}
