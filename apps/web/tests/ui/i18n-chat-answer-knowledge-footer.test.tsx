import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AnswerKnowledgeFooter } from "@/components/chat/knowledge/answer-knowledge-footer";
import { I18nProvider, useI18n } from "@/lib/i18n/provider";
import type { KgRecalledMemory } from "@repo/contracts/chat-knowledge-graph";
const raw = "原始记忆 {memory} const raw = '{locale}';";
const memory: KgRecalledMemory = { claimId: "raw-memory", statement: raw, kind: "fact", triState: "pending", scope: "personal", saidAt: "2026-11-01T04:00:00Z", channels: ["fts", "graph"], retrievalReasons: ["recall", "lead"], score: 0.032, graphPath: [{ from: "原始起点 {from}", relation: "about", to: "原始终点 {to}" }] };
let changeLocale: () => void = () => {};
function Driver() { const { setLocale } = useI18n(); React.useEffect(() => { changeLocale = () => setLocale("zh-CN"); return () => { changeLocale = () => {}; }; }, [setLocale]); return null; }
function app(props: Partial<React.ComponentProps<typeof AnswerKnowledgeFooter>> = {}) { return <I18nProvider initialLocale="en"><Driver /><AnswerKnowledgeFooter recalled={[memory]} {...props} /></I18nProvider>; }
afterEach(cleanup);
it("projects only cited raw claims with reviewed labels and stable chip/source callbacks", () => { const open = vi.fn(); const jump = vi.fn(async () => true); render(app({ recalled: [memory, { ...memory, claimId: "raw-other", statement: "另一条原文" }], cited: [memory.claimId], onOpenSource: open, onJump: jump })); const chip = screen.getByTestId("kg-citation-raw-memory"); expect(chip).toHaveAttribute("title", raw); expect(screen.queryByTestId("kg-citation-raw-other")).toBeNull(); expect(screen.getByTestId("kg-cite-kind-raw-memory")).toHaveTextContent("Fact"); expect(screen.getByTestId("kg-citation-pending-raw-memory")).toHaveTextContent("Saved by AI"); expect(screen.getByTestId("kg-from-personal-raw-memory")).toHaveTextContent(`From your conversation on ${new Date(memory.saidAt!).getMonth() + 1}/${new Date(memory.saidAt!).getDate()}`); act(() => changeLocale()); expect(screen.getByTestId("kg-citation-raw-memory")).toBe(chip); expect(chip).toHaveAttribute("title", raw); expect(open).not.toHaveBeenCalled(); expect(jump).not.toHaveBeenCalled(); fireEvent.click(chip); expect(open).toHaveBeenCalledTimes(1); expect(open).toHaveBeenCalledWith(memory.claimId); expect(jump).not.toHaveBeenCalled(); });
it("retains expanded reasons and raw path endpoints while translating canonical channel/reason labels", () => { const open = vi.fn(); render(app({ onOpenSource: open })); const toggle = screen.getByTestId("kg-why-recall-toggle"); expect(toggle).toHaveTextContent("View memory retrieval details"); fireEvent.click(toggle); const body = screen.getByTestId("kg-why-recall-body"); const reason = screen.getByTestId("kg-recall-why-raw-memory-lead"); expect(screen.getByTestId("kg-recall-channel-raw-memory-fts")).toHaveTextContent("Full text"); expect(screen.getByTestId("kg-recall-channel-raw-memory-graph")).toHaveTextContent("Related"); expect(reason).toHaveTextContent("Lead"); const path = screen.getByTestId("kg-graph-path-raw-memory"); expect(path).toHaveTextContent("原始起点 {from} —About→ 原始终点 {to}"); expect(body).toHaveTextContent(raw); act(() => changeLocale()); expect(screen.getByTestId("kg-why-recall-body")).toBe(body); expect(screen.getByTestId("kg-recall-why-raw-memory-lead")).toBe(reason); expect(screen.getByTestId("kg-graph-path-raw-memory")).toBe(path); expect(body).toHaveTextContent(raw); expect(path).toHaveTextContent("原始起点 {from}"); expect(path).toHaveTextContent("原始终点 {to}"); expect(toggle).toHaveAttribute("aria-expanded", "true"); expect(open).not.toHaveBeenCalled(); });
it("localizes project provenance while preserving a raw sharer name", () => { const name = "组织成员原名 {name}"; render(app({ recalled: [{ ...memory, scope: "project", triState: "conflict", sharedByName: name }] })); const origin = screen.getByTestId("kg-from-project-raw-memory"); expect(origin).toHaveTextContent(name); expect(origin).toHaveTextContent("shared from personal memory"); act(() => changeLocale()); expect(screen.getByTestId("kg-from-project-raw-memory")).toBe(origin); expect(origin).toHaveTextContent(name); });


it("links organizational citations and retrieval details to organization memory", () => {
  const onOpenSource = vi.fn();
  render(app({ recalled: [{ ...memory, scope: "org", triState: "confirmed" }], cited: [memory.claimId], onOpenSource }));
  const citation = screen.getByTestId(`kg-citation-${memory.claimId}`);
  expect(citation).toHaveAttribute("href", "/brain?tab=organization&claim=raw-memory");
  expect(citation).toHaveTextContent("From organization memory");
  fireEvent.click(screen.getByTestId("kg-why-recall-toggle"));
  expect(screen.getByRole("link", { name: "View organization memory" })).toHaveAttribute("href", "/brain?tab=organization&claim=raw-memory");
  expect(onOpenSource).not.toHaveBeenCalled();
});
