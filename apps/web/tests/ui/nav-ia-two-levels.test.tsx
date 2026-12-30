/**
 * issue #593 —— 侧边栏一级/二级信息架构复位。
 *
 * 故障形状：蓝本 / 技能 / 智能体 / 成员 / 资产 跟「对话」平级挂在**一级导航**上，
 * 而原型（`phases/requirements/WorkspaceX Standalone.html`）里它们全是**后台模块**。
 *
 * ⚠ 为什么本文件一条 `getByText("蓝本")` 都没有：那四个字**改之前改之后都在页面上**
 *   （改前在一级栏，改后在后台左栏），这种断言两边都绿 = 空转。
 *   §1 断言的是**关系**（在后台的二级里 ∧ 不在任何一级项里）。
 *
 * §2 是反证套件：把改动还原（把 templates 放回一级「编排」）判定**必须红且点名**。
 *   没有 §2，§1 可能只是在恒真判定上空转。
 *
 * 2026-08-09（issue #801）追加第六项 `canvas`（画布）：人类核对确认画布同样判定为
 * 后台二级模块，不占 STUDIO 一级——复用本文件已有的 `diffNavIa` 机械判定，不新起一份。
 *
 * 2026-08-11（人类直接裁决，真合并）：§1/§2 判的是**结构**（不在一级 ∧ 在 `admin.children`
 * 数组里）——这六项在数据层面的位置没变，仍然满足「不是一级导航」。但 §3 判的是**渲染**，
 * 而这次五项（templates/skills/agent-runtime/asset-governance/canvas）被真合并进了
 * 「AI 能力」组，`admin-nav.tsx` 不再把它们渲染成第二个入口（见 `MERGED_SECOND_LEVEL_KEYS`）
 * ——这是本轮的**目的**，不是回归。§3 拆成两组：`STILL_RENDERED_UNDER_ADMIN`
 * （#1168 之后为**空**）与原 `MUST_BE_UNDER_ADMIN`（六项，供 §1/§2 结构判定不变）。
 * ⚠ 2026-08-14（#1168）：`org-admin` 也被合并，「入口有且只有一处」这句话的承担者
 * 因此从「二级组画出它」换成「它的唯一入口在成员配额屏里」——见 §3 最后一条。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClientTestWrapper } from "../render-with-query";
import { ALL_NAV_ITEMS, PERSONAL_BILLING_ENTRY, NAV_SEGMENTS, ADMIN_SECOND_LEVEL, TOP_LEVEL_NAV_ITEMS, type NavSegment } from "@/lib/navigation";
import { diffNavIa, topLevelKeys, secondLevelKeysOf, segmentLabelOf } from "@/lib/nav-ia";

// `IconRail` 底部挂了 `RailNotifications`（#3246），它用 `useRouter` 做跳转。
// 补全这个 stub 是补一个缺失的桩，不是放宽任何断言。
vi.mock("next/navigation", () => ({
  usePathname: () => "/chat",
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {}, back: () => {}, forward: () => {} }),
}));

afterEach(() => cleanup());

it("gives each navigation destination a distinct icon", () => {
  const icons = [...ALL_NAV_ITEMS, PERSONAL_BILLING_ENTRY].map(({ icon }) => icon);
  expect(new Set(icons).size).toBe(icons.length);
});


/**
 * 判定为「后台模块」的六项（前五项依据见 navigation.ts 底部 #593 长注 ①②③；
 * 第六项 `canvas` 依据见同文件顶部 2026-08-09 追记 / issue #801）。
 */
const MUST_BE_UNDER_ADMIN = ["templates", "skills", "agent-runtime", "org-admin", "asset-governance", "canvas"];

