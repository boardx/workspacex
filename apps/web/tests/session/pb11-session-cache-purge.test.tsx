import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  SESSION_COMMIT_STORAGE_KEY,
  SESSION_STORAGE_KEY,
  SessionProvider,
  useSession,
} from "@/components/session/session-provider";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { seedComposerDraft, useComposerDraft } from "@/lib/chat-workbench/use-composer-draft";
import { chatPrivacyEpoch, observeChatPrivacy } from "@/lib/chat/history-privacy";

function Probe() {
  const session = useSession();
  const draftA = useComposerDraft({
    orgId: "org-alpha",
    userId: "u-owner",
    projectId: null,
    threadId: "thr-private-a",
  });
  return (
    <div>
      <div data-testid="probe-status">{session.status}</div>
      <div data-testid="probe-org">{session.session?.currentOrgId ?? "none"}</div>
      <div data-testid="probe-draft-a">{draftA.text}</div>
      <button
        type="button"
        data-testid="btn-switch-org"
        onClick={() => void session.switchOrganization("org-beta")}
      >
        切组织
      </button>
      <button
        type="button"
        data-testid="btn-logout"
        onClick={() => void session.logout()}
      >
        退出
      </button>
    </div>
  );
}

describe("PB11 切换组织或退出账号后清空会话、草稿与大脑客户端缓存", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    Object.defineProperty(window.navigator, "locks", {
      value: {
        request: (_name: string, op: () => unknown) => Promise.resolve().then(op),
      },
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = origFetch;
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("客户端切换组织（无整页刷新）与退出登录时，立即清空草稿、运行队列、隐私代际及大脑缓存，保留组织切换落地提示", async () => {
    const expiresAt = new Date(Date.now() + 3600_000).toISOString();
    window.localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        revision: "rev-1",
        userId: "u-owner",
        orgs: ["org-alpha", "org-beta"],
        currentOrgId: "org-alpha",
        expiresAt,
      }),
    );
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-cloud-pb11");
    window.localStorage.setItem(SESSION_COMMIT_STORAGE_KEY, "rev-1");

    // 预置原组织下的草稿、运行队列、隐私代际与大脑/备会客户端缓存
    seedComposerDraft(
      { orgId: "org-alpha", userId: "u-owner", projectId: null, threadId: "thr-private-a" },
      "私密暗语-青鸾七号草稿",
    );
    window.sessionStorage.setItem(
      'workbench-queued-replies:["org-alpha","u-owner",null]',
      JSON.stringify({ "thr-private-a": [{ id: "q1", text: "私密暗语-青鸾七号排队" }] }),
    );
    window.sessionStorage.setItem("wsx.brain.personal-cache", '{"secret":"青鸾七号"}');
    window.sessionStorage.setItem("wsx.personal-brief.cache", '{"secret":"青鸾七号"}');
    window.sessionStorage.setItem(
      "wsx.org-switch.landing",
      JSON.stringify({ toLabel: "Beta 组织", runsLeftBehind: 0, fromLabel: "Alpha 组织" }),
    );
    window.localStorage.setItem("wsx.personal-brief.selected-projects", '["proj-alpha"]');
    observeChatPrivacy("thr-private-a", "tok-cloud-pb11", 5);
    expect(chatPrivacyEpoch("thr-private-a", "tok-cloud-pb11")).toBe(5);

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/identity/organizations/switch") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            userId: "u-owner",
            displayName: "测试负责人",
            email: "owner@example.com",
            avatarUrl: null,
            org: { id: "org-beta", name: "Beta 组织", kind: "organization" },
            orgRole: "admin",
            teamId: null,
            sessionOrgId: "org-beta",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/identity/me")) {
        const isBeta = url.includes("org-beta");
        return new Response(
          JSON.stringify({
            userId: "u-owner",
            displayName: "测试负责人",
            email: "owner@example.com",
            avatarUrl: null,
            org: {
              id: isBeta ? "org-beta" : "org-alpha",
              name: isBeta ? "Beta 组织" : "Alpha 组织",
              kind: "organization",
            },
            orgRole: "admin",
            teamId: null,
            sessionOrgId: isBeta ? "org-beta" : "org-alpha",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    render(
      <SessionProvider>
        <Probe />
      </SessionProvider>,
    );

    await waitFor(() => expect(screen.getByTestId("probe-status").textContent).toBe("authenticated"));
    expect(screen.getByTestId("probe-org").textContent).toBe("org-alpha");

    // 1. 触发无整页刷新的组织切换
    fireEvent.click(screen.getByTestId("btn-switch-org"));
    await waitFor(() => expect(screen.getByTestId("probe-org").textContent).toBe("org-beta"));

    // 原组织的草稿、运行队列、隐私代际、大脑与备会缓存必须被彻底清空
    expect(chatPrivacyEpoch("thr-private-a", "tok-cloud-pb11")).toBeUndefined();
    expect(
      window.sessionStorage.getItem('workbench-draft:["org-alpha","u-owner",null,"thr-private-a"]'),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem('workbench-queued-replies:["org-alpha","u-owner",null]'),
    ).toBeNull();
    expect(window.sessionStorage.getItem("wsx.brain.personal-cache")).toBeNull();
    expect(window.sessionStorage.getItem("wsx.personal-brief.cache")).toBeNull();
    // 一次性组织切换落地提示不得被误删
    expect(window.sessionStorage.getItem("wsx.org-switch.landing")).not.toBeNull();

    // 2. 在新组织写入新缓存后退出登录：全部会话作用域缓存再次清空
    seedComposerDraft(
      { orgId: "org-beta", userId: "u-owner", projectId: null, threadId: "thr-private-b" },
      "Beta 组织未发草稿",
    );
    observeChatPrivacy("thr-private-b", "tok-cloud-pb11", 2);
    fireEvent.click(screen.getByTestId("btn-logout"));
    await waitFor(() => expect(screen.getByTestId("probe-status").textContent).toBe("anonymous"));

    expect(chatPrivacyEpoch("thr-private-b", "tok-cloud-pb11")).toBeUndefined();
    expect(
      window.sessionStorage.getItem('workbench-draft:["org-beta","u-owner",null,"thr-private-b"]'),
    ).toBeNull();
    expect(window.localStorage.getItem("wsx.personal-brief.selected-projects")).toBeNull();
  });
});
