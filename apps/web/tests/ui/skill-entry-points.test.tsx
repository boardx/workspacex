/**
 * backlog E6 —— Skill 库默认视图按场景分三个入口（方案 B）。
 *
 * 证的是：① 三个入口按契约 `skillEntryPoints` 渲染（label / promise / 成员）；
 * ② 入口接管的平台行不再平铺在网格里；③ 隐藏的底层能力默认不显示、勾选后回到网格；
 * ④ 组织自己的 skill（无 `platformStableName`）照旧在网格里。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { skillEntryPoints } from "@repo/contracts";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: { currentOrgId: "org-e6" },
    identity: { org: { name: "测试组织" }, orgRole: "admin" },
  }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/org-admin/skill",
  useSearchParams: () => new URLSearchParams("screen=library"),
}));

import { SkillCatalogLive } from "@/components/skill/skill-catalog-live";

function row(skillId: string, name: string, platformStableName: string | null) {
  return {
    skillId, name, duty: "（平台内置）", source: "自建", status: "已启用", visibility: "org-wide",
    currentVersionId: `${skillId}-v1`, satisfaction: null, tags: [], platformStableName,
  };
}

const ITEMS = [
  { ...row("sk-web", "联网研究", "web-research"), duty: "查看/编辑源码请点卡片上的「编辑源码」" },
  row("sk-mm", "会议纪要", "meeting-minutes"),
  row("sk-iv", "访谈综合", "interview-synthesis"),
  row("sk-rep", "项目周报", "project-status-report"),
  { ...row("sk-doc", "文档理解", "document-understanding"), tags: ["pdf"] },
  row("sk-own", "我的排序器", null),
];

describe("E6 Skill 库三个场景入口", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-e6");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ items: ITEMS, total: ITEMS.length }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("按契约渲染三个入口及其成员，平台行不再平铺，隐藏能力默认不显示", async () => {
    render(<SkillCatalogLive />);
    await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());

    const section = screen.getByTestId("skill-entry-points");
    for (const entry of skillEntryPoints.SKILL_ENTRY_POINTS) {
      const card = within(section).getByTestId(`skill-entry-${entry.id}`);
      expect(card.textContent).toContain(entry.label);
      expect(card.textContent).toContain(entry.promise);
    }
    const research = screen.getByTestId("skill-entry-research-and-read");
    expect(research.textContent).toContain("联网研究");
    expect(research.textContent).toContain("会议纪要");
    expect(screen.getByTestId("skill-entry-user-and-business-insight").textContent).toContain("访谈综合");
    expect(screen.getByTestId("skill-entry-write-for-others").textContent).toContain("项目周报");
    // 成员链接去「编辑源码」同一个目的地。
    const link = within(research).getAllByTestId("skill-entry-member")[0] as HTMLAnchorElement;
    expect(link.getAttribute("href")).toContain("sk-web");

    const grid = screen.getByTestId("skill-catalog-list");
    expect(grid.textContent).toContain("我的排序器");
    expect(grid.textContent).not.toContain("联网研究");
    // 隐藏的底层能力：入口里没有、网格里默认也没有。
    expect(section.textContent).not.toContain("文档理解");
    expect(grid.textContent).not.toContain("文档理解");
  });

  it("勾选「显示底层能力」后隐藏的平台 skill 回到网格（数据没被删）", async () => {
    render(<SkillCatalogLive />);
    await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
    const toggle = screen.getByTestId("skill-show-hidden");
    fireEvent.click(toggle);
    expect(screen.getByTestId("skill-catalog-list").textContent).toContain("文档理解");
    fireEvent.click(toggle);
    expect(screen.getByTestId("skill-catalog-list").textContent).not.toContain("文档理解");
  });

  it("只有折叠的底层能力时，搜索仍能命中，清空后恢复用户的显示偏好", async () => {
    const items = [row("sk-diagram", "图表与画布", "diagram-and-canvas")];
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ items, total: items.length }));
    render(<SkillCatalogLive />);
    const toggle = await screen.findByTestId("skill-show-hidden");
    const search = screen.getByTestId("skill-catalog-search");
    const filter = (value: string) => fireEvent.change(search, { target: { value } });
    expect(screen.getByTestId("skill-catalog-empty")).toHaveTextContent("输入关键词");
    filter("图表与画布");
    expect(screen.getByTestId("skill-catalog-list")).toHaveTextContent("图表与画布");
    expect(screen.queryByTestId("skill-catalog-empty")).toBeNull();
    expect(toggle).not.toBeChecked();
    filter("不存在");
    expect(screen.getByTestId("skill-catalog-no-match")).toBeVisible();
    filter("  ");
    expect(screen.queryByTestId("skill-catalog-list")).toBeNull();
    fireEvent.click(toggle);
    filter("不存在");
    filter("");
    expect(toggle).toBeChecked();
    expect(screen.getByTestId("skill-catalog-list")).toHaveTextContent("图表与画布");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("清空后移除折叠项独有的标签，重新搜索场景项可进入同一源码页", async () => {
    render(<SkillCatalogLive />);
    const entry = await screen.findByTestId("skill-catalog-list");
    const search = screen.getByTestId("skill-catalog-search");
    expect(entry).not.toHaveTextContent("联网研究");
    fireEvent.change(search, { target: { value: "文档" } });
    fireEvent.click(screen.getByTestId("skill-catalog-tag-tag-pdf"));
    expect(screen.getByTestId("skill-catalog-list")).toHaveTextContent("文档理解");
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByTestId("skill-catalog-list")).toHaveTextContent("我的排序器");
    expect(screen.queryByTestId("skill-catalog-tag-tag-pdf")).toBeNull();
    fireEvent.change(search, { target: { value: "联网研究" } });
    const link = within(screen.getByTestId("skill-entry-points")).getByRole("link", { name: "联网研究" });
    expect(link).toHaveAttribute("href", "/org-admin/skill/sk-web?from=%2Forg-admin%2Fskill%3Fscreen%3Dlibrary");
    fireEvent.click(screen.getByTestId("skill-catalog-row-sk-web"));
    expect(screen.getByTestId("skill-catalog-edit-source")).toHaveAttribute("href", link.getAttribute("href"));
    const detail = screen.getByTestId("skill-detail-panel");
    expect(detail).toHaveTextContent("此页面不支持删除或停用 Skill。");
    expect(detail).not.toHaveTextContent(/POST \/skills|表来源|本波次/);
  });
});