/**
 * 2026-08-11 起，§3 的渲染断言只对**没有被真合并**的项成立。
 *
 * ⚠ 2026-08-14（#1168）：`org-admin` 也被人类点名合并 ⇒ **这个集合现在是空的**，
 *   二级组一项都不渲染。
 *
 * 空集合会让「逐项断言 href」的循环平凡通过，所以那条测试**换了主张**而不是留个空循环：
 * 「入口有且只有一处」这句话在合并之后的检验方式不再是「二级组画出它」，
 * 而是「二级组不画它 ∧ 它的唯一入口在合并落点上真实存在」。见 §3 第二条。
 */
const STILL_RENDERED_UNDER_ADMIN: string[] = [];

/* ══════════════════ §1 真实结构断言 ══════════════════ */

describe("§1 一级只留原型圈定的项，五项降为「后台」的二级", () => {
  it("五项都在「后台」的二级里，且都不在一级 —— 逐条差集为空", () => {
    expect(
      diffNavIa({ segments: NAV_SEGMENTS, parentKey: "admin", mustBeSecondLevel: MUST_BE_UNDER_ADMIN }),
    ).toEqual([]);
  });

  it("两侧都非空 —— 空集会让「都不在一级」平凡为真", () => {
    expect(topLevelKeys(NAV_SEGMENTS).length).toBeGreaterThan(0);
    expect(secondLevelKeysOf(NAV_SEGMENTS, "admin").length).toBeGreaterThan(0);
  });

  it("顶部仅保留首页和对话，消息和会议移至「协作」组开头", () => {
    expect(NAV_SEGMENTS.find((s) => !s.key)?.items.map((i) => i.key)).toEqual(["home", "chat"]);
    const orchestration = NAV_SEGMENTS.find((s) => s.key === "work");
    expect(orchestration?.items.map((i) => i.key)).toEqual([
      "workspace-messaging", "workspace-meetings", "aidt", "projects", "consulting",
    ]);
  });

  it("一级「治理」组里只有「组织后台」「平台后台」—— 技能/智能体/成员/资产不再与它并列", () => {
    // 2026-09-02 人类直接裁决：后台切成两面，各一个一级入口（见 lib/mock/admin.ts `AdminScope`）。
    const governance = NAV_SEGMENTS.find((s) => s.label === "治理");
    expect(governance?.items.map((i) => i.key)).toEqual(["admin", "platform-admin"]);
  });

  it("「蓝本」不属于任何一级分组（segmentLabelOf 查不到它）", () => {
    expect(segmentLabelOf(NAV_SEGMENTS, "templates")).toBeUndefined();
    expect(segmentLabelOf(NAV_SEGMENTS, "admin")).toBe("治理");
  });
});

/* ══════════════════ §2 反证：还原改动必须红且点名 ══════════════════ */

/** 深拷贝一份可改的结构（icon 是函数引用，浅拷到 items 层即可）。 */
function cloneSegments(): NavSegment[] {
  return NAV_SEGMENTS.map((s) => ({
    ...s,
    items: s.items.map((i) => ({ ...i, children: i.children ? i.children.map((c) => ({ ...c })) : undefined })),
  }));
}

