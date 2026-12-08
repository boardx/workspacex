import * as React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
const api = vi.hoisted(() => ({ turn: vi.fn(), correct: vi.fn() }));
vi.mock("@/lib/knowledge-graph-api", async load => ({ ...(await load<typeof import("@/lib/knowledge-graph-api")>()), fetchTurnMemory: api.turn, correctCitation: api.correct }));
import { CitationDetail, type CitationCorrect } from "@/components/chat/knowledge/citation-detail";
import { TurnMemoryLine } from "@/components/chat/knowledge/turn-memory-line";
import { KnowledgeGraphError } from "@/lib/knowledge-graph-api";
import { publishKnowledgeSnapshot, takePendingClaimSources } from "@/lib/knowledge-graph-events";
import { I18nProvider, useI18n } from "@/lib/i18n/provider";
import { knowledgeGraph, type KgRecalledMemory } from "@repo/contracts/chat-knowledge-graph";
const raw = "引用原话 {statement}"; const id = "raw-claim";
const memory: KgRecalledMemory = { claimId: id, statement: raw, kind: "fact", triState: "confirmed", scope: "chat_session", saidAt: null, channels: ["fts"], retrievalReasons: ["recall"], score: 0.02, graphPath: null };
let changeLocale: () => void = () => {};
function Driver() { const { setLocale } = useI18n(); React.useEffect(() => { changeLocale = () => setLocale("zh-CN"); return () => { changeLocale = () => {}; }; }, [setLocale]); return null; }
function app(child: React.ReactNode) { return <I18nProvider initialLocale="en"><Driver />{child}</I18nProvider>; }
beforeEach(() => { api.turn.mockReset(); api.correct.mockReset(); });
afterEach(() => { cleanup(); publishKnowledgeSnapshot(null); takePendingClaimSources(); });
it.each(["forgotten", "superseded", "expired"] as const)("preserves explicit correction payload and raw draft through locale for %s", async outcome => {
  const correct = vi.fn<CitationCorrect>(async () => ({ outcome, newClaimId: outcome === "superseded" ? "raw-new" : null })); const jump = vi.fn(async () => true);
  render(app(<CitationDetail memory={memory} canCorrect onJump={jump} onCorrect={correct} />));
  if (outcome === "expired") { const toggle = screen.getByTestId(`kg-cite-expired-${id}`); expect(toggle).toHaveTextContent("Outdated"); fireEvent.click(toggle); const panel = screen.getByTestId(`kg-cite-expire-confirm-panel-${id}`); expect(panel).toHaveTextContent("Confirm this memory is outdated"); act(() => changeLocale()); expect(screen.getByTestId(`kg-cite-expire-confirm-panel-${id}`)).toBe(panel); expect(correct).not.toHaveBeenCalled(); fireEvent.click(screen.getByTestId(`kg-cite-expire-confirm-${id}`)); }
  else { const wrong = screen.getByTestId(`kg-cite-wrong-${id}`); expect(wrong).toHaveTextContent("This is incorrect"); fireEvent.click(wrong); const input = screen.getByTestId(`kg-cite-replacement-${id}`); expect(input).toHaveAttribute("placeholder", "For example: use MySQL as the primary database"); if (outcome === "superseded") fireEvent.change(input, { target: { value: "新的原文 {replacement}" } }); act(() => changeLocale()); expect(screen.getByTestId(`kg-cite-replacement-${id}`)).toBe(input); expect(correct).not.toHaveBeenCalled(); fireEvent.click(screen.getByTestId(outcome === "forgotten" ? "kg-card-accept" : "kg-conflict-keep-new")); }
  const done = await screen.findByTestId(`kg-cite-done-${id}`); expect(done).toHaveTextContent(outcome === "forgotten" ? "已忘掉这条" : outcome === "superseded" ? "已改成新的说法" : "已标为过时"); expect(screen.getByTestId(`kg-cite-statement-${id}`).textContent).toBe(raw); expect(correct).toHaveBeenCalledTimes(1); expect(correct).toHaveBeenCalledWith(outcome === "expired" ? "expired" : "wrong", outcome === "superseded" ? "新的原文 {replacement}" : undefined); expect(jump).not.toHaveBeenCalled();
});
it.each(["missing", "failed"] as const)("keeps owned source-jump %s notice semantic until render without another jump", async kind => { const jump = vi.fn(async () => { if (kind === "failed") throw new Error("private diagnostic"); return false; }); render(app(<CitationDetail memory={memory} canCorrect={false} onJump={jump} />)); const button = screen.getByTestId(`kg-cite-jump-${id}`); expect(button).toHaveTextContent("Jump to source message"); fireEvent.click(button); const note = await screen.findByTestId(`kg-cite-error-${id}`); expect(note).toHaveTextContent(kind === "missing" ? "The original message could not be found" : "Could not open the original message"); expect(note).not.toHaveTextContent("private diagnostic"); const before = note.textContent; act(() => changeLocale()); expect(screen.getByTestId(`kg-cite-error-${id}`)).toBe(note); expect(note.textContent).not.toBe(before); expect(jump).toHaveBeenCalledTimes(1); expect(screen.queryByTestId(`kg-cite-wrong-${id}`)).toBeNull(); });
it("localizes an unexpected correction error without retrying on locale", async () => { const rawError = "调用者原始错误 {error}"; const correct = vi.fn<CitationCorrect>(async () => { throw new Error(rawError); }); render(app(<CitationDetail memory={memory} canCorrect onJump={vi.fn(async () => true)} onCorrect={correct} />)); fireEvent.click(screen.getByTestId(`kg-cite-expired-${id}`)); const confirm = screen.getByTestId(`kg-cite-expire-confirm-${id}`); expect(confirm).toHaveTextContent("Confirm"); fireEvent.click(confirm); const note = await screen.findByTestId(`kg-cite-error-${id}`); expect(note).not.toHaveTextContent(rawError); const before = note.textContent; act(() => changeLocale()); expect(screen.getByTestId(`kg-cite-error-${id}`)).toBe(note); expect(note.textContent).not.toBe(before); expect(note).not.toHaveTextContent(rawError); expect(correct).toHaveBeenCalledTimes(1); expect(correct).toHaveBeenCalledWith("expired", undefined); });
it("retains the actual parent API cause for an expired citation with canonical IDs and no locale retry", async () => { const thread = "raw-thread"; const message = "raw-message"; publishKnowledgeSnapshot({ threadId: thread, canEdit: true, revision: 7 }); api.turn.mockResolvedValue(knowledgeGraph.getTurnMemory.out.parse({ messageId: message, captured: [], pending: false, prompt: null, supersede: null, recalled: [memory], cited: [id], recallDegraded: false, canCorrect: true })); api.correct.mockRejectedValue(new KnowledgeGraphError("KG_NOT_OWNER", 403)); render(app(<TurnMemoryLine threadId={thread} messageId={message} />)); fireEvent.click(await screen.findByTestId(`kg-citation-${id}`)); fireEvent.click(screen.getByTestId(`kg-cite-expired-${id}`)); fireEvent.click(screen.getByTestId(`kg-cite-expire-confirm-${id}`)); const note = await screen.findByTestId(`kg-cite-error-${id}`); expect(note).toHaveTextContent("Only the conversation creator can edit its memories."); expect(api.correct).toHaveBeenCalledTimes(1); expect(api.correct).toHaveBeenCalledWith(thread, message, id, "expired", undefined); act(() => changeLocale()); expect(screen.getByTestId(`kg-cite-error-${id}`)).toBe(note); expect(note).toHaveTextContent("只有对话的创建者可以修改这里的记忆。"); expect(api.correct).toHaveBeenCalledTimes(1); expect(api.turn).toHaveBeenCalledTimes(1); });

