import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  GUEST_LOCAL_IDENTITY,
  GUEST_OPEN_ROUTE_PREFIXES,
  isGuestAllowedPath,
  setGuestModeActive,
} from "@/lib/onboarding/user-journey";
import { COPILOTKIT_V2_SELECTED_AGENT_HEADER } from "@/lib/copilotkit-v2-agent-header";
import {
  CopilotKitV2AgentSelectionProvider,
  useOptionalCopilotKitV2AgentSelection,
} from "@/lib/copilotkit-v2-agent-selection";
import { I18nProvider } from "@/lib/i18n/provider";
import {
  GuestSessionProvider,
  useOptionalSession,
  useSession,
} from "@/components/session/session-provider";

const navMocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
}));

const capabilityMocks = vi.hoisted(() => ({
  listCapabilities: vi.fn(),
}));

const inspectorCapture = vi.hoisted(() => ({
  latestRoster: null as null | {
    readonly candidates: ReadonlyArray<{ id: string; name: string }>;
    readonly candidatesError: string | null;
    readonly canMutate: boolean;
    readonly roster: { readonly agents: ReadonlyArray<{ id: string; name: string }> } | null;
    readonly onAdd: (id: string) => void;
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: navMocks.push, replace: navMocks.replace }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

// Mock AppShell so when outer session is anonymous on a guest-allowed path, it mounts real GuestSessionProvider
// (mirroring SessionAppShell in components/shell/app-shell.tsx without needing full layout chrome mocks).
vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children, left }: { children: React.ReactNode; left?: React.ReactNode }) => {
    const outer = useOptionalSession();
    if (!outer?.session && isGuestAllowedPath(window.location.pathname)) {
      return (
        <GuestSessionProvider identity={GUEST_LOCAL_IDENTITY}>
          <div data-testid="guest-app-shell">
            {left}
            {children}
          </div>
        </GuestSessionProvider>
      );
    }
    return (
      <div data-testid="authed-app-shell">
        {left}
        {children}
      </div>
    );
  },
}));

vi.mock("@/components/admin/admin-nav", () => ({
  AdminNav: () => <nav data-testid="mock-admin-nav" />,
}));

vi.mock("@/components/admin/platform-ai-catalog", () => ({
  PlatformCatalogScope: ({
    orgId,
    token,
    kind,
  }: {
    orgId: string;
    token: string;
    kind: string;
  }) => (
    <div
      data-testid="platform-catalog-scope"
      data-org-id={orgId}
      data-token={token}
      data-kind={kind}
    />
  ),
}));

vi.mock("@/components/skill/skill-catalog-live", () => ({
  SkillCatalogLive: () => {
    const { session, identity } = useSession();
    return (
      <div
        data-testid="skill-catalog-live-probe"
        data-org-id={session?.currentOrgId ?? ""}
        data-token={session?.sessionToken ?? ""}
        data-role={identity?.orgRole ?? ""}
      />
    );
  },
}));

vi.mock("@/components/agent/agent-directory-workspace", () => ({
  AgentDirectoryWorkspace: () => {
    const { session, identity } = useSession();
    return (
      <div
        data-testid="agent-directory-probe"
        data-org-id={session?.currentOrgId ?? ""}
        data-token={session?.sessionToken ?? ""}
        data-role={identity?.orgRole ?? ""}
      />
    );
  },
}));

vi.mock("@/components/admin/capability-catalog-screen", () => ({
  CapabilityCatalogScreen: () => <div data-testid="capability-catalog-probe" />,
}));

vi.mock("@/components/admin/public-ai-catalog", () => ({
  PublicAiCatalog: () => <div data-testid="public-ai-catalog-probe" />,
}));

vi.mock("@/components/skill/work-skill-catalog", () => ({
  WorkSkillCatalog: () => <div data-testid="work-skill-catalog-probe" />,
}));

vi.mock("@/lib/live-capabilities", () => ({
  listCapabilities: (...args: unknown[]) => capabilityMocks.listCapabilities(...args),
}));

vi.mock("@/components/chat/copilotkit-v2-panel", () => ({
  CopilotKitV2Panel: () => {
    const sel = useOptionalCopilotKitV2AgentSelection();
    return (
      <div
        data-testid="mock-copilotkit-v2-panel"
        data-selected-agent={sel?.selectedAgentId ?? ""}
      />
    );
  },
}));

