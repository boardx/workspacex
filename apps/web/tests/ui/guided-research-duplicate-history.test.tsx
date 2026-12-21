import * as React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { GuidedResearchConversation } from "@/components/research-studio/guided-research-conversation";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { I18nProvider } from "@/lib/i18n/provider";

type Message = GuidedResearchRuntime["messages"][number];
const question = "你能做什么";
function message(id: string, fields: Partial<Message> = {}): Message {
  return { id, text: question, role: "user", node: "report", createdAt: "2026-12-01T00:00:00Z", ...fields };
}

function conversation(messages: Message[], compact = true) {
  return <GuidedResearchConversation compact={compact} node="report" messages={messages}
    message="" onMessageChange={vi.fn()} busy={false} processing={false} onSend={vi.fn()}
    proposal={null} proposalEdited={false} onApply={vi.fn()} preview={null} />;
}

it("shows the latest report question and lets readers expand and collapse earlier attempts in order", () => {
  const messages = [message("1", { text: " " + question }), message("2"), message("3", { text: question + " " })];
  render(conversation(messages));
  const log = within(screen.getByRole("log"));
  expect(log.getByText(question).textContent).toBe(messages[2]!.text);
  const toggle = log.getByRole("button", { name: "查看之前的 2 次相同提问", expanded: false });
  fireEvent.click(toggle);
  expect(log.getByRole("button", { name: "收起之前的提问", expanded: true })).toBe(toggle);
  expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toBeVisible();
  expect(log.getAllByText(question).map(el => el.textContent)).toEqual(messages.map(item => item.text));
  fireEvent.click(toggle);
  expect(log.getByText(question).textContent).toBe(messages[2]!.text);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});

it("keeps separate turns across nodes, answers and edits", () => {
  const messages = [
    message("1", { node: "outline" }), message("2", { node: "outline" }), message("3"),
    message("4", { role: "assistant", text: "我能解释报告中的数据。" }), message("5"),
    message("6", { text: "你能做什么？" }), message("7"),
  ];
  render(conversation(messages));
  const log = screen.getByRole("log");
  expect(within(log).queryByRole("button", { name: /查看之前|收起之前/ })).toBeNull();
  expect(within(log).getByRole("button", { name: "复制回复" })).toBeVisible();
  expect(Array.from(log.querySelectorAll("p"), item => item.textContent)).toEqual(messages.map(item => item.text));
});

it("leaves the full conversation unchanged outside compact mode", () => {
  render(conversation([message("1"), message("2")], false));
  expect(within(screen.getByRole("log")).getAllByText(question)).toHaveLength(2);
});

it("localizes the disclosure and keeps groups independently expandable", () => {
  render(<I18nProvider initialLocale="en">{conversation([
    message("1"), message("2"), message("3", { role: "assistant", text: "我能解释报告。" }),
    message("4"), message("5"),
  ])}</I18nProvider>);
  const log = within(screen.getByRole("log"));
  const [first, second] = log.getAllByRole("button", { name: "Show previous attempts (1)" });
  fireEvent.click(first!);
  expect(log.getByRole("button", { name: "Hide previous attempts" })).toBe(first);
  expect(second).toHaveAttribute("aria-expanded", "false");
  expect(log.getAllByText(question)).toHaveLength(3);
});
