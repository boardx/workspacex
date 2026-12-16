import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { ChatSkillMountPanel } from "@/components/chat/chat-skill-mount-panel";
import { SkillCatalogLive } from "@/components/skill/skill-catalog-live";
import { AgentDirectoryWorkspace } from "@/components/agent/agent-directory-workspace";
import {
  GUEST_CORE_SKILLS,
  GUEST_SKILL_DRAFTS_STORAGE_KEY,
  GUEST_SKILL_TRIAL_RUNS_STORAGE_KEY,
  GUEST_THREAD_SKILL_MOUNTS_STORAGE_KEY,
  getGuestThreadMountedSkillIds,
  listGuestOfficialDigitalExperts,
} from "@/lib/guest-skills-agents-store";

const sessionState = vi.hoisted(() => ({
  status: "authenticated" as "authenticated" | "anonymous",
  session: {
    currentOrgId: "guest-local-org",
    sessionToken: "guest-local-offline",
    userId: "guest-local-user",
  } as { currentOrgId: string; sessionToken: string; userId: string } | null,
  identity: {
    org: { name: "Local Workspace" },
    orgRole: "member" as const,
  },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/skill",
  useSearchParams: () => new URLSearchParams("guest=1"),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    status: sessionState.status,
    session: sessionState.session,
    identity: sessionState.identity,
  }),
  useOptionalSession: () => ({
    status: sessionState.status,
    session: sessionState.session,
    identity: sessionState.identity,
  }),
}));

const CJK_OR_FULLWIDTH_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;

function assertZeroCjk(root: HTMLElement): void {
  expect(root.textContent ?? "").not.toMatch(CJK_OR_FULLWIDTH_RE);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.removeItem(GUEST_SKILL_DRAFTS_STORAGE_KEY);
  window.localStorage.removeItem(GUEST_SKILL_TRIAL_RUNS_STORAGE_KEY);
  window.localStorage.removeItem(GUEST_THREAD_SKILL_MOUNTS_STORAGE_KEY);
  sessionState.status = "authenticated";
  sessionState.session = {
    currentOrgId: "guest-local-org",
    sessionToken: "guest-local-offline",
    userId: "guest-local-user",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ error: "offline" }), { status: 401 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("E03: Guest chat skill mount panel (no-login local mode)", () => {
  it("loads the 12 core skills, mounts & persists per guest thread, and notifies mountedSkillIds", async () => {
    const onMountedSkillIdsChange = vi.fn();
    const onTriggerStateChange = vi.fn();

    const { rerender } = render(
      <I18nProvider initialLocale="zh-CN">
        <ChatSkillMountPanel
          variant="composer"
          threadId="local-thr-e03"
          orgId="guest-local-org"
          bearer="guest-local-offline"
          openRequest={0}
          onTriggerStateChange={onTriggerStateChange}
          onMountedSkillIdsChange={onMountedSkillIdsChange}
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(onTriggerStateChange).toHaveBeenCalledWith(
        expect.objectContaining({ canOpen: true, loading: false }),
      );
    });

    rerender(
      <I18nProvider initialLocale="zh-CN">
        <ChatSkillMountPanel
          variant="composer"
          threadId="local-thr-e03"
          orgId="guest-local-org"
          bearer="guest-local-offline"
          openRequest={1}
          onTriggerStateChange={onTriggerStateChange}
          onMountedSkillIdsChange={onMountedSkillIdsChange}
        />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("深度研究简报")).toBeTruthy();
    });

    fireEvent.click(screen.getByText("深度研究简报"));

    await waitFor(() => {
      expect(getGuestThreadMountedSkillIds("local-thr-e03")).toEqual([
        "guest-skill-research-brief",
      ]);
    });

    expect(onMountedSkillIdsChange).toHaveBeenLastCalledWith(["guest-skill-research-brief"]);
    expect(screen.getByTestId("chat-skill-mounted-guest-skill-research-brief")).toBeTruthy();

    fireEvent.click(screen.getByTestId("chat-skill-unmount-guest-skill-research-brief"));
    await waitFor(() => {
      expect(getGuestThreadMountedSkillIds("local-thr-e03")).toEqual([]);
    });
  });
});