vi.mock("@/components/chat/chat-task-inspector", () => ({
  ChatTaskInspector: (props: { roster?: typeof inspectorCapture.latestRoster }) => {
    inspectorCapture.latestRoster = props.roster ?? null;
    return (
      <div
        data-testid="mock-chat-task-inspector"
        data-candidate-count={props.roster?.candidates.length ?? 0}
      />
    );
  },
}));

vi.mock("@/components/shell/local-model-manager-button", () => ({
  LocalModelManagerButton: () => <div data-testid="mock-local-model-btn" />,
}));

vi.mock("@/components/chat/chat-runtime-route-badge", () => ({
  ChatRuntimeRouteBadge: () => <div data-testid="mock-route-badge" />,
}));

vi.mock("@/components/research-studio/research-intake", () => ({
  ResearchIntake: () => {
    const s = useOptionalSession();
    return (
      <div
        data-testid="research-intake-session-probe"
        data-token={s?.session?.sessionToken ?? ""}
        data-org={s?.session?.currentOrgId ?? ""}
      />
    );
  },
}));

vi.mock("@/components/research-studio/guided-research-live", () => ({
  GuidedResearchLive: ({ sessionId }: { sessionId: string }) => {
    const s = useOptionalSession();
    return (
      <div
        data-testid="research-live-session-probe"
        data-session-id={sessionId}
        data-token={s?.session?.sessionToken ?? ""}
        data-org={s?.session?.currentOrgId ?? ""}
      />
    );
  },
}));

vi.mock("@/lib/guided-research-api", () => ({
  getGuidedResearchSession: vi.fn(async () => ({ title: "本地深度研究" })),
}));

import { OrganizationAiCatalog } from "@/components/admin/organization-ai-catalog";
import { CopilotKitV2Shell } from "@/components/chat/copilotkit-v2-shell";
import { ResearchNewRoute } from "@/components/research-studio/research-new-route";
import { ResearchStageRoute } from "@/components/research-studio/research-stage-route";
import { POST as copilotkitPost } from "@/app/api/copilotkit/[[...slug]]/route";

async function readSseStream(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let output = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    output += typeof value === "string" ? value : decoder.decode(value, { stream: true });
  }
  return output;
}