it("locks citation replacement while saving and clears a cancelled draft without claiming a write", async () => {
  let finish: (result: Awaited<ReturnType<CitationCorrect>>) => void = () => {};
  const correct = vi.fn<CitationCorrect>(() => new Promise(resolve => { finish = resolve; }));
  render(app(<CitationDetail memory={memory} canCorrect onJump={async () => true} onCorrect={correct} />));
  const wrong = screen.getByTestId(`kg-cite-wrong-${id}`);
  fireEvent.click(wrong);
  fireEvent.change(screen.getByTestId(`kg-cite-replacement-${id}`), { target: { value: "Old draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByTestId("kg-conflict-resolved")).toBeNull();
  expect(correct).not.toHaveBeenCalled();
  fireEvent.click(wrong);
  const replacement = screen.getByTestId(`kg-cite-replacement-${id}`);
  expect(replacement).toHaveValue("");
  fireEvent.change(replacement, { target: { value: "New draft" } });
  fireEvent.click(screen.getByTestId("kg-conflict-keep-new"));
  expect(replacement).toBeDisabled();
  expect(wrong).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Updating memory");
  await act(async () => finish({ outcome: "superseded", newClaimId: "new-claim" }));
  expect(screen.getByTestId(`kg-cite-done-${id}`)).toBeVisible();
  expect(correct).toHaveBeenCalledTimes(1);
  expect(correct).toHaveBeenCalledWith("wrong", "New draft");
});
