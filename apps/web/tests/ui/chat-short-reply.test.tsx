import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChatEntryContext } from "@/components/chat/chat-entry-layout";
import { AnswerKnowledgeFooter } from "@/components/chat/knowledge/answer-knowledge-footer";
import { isBriefReply, requestsBriefReply, userFollowUps } from "@/lib/chat/reply-experience";

it("keeps user-voiced questions, excludes assistant offers and requests about formatting", () => {
  expect(isBriefReply("42")).toBe(true);
  expect(isBriefReply("a\nb")).toBe(false);
  expect(requestsBriefReply("请只回答 17 加 25 的结果。\n  保留数字即可。")).toBe(true);
  expect(requestsBriefReply("Show the full calculation")).toBe(false);
  expect(userFollowUps(["为什么要求只保留数字？", "您需要我计算更多吗？", "列出步骤", " 列出步骤 ", "你能否举例？"]))
    .toEqual(["列出步骤", "你能否举例？"]);
});

it("keeps a degraded retrieval with no citations in details", () => {
  render(<ChatEntryContext.Provider value={{ sidebar: null, title: null, showConversation: vi.fn() }}>
    <AnswerKnowledgeFooter recalled={[]} cited={[]} recallDegraded degradedChannels={["graph"]} />
  </ChatEntryContext.Provider>);
  expect(screen.queryByTestId("kg-recall-degraded")).toBeNull();
  const toggle = screen.getByTestId("kg-why-recall-toggle");
  fireEvent.click(toggle);
  expect(screen.getByTestId("kg-recall-degraded")).toHaveTextContent("关联");
  fireEvent.keyDown(toggle, { key: "Escape" });
  expect(toggle).toHaveFocus();
  expect(screen.queryByTestId("kg-recall-degraded")).toBeNull();
});
