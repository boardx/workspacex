import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError, SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { KG_BANNED_USER_FACING_WORDS } from "@/lib/knowledge-graph-view";
import type { ClaimSources } from "@/lib/knowledge-graph-api";

vi.mock("@xyflow/react", () => import("@/tests/support/xyflow-stub"));

const push = vi.fn();
let routerEnabled = true;

vi.mock("next/navigation", () => ({
  usePathname: () => "/projects/p1",
  useRouter: () => {
    if (!routerEnabled) {
      throw new Error("invariant expected app router to be mounted");
    }
    return { push, replace: vi.fn() };
  },
}));

const fetchProjectKnowledge = vi.fn();
const fetchProjectReasoning = vi.fn();
const fetchClaimSources = vi.fn();
const getProjectAiSettings = vi.fn();

vi.mock("@/lib/knowledge-graph-api", async (orig) => ({
  ...(await orig<typeof import("@/lib/knowledge-graph-api")>()),
  fetchProjectKnowledge: (...args: unknown[]) => fetchProjectKnowledge(...args),
  fetchProjectReasoning: (...args: unknown[]) => fetchProjectReasoning(...args),
  fetchClaimSources: (...args: unknown[]) => fetchClaimSources(...args),
}));

vi.mock("@/lib/live-project-ai-settings", async (orig) => ({
  ...(await orig<typeof import("@/lib/live-project-ai-settings")>()),
  getProjectAiSettings: (...args: unknown[]) => getProjectAiSettings(...args),
}));

import { ProjectBrainPanel } from "@/components/project/project-brain-panel";
import { ResearchOverview } from "@/components/project/research-overview";
import { DrawerScene } from "@/app/preview/chat-knowledge-graph/drawer-scene";

const PROJECT_SCOPE = { kind: "project", id: "p1" } as const;
const CHAT_SCOPE = { kind: "chat_session", id: "thread-origin-9" } as const;

function makeClaim(
  id: string,
  statement: string,
  overrides: Partial<{
    scope: typeof PROJECT_SCOPE | typeof CHAT_SCOPE;
    kind: "fact" | "decision" | "hypothesis";
    derivedFromClaimId: string | null;
  }> = {},
) {
  return {
    id,
    scope: overrides.scope ?? PROJECT_SCOPE,
    kind: overrides.kind ?? "fact",
    statement,
    status: "accepted" as const,
    triState: "confirmed" as const,
    confidence: 0.95,
    createdBy: "human" as const,
    reviewedBy: "u1",
    supersedesClaimId: null,
    derivedFromClaimId: overrides.derivedFromClaimId === undefined ? "l0-claim-1" : overrides.derivedFromClaimId,
    aboutObjectIds: [],
    supportingCount: 2,
    contradictingCount: 0,
    createdAt: "2026-10-01T00:00:00Z",
  };
}

function makeSources(claimId: string, derivedFromClaimId: string | null, evidence: ClaimSources["evidence"]): ClaimSources {
  return {
    claim: makeClaim(claimId, "客户决定 Q4 先上线欧洲区", { derivedFromClaimId }),
    evidence,
    provenance: [
      {
        at: "2026-10-01T00:00:00Z",
        actor: { kind: "human", id: "u1" },
        action: "记到项目大脑",
        pipelineVersion: null,
      },
    ],
  };
}