describe("§2 反证套件", () => {
  it("R-1 把「蓝本」放回一级「协作」（＝还原本次改动）⇒ 红，且点名 templates 仍在一级", () => {
    const segs = cloneSegments();
    const admin = segs.flatMap((s) => s.items).find((i) => i.key === "admin")!;
    const tpl = admin.children!.find((c) => c.key === "templates")!;
    admin.children = admin.children!.filter((c) => c.key !== "templates");
    segs.find((s) => s.key === "work")!.items.push(tpl);

    const errors = diffNavIa({ segments: segs, parentKey: "admin", mustBeSecondLevel: MUST_BE_UNDER_ADMIN });
    expect(errors.some((e) => e.includes("[仍在一级]") && e.includes("templates"))).toBe(true);
    expect(errors.some((e) => e.includes("[不在二级]") && e.includes("templates"))).toBe(true);
    // 只点名 templates —— 其余四项不该被连坐
    expect(errors.some((e) => e.includes("skills"))).toBe(false);
  });

  it("R-2 把「成员」放回一级「治理」⇒ 红且点名 org-admin", () => {
    const segs = cloneSegments();
    const admin = segs.flatMap((s) => s.items).find((i) => i.key === "admin")!;
    const org = admin.children!.find((c) => c.key === "org-admin")!;
    admin.children = admin.children!.filter((c) => c.key !== "org-admin");
    segs.find((s) => s.label === "治理")!.items.push(org);

    const errors = diffNavIa({ segments: segs, parentKey: "admin", mustBeSecondLevel: MUST_BE_UNDER_ADMIN });
    expect(errors.some((e) => e.includes("[仍在一级]") && e.includes("org-admin"))).toBe(true);
  });

  it("R-3 从一级删掉但**没**挂到二级（＝换成敲 URL 才进得去的孤岛）⇒ 仍必须红", () => {
    const segs = cloneSegments();
    const admin = segs.flatMap((s) => s.items).find((i) => i.key === "admin")!;
    admin.children = admin.children!.filter((c) => c.key !== "skills");

    const errors = diffNavIa({ segments: segs, parentKey: "admin", mustBeSecondLevel: MUST_BE_UNDER_ADMIN });
    expect(errors.some((e) => e.includes("[不在二级]") && e.includes("skills"))).toBe(true);
  });

  it("R-4 二级整组清空 ⇒ 红（不许因为「一级里也没有」而平凡为真）", () => {
    const segs = cloneSegments();
    segs.flatMap((s) => s.items).find((i) => i.key === "admin")!.children = [];
    const errors = diffNavIa({ segments: segs, parentKey: "admin", mustBeSecondLevel: MUST_BE_UNDER_ADMIN });
    expect(errors.some((e) => e.includes("[空集]"))).toBe(true);
  });

  it("R-5 空导航 / 空要求集合 ⇒ 红（空集防线）", () => {
    expect(diffNavIa({ segments: [], parentKey: "admin", mustBeSecondLevel: MUST_BE_UNDER_ADMIN }).length).toBeGreaterThan(0);
    expect(diffNavIa({ segments: NAV_SEGMENTS, parentKey: "admin", mustBeSecondLevel: [] }).length).toBeGreaterThan(0);
  });

  it("R-6 父项「后台」自己被挪走 ⇒ 红（点名缺父项）", () => {
    const segs = cloneSegments().map((s) => ({ ...s, items: s.items.filter((i) => i.key !== "admin") }));
    const errors = diffNavIa({ segments: segs, parentKey: "admin", mustBeSecondLevel: MUST_BE_UNDER_ADMIN });
    expect(errors.some((e) => e.includes("[缺父项]"))).toBe(true);
  });
});

/* ══════════════════ §3 渲染：一级栏画不出它们，后台左栏画得出 ══════════════════ */

