import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { KgRecalledMemory } from "@repo/contracts/chat-knowledge-graph";
import { ChatEntryContext } from "@/components/chat/chat-entry-layout";
import {
  CopilotKitV2CopyButton,
  CopilotKitV2ReadAloudButton,
} from "@/components/chat/copilotkit-v2-message-actions";
import { MessageRating } from "@/components/chat/message-rating";
import { AnswerKnowledgeFooter } from "@/components/chat/knowledge/answer-knowledge-footer";
import { I18nProvider } from "@/lib/i18n/provider";

const rate = vi.hoisted(() => vi.fn());
vi.mock("@/lib/live-message-rating", () => ({ rateMessage: rate }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  rate.mockReset();
});

it("deduplicates clipboard attempts and reports rejection, false and successful retry", async () => {
  let reject!: (error: Error) => void;
  const attempt = new Promise<boolean>((_, fail) => { reject = fail; });
  const copy = vi.fn().mockReturnValueOnce(attempt).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<I18nProvider initialLocale="en"><CopilotKitV2CopyButton user onClick={copy} /></I18nProvider>);
  const button = screen.getByTestId("copilot-user-copy-button");
  fireEvent.click(button);
  fireEvent.click(button);
  expect(copy).toHaveBeenCalledTimes(1);
  expect(button.getAttribute("aria-busy")).toBe("true");
  await act(async () => { reject(new Error("denied")); });
  expect(screen.getByRole("status").textContent).toContain("Could not copy");
  await act(async () => { fireEvent.click(button); });
  expect(screen.getByRole("status").textContent).toContain("Could not copy");
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Copied"));
  expect(button.getAttribute("aria-busy")).toBe("false");
});

function speech() {
  const speak = vi.fn();
  const cancel = vi.fn();
  class Utterance {
    constructor(readonly text: string) {}
  }
  vi.stubGlobal("speechSynthesis", { speak, cancel });
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  return speak;
}

it("stopping in the middle of body download cannot resume the old reading on a same-message replay", async () => {
  const speak = speech();
  let finish!: (blob: Blob) => void;
  const response = new Response(null, { headers: { "Content-Type": "audio/mpeg" } });
  const body = vi.spyOn(response, "blob").mockReturnValue(new Promise<Blob>((resolve) => { finish = resolve; }));
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response)
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  render(<CopilotKitV2ReadAloudButton text="重新开始" messageId="same" />);
  const button = screen.getByTestId("assistant-read-aloud-btn");
  fireEvent.click(button);
  await waitFor(() => expect(body).toHaveBeenCalledTimes(1));
  expect(button.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(button);
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(button.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(button);
  await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
  await act(async () => { finish(new Blob()); });
  expect(speak).toHaveBeenCalledTimes(1);
  expect(button.getAttribute("aria-pressed")).toBe("true");
});

it("reads past 1200 characters without splitting an emoji and reports terminal speech errors", async () => {
  const speak = speech();
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));
  const text = "文".repeat(1199) + "🌍最后一行";
  render(<I18nProvider initialLocale="en"><CopilotKitV2ReadAloudButton text={text} messageId="long" /></I18nProvider>);
  const button = screen.getByTestId("assistant-read-aloud-btn");
  fireEvent.click(button);
  await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
  const first = speak.mock.calls[0]?.[0] as SpeechSynthesisUtterance;
  expect(first.text).toBe("文".repeat(1199));
  act(() => { first.onend?.call(first, {} as SpeechSynthesisEvent); });
  const second = speak.mock.calls[1]?.[0] as SpeechSynthesisUtterance;
  expect(second.text).toBe("🌍最后一行");
  act(() => { second.onerror?.call(second, {} as SpeechSynthesisErrorEvent); });
  expect(button.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("status").textContent).toContain("Audio unavailable");
});

it("never submits an IME confirmation or a held Enter and keeps the failed rating draft", async () => {
  rate.mockRejectedValue(new Error("offline"));
  render(<MessageRating messageId="rated" revealOnHover={false} />);
  fireEvent.click(screen.getByTestId("chat-message-rating-down"));
  const editor = screen.getByTestId("chat-message-rating-reason-input");
  fireEvent.change(editor, { target: { value: "  建议  " } });
  fireEvent.keyDown(editor, { key: "Enter", isComposing: true });
  fireEvent.keyDown(editor, { key: "Enter", keyCode: 229 });
  fireEvent.keyDown(editor, { key: "Enter", repeat: true });
  fireEvent.keyDown(editor, { key: "Enter", shiftKey: true });
  expect(editor.tagName).toBe("TEXTAREA");
  fireEvent.click(screen.getByTestId("chat-message-rating-collapse"));
  expect(screen.getByTestId("chat-message-rating-down")).toHaveFocus();
  fireEvent.click(screen.getByTestId("chat-message-rating-down"));
  const reopened = screen.getByTestId("chat-message-rating-reason-input");
  expect(reopened).toHaveValue("  建议  ");
  expect(rate).not.toHaveBeenCalled();
  fireEvent.keyDown(reopened, { key: "Enter" });
  expect((await screen.findByRole("alert")).textContent).toContain("offline");
  expect(rate).toHaveBeenCalledTimes(1);
  expect(rate).toHaveBeenCalledWith({ messageId: "rated", verdict: "down", reason: "建议" });
  expect((reopened as HTMLTextAreaElement).value).toBe("  建议  ");
});

it("keeps citation rank and pending state in compact chat, and Escape returns to the details toggle", () => {
  const memory: KgRecalledMemory = {
    claimId: "claim", statement: "待核对的访谈记录", kind: "fact", triState: "pending", scope: "chat_session",
    saidAt: "2026-09-22T04:00:00Z", channels: ["fts"], retrievalReasons: ["recall"], score: 0.0164, graphPath: null,
  };
  render(<ChatEntryContext.Provider value={{ sidebar: null, title: null, showConversation: vi.fn() }}>
    <AnswerKnowledgeFooter recalled={[{ ...memory, claimId: "other" }, memory]}
      cited={["claim"]} onOpenSource={vi.fn()} />
  </ChatEntryContext.Provider>);
  expect(screen.getByTestId("kg-citation-claim").getAttribute("aria-label")).toContain("[2]");
  expect(screen.getByTestId("kg-citation-pending-claim").textContent).toBeTruthy();
  const toggle = screen.getByTestId("kg-why-recall-toggle");
  fireEvent.click(toggle);
  const source = screen.getByTestId("kg-recall-reason-claim").querySelector("button")!;
  source.focus();
  fireEvent.keyDown(source, { key: "Escape" });
  expect(document.activeElement).toBe(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
});

it("does not allow a slow previous clipboard result to cover the latest receipt", async () => {
  let finish!: () => void;
  const slow = new Promise<boolean>(resolve => { finish = () => resolve(true); });
  render(<I18nProvider initialLocale="en">
    <CopilotKitV2CopyButton user onClick={() => slow} />
    <CopilotKitV2CopyButton onClick={() => Promise.resolve(true)} />
  </I18nProvider>);
  fireEvent.click(screen.getByTestId("copilot-user-copy-button"));
  await act(async () => { fireEvent.click(screen.getByTestId("chat-message-copy")); });
  await act(async () => { finish(); });
  expect(screen.getAllByRole("status").map(el => el.textContent)).toEqual(["", "Copied"]);
});
