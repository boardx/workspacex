/**
 * 2026-09-04 人类直接反馈（issue #2631 items 3/4）——`SidebarBrandHeader` 的品牌行
 * 换成真实 WorkspaceX wordmark、去掉装饰性下拉箭头。这里补一个聚焦的组件级回归，
 * 钉住这两条具体行为（而不是只靠 104 项既有回归测试间接兜底）：
 * ① 品牌图形以可访问名"WorkspaceX"出现（`role="img"` + `aria-label`），不是一段
 *    没有语义的纯装饰 SVG；
 * ② 不再渲染装饰性下拉图标，只接收宿主传来的会话栏开关。
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SidebarBrandHeader } from "@/components/chat/thread-list-shell";

describe("SidebarBrandHeader（issue #2631 items 3/4）", () => {
  it("渲染带可访问名「WorkspaceX」的品牌 logo", () => {
    render(<SidebarBrandHeader />);
    expect(screen.getByRole("img", { name: "WorkspaceX" })).toBeInTheDocument();
  });

  it("独立渲染时没有装饰性下拉箭头或空操作", () => {
    const { container } = render(<SidebarBrandHeader />);
    // lucide `ChevronDown` 渲染为 `<svg class="lucide-chevron-down ...">`；
    // 品牌 wordmark 本身也是一个 <svg>（`aria-label="WorkspaceX"`），所以直接
    // 按 class 名排除，而不是断言"只有一个 svg"。
    expect(container.querySelector(".lucide-chevron-down")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("品牌行保留会话栏开关，搜索快捷键只出现在搜索框旁", () => {
    render(<SidebarBrandHeader><button type="button">收起会话栏</button></SidebarBrandHeader>);
    expect(screen.getByRole("button", { name: "收起会话栏" })).toBeEnabled();
    expect(screen.queryByText(/⌘\s*K/)).not.toBeInTheDocument();
  });
});
