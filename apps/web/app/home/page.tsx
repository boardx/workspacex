import dynamic from "next/dynamic";
import { assertPreviewEnabled } from "@/lib/preview-guard";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { AppShell } from "@/components/shell/app-shell";
import { resolvePreviewRole } from "@/lib/identity";
import { HomeScreen } from "@/components/home/home-screen";
import { HomeNotificationsProvider } from "@/lib/notifications/home-notifications";
import { personalPricingEnabled } from "@/lib/personal-pricing-enabled";

const SpatialHome = dynamic(() => import("@/components/home/spatial/SpatialHome").then((m) => m.SpatialHome));

/**
 * 组织首页（束: home）—— 见 `components/home/home-screen.tsx` 头注与
 * `docs/design/org-home-page/README.md`。服务端组件支持显式设计预览与 `?as=`（壳层预览视角，
 * 与其余顶层页面同一惯例），数据在客户端组件里读真实 `useSession()`。
 */
export default function HomePage({ searchParams }: { searchParams: { as?: string; experience?: string } }) {
  const previewRole = resolvePreviewRole(searchParams.as);
  const preview = searchParams.experience === "spatial";
  if (preview) assertPreviewEnabled();
  return (
    <HomeNotificationsProvider preview={preview || (process.env.NODE_ENV !== "production" && !!searchParams.as)}>
      <AppShell previewRole={previewRole} hideTopBar>
        {preview ? (
          <SpatialHome />
        ) : (
          <HomeScreen
            personalPricingEnabled={personalPricingEnabled()}
            experience={searchParams.experience}
            language={<LanguageSwitcher />}
          />
        )}
      </AppShell>
    </HomeNotificationsProvider>
  );
}
