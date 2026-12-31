import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { knowledgeGraph, type KgClaim } from "@repo/contracts/chat-knowledge-graph";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { AboutMe } from "@/components/brain/about-me";
import { ExtractionFeedbackChip } from "@/components/chat/knowledge/extraction-feedback-chip";
import { publishKnowledgeSnapshot } from "@/lib/knowledge-graph-events";
import { KG_BANNED_USER_FACING_WORDS } from "@/lib/knowledge-graph-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-pb09");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  publishKnowledgeSnapshot(null);
});

describe("PB09 聊天与关于我一句话维护个人档案", () => {
  it("聊天消息下方反馈条：展示原话摘录、支持一键确认与一句话纠正（同步更新个人空间与会话记忆）", async () => {
    const threadId = "thr-pb09-chat";
    const messageId = "msg-pb09-1";
    const claimId = "clm-session-goal-1";
    const personalId = "clm-personal-goal-1";
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input), "http://localhost").pathname;
        const method = (init?.method ?? "GET").toUpperCase();
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, path, body });

        if (path === `/knowledge-graph/threads/${threadId}/messages/${messageId}/extraction`) {
          return jsonResponse(
            knowledgeGraph.getMessageExtraction.out.parse({
              status: "written",
              claims: [
                {
                  claimId,
                  statement: "我的目标是本季度优先保住客户验收",
                  kind: "goal",
                  personalCopyClaimId: personalId,
                  excerpt: "这季度我先保住已约定的客户验收，别在周报提别的项目",
                  triState: "pending",
                },
              ],
            }),
          );
        }
        if (path === `/knowledge-graph/threads/${threadId}` && method === "GET") {
          return jsonResponse(
            knowledgeGraph.getThreadKnowledge.out.parse({
              scope: { kind: "chat_session", id: threadId },
              revision: 3,
              objects: [],
              claims: [],
              edges: [],
              ingestion: { queued: 0, running: 0, failed: 0, failures: [] },
              canEdit: true,
              canPromote: true,
              visibility: "owner_only",
              extractionActive: true,
            }),
          );
        }
        if (path.startsWith("/knowledge-graph/personal/claims/") && path.endsWith("/revise") && method === "POST") {
          return jsonResponse({ claimId: `${personalId}-confirmed` });
        }
        if (path === `/knowledge-graph/threads/${threadId}/actions` && method === "POST") {
          return jsonResponse({ revision: 4, actionId: "act-pb09-1" });
        }
        throw new Error(`unexpected fetch: ${method} ${path}`);
      }),
    );

    publishKnowledgeSnapshot({ threadId, canEdit: true, revision: 3 });

    render(
      <I18nProvider initialLocale="zh-CN">
        <ExtractionFeedbackChip threadId={threadId} messageId={messageId} />
      </I18nProvider>,
    );

    const excerptNode = await screen.findByTestId(`kg-extraction-excerpt-${claimId}`);
    expect(excerptNode).toHaveTextContent("这季度我先保住已约定的客户验收");

    // 1. 一键确认
    fireEvent.click(screen.getByTestId(`kg-extraction-confirm-${claimId}`));
    await waitFor(() =>
      expect(screen.getByTestId(`kg-extraction-confirmed-${claimId}`)).toHaveTextContent("你确认过"),
    );
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.path === `/knowledge-graph/personal/claims/${personalId}/revise` &&
          (c.body as { statement: string }).statement === "我的目标是本季度优先保住客户验收",
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.path === `/knowledge-graph/threads/${threadId}/actions` &&
          (c.body as { action: { type: string } }).action.type === "confirmClaim",
      ),
    ).toBe(true);

    // 2. 一句话纠正
    fireEvent.click(screen.getByTestId(`kg-extraction-correct-${claimId}`));
    const input = screen.getByTestId(`kg-extraction-correct-input-${claimId}`);
    fireEvent.change(input, {
      target: { value: "我的目标是本季度优先保证已约定的客户验收，不在客户周报里提其他项目" },
    });
    fireEvent.click(screen.getByTestId(`kg-extraction-correct-save-${claimId}`));

    await waitFor(() =>
      expect(screen.getByTestId(`kg-extraction-line-${claimId}`)).toHaveTextContent(
        "我的目标是本季度优先保证已约定的客户…",
      ),
    );
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.path === `/knowledge-graph/personal/claims/${personalId}-confirmed/revise` &&
          (c.body as { statement: string }).statement ===
            "我的目标是本季度优先保证已约定的客户验收，不在客户周报里提其他项目",
      ),
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.path === `/knowledge-graph/threads/${threadId}/actions` &&
          (c.body as { action: { type: string; statement?: string } }).action.type === "reviseClaim",
      ),
    ).toBe(true);
  });

  it("关于我面板：按需查看原话摘录、一键确认 AI 记下的约束/偏好，且零禁用内部术语", async () => {
    const pScope = { kind: "personal", id: "u-me" } as const;
    const constraintClaim: KgClaim = {
      id: "c-identity-1",
      scope: pScope,
      kind: "fact",
      statement: "我不能在客户周报里提其他项目",
      status: "proposed",
      triState: "pending",
      confidence: 0.9,
      createdBy: "model",
      reviewedBy: null,
      supersedesClaimId: null,
      derivedFromClaimId: "src-c-1",
      aboutObjectIds: [],
      supportingCount: 1,
      contradictingCount: 0,
      createdAt: "2026-12-31T01:00:00.000Z",
    };
    const personal = knowledgeGraph.getPersonalKnowledge.out.parse({
      scope: pScope,
      revision: 1,
      objects: [],
      claims: [constraintClaim],
      edges: [],
      replaced: [],
    });

    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input), "http://localhost").pathname;
        const method = (init?.method ?? "GET").toUpperCase();
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, path, body });
        if (path === "/knowledge-graph/briefing") return jsonResponse({ dismissed: false, items: [] });
        if (path === "/knowledge-graph/claims/c-identity-1/sources") {
          return jsonResponse(
            knowledgeGraph.getClaimSources.out.parse({
              claim: constraintClaim,
              evidence: [
                {
                  segmentId: "seg-orig-1",
                  sourceKind: "chat_message",
                  sourceRef: "msg-orig-1",
                  stance: "supporting",
                  excerpt: "本季度先保证已约定的客户验收。不要在客户周报里提其他项目。",
                  locator: null,
                  revoked: false,
                },
              ],
              provenance: [],
            }),
          );
        }
        if (path === "/knowledge-graph/personal/claims/c-identity-1/revise" && method === "POST") {
          return jsonResponse({ claimId: "c-identity-1-confirmed" });
        }
        throw new Error(`unexpected fetch: ${method} ${path}`);
      }),
    );

    const onChanged = vi.fn(async () => personal);
    render(
      <I18nProvider initialLocale="zh-CN">
        <AboutMe personal={personal} origins={[]} onChanged={onChanged} />
      </I18nProvider>,
    );

    const root = screen.getByTestId("about-me");
    for (const banned of KG_BANNED_USER_FACING_WORDS) {
      expect(root.textContent).not.toContain(banned);
    }

    const item = within(screen.getByTestId("about-me-group-identity")).getAllByTestId("about-me-item")[0]!;
    fireEvent.click(within(item).getByTestId("about-me-quote-toggle"));
    await waitFor(() =>
      expect(within(item).getByTestId("about-me-quote")).toHaveTextContent("不要在客户周报里提其他项目"),
    );

    fireEvent.click(within(item).getByTestId("about-me-confirm"));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(calls.find((c) => c.path.endsWith("/revise"))).toEqual({
      method: "POST",
      path: "/knowledge-graph/personal/claims/c-identity-1/revise",
      body: { statement: "我不能在客户周报里提其他项目" },
    });
  });
});
