/**
 * 项目中枢 B2-S2 —— Studio 从项目页带 `?projectId=` 进来时，新建的资源归到该项目。
 * 以访谈 Studio 为证：`/itv?create=1&projectId=p1` ⇒ 顶部有「返回项目」面包屑链回项目的用户洞察子页；
 * 新建弹窗显示「本项目访谈」；提交时 `POST /interviews/digital` 的 scope 是 `{kind:"project", projectId}`
 * （访谈表自带 project_id，不走链接表）；创建后进入 访谈设计 页仍带 `?projectId=`。只 mock 网络边界与路由。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setGuestModeActive } from "@/lib/onboarding/user-journey";
import { createGuestInterview, listGuestInterviews } from "@/lib/guest-workspace-store";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push, replace: vi.fn() }), usePathname: () => "/itv" }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { currentOrgId: "org-1" } }),
  useOptionalSession: () => ({ session: { currentOrgId: "org-1", sessionToken: "tok" } }),
}));

import { InterviewStudioHome } from "@/components/itv/interview-studio-home";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("B2-S2 访谈 Studio 带 ?projectId= 新建 ⇒ 访谈归到项目", () => {
  beforeEach(() => {
    push.mockReset();
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      if (url.pathname === "/interviews/digital" && (init?.method ?? "GET") === "GET") return json({ items: [] });
      if (url.pathname === "/interviews/digital/name-suggestions" && init?.method === "POST") {
        return json({ names: ["采购审批", "供应商筛选", "决策人访谈"] });
      }
      if (url.pathname === "/interviews/digital" && init?.method === "POST") return json({ interviewId: "itv-new" });
      if (url.pathname === "/interviews/digital/itv-new/studio" && init?.method === "PUT") return json({version:1,data:JSON.parse(String(init.body)).data});
      throw new Error(`unexpected fetch ${url.pathname}`);
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends only the scoped topic for naming and does not create a draft on selection", async () => {
    render(<InterviewStudioHome initialCreateOpen projectId="p1" />);
    fireEvent.change(screen.getByTestId("goal"), { target: { value: "采购决策由谁批准？" } });
    fireEvent.change(screen.getByTestId("itv-create-name"), { target: { value: "内部代号" } });
    fireEvent.click(screen.getByTestId("ai-name"));
    fireEvent.click(await screen.findByTestId("name-option-2"));
    expect(screen.getByTestId("itv-create-name")).toHaveValue("决策人访谈");
    const writes = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST");
    expect(writes).toHaveLength(1);
    expect(String(writes[0]![0])).toContain("/interviews/digital/name-suggestions");
    expect(JSON.parse(String(writes[0]![1]?.body))).toEqual({
      topic: "采购决策由谁批准？", projectId: "p1", locale: "zh-CN",
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("面包屑回项目、scope 是 project、创建后 setup 页续上 projectId", async () => {
    render(<InterviewStudioHome initialCreateOpen projectId="p1" />);
    expect(screen.getByTestId("project-breadcrumb-back")).toHaveAttribute("href", "/projects/p1?tab=research&sub=itv");
    expect(await screen.findByTestId("itv-create-scope")).toHaveTextContent("本项目访谈");
    fireEvent.change(screen.getByTestId("itv-create-name"), { target: { value: "并网周期访谈" } });
    fireEvent.change(screen.getByTestId("goal"),{target:{value:"比较采购决策链"}}); fireEvent.click(screen.getByTestId("to-sim-people"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/itv/itv-new/setup?projectId=p1"));
    const post = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === "POST")!;
    const body = JSON.parse(String(post[1]!.body));
    expect(body.scope).toEqual({ kind: "project", projectId: "p1", researchProjectId: null });
    expect(body.name).toBe("并网周期访谈");
  });

  it("shows readable failure, preserves inputs and retries the same idempotent request", async () => {
    setGuestModeActive(true);
    const original = vi.mocked(fetch).getMockImplementation()!;
    let unavailable = true;
    vi.mocked(fetch).mockImplementation(async (input, init) => init?.method === "POST" && unavailable
      ? json({ reasonCode: "DEPENDENCY_UNAVAILABLE" }, 503) : original(input, init));
    render(<InterviewStudioHome initialCreateOpen />);
    fireEvent.change(await screen.findByTestId("itv-create-name"), {target:{value:"恢复测试"}});
    fireEvent.change(screen.getByTestId("goal"),{target:{value:"比较采购决策链"}}); fireEvent.click(screen.getByTestId("to-sim-people"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("服务暂时不可用");
    expect(listGuestInterviews()).toHaveLength(0);
    expect(alert).not.toHaveTextContent("DEPENDENCY_UNAVAILABLE");
    expect(screen.getByTestId("itv-create-name")).toHaveValue("恢复测试");
    expect(screen.getByTestId("to-sim-people")).toBeEnabled();
    unavailable = false; fireEvent.change(screen.getByTestId("goal"),{target:{value:"比较采购决策链"}}); fireEvent.click(screen.getByTestId("to-sim-people"));
    await waitFor(()=>expect(push).toHaveBeenCalledWith("/itv/itv-new/setup"));
    const posts = vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method === "POST").map(([,init])=>JSON.parse(String(init!.body)));
    expect(posts).toHaveLength(2); expect(posts[0].requestId).toBe(posts[1].requestId);
  });

  it("keeps a signed-in topic out of guest storage after a project access denial", async () => {
    setGuestModeActive(true);
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      init?.method === "POST" ? json({ reasonCode: "NO_INTERVIEW_ACCESS" }, 403) : original(input, init));
    render(<InterviewStudioHome initialCreateOpen projectId="p1" />);
    fireEvent.change(screen.getByTestId("goal"), { target: { value: "采购方案。项目讨论" } });
    fireEvent.click(screen.getByTestId("to-real-people"));
    await screen.findByRole("alert");
    expect(listGuestInterviews()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("itv-create-name")).toHaveValue("采购方案");
  });

  it("does not substitute guest history when signed-in history fails on a guest-capable route", async () => {
    setGuestModeActive(true);
    createGuestInterview({ name: "本机访客访谈" });
    vi.mocked(fetch).mockResolvedValueOnce(json({ reasonCode: "DEPENDENCY_UNAVAILABLE" }, 503));
    render(<InterviewStudioHome />);
    expect(await screen.findByTestId("itv-history-error")).toBeVisible();
    expect(screen.queryByText("本机访客访谈")).toBeNull();
  });

  it("没有 projectId ⇒ 仍是独立访谈，没有面包屑", async () => {
    render(<InterviewStudioHome initialCreateOpen />);
    expect(screen.queryByTestId("project-breadcrumb")).toBeNull();
    expect(await screen.findByTestId("itv-create-scope")).toHaveTextContent("独立访谈");
  });
});
