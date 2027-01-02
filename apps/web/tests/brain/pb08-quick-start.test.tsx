import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { knowledgeGraph } from "@repo/contracts/chat-knowledge-graph";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

const activeSession = vi.hoisted(() => ({ orgId: "org-local-1", userId: "u-me" }));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: {
      currentOrgId: activeSession.orgId,
      userId: activeSession.userId,
      sessionToken: "tok-local",
    },
    identity: {
      org: { id: activeSession.orgId, name: "我的本地工作区" },
    },
  }),
}));

vi.mock("@/components/brain/about-me", () => ({ AboutMe: () => null }));
vi.mock("@/components/brain/personal-memory", () => ({ PersonalMemory: () => null }));
vi.mock("@/components/brain/consolidation-history", () => ({ ConsolidationHistory: () => null }));

import { BrainScreen } from "@/components/brain/brain-screen";

const emptyPersonal = knowledgeGraph.getPersonalKnowledge.out.parse({
  scope: { kind: "personal", id: "u-me" },
  revision: 0,
  claims: [],
  objects: [],
  edges: [],
  replaced: [],
});

const emptyOverview = knowledgeGraph.getBrainOverview.out.parse({
  threads: [],
  personalOrigins: [],
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderZh(ui: React.ReactElement) {
  return render(<I18nProvider initialLocale="zh-CN">{ui}</I18nProvider>);
}

beforeEach(() => {
  activeSession.orgId = "org-local-1";
  activeSession.userId = "u-me";
  window.localStorage.clear();
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-local");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PB08 用两段项目材料快速开始 (/brain -> 我的项目)", () => {
  it("默认停留在长期记忆页签时零项目请求；切到我的项目仅读项目容器元数据，未选项目零读取资料", async () => {
    const projects = [
      {
        id: "proj-xinghe",
        name: "星河项目",
        kind: "general",
        status: "active",
        members: [
          { userId: "u-me", displayName: "我", avatarArtifactId: null },
          { userId: "u-colleague", displayName: "林工", avatarArtifactId: null },
        ],
        readOnlyReason: null,
        tags: [],
      },
      {
        id: "proj-unselected",
        name: "未选保密项目",
        kind: "general",
        status: "active",
        members: [{ userId: "u-me", displayName: "我", avatarArtifactId: null }],
        readOnlyReason: null,
        tags: [],
      },
      {
        id: "proj-archived",
        name: "去年归档项目",
        kind: "general",
        status: "archived",
        members: [],
        readOnlyReason: "archived",
        tags: [],
      },
    ];

    const calledUrls: string[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes("/knowledge-graph/personal")) return jsonResponse(emptyPersonal);
      if (url.includes("/knowledge-graph/me/overview")) return jsonResponse(emptyOverview);
      if (url.includes("/projects?orgId=org-local-1")) return jsonResponse(projects);
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetcher);

    renderZh(<BrainScreen />);
    await screen.findByTestId("brain-tabs");
    expect(calledUrls.some((u) => u.includes("/projects"))).toBe(false);

    const myProjectsTab = screen.getByTestId("brain-tab-my-projects");
    fireEvent.mouseDown(myProjectsTab);
    fireEvent.click(myProjectsTab);

    const quickSeed = await screen.findByTestId("brief-quick-seed");
    expect(quickSeed).toBeTruthy();
    await waitFor(() =>
      expect(calledUrls.filter((u) => u.includes("/projects?orgId=org-local-1"))).toHaveLength(1),
    );
    // Zero content/thread/knowledge/project-overview reads on unselected or selected projects
    expect(
      calledUrls.filter(
        (u) =>
          u.includes("proj-unselected") ||
          u.includes("/chat/") ||
          u.includes("/knowledge-graph/projects/") ||
          (u.includes("/projects/") && u.includes("/overview")),
      ),
    ).toHaveLength(0);

    // Read-only archived project is disclosed as read-only and never auto-selected
    expect(screen.getByTestId("brief-readonly-projects")).toHaveTextContent("去年归档项目");
  });

  it("选中空项目时显式提示下一步，且预览后点取消零服务端写入", async () => {
    const projects = [
      {
        id: "proj-xinghe",
        name: "星河项目",
        kind: "general",
        status: "active",
        members: [
          { userId: "u-me", displayName: "我", avatarArtifactId: null },
          { userId: "u-zhang", displayName: "张顾问", avatarArtifactId: null },
        ],
        readOnlyReason: null,
        tags: [],
      },
      {
        id: "proj-shanmu",
        name: "杉木项目",
        kind: "general",
        status: "active",
        members: [
          { userId: "u-me", displayName: "我", avatarArtifactId: null },
          { userId: "u-li", displayName: "李研究员", avatarArtifactId: null },
        ],
        readOnlyReason: null,
        tags: [],
      },
    ];

    const writeCalls: Array<{ method: string; url: string }> = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (method !== "GET") writeCalls.push({ method, url });
      if (url.includes("/knowledge-graph/personal")) return jsonResponse(emptyPersonal);
      if (url.includes("/knowledge-graph/me/overview")) return jsonResponse(emptyOverview);
      if (url.includes("/projects?orgId=org-local-1")) return jsonResponse(projects);
      throw new Error(`unexpected request: ${method} ${url}`);
    });
    vi.stubGlobal("fetch", fetcher);

    renderZh(<BrainScreen initialTab="my-projects" />);
    await screen.findByTestId("brief-quick-seed");

    // Auto-selects or lets user pick the two writable projects; empty project shows next-step guidance
    const nextStep0 = await screen.findByTestId("brief-empty-project-next-step-0");
    expect(nextStep0).toHaveTextContent("还没有已记下的对话或纪要");
    expect(screen.getByTestId("brief-empty-project-next-step-1")).toHaveTextContent("还没有已记下的对话或纪要");

    fireEvent.change(screen.getByTestId("brief-quick-seed-note-0"), {
      target: { value: "星河周二客户确认：验收改到周四 15:00–16:00，由我主持。" },
    });
    fireEvent.change(screen.getByTestId("brief-quick-seed-note-1"), {
      target: { value: "杉木访谈安排：周四 15:30–16:30 的受访者访谈由我主持。" },
    });

    fireEvent.click(screen.getByTestId("brief-quick-seed-preview-btn"));
    const preview = await screen.findByTestId("brief-quick-seed-preview");
    expect(preview).toHaveTextContent("星河项目");
    expect(preview).toHaveTextContent("杉木项目");
    expect(preview).toHaveTextContent("张顾问");
    expect(preview).toHaveTextContent("李研究员");
    expect(screen.getAllByTestId("brief-quick-seed-visibility-warning")[0]).toHaveTextContent(
      "写入目标项目后，该项目成员可能看到此纪要",
    );
    // Preview step itself performs 0 writes
    expect(writeCalls).toHaveLength(0);

    // Cancel from preview performs 0 writes and clears drafts
    fireEvent.click(screen.getByTestId("brief-quick-seed-cancel-btn"));
    expect(screen.queryByTestId("brief-quick-seed-preview")).toBeNull();
    expect(writeCalls).toHaveLength(0);
    expect((screen.getByTestId("brief-quick-seed-note-0") as HTMLTextAreaElement).value).toBe("");
  });

  it("支持在空工作区当场新建两个项目、预览确认后分别写入对应项目对话并返回直达链接", async () => {
    const currentProjects: Array<{
      id: string;
      name: string;
      kind: "general";
      status: "active";
      members: Array<{ userId: string; displayName: string; avatarArtifactId: null }>;
      readOnlyReason: null;
      tags: string[];
    }> = [];
    const postedMessages: Array<{ threadId: string; text: string; agentId: string }> = [];
    const createdThreads: Array<{ threadId: string; projectId: string | null; title: string | null }> = [];

    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      if (url.includes("/knowledge-graph/personal")) return jsonResponse(emptyPersonal);
      if (url.includes("/knowledge-graph/me/overview")) return jsonResponse(emptyOverview);
      if (method === "GET" && url.includes("/projects?orgId=org-local-1")) {
        return jsonResponse([...currentProjects]);
      }
      if (method === "POST" && url.endsWith("/projects")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { name: string; kind: "general" };
        const id = `proj-created-${currentProjects.length + 1}`;
        currentProjects.push({
          id,
          name: body.name,
          kind: "general",
          status: "active",
          members: [{ userId: "u-me", displayName: "我", avatarArtifactId: null }],
          readOnlyReason: null,
          tags: [],
        });
        return jsonResponse({
          id,
          kind: "general",
          status: "active",
          provenanceEventId: `prov-${currentProjects.length}`,
        }, 201);
      }
      if (method === "POST" && url.endsWith("/chat/threads/mutate")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          projectId: string | null;
          title: string | null;
        };
        const threadId = `thr-seed-${createdThreads.length + 1}`;
        createdThreads.push({ threadId, projectId: body.projectId, title: body.title });
        return jsonResponse({
          threadId,
          version: 1,
          auditEventId: `aud-${createdThreads.length}`,
          impactScope: null,
        });
      }
      if (method === "GET" && url.includes("/chat/threads/") && url.includes("/agents")) {
        // Real apps/api returns empty thread roster on freshly created project thread
        return jsonResponse({
          agents: [],
          presentCount: 0,
          rosterCount: 0,
          marketEntry: null,
          rosterVersion: 0,
        });
      }
      if (method === "GET" && url.includes("/agents/directory")) {
        return jsonResponse({
          items: [
            {
              agentId: "agent-default",
              versionId: "ver-default",
              name: "WorkspaceX",
              initials: "WX",
              roleLabel: "通用助手",
              avatar: null,
              roleCategory: "general",
              tags: [],
              catalogSource: "org",
              workflows: [],
              readiness: "ready",
            },
          ],
        });
      }
      if (method === "POST" && url.includes("/messages")) {
        const m = /\/chat\/threads\/([^/]+)\/messages/.exec(url);
        const threadId = decodeURIComponent(m?.[1] ?? "");
        const body = JSON.parse(String(init?.body ?? "{}")) as { text: string; agentId: string; clientMessageId: string };
        postedMessages.push({ threadId, text: body.text, agentId: body.agentId });
        return jsonResponse({
          message: {
            id: `msg-${postedMessages.length}`,
            authorKind: "human",
            authorId: "u-me",
            agentId: body.agentId,
            text: body.text,
            clientMessageId: body.clientMessageId,
            agentRunId: `run-${postedMessages.length}`,
            replyToMessageId: null,
            createdAt: "2026-12-31T01:00:00.000Z",
          },
          agentRunId: `run-${postedMessages.length}`,
          runStatus: "queued",
        }, 201);
      }
      throw new Error(`unexpected request: ${method} ${url}`);
    });
    vi.stubGlobal("fetch", fetcher);

    renderZh(<BrainScreen initialTab="my-projects" />);
    await screen.findByTestId("brief-no-projects-banner");

    // Cancel project creation writes nothing
    fireEvent.click(screen.getByTestId("brief-quick-seed-create-toggle-0"));
    fireEvent.change(screen.getByTestId("brief-quick-seed-create-name-0"), { target: { value: "临时取消名" } });
    fireEvent.click(screen.getByTestId("brief-quick-seed-create-cancel-0"));
    expect(currentProjects).toHaveLength(0);

    // Create project 1 ("星河") and project 2 ("杉木")
    fireEvent.click(screen.getByTestId("brief-quick-seed-create-toggle-0"));
    fireEvent.change(screen.getByTestId("brief-quick-seed-create-name-0"), { target: { value: "星河" } });
    fireEvent.click(screen.getByTestId("brief-quick-seed-create-submit-0"));
    await waitFor(() => expect(currentProjects).toHaveLength(1));

    fireEvent.click(screen.getByTestId("brief-quick-seed-create-toggle-1"));
    fireEvent.change(screen.getByTestId("brief-quick-seed-create-name-1"), { target: { value: "杉木" } });
    fireEvent.click(screen.getByTestId("brief-quick-seed-create-submit-1"));
    await waitFor(() => expect(currentProjects).toHaveLength(2));

    fireEvent.change(screen.getByTestId("brief-quick-seed-title-0"), { target: { value: "星河周会纪要" } });
    fireEvent.change(screen.getByTestId("brief-quick-seed-note-0"), {
      target: { value: "周二客户确认：星河验收改到周四 15:00–16:00，由我主持。" },
    });
    fireEvent.change(screen.getByTestId("brief-quick-seed-title-1"), { target: { value: "杉木访谈纪要" } });
    fireEvent.change(screen.getByTestId("brief-quick-seed-note-1"), {
      target: { value: "杉木周四 15:30–16:30 访谈由我主持，受访者尚未确认改期。" },
    });

    fireEvent.click(screen.getByTestId("brief-quick-seed-preview-btn"));
    await screen.findByTestId("brief-quick-seed-preview");
    fireEvent.click(screen.getByTestId("brief-quick-seed-confirm-btn"));

    const receipts = await screen.findByTestId("brief-quick-seed-receipts");
    expect(createdThreads).toEqual([
      { threadId: "thr-seed-1", projectId: "proj-created-1", title: "星河周会纪要" },
      { threadId: "thr-seed-2", projectId: "proj-created-2", title: "杉木访谈纪要" },
    ]);
    expect(postedMessages).toEqual([
      {
        threadId: "thr-seed-1",
        text: "周二客户确认：星河验收改到周四 15:00–16:00，由我主持。",
        agentId: "agent-default",
      },
      {
        threadId: "thr-seed-2",
        text: "杉木周四 15:30–16:30 访谈由我主持，受访者尚未确认改期。",
        agentId: "agent-default",
      },
    ]);
    const links = within(receipts).getAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/chat/thr-seed-1?projectId=proj-created-1");
    expect(links[1]).toHaveAttribute("href", "/chat/thr-seed-2?projectId=proj-created-2");
  });

  it("切换组织时立即清空上一组织的已选项目、纪要草稿与预览态（I-PB-1）", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/knowledge-graph/personal")) return jsonResponse(emptyPersonal);
      if (url.includes("/knowledge-graph/me/overview")) return jsonResponse(emptyOverview);
      if (url.includes("/projects?orgId=org-local-1")) {
        return jsonResponse([
          {
            id: "proj-org1",
            name: "组织一项目",
            kind: "general",
            status: "active",
            members: [],
            readOnlyReason: null,
            tags: [],
          },
        ]);
      }
      if (url.includes("/projects?orgId=org-local-2")) {
        return jsonResponse([
          {
            id: "proj-org2",
            name: "组织二项目",
            kind: "general",
            status: "active",
            members: [],
            readOnlyReason: null,
            tags: [],
          },
        ]);
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetcher);

    const view = renderZh(<BrainScreen initialTab="my-projects" />);
    await screen.findByTestId("brief-quick-seed");
    await waitFor(() => expect(screen.getByTestId("brief-quick-seed-select-0")).toHaveTextContent("组织一项目"));

    fireEvent.change(screen.getByTestId("brief-quick-seed-note-0"), {
      target: { value: "组织一的机密纪要不得在切到组织二后残留" },
    });
    fireEvent.click(screen.getByTestId("brief-quick-seed-preview-btn"));
    await screen.findByTestId("brief-quick-seed-preview");

    activeSession.orgId = "org-local-2";
    view.rerender(<I18nProvider initialLocale="zh-CN"><BrainScreen initialTab="my-projects" /></I18nProvider>);

    await waitFor(() => expect(screen.queryByTestId("brief-quick-seed-preview")).toBeNull());
    await waitFor(() => expect(screen.getByTestId("brief-quick-seed-select-0")).toHaveTextContent("组织二项目"));
    expect((screen.getByTestId("brief-quick-seed-note-0") as HTMLTextAreaElement).value).toBe("");
    expect(screen.queryByText(/组织一的机密纪要/)).toBeNull();
  });
});
