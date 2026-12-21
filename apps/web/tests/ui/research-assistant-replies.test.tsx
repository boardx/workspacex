import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GuidedResearchConversation } from "@/components/research-studio/guided-research-conversation";

afterEach(() => { vi.unstubAllGlobals(); });

const question = "解释 **供给** 和 [需求](https://example.org/question)";

function openConversation(reply: string) {
  const onSend = vi.fn();
  const turn = { node: "report", createdAt: "2026-12-01T00:00:00Z" } as const;
  render(<GuidedResearchConversation compact embedded finishedReport node="report" messages={[
    { ...turn, id: "q", role: "user", text: question },
    { ...turn, id: "a", role: "assistant", text: reply },
  ]} message="保留追问草稿" onMessageChange={vi.fn()} busy={false} processing={false} onSend={onSend}
    proposal={null} proposalEdited={false} onApply={vi.fn()} preview={null} />);
  return { log: within(screen.getByRole("log")), onSend };
}

it("formats only the assistant reply and preserves the user's literal Markdown", () => {
  const { log } = openConversation("1. **供给** 看库存。\n2. 需求看成交。");
  expect(log.getByText(question)).toBeVisible();
  expect(log.queryByRole("link")).toBeNull();
  expect(log.getByText("供给").tagName).toBe("STRONG");
  expect(log.getAllByRole("listitem")).toHaveLength(2);
  expect(log.getByRole("button", { name: "复制回复" })).toBeEnabled();
});

it("keeps wide tables and code keyboard-scrollable inside the reply", () => {
  const { log } = openConversation("|区域|库存|\n|---|---|\n|中心城区|120|\n\n    inventory = 120");
  const table = log.getByRole("table");
  expect(within(table).getByRole("columnheader", { name: "库存" })).toBeVisible();
  expect(within(table).getByRole("cell", { name: "120" })).toBeVisible();
  for (const scroller of [table.parentElement, log.getByText("inventory = 120").closest("pre")]) {
    expect(scroller).toHaveAttribute("tabindex", "0");
    expect(scroller).toHaveClass("overflow-x-auto");
  }
});

it("opens safe sources separately and renders remote images or unsafe links as text", () => {
  const { log } = openConversation("[统计公报](https://example.org/report) [本地文件](file:///tmp/file) ![数据图](https://example.org/chart.png)");
  const link = log.getByRole("link");
  expect(link).toHaveAccessibleName("统计公报");
  expect(link).toHaveAttribute("href", "https://example.org/report");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(log.getByText("本地文件")).toBeVisible();
  expect(log.getByText("数据图")).toBeVisible();
  expect(log.queryByRole("img")).toBeNull();
});

it("allows retry after clipboard denial, copying the original Markdown without submitting the draft", async () => {
  const reply = "**库存**\n\n[数据](https://example.org/report)";
  const writeText = vi.fn<Clipboard["writeText"]>().mockRejectedValueOnce(new Error("denied")).mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.create(navigator, { clipboard: { value: { writeText } } }));
  const { log, onSend } = openConversation(reply);
  const copy = log.getByRole("button", { name: "复制回复" });
  fireEvent.click(copy);
  expect(await log.findByRole("status")).toHaveTextContent("复制失败");
  fireEvent.click(copy);
  expect(await log.findByText("已复制")).toBeVisible();
  expect(log.queryByText(/复制失败/)).toBeNull();
  expect(writeText.mock.calls).toEqual([[reply], [reply]]);
  expect(screen.getByRole("textbox")).toHaveValue("保留追问草稿");
  expect(onSend).not.toHaveBeenCalled();
});