describe("Project Brain jump-to-source (#7253 / #7252)", () => {
  const originalLocation = window.location;
  let assignSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok");
    routerEnabled = true;
    push.mockReset();
    fetchProjectKnowledge.mockReset();
    fetchProjectReasoning.mockReset();
    fetchClaimSources.mockReset();
    getProjectAiSettings.mockReset();

    fetchProjectReasoning.mockResolvedValue({ computedAt: "2026-10-01T00:00:00Z", conflicts: [], gaps: [], chains: [] });
    getProjectAiSettings.mockResolvedValue({
      projectId: "p1",
      allowedSources: ["chat", "whiteboard", "transcript", "survey", "interview", "research"],
      updatedAt: null,
      updatedBy: null,
    });

    assignSpy = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, assign: assignSpy },
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("navigates to focusMessageHref via router.push on pointer click for chat_message without evidenceId in ProjectBrainPanel", async () => {
    const projectClaim = makeClaim("c-chat", "客户决定 Q4 先上线欧洲区");
    fetchProjectKnowledge.mockResolvedValue({
      scope: PROJECT_SCOPE,
      revision: 1,
      objects: [],
      edges: [],
      claims: [projectClaim],
    });
    fetchClaimSources.mockImplementation(async (claimId: string) => {
      if (claimId === "c-chat") {
        return makeSources("c-chat", "l0-claim-1", [
          {
            segmentId: "seg-chat",
            stance: "supporting",
            sourceKind: "chat_message",
            sourceRef: "msg-42",
            excerpt: "我们确认 Q4 先上线欧洲区。",
            locator: null,
            revoked: false,
          },
        ]);
      }
      if (claimId === "l0-claim-1") {
        return {
          claim: makeClaim("l0-claim-1", "原话", { scope: CHAT_SCOPE, derivedFromClaimId: null }),
          evidence: [],
          provenance: [],
        };
      }
      throw new Error(`unexpected claimId: ${claimId}`);
    });

    render(<ProjectBrainPanel projectId="p1" />);
    fireEvent.click(await screen.findByTestId("project-brain-sources-c-chat"));

    const jumpBtn = await screen.findByTestId("kg-evidence-jump-seg-chat");
    expect(jumpBtn.tagName).toBe("BUTTON");
    fireEvent.click(jumpBtn);

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/chat/thread-origin-9?projectId=p1&focusMessage=msg-42");
    });
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it("falls back to window.location.assign when App Router is absent", async () => {
    routerEnabled = false;
    const projectClaim = makeClaim("c-fallback", "客户确认交付排期");
    fetchProjectKnowledge.mockResolvedValue({
      scope: PROJECT_SCOPE,
      revision: 1,
      objects: [],
      edges: [],
      claims: [projectClaim],
    });
    fetchClaimSources.mockImplementation(async (claimId: string) => {
      if (claimId === "c-fallback") {
        return makeSources("c-fallback", "l0-claim-1", [
          {
            segmentId: "seg-fallback",
            stance: "supporting",
            sourceKind: "chat_message",
            sourceRef: "msg-99",
            excerpt: "交付排期定在下周。",
            locator: null,
            revoked: false,
          },
        ]);
      }
      return {
        claim: makeClaim("l0-claim-1", "原话", { scope: CHAT_SCOPE, derivedFromClaimId: null }),
        evidence: [],
        provenance: [],
      };
    });

    render(<ProjectBrainPanel projectId="p1" />);
    fireEvent.click(await screen.findByTestId("project-brain-sources-c-fallback"));
    fireEvent.click(await screen.findByTestId("kg-evidence-jump-seg-fallback"));

    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith("/chat/thread-origin-9?projectId=p1&focusMessage=msg-99");
    });
    expect(push).not.toHaveBeenCalled();
  });

  it("triggers the exact same jump handler on Enter and Space keyboard activation", async () => {
    const projectClaim = makeClaim("c-kbd", "键盘触发回跳");
    fetchProjectKnowledge.mockResolvedValue({
      scope: PROJECT_SCOPE,
      revision: 1,
      objects: [],
      edges: [],
      claims: [projectClaim],
    });
    fetchClaimSources.mockImplementation(async (claimId: string) => {
      if (claimId === "c-kbd") {
        return makeSources("c-kbd", "l0-claim-1", [
          {
            segmentId: "seg-kbd",
            stance: "supporting",
            sourceKind: "chat_message",
            sourceRef: "msg-kbd-1",
            excerpt: "支持 Enter 与 Space 激活。",
            locator: null,
            revoked: false,
          },
        ]);
      }
      return {
        claim: makeClaim("l0-claim-1", "原话", { scope: CHAT_SCOPE, derivedFromClaimId: null }),
        evidence: [],
        provenance: [],
      };
    });

    render(<ProjectBrainPanel projectId="p1" />);
    fireEvent.click(await screen.findByTestId("project-brain-sources-c-kbd"));
    const jumpBtn = await screen.findByTestId("kg-evidence-jump-seg-kbd");

    fireEvent.keyDown(jumpBtn, { key: "Enter" });
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenLastCalledWith("/chat/thread-origin-9?projectId=p1&focusMessage=msg-kbd-1");
    });

    fireEvent.keyDown(jumpBtn, { key: " " });
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(2);
      expect(push).toHaveBeenLastCalledWith("/chat/thread-origin-9?projectId=p1&focusMessage=msg-kbd-1");
    });
  });

  it("preserves evidenceHref <Link> when ev.evidenceId is present in both ProjectBrainPanel and ResearchOverview, including Enter/Space activation", async () => {
    const projectClaim = makeClaim("c-ev", "带证据 ID 的条目");
    fetchProjectKnowledge.mockResolvedValue({
      scope: PROJECT_SCOPE,
      revision: 2,
      objects: [],
      edges: [],
      claims: [projectClaim],
    });
    fetchClaimSources.mockResolvedValue(
      makeSources("c-ev", "l0-claim-1", [
        {
          segmentId: "seg-ev",
          stance: "supporting",
          sourceKind: "chat_message",
          sourceRef: "msg-10",
          evidenceId: "ev-123",
          excerpt: "带 evidenceId 走证据详情链接。",
          locator: null,
          revoked: false,
        },
      ]),
    );

    const { unmount } = render(<ProjectBrainPanel projectId="p1" />);
    fireEvent.click(await screen.findByTestId("project-brain-sources-c-ev"));
    const brainLink = await screen.findByTestId("kg-evidence-jump-seg-ev");
    expect(brainLink.tagName).toBe("A");
    expect(brainLink).toHaveAttribute("href", "/projects/p1?tab=brain&evidence=ev-123");
    fireEvent.keyDown(brainLink, { key: "Enter" });
    await waitFor(() => expect(screen.queryByTestId("kg-source-drawer")).not.toBeInTheDocument());
    expect(push).not.toHaveBeenCalled();
    unmount();

    render(<ResearchOverview view="facilitator" projectId="p1" />);
    const insights = await screen.findByTestId("project-research-insights");
    fireEvent.click(within(insights).getByTestId("project-research-sources-c-ev"));
    const overviewLink = await screen.findByTestId("kg-evidence-jump-seg-ev");
    expect(overviewLink.tagName).toBe("A");
    expect(overviewLink).toHaveAttribute("href", "/projects/p1?tab=brain&evidence=ev-123");
    fireEvent.keyDown(overviewLink, { key: " " });
    await waitFor(() => expect(screen.queryByTestId("kg-source-drawer")).not.toBeInTheDocument());
    expect(push).not.toHaveBeenCalled();
  });

  it("wires onJumpTo in ResearchOverview insights drawer for chat_message without evidenceId", async () => {
    const projectClaim = makeClaim("c-ro-chat", "研究总览里的对话记忆");
    fetchProjectKnowledge.mockResolvedValue({
      scope: PROJECT_SCOPE,
      revision: 2,
      objects: [],
      edges: [],
      claims: [projectClaim],
    });
    fetchClaimSources.mockImplementation(async (claimId: string) => {
      if (claimId === "c-ro-chat") {
        return makeSources("c-ro-chat", "l0-ro-1", [
          {
            segmentId: "seg-ro",
            stance: "supporting",
            sourceKind: "chat_message",
            sourceRef: "msg-ro-7",
            excerpt: "研究总览来源跳转。",
            locator: null,
            revoked: false,
          },
        ]);
      }
      return {
        claim: makeClaim("l0-ro-1", "原话", { scope: CHAT_SCOPE, derivedFromClaimId: null }),
        evidence: [],
        provenance: [],
      };
    });

    render(<ResearchOverview view="member" projectId="p1" />);
    const insights = await screen.findByTestId("project-research-insights");
    fireEvent.click(within(insights).getByTestId("project-research-sources-c-ro-chat"));
    fireEvent.click(await screen.findByTestId("kg-evidence-jump-seg-ro"));

    await waitFor(() => {
      expect(push).toHaveBeenCalledWith("/chat/thread-origin-9?projectId=p1&focusMessage=msg-ro-7");
    });
  });

  it("renders inline role=status feedback when threadOfClaimSource returns null, permission is denied, source is non-chat without evidenceHref, or ev.revoked is true", async () => {
    const nullClaim = makeClaim("c-null", "无法解析原会话的条目", { derivedFromClaimId: null });
    const deniedClaim = makeClaim("c-denied", "原会话无权访问", { derivedFromClaimId: "l0-forbidden" });
    const nonChatClaim = makeClaim("c-file", "无 evidenceId 的附件来源", { derivedFromClaimId: null });
    const revokedClaim = makeClaim("c-revoked", "来源已撤回的条目", { derivedFromClaimId: null });

    fetchProjectKnowledge.mockResolvedValue({
      scope: PROJECT_SCOPE,
      revision: 3,
      objects: [],
      edges: [],
      claims: [nullClaim, deniedClaim, nonChatClaim, revokedClaim],
    });

    fetchClaimSources.mockImplementation(async (claimId: string) => {
      if (claimId === "c-null") {
        return makeSources("c-null", null, [
          {
            segmentId: "seg-null",
            stance: "supporting",
            sourceKind: "chat_message",
            sourceRef: "msg-missing-thread",
            excerpt: "缺少 derivedFromClaimId 的消息来源。",
            locator: null,
            revoked: false,
          },
        ]);
      }
      if (claimId === "c-denied") {
        return makeSources("c-denied", "l0-forbidden", [
          {
            segmentId: "seg-denied",
            stance: "supporting",
            sourceKind: "chat_message",
            sourceRef: "msg-secret",
            excerpt: "无权限查看来源会话。",
            locator: null,
            revoked: false,
          },
        ]);
      }
      if (claimId === "l0-forbidden") {
        throw new ApiError(403, "KG_NOT_VISIBLE", { reasonCode: "KG_NOT_VISIBLE" });
      }
      if (claimId === "c-file") {
        return makeSources("c-file", null, [
          {
            segmentId: "seg-file",
            stance: "supporting",
            sourceKind: "attachment",
            sourceRef: "att-1",
            excerpt: "没有 evidenceId 的附件摘录。",
            locator: { page: 2 },
            revoked: false,
          },
        ]);
      }
      if (claimId === "c-revoked") {
        return makeSources("c-revoked", null, [
          {
            segmentId: "seg-revoked",
            stance: "supporting",
            sourceKind: "chat_message",
            sourceRef: "msg-revoked",
            excerpt: "已撤回内容",
            locator: null,
            revoked: true,
          },
        ]);
      }
      throw new Error(`unexpected claimId: ${claimId}`);
    });

    render(<ProjectBrainPanel projectId="p1" />);

    // 1) derivedFromClaimId === null -> threadOfClaimSource returns null -> inline role="status"
    fireEvent.click(await screen.findByTestId("project-brain-sources-c-null"));
    fireEvent.click(await screen.findByTestId("kg-evidence-jump-seg-null"));
    const nullStatus = await screen.findByRole("status");
    expect(nullStatus).toHaveTextContent("暂时看不了这一条的来源。");
    for (const banned of KG_BANNED_USER_FACING_WORDS) {
      expect(nullStatus.textContent ?? "").not.toContain(banned);
    }
    expect(push).not.toHaveBeenCalled();
    expect(assignSpy).not.toHaveBeenCalled();

    // 2) permission unavailable (403 on derivedFromClaimId) -> clears on reopen, then shows inline role="status"
    fireEvent.click(screen.getByTestId("project-brain-sources-c-denied"));
    expect(screen.queryByTestId("kg-source-jump-status")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByTestId("kg-evidence-jump-seg-denied"));
    expect(await screen.findByTestId("kg-source-jump-status")).toHaveAttribute("role", "status");
    expect(push).not.toHaveBeenCalled();

    // 3) non-chat sourceKind without evidenceId -> inline role="status"
    fireEvent.click(screen.getByTestId("project-brain-sources-c-file"));
    fireEvent.click(await screen.findByTestId("kg-evidence-jump-seg-file"));
    const fileStatus = await screen.findByTestId("kg-source-jump-status");
    expect(fileStatus).toHaveAttribute("role", "status");
    expect(fileStatus).toHaveTextContent("这条被引用的证据已无法查看。");
    expect(push).not.toHaveBeenCalled();

    // 4) ev.revoked === true -> inline role="status" and no jump button
    fireEvent.click(screen.getByTestId("project-brain-sources-c-revoked"));
    const revokedStatus = await screen.findByTestId("kg-evidence-revoked-seg-revoked");
    expect(revokedStatus).toHaveAttribute("role", "status");
    expect(revokedStatus).toHaveTextContent("来源已删除，该证据已退出召回");
    expect(screen.queryByTestId("kg-evidence-jump-seg-revoked")).not.toBeInTheDocument();
  });

  it("keeps DrawerScene rendering cleanly for normal and revoked preview scenes", () => {
    const { unmount } = render(<DrawerScene revoked={false} />);
    expect(screen.getByTestId("kg-source-drawer")).toBeVisible();
    expect(screen.getByTestId("kg-evidence-seg-1")).toBeVisible();
    unmount();

    render(<DrawerScene revoked={true} />);
    expect(screen.getByTestId("kg-source-drawer")).toBeVisible();
    expect(screen.getByTestId("kg-evidence-revoked-seg-9")).toHaveAttribute("role", "status");
  });
});
