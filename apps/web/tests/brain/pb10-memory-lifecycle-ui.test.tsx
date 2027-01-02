import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { knowledgeGraph, type KgClaim } from "@repo/contracts/chat-knowledge-graph";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { PersonalMemory } from "@/components/brain/personal-memory";
import { KG_BANNED_USER_FACING_WORDS } from "@/lib/knowledge-graph-view";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-pb10");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PB10 /brain 暂停记忆开关、直接忘掉无来源条目与四动作边界说明", () => {
  it("展示暂停/忘掉/删除原件/撤回分享四动作影响与备份边界，支持暂停切换与直接忘掉无来源条目，零禁用术语", async () => {
    const pScope = { kind: "personal", id: "u-me" } as const;
    const manualClaim: KgClaim = {
      id: "clm-manual-no-origin",
      scope: pScope,
      kind: "preference",
      statement: "我更喜欢先给风险清单再给排期",
      status: "accepted",
      triState: "confirmed",
      confidence: 0.95,
      createdBy: "human",
      reviewedBy: "u-me",
      supersedesClaimId: null,
      derivedFromClaimId: null,
      aboutObjectIds: [],
      supportingCount: 1,
      contradictingCount: 0,
      createdAt: "2026-12-31T02:00:00.000Z",
    };

    const personal = knowledgeGraph.getPersonalKnowledge.out.parse({
      scope: pScope,
      revision: 2,
      objects: [],
      claims: [manualClaim],
      edges: [],
      replaced: [],
    });

    let paused = false;
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(String(input), "http://localhost").pathname;
        const method = (init?.method ?? "GET").toUpperCase();
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, path, body });

        if (path === "/knowledge-graph/personal/setting" && method === "GET") {
          return jsonResponse({ paused });
        }
        if (path === "/knowledge-graph/personal/setting" && method === "PUT") {
          paused = Boolean((body as { paused?: boolean })?.paused);
          return jsonResponse({ paused });
        }
        if (path === `/knowledge-graph/personal/claims/${manualClaim.id}/forget` && method === "POST") {
          return jsonResponse({
            claimId: manualClaim.id,
            revokedSourceClaimIds: [],
            revokedSharedProjectIds: [],
          });
        }
        throw new Error(`unexpected fetch: ${method} ${path}`);
      }),
    );

    let currentPersonal = personal;
    const onChanged = vi.fn(async () => {
      currentPersonal = { ...currentPersonal, claims: [] };
      return currentPersonal;
    });

    render(
      <I18nProvider initialLocale="zh-CN">
        <PersonalMemory
          personal={personal}
          origins={[]}
          onShowSessions={() => {}}
          onChanged={onChanged}
        />
      </I18nProvider>,
    );

    const root = screen.getByTestId("brain-personal");

    // 1. 展开/查看四动作影响与备份边界说明
    const toggleGuide = screen.getByTestId("brain-memory-boundaries-toggle");
    fireEvent.click(toggleGuide);
    const boundaries = await screen.findByTestId("brain-memory-action-boundaries");
    expect(boundaries).toHaveTextContent("暂停个人记忆");
    expect(boundaries).toHaveTextContent("忘掉这条");
    expect(boundaries).toHaveTextContent("删除原消息");
    expect(boundaries).toHaveTextContent("撤回项目分享");
    expect(boundaries).toHaveTextContent("备份");

    for (const banned of KG_BANNED_USER_FACING_WORDS) {
      expect(root.textContent).not.toContain(banned);
    }

    // 2. 切换暂停个人记忆开关：暂停期间仍可在 /brain 查看已有条目
    const pauseBtn = await screen.findByTestId("brain-memory-pause-toggle");
    fireEvent.click(pauseBtn);
    await waitFor(() =>
      expect(screen.getByTestId("brain-memory-paused-banner")).toHaveTextContent("已暂停"),
    );
    expect(
      calls.some(
        (c) =>
          c.method === "PUT" &&
          c.path === "/knowledge-graph/personal/setting" &&
          (c.body as { paused: boolean }).paused === true,
      ),
    ).toBe(true);
    expect(screen.getByTestId("brain-personal-item")).toHaveTextContent("我更喜欢先给风险清单再给排期");

    // 3. 无来源手动条目（origins = []）也能直接点击「忘掉这条」
    const item = screen.getByTestId("brain-personal-item");
    fireEvent.click(within(item).getByTestId("brain-forget"));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(
      calls.some(
        (c) =>
          c.method === "POST" &&
          c.path === `/knowledge-graph/personal/claims/${manualClaim.id}/forget`,
      ),
    ).toBe(true);
  });
});
