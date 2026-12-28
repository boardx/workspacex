/**
 * 2026-09-02 人类直接裁决（看真实后台截图后原话）：「把目前的后台切割为两部分，两个菜单入口，
 * 一个是组织的后台管理，一个是平台的后台管理，在 nav bar 要可以看到两个菜单，进来不同的功能。
 * 组织的管理和平台的管理是不同的」。
 *
 * 断言的是**关系**，不是数量：
 *   §1 一级导航「治理」段里两个入口都画出来（rail-catalog-admin / rail-catalog-platform-admin），href 不同。
 *   §2 `ADMIN_NAV` 每一组都归属且只归属一个面；两面都非空（空集会让下面的差集平凡为真）。
 *   §3 `AdminNav` 按面渲染：组织面画不出平台面的项，反之亦然——同一入口不许在两面都出现。
 *   §4 平台面左栏每一项的 href 都有路由落点（`PLATFORM_ADMIN_ROUTES`）——只补左栏不给落点 = 404。
 *   §5 反证：把一组的 scope 改错，§3 的判定必须红且点名。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClientTestWrapper } from "../render-with-query";
import { NAV_SEGMENTS } from "@/lib/navigation";
import {
  ADMIN_NAV, ADMIN_NAV_COUNT_SOURCES, ADMIN_MODULE_SCOPE, adminNavForScope, type AdminScope,
} from "@/lib/mock/admin";
import { ADMIN_NAV_TESTID } from "@/components/admin/asset-kind-nav";
import { PLATFORM_ADMIN_ROUTES, platformAdminHref } from "@/lib/platform-admin-routes";

// `IconRail` 底部挂了 `RailNotifications`（#3246），它用 `useRouter` 做跳转。
// 补全这个 stub 是补一个缺失的桩，不是放宽任何断言。
vi.mock("next/navigation", () => ({
  usePathname: () => "/chat",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {}, back: () => {}, forward: () => {} }),
}));

/**
 * 2026-09-20 起两个治理入口各自有可见性判据（人类要求：平台管理菜单只给平台管理员，
 * 组织管理后台只给组织管理员——见 `lib/navigation.ts` 的 `SCOPED_NAV_KEYS`）。
 * §1 断言的是「两个入口都存在且 href 不同」，所以这里把查看者桩成**两者都够格**的人：
 * 平台准入桩在这里（它是一次网络读），组织角色由下面传 `orgRole: "admin"` 的身份给。
 * ⚠ 桩掉的是"我是谁"，不是可见性判定本身——判定仍由 `navSegmentsForViewer` 跑。
 * 可见性矩阵（谁看得见 / 看不见）在 `nav-admin-menu-visibility.test.tsx` 里单独验。
 */
vi.mock("@/lib/live-platform-access", () => ({
  usePlatformAccess: () => ({ platformSuperuser: true, platformAdmin: false, platformOperator: true }),
}));

afterEach(() => cleanup());

const SCOPES: AdminScope[] = ["org", "platform"];

/** 某一面**不该**画出来的项键 = 另一面声明的全部项键。 */
function foreignKeys(scope: AdminScope): string[] {
  return ADMIN_NAV.filter((g) => g.scope !== scope).flatMap((g) => g.items.map((i) => i.key));
}

describe("§1 一级导航：治理段有两个入口", () => {
  it("IconRail 同时画出 rail-catalog-admin 与 rail-catalog-platform-admin，且 href 不同", async () => {
    const { IconRail } = await import("@/components/shell/icon-rail");
    const { mockIdentity, MOCK_ORGS } = await import("@/lib/identity");
    render(
      <IconRail
        identity={{ ...mockIdentity("org-yuanyang", null), orgRole: "admin" }}
        organizations={MOCK_ORGS.map((o) => ({ id: o.id, label: o.name }))}
        onSwitchOrganization={() => undefined}
        avatarInitial="X"
      />,
    );
    fireEvent.pointerDown(screen.getByTestId("rail-apps"), { button: 0 });
    const org = screen.getByTestId("rail-catalog-admin");
    const platform = screen.getByTestId("rail-catalog-platform-admin");
    expect(org.getAttribute("href")).toBe("/org-admin");
    expect(platform.getAttribute("href")).toBe("/platform-admin");
    expect(org).toHaveAccessibleName("组织后台");
    expect(platform).toHaveAccessibleName("平台后台");
  });

  it("平台后台一级项没有 children —— 它的二级全部在 ADMIN_NAV 的 platform 面里，不抄第二份", () => {
    const item = NAV_SEGMENTS.flatMap((s) => s.items).find((i) => i.key === "platform-admin");
    expect(item).toBeDefined();
    expect(item!.children).toBeUndefined();
  });

  it("平台后台的 href 不以 /admin 开头 —— 否则 IconRail 的前缀匹配会把两个入口同时点亮", () => {
    const item = NAV_SEGMENTS.flatMap((s) => s.items).find((i) => i.key === "platform-admin")!;
    expect(item.href.startsWith("/admin")).toBe(false);
  });
});