describe("§3 渲染层：入口有且只有一处", () => {
  it("IconRail 只画一级项 —— 五项的 rail-* 锚点一个都不存在（不是隐藏，是压根没渲染）", async () => {
    const { IconRail } = await import("@/components/shell/icon-rail");
    const { mockIdentity, MOCK_ORGS } = await import("@/lib/identity");
    render(
      <IconRail
        /* 2026-09-20 起「组织后台」一级项只对组织管理员可见（`lib/navigation.ts`
           的 `SCOPED_NAV_KEYS`）——这里的阳性对照要的就是它画出来，所以身份是 admin。
           本用例关心的是一级/二级分界，不是可见性矩阵（后者见
           `nav-admin-menu-visibility.test.tsx`）。 */
        identity={{ ...mockIdentity("org-yuanyang", null), orgRole: "admin" }}
        organizations={MOCK_ORGS.map((o) => ({ id: o.id, label: o.name }))}
        onSwitchOrganization={() => undefined}
        avatarInitial="X"
      />,
    );
    fireEvent.pointerDown(screen.getByTestId("rail-apps"), { button: 0 });
    for (const key of MUST_BE_UNDER_ADMIN) {
      expect(screen.queryByTestId(`rail-${key}`)).toBeNull();
      expect(screen.queryByTestId(`rail-catalog-${key}`)).toBeNull();
    }
    // 阳性对照：一级项确实画出来了，否则上面的 queryByTestId 全 null 只是因为没渲染
    expect(screen.getByTestId("rail-catalog-admin")).toBeTruthy();
    expect(screen.getByTestId("rail-chat")).toBeTruthy();
    expect(TOP_LEVEL_NAV_ITEMS.some((i) => i.key === "admin")).toBe(true);
  });

  it("AdminNav 一个二级入口都不画 —— 且仍在集合里的项（若有）href 必须指向现行屏", async () => {
    const { AdminNav } = await import("@/components/admin/admin-nav");
    const { ADMIN_NAV_COUNT_SOURCES } = await import("@/lib/mock/admin");
    render(<AdminNav active="overview" countSources={ADMIN_NAV_COUNT_SOURCES} />, { wrapper: QueryClientTestWrapper });
    const expectedHref: Record<string, string> = Object.fromEntries(
      ADMIN_SECOND_LEVEL.map((i) => [i.key, i.href]),
    );
    // 仍会渲染的项（#1168 之后为空）：href 必须对。这段保留是为了「哪天又有项被放回来」时
    // 它自动重新生效，而不是被删掉之后没人记得补。
    for (const key of STILL_RENDERED_UNDER_ADMIN) {
      const link = screen.getByTestId(`admin-sub-${key}`);
      expect(link.getAttribute("href")).toBe(expectedHref[key]);
    }
    // 被合并的项：一个都不该出现在 DOM 里。
    for (const key of MUST_BE_UNDER_ADMIN) {
      if (STILL_RENDERED_UNDER_ADMIN.includes(key)) continue;
      expect(screen.queryByTestId(`admin-sub-${key}`)).toBeNull();
    }
    // ⚠ 反空转：上面两个循环在集合都空时会一起平凡通过。`MUST_BE_UNDER_ADMIN` 非空
    //   是它们有意义的前提。
    expect(MUST_BE_UNDER_ADMIN.length).toBeGreaterThan(0);
  });

  it("「入口有且只有一处」在合并之后由**落点**承担：组织成员的唯一入口在成员配额屏里", async () => {
    // #1168 之前这句话由「二级组画出组织成员」承担；合并之后二级组不画它了，
    // 那句话如果没有新的承担者就变成一句无人检验的话——这条就是新的承担者。
    const { MembersScreen } = await import("@/components/admin/members-screen");
    render(<MembersScreen state="default" />);
    const link = screen.getByTestId("admin-members-open-org-admin");
    const orgAdminItem = ADMIN_SECOND_LEVEL.find((i) => i.key === "org-admin");
    expect(orgAdminItem, "ADMIN_SECOND_LEVEL 仍须声明 org-admin（lint-nav-reachability 的文本来源）")
      .toBeDefined();
    expect(link.getAttribute("href")).toBe("/org-admin/members");
  });

  it("其余五项（已真合并）不再在 AdminNav 里画出第二个入口", async () => {
    const { AdminNav } = await import("@/components/admin/admin-nav");
    const { ADMIN_NAV_COUNT_SOURCES } = await import("@/lib/mock/admin");
    render(<AdminNav active="overview" countSources={ADMIN_NAV_COUNT_SOURCES} />, { wrapper: QueryClientTestWrapper });
    for (const key of MUST_BE_UNDER_ADMIN.filter((k) => !STILL_RENDERED_UNDER_ADMIN.includes(k))) {
      expect(screen.queryByTestId(`admin-sub-${key}`)).toBeNull();
    }
  });
});