describe("Desktop Local Core Parity (R04-R06: Routes, Catalog, Chat Experts/Skills & Research)", () => {
  const prevCoreUrl = process.env.WORKSPACEX_CORE_URL;

  beforeEach(() => {
    vi.clearAllMocks();
    inspectorCapture.latestRoster = null;
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    cleanup();
    if (prevCoreUrl === undefined) delete process.env.WORKSPACEX_CORE_URL;
    else process.env.WORKSPACEX_CORE_URL = prevCoreUrl;
    vi.unstubAllGlobals();
  });

  it("allows all local desktop left-rail and sub-routes in isGuestAllowedPath while keeping auth/org-admin gated", () => {
    const expectedAllowed = [
      "/skill",
      "/skill/s-001",
      "/agent",
      "/agent/d-003",
      "/research",
      "/research/new",
      "/research/sess-42/plan",
      "/projects",
      "/projects/prj-1",
      "/project",
      "/project/new",
      "/surveys",
      "/workflows",
      "/tasks",
      "/settings",
      "/settings/organization",
      "/profile",
      "/chat",
    ];
    for (const path of expectedAllowed) {
      expect(isGuestAllowedPath(path), `expected ${path} to be guest-allowed`).toBe(true);
    }
    expect(GUEST_OPEN_ROUTE_PREFIXES).toEqual(
      expect.arrayContaining([
        "/skill",
        "/agent",
        "/projects",
        "/project",
        "/surveys",
        "/workflows",
        "/tasks",
        "/settings",
        "/profile",
      ]),
    );

    expect(isGuestAllowedPath("/login")).toBe(false);
    expect(isGuestAllowedPath("/org-admin/members")).toBe(false);
  });

  it("renders OrganizationAiCatalog inside GuestSessionProvider (AppShell) with non-null guest-local-org session", () => {
    window.history.replaceState({}, "", "/skill");
    const skillView = render(
      <I18nProvider initialLocale="zh-CN">
        <OrganizationAiCatalog kind="skill" standalone />
      </I18nProvider>,
    );

    const skillProbe = screen.getByTestId("skill-catalog-live-probe");
    expect(skillProbe.getAttribute("data-org-id")).toBe("guest-local-org");
    expect(skillProbe.getAttribute("data-token")).toBe("guest-local-offline");
    expect(skillProbe.getAttribute("data-role")).toBe("admin");
    skillView.unmount();

    window.history.replaceState({}, "", "/agent");
    const agentView = render(
      <I18nProvider initialLocale="zh-CN">
        <OrganizationAiCatalog kind="agent" initialScreen="manage" />
      </I18nProvider>,
    );
    const manageProbe = screen.getByTestId("platform-catalog-scope");
    expect(manageProbe.getAttribute("data-org-id")).toBe("guest-local-org");
    expect(manageProbe.getAttribute("data-token")).toBe("guest-local-offline");
    expect(manageProbe.getAttribute("data-kind")).toBe("agent");
    agentView.unmount();
  });

  it("loads Digital Expert capabilities in CopilotKitV2Shell guest-local mode and falls back silently when offline", async () => {
    window.history.replaceState({}, "", "/chat/local-thr-1");
    capabilityMocks.listCapabilities.mockResolvedValueOnce([
      {
        id: "agent-pm-03",
        name: "产品专家",
        abbr: "PM",
        duty: "将研究结论整理为 PRD",
        enabled: true,
        visibilityScope: "organization",
      },
    ]);

    const first = render(
      <I18nProvider initialLocale="zh-CN">
        <GuestSessionProvider identity={GUEST_LOCAL_IDENTITY}>
          <CopilotKitV2AgentSelectionProvider>
            <CopilotKitV2Shell initialThreadId="local-thr-1" />
          </CopilotKitV2AgentSelectionProvider>
        </GuestSessionProvider>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(capabilityMocks.listCapabilities).toHaveBeenCalledWith("guest-local-org", "agent");
      expect(inspectorCapture.latestRoster?.candidates).toHaveLength(1);
      expect(inspectorCapture.latestRoster?.candidates[0]?.id).toBe("agent-pm-03");
    });

    // Adding the Digital Expert in local mode selects it for CopilotKit turns without NestJS 401
    fireEvent.click(screen.getByTestId("mock-chat-task-inspector"));
    inspectorCapture.latestRoster?.onAdd("agent-pm-03");
    await waitFor(() => {
      expect(
        screen.getByTestId("mock-copilotkit-v2-panel").getAttribute("data-selected-agent"),
      ).toBe("agent-pm-03");
      expect(inspectorCapture.latestRoster?.roster?.agents[0]?.id).toBe("agent-pm-03");
    });
    first.unmount();

    // Offline static preview fallback: rejects without showing error
    capabilityMocks.listCapabilities.mockRejectedValueOnce(new Error("local core offline"));
    render(
      <I18nProvider initialLocale="zh-CN">
        <GuestSessionProvider identity={GUEST_LOCAL_IDENTITY}>
          <CopilotKitV2AgentSelectionProvider>
            <CopilotKitV2Shell initialThreadId="local-thr-2" />
          </CopilotKitV2AgentSelectionProvider>
        </GuestSessionProvider>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(capabilityMocks.listCapabilities).toHaveBeenCalledTimes(2);
      expect(inspectorCapture.latestRoster?.candidates).toEqual([]);
      expect(inspectorCapture.latestRoster?.candidatesError).toBeNull();
    });
  });

  it("mounts GuestSessionProvider (guest-local-offline) on ResearchNewRoute and ResearchStageRoute without redirecting to /login", () => {
    setGuestModeActive(true);
    window.history.replaceState({}, "", "/research/new");

    const newView = render(
      <I18nProvider initialLocale="zh-CN">
        <ResearchNewRoute />
      </I18nProvider>,
    );
    const intakeProbe = screen.getByTestId("research-intake-session-probe");
    expect(intakeProbe.getAttribute("data-token")).toBe("guest-local-offline");
    expect(intakeProbe.getAttribute("data-org")).toBe("guest-local-org");
    expect(navMocks.replace).not.toHaveBeenCalled();
    newView.unmount();

    window.history.replaceState({}, "", "/research/sess-local-1/plan");
    const stageView = render(
      <I18nProvider initialLocale="zh-CN">
        <ResearchStageRoute sessionId="sess-local-1" stage="plan" />
      </I18nProvider>,
    );
    const liveProbe = screen.getByTestId("research-live-session-probe");
    expect(liveProbe.getAttribute("data-token")).toBe("guest-local-offline");
    expect(liveProbe.getAttribute("data-org")).toBe("guest-local-org");
    expect(navMocks.replace).not.toHaveBeenCalled();
    stageView.unmount();
  });

  it("injects Digital Expert persona and mounted skill instructions into /v1/runtime/execute in guest local /api/copilotkit", async () => {
    process.env.WORKSPACEX_CORE_URL = "http://127.0.0.1:17420";

    const seenExecuteBodies: Array<Record<string, unknown>> = [];
    const seenUrls: string[] = [];

    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const urlStr = String(url);
      seenUrls.push(urlStr);

      if (urlStr === "http://127.0.0.1:17420/api/agents/directory/agent-pm-03/profile") {
        return Response.json({
          agentId: "agent-pm-03",
          name: "产品规划数字专家",
          roleLabel: "Senior Product Manager",
          duty: "把用户研究洞察沉淀为可验收的 PRD 与里程碑。",
          instructionsSummary: "优先给出结构化问题定义、用户价值与验收标准。",
          mountedSkillIds: ["skill-prd-spec"],
        });
      }

      if (urlStr === "http://127.0.0.1:17420/api/threads/local-thr-99/mountable-skills") {
        return Response.json({
          boundBySegment: [],
          mounted: [
            {
              skillId: "skill-competitor-matrix",
              name: "竞品对比矩阵",
              duty: "输出核心维度优劣对比表",
              promptTemplate: "请按定位、价格、壁垒三列构建 Markdown 对比矩阵。",
            },
          ],
          mountable: [
            {
              skillId: "skill-prd-spec",
              versionId: "v1",
              name: "PRD 结构化写作",
              duty: "生成标准 PRD 四元组",
              promptTemplate: "包含背景、目标、核心用户故事与验收判据。",
              disabledReason: null,
            },
          ],
        });
      }

      if (urlStr === "http://127.0.0.1:17420/v1/runtime/execute") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        seenExecuteBodies.push(parsed);
        return Response.json({
          ok: true,
          output: { text: "已按产品专家视角与挂载技能生成 PRD 与竞品矩阵。" },
        });
      }

      return new Response("Not Found", { status: 404 });
    });

    const response = await copilotkitPost(
      new Request("http://localhost:3000/api/copilotkit/agent/default/run", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer guest-local-offline",
          [COPILOTKIT_V2_SELECTED_AGENT_HEADER]: "agent-pm-03",
        },
        body: JSON.stringify({
          threadId: "local-thr-99",
          runId: "run-local-99",
          state: {},
          tools: [],
          context: [],
          messages: [{ id: "u-99", role: "user", content: "请规划离线桌面端产品方案" }],
          forwardedProps: {
            chatThreadId: "local-thr-99",
          },
        }),
      }),
    );

    expect(response.status).toBe(200);
    const sse = await readSseStream(response);

    expect(seenUrls).toContain("http://127.0.0.1:17420/api/agents/directory/agent-pm-03/profile");
    expect(seenUrls).toContain("http://127.0.0.1:17420/api/threads/local-thr-99/mountable-skills");
    expect(seenExecuteBodies).toHaveLength(1);

    const execPayload = seenExecuteBodies[0]!;
    // Agent ID must NOT pollute preferredModelId
    expect(execPayload.preferredModelId).toBeUndefined();

    const input = execPayload.input as {
      messages: Array<{ role: string; content: string }>;
      prompt: string;
    };
    expect(input.messages[0]?.role).toBe("system");
    expect(input.messages[0]?.content).toContain(
      "You are 产品规划数字专家 (Senior Product Manager).",
    );
    expect(input.messages[0]?.content).toContain(
      "Duty: 把用户研究洞察沉淀为可验收的 PRD 与里程碑。",
    );
    expect(input.messages[0]?.content).toContain("竞品对比矩阵");
    expect(input.messages[0]?.content).toContain("PRD 结构化写作");
    expect(input.prompt).toContain("You are 产品规划数字专家 (Senior Product Manager).");
    expect(input.prompt).toContain("请规划离线桌面端产品方案");

    expect(sse).toContain("active_digital_expert");
    expect(sse).toContain("mounted_skills");
    expect(sse).toContain("已按产品专家视角与挂载技能生成 PRD 与竞品矩阵。");
    expect(sse).toContain("RUN_FINISHED");
  });
});
