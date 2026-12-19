import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConfigurationLayout, configurationGroups } from "@/components/admin/configuration-layout";

afterEach(cleanup);

function renderModules(chinese = true) {
  const onGroup = vi.fn();
  render(
    <ConfigurationLayout category="module" group="积分" onCategory={vi.fn()} onGroup={onGroup} chinese={chinese}>
      <form>
        <input aria-label="倍率" defaultValue="1" />
        <button type="submit">保存</button>
      </form>
    </ConfigurationLayout>,
  );
  return { search: screen.getByRole("searchbox"), onGroup };
}

it("在中英文名称间组合匹配，隐藏无关写操作并在清空后保留草稿", () => {
  const { search, onGroup } = renderModules();
  const rate = screen.getByRole("textbox", { name: "倍率" });
  fireEvent.change(rate, { target: { value: "1.25" } });
  fireEvent.change(search, { target: { value: "ＲＥＴＲＩＥＶＡＬ　知识  graph" } });
  expect(screen.getByRole("button", { name: "知识图谱与检索" })).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent(`显示 1 / ${configurationGroups.module.length} 个模块`);
  expect(search).toHaveAccessibleDescription(screen.getByRole("status").textContent!);
  expect(screen.getByText("请选择一个匹配的模块")).toBeVisible();
  expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
  expect(rate).not.toBeVisible();
  expect(onGroup).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "清空搜索" }));
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(screen.getByRole("textbox", { name: "倍率" })).toHaveValue("1.25");
  expect(screen.getByRole("button", { name: "保存" })).toBeVisible();
});

it("无匹配时支持 Esc 恢复，保留输入法候选状态", () => {
  const { search } = renderModules();
  fireEvent.change(search, { target: { value: "知识 Credits" } });
  expect(screen.getByText("没有匹配的模块")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("显示 0 /");
  expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
  fireEvent.keyDown(search, { key: "Escape", isComposing: true });
  expect(search).toHaveValue("知识 Credits");
  fireEvent.keyDown(search, { key: "Escape" });
  expect(search).toHaveFocus();
  expect(search).toHaveValue("");
  expect(screen.queryByRole("button", { name: "清空搜索" })).toBeNull();
  expect(screen.getByRole("button", { name: "积分" })).toHaveAttribute("aria-pressed", "true");
});

it("英文界面可直接选择其他分组中的结果，历史导航清除临时条件并恢复折叠分组", () => {
  const { search, onGroup } = renderModules(false);
  expect(screen.getByText(/Other groups/)).toBeVisible();
  fireEvent.change(search, { target: { value: "运行 diagnostics" } });
  expect(screen.queryByText(/Other groups/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Diagnostics" }));
  expect(onGroup).toHaveBeenCalledWith("运行诊断");
  fireEvent(window, new PopStateEvent("popstate"));
  expect(search).toHaveValue("");
  expect(screen.getByText(/Other groups/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Credits" })).toHaveAttribute("aria-pressed", "true");
});