describe("§2 每一组归属且只归属一个面，两面都非空", () => {
  it("两面各自都至少有一组（空集防线）", () => {
    for (const scope of SCOPES) expect(adminNavForScope(scope).length).toBeGreaterThan(0);
  });

  it("ADMIN_MODULE_SCOPE 覆盖全部模块键，且与分组 scope 一致", () => {
    for (const g of ADMIN_NAV) for (const i of g.items) expect(ADMIN_MODULE_SCOPE[i.key]).toBe(g.scope);
  });

  it("AI 能力 / 运营 / 平台三组在平台面；「组织」组在组织面（2026-09-02 第二次裁决：AI 能力归平台）", () => {
    // B3.6（2026-09-04）：「运营」组原来的 feedback 项（旧后台两列反馈屏）已随旧屏
    // 退役删除，用同一组里仍然存在的 ops-status 项断言这一条不变量。
    expect(ADMIN_MODULE_SCOPE["ops-status"]).toBe("platform");
    expect(ADMIN_MODULE_SCOPE.platform).toBe("platform");
    for (const key of ["agent", "skill", "model", "mcp", "canvasadmin", "blueprint"] as const) {
      expect(ADMIN_MODULE_SCOPE[key]).toBe("platform");
    }
    expect(ADMIN_MODULE_SCOPE.overview).toBe("org");
    expect(ADMIN_MODULE_SCOPE.members).toBe("org");
    expect(ADMIN_MODULE_SCOPE.local).toBe("org");
  });

  it("AI 能力组里落在 /admin 下的项一个都没有 —— 否则一级导航会把「组织后台」点亮", () => {
    const ai = ADMIN_NAV.find((g) => g.scope === "platform" && g.items.some((i) => i.key === "agent"));
    expect(ai).toBeDefined();
    for (const i of ai!.items) expect(i.href.startsWith("/admin")).toBe(false);
  });
});

describe("§3 AdminNav 按面渲染：入口只在一面出现", () => {
  for (const scope of SCOPES) {
    it(`scope=${scope}：自己面的项全部画出，另一面的项一个都不画`, async () => {
      const { AdminNav } = await import("@/components/admin/admin-nav");
      const own = adminNavForScope(scope).flatMap((g) => g.items);
      render(<AdminNav active={own[0]!.key} scope={scope} countSources={ADMIN_NAV_COUNT_SOURCES} />, {
        wrapper: QueryClientTestWrapper,
      });
      expect(screen.getByTestId("admin-nav").getAttribute("data-admin-scope")).toBe(scope);
      for (const i of own) expect(screen.getByTestId(ADMIN_NAV_TESTID[i.key]).getAttribute("href")).toBe(i.href);
      const foreign = foreignKeys(scope);
      expect(foreign.length).toBeGreaterThan(0);
      for (const key of foreign) expect(screen.queryByTestId(ADMIN_NAV_TESTID[key as keyof typeof ADMIN_NAV_TESTID])).toBeNull();
    });
  }

  it("不传 scope 时按 active 所属面推断：active=ops-status ⇒ 平台面标题", async () => {
    const { AdminNav } = await import("@/components/admin/admin-nav");
    render(<AdminNav active="ops-status" countSources={ADMIN_NAV_COUNT_SOURCES} />, { wrapper: QueryClientTestWrapper });
    expect(screen.getByTestId("admin-nav-title").textContent).toBe("平台后台");
    expect(screen.queryByTestId(ADMIN_NAV_TESTID.overview)).toBeNull();
  });

  it("组织面标题是「组织后台」，且仍画「组织」组的总览", async () => {
    const { AdminNav } = await import("@/components/admin/admin-nav");
    render(<AdminNav active="overview" countSources={ADMIN_NAV_COUNT_SOURCES} />, { wrapper: QueryClientTestWrapper });
    expect(screen.getByTestId("admin-nav-title").textContent).toBe("组织后台");
    expect(screen.getByTestId(ADMIN_NAV_TESTID.overview)).toBeTruthy();
  });
});

describe("§4 平台面每一项都有路由落点", () => {
  it("adminNavForScope('platform') 里落在 /platform-admin/ 下的 href 集合 == PLATFORM_ADMIN_ROUTES 派生的 href 集合（双向）", () => {
    // Skill / 画布模板 / 项目模板的 href 指向各自的真实工作区（/skill、/canvas/…、/tpl/list），
    // 不经过 [module] 路由，所以只核对 /platform-admin/ 前缀下的那些。
    const navHrefs = adminNavForScope("platform")
      .flatMap((g) => g.items.map((i) => i.href))
      .filter((h) => h.startsWith("/platform-admin/"))
      .sort();
    const routeHrefs = Object.keys(PLATFORM_ADMIN_ROUTES).map(platformAdminHref).sort();
    expect(navHrefs.length).toBeGreaterThan(0);
    expect(navHrefs).toEqual(routeHrefs);
  });

  it("路由段映射到的模块键都属于平台面", () => {
    for (const key of Object.values(PLATFORM_ADMIN_ROUTES)) expect(ADMIN_MODULE_SCOPE[key]).toBe("platform");
  });
});

describe("§5 反证", () => {
  it("R-1 把「运营」组误归回组织面 ⇒ 组织面会画出 ops-status（与 §3 的判定相反）", () => {
    const tampered = ADMIN_NAV.map((g) => (g.group === "运营" ? { ...g, scope: "org" as const } : g));
    const orgKeys = tampered.filter((g) => g.scope === "org").flatMap((g) => g.items.map((i) => i.key));
    expect(orgKeys).toContain("ops-status");
    // 真实数据里没有
    expect(adminNavForScope("org").flatMap((g) => g.items.map((i) => i.key))).not.toContain("ops-status");
  });
});