describe("E04: Guest /skill catalog, template fork, and interactive trial run", () => {
  it("renders all 12 core skills in guest mode without 401, forks a template into a draft, and runs interactive trial run", async () => {
    render(
      <I18nProvider initialLocale="zh-CN">
        <SkillCatalogLive />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("skill-catalog-list")).toBeTruthy();
    });
    expect(screen.getByText("深度研究简报")).toBeTruthy();
    expect(screen.getByText("会议纪要与行动项")).toBeTruthy();
    expect(GUEST_CORE_SKILLS).toHaveLength(12);

    // Open create modal and verify template fork replaces dead-end message.
    fireEvent.click(screen.getByTestId("skill-create-open"));
    await waitFor(() => {
      expect(screen.getByTestId("skill-create-modal")).toBeTruthy();
    });
    expect(screen.queryByText(/这条路径还没有后端/)).toBeNull();
    expect(screen.getByTestId("skill-create-template-fork")).toBeTruthy();

    fireEvent.change(screen.getByTestId("skill-fork-name-input"), {
      target: { value: "季度竞品简报草稿" },
    });
    fireEvent.change(screen.getByTestId("skill-fork-prompt-input"), {
      target: { value: "输出包含对比表与行动建议的季度竞品简报。" },
    });
    fireEvent.click(screen.getByTestId("skill-fork-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("skill-catalog-notice")).toBeTruthy();
    });
    expect(screen.getByTestId("skill-detail-panel")).toBeTruthy();
    expect(screen.getAllByText("季度竞品简报草稿").length).toBeGreaterThanOrEqual(1);

    // Run interactive trial run with graceful local fallback when offline.
    fireEvent.change(screen.getByTestId("skill-trial-run-input"), {
      target: { value: "对比 Q4 竞品定价策略" },
    });
    fireEvent.click(screen.getByTestId("skill-trial-run-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("skill-detail-trialrun-output")).toBeTruthy();
    });
    expect(screen.getByTestId("skill-detail-trialrun-output").textContent).toContain(
      "对比 Q4 竞品定价策略",
    );
  });

  it("renders guest /skill catalog in pure English with zero CJK", async () => {
    render(
      <I18nProvider initialLocale="en">
        <div data-testid="guest-skills-en">
          <SkillCatalogLive />
        </div>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("skill-catalog-list")).toBeTruthy();
    });
    expect(screen.getByText("Deep Research Brief")).toBeTruthy();
    assertZeroCjk(screen.getByTestId("guest-skills-en"));
  });
});

describe("E04: Zero-login /agent Digital Experts directory", () => {
  it("renders all 7 official digital experts in guest mode and starts chat with selected agentId", async () => {
    const onStartChat = vi.fn();

    render(
      <I18nProvider initialLocale="zh-CN">
        <AgentDirectoryWorkspace onStartChat={onStartChat} />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("agent-directory-grid")).toBeTruthy();
    });

    const expectedExpertIds = ["D001", "D002", "D003", "D004", "D005", "D006", "D007"];
    for (const id of expectedExpertIds) {
      expect(screen.getByTestId(`agent-card-${id}`)).toBeTruthy();
    }
    expect(screen.getByText("研究与知识分析师")).toBeTruthy();
    expect(screen.getByText("产品经理")).toBeTruthy();
    expect(screen.getByText("销售代表")).toBeTruthy();
    expect(screen.getByText("设计思维专家")).toBeTruthy();
    expect(screen.getByText("项目与运营经理")).toBeTruthy();

    // Open detail modal for Research & Knowledge Analyst and click Start Task.
    fireEvent.click(screen.getByTestId("agent-card-D002"));
    const modal = await screen.findByTestId("agent-card-details");
    fireEvent.click(within(modal).getByTestId("agent-card-start-chat"));
    expect(onStartChat).toHaveBeenCalledWith("D002");
  });

  it("renders all 7 official digital experts in pure English with zero CJK", async () => {
    expect(listGuestOfficialDigitalExperts({ locale: "en" })).toHaveLength(7);

    render(
      <I18nProvider initialLocale="en">
        <div data-testid="guest-agents-en">
          <AgentDirectoryWorkspace onStartChat={vi.fn()} />
        </div>
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("agent-directory-grid")).toBeTruthy();
    });
    expect(screen.getByText("Research & Knowledge Analyst")).toBeTruthy();
    expect(screen.getByText("Design Thinking Specialist")).toBeTruthy();
    assertZeroCjk(screen.getByTestId("guest-agents-en"));
  });
});
