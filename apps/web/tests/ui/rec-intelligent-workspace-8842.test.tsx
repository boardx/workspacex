import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { mockStartChatWithSkill, mockListSkills, mockListWorkSkillCatalog, mockCreateBoard, mockReadBoardHead, mockExecuteBoardOp } =
  vi.hoisted(() => ({
    mockStartChatWithSkill: vi.fn(),
    mockListSkills: vi.fn(),
    mockListWorkSkillCatalog: vi.fn(),
    mockCreateBoard: vi.fn(),
    mockReadBoardHead: vi.fn(),
    mockExecuteBoardOp: vi.fn(),
  }));

vi.mock("@/lib/start-chat-with-skill", () => ({
  startChatWithSkill: mockStartChatWithSkill,
}));
vi.mock("@/lib/live-skill", () => ({
  listSkills: mockListSkills,
}));
vi.mock("@/lib/live-work-skill", () => ({
  listWorkSkillCatalog: mockListWorkSkillCatalog,
}));
vi.mock("@/lib/live-whiteboard", () => ({
  createBoard: mockCreateBoard,
}));
vi.mock("@/lib/whiteboard-operation-client", () => ({
  readBoardHead: mockReadBoardHead,
  executeBoardOperation: mockExecuteBoardOp,
}));

import { CreateTranscriptionDialog } from "@/components/rec/create-transcription-dialog";
import { RealtimeTranscriptionWorkspace } from "@/components/rec/realtime-transcription-workspace";
import { loadGuestWhiteboards } from "@/lib/guest-whiteboard-persistence";
import { readLinkedTranscriptBoards } from "@/lib/transcript-whiteboard-bridge";

const SAMPLE_SESSION = {
  sessionId: "rec-session-8842",
  name: "客户增长与产品需求评审",
  tags: ["访谈", "产品"],
  status: "idle" as const,
  durationMs: 180_000,
  createdAt: "2026-12-30T00:00:00.000Z",
  updatedAt: "2026-12-30T00:03:00.000Z",
  content: [
    "[00:12] 张敏：今天我们复盘企业客户在录音转写里的核心痛点，怎么让会后不再看大段纯文本？",
    "[01:05] 小沈：我们决定在右侧加入实时脉搏、画布共创与技能一键调用三大能力。",
    "[02:20] 张敏：接下来由 @小沈 在周五前完成白板落盘验证，并发邮件给 lead@workspacex.cn。",
    "[03:00] 李雷：目前最大的痛点是用户在开会途中看不见实时议题和待确认追问。",
  ].join("\n"),
};

describe("Refactored Intelligent Recording & Transcription Workspace (#8842)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockStartChatWithSkill.mockReset();
    mockListSkills.mockReset().mockResolvedValue([
      {
        skillId: "sk-interview-jtbd",
        name: "用户访谈 JTBD 洞察提炼",
        duty: "从访谈逐字稿提炼核心痛点与需求卡片",
        status: "已启用",
        tags: ["访谈"],
        source: "自建",
      },
    ]);
    mockListWorkSkillCatalog.mockReset().mockResolvedValue({ items: [], nextCursor: null });
    mockCreateBoard.mockReset();
    mockReadBoardHead.mockReset();
    mockExecuteBoardOp.mockReset();
  });

  it("supports 1-click scenario preset selection in CreateTranscriptionDialog while preserving { name, tags } payload", async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(
      <CreateTranscriptionDialog
        open
        onOpenChange={vi.fn()}
        onCreate={onCreate}
      />,
    );

    fireEvent.click(screen.getByTestId("rec-scenario-user-interview"));
    const nameInput = screen.getByTestId("rec-create-name") as HTMLInputElement;
    expect(nameInput.value).toContain("用户深度访谈");

    fireEvent.click(screen.getByTestId("rec-create-submit"));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: expect.stringContaining("用户深度访谈"),
      tags: ["访谈"],
    });
  });

  it("activates Live Pulse during recording over finalized segments while strictly excluding interimSegment", () => {
    render(
      <RealtimeTranscriptionWorkspace
        session={{ ...SAMPLE_SESSION, status: "recording", content: "" }}
        streamState="recording"
        interimSegment="未确认的临时语音流不应进入总结"
        liveSegments={[
          {
            segmentId: "live-1",
            ordinal: 1,
            speaker: "主持人",
            text: "我们决定本轮迭代把转写直接接通团队白板。",
            startMs: 5_000,
            endMs: 11_000,
          },
          {
            segmentId: "live-2",
            ordinal: 2,
            speaker: "研发",
            text: "接下来由 @小沈 负责完成验证。",
            startMs: 12_000,
            endMs: 18_000,
          },
        ]}
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    expect(screen.getByTestId("rec-pulse-panel")).toBeInTheDocument();
    expect(screen.getByTestId("rec-pulse-chapters")).toHaveTextContent("本轮迭代把转写直接接通团队白板");
    expect(screen.getByTestId("rec-pulse-actions")).toHaveTextContent("@小沈");
    expect(screen.getByTestId("rec-pulse-questions")).toBeInTheDocument();
    expect(screen.getByTestId("rec-pulse-panel")).not.toHaveTextContent("未确认的临时语音流不应进入总结");
    expect(screen.getByTestId("rec-live-interim")).toHaveTextContent("未确认的临时语音流不应进入总结");
  });

  it("switches left pane to Timeline Segments and highlights the cited segment when clicking [MM:SS] in AI Copilot", () => {
    render(
      <RealtimeTranscriptionWorkspace
        session={SAMPLE_SESSION}
        streamState="idle"
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    // Tag '访谈' auto-selects interview_insights summary template
    expect(screen.getByTestId("active-summary-template")).toHaveTextContent("interview_insights");

    fireEvent.click(screen.getByRole("button", { name: "[01:05]" }));
    expect(screen.getByTestId("rec-timeline-list")).toBeInTheDocument();
    const targetSeg = screen.getByTestId("rec-timeline-seg-2");
    expect(targetSeg.className).toContain("ring-primary");
  });

  it("renders visual Canvas preview and materializes a real online WorkspaceX Whiteboard on 1-click Open in Whiteboard", async () => {
    const onNavigate = vi.fn();
    mockCreateBoard.mockResolvedValue({
      id: "wb-online-8842",
      name: "客户增长与产品需求评审 · affinity_diagram",
      ownerId: "user-1",
      role: "owner",
      archived: false,
      lifecycleRevision: 1,
      coverRegion: null,
      tagIds: [],
      tagsRevision: 1,
      createdAt: "2026-12-30T00:00:00.000Z",
      updatedAt: "2026-12-30T00:00:00.000Z",
    });
    mockReadBoardHead.mockResolvedValue({ epoch: 1, seq: 0, role: "owner" });
    mockExecuteBoardOp.mockResolvedValue({
      operationId: "00000000-0000-4000-8000-000000000001",
      requestId: "00000000-0000-4000-8000-000000000002",
      boardId: "wb-online-8842",
      revision: { epoch: 1, seq: 1 },
      replayed: false,
      events: [],
    });

    render(
      <RealtimeTranscriptionWorkspace
        session={SAMPLE_SESSION}
        sessionToken="tok-1"
        orgId="org-1"
        userId="user-1"
        onNavigate={onNavigate}
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("rec-synthesis-tab-canvas"));
    expect(screen.getByTestId("rec-canvas-visual-preview")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("canvas-tpl-affinity_diagram"));
    fireEvent.click(screen.getByTestId("rec-create-whiteboard"));

    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith("/studio/board/wb-online-8842"));
    expect(mockExecuteBoardOp).toHaveBeenCalledTimes(1);
    const linked = readLinkedTranscriptBoards(SAMPLE_SESSION.sessionId);
    expect(linked).toHaveLength(1);
    expect(linked[0]?.boardId).toBe("wb-online-8842");
  });

  it("falls back to persistent Guest Whiteboard when localOnly is active", async () => {
    const onNavigate = vi.fn();
    render(
      <RealtimeTranscriptionWorkspace
        session={SAMPLE_SESSION}
        localOnly
        onNavigate={onNavigate}
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("rec-synthesis-tab-canvas"));
    fireEvent.click(screen.getByTestId("rec-create-whiteboard"));

    await waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    expect(onNavigate.mock.calls[0]?.[0]).toMatch(/^\/studio\/board\/local-.*\?guest=1$/);
    const guestBoards = loadGuestWhiteboards(window.localStorage);
    expect(guestBoards).toHaveLength(1);
    expect(guestBoards[0]!.stickies.length).toBeGreaterThanOrEqual(4);
  });

  it("discovers real org Skills, executes PII-redacted inline synthesis, and mounts Skill into /chat with prefilled draft", async () => {
    const onNavigate = vi.fn();
    mockStartChatWithSkill.mockResolvedValue({
      threadId: "thread-rec-skill-1",
      mounted: true,
      failureReason: null,
    });

    render(
      <RealtimeTranscriptionWorkspace
        session={SAMPLE_SESSION}
        sessionToken="tok-1"
        orgId="org-1"
        userId="user-1"
        onNavigate={onNavigate}
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("rec-synthesis-tab-skills"));
    await waitFor(() => expect(screen.getByText("用户访谈 JTBD 洞察提炼")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("checkbox", { name: /脱敏 PII/i }));
    fireEvent.click(screen.getByTestId("run-skill-sk-interview-jtbd"));

    const deliverable = await screen.findByTestId("rec-skill-deliverable");
    expect(deliverable).toHaveTextContent("用户访谈 JTBD 洞察提炼");
    expect(deliverable).not.toHaveTextContent("lead@workspacex.cn");

    fireEvent.click(screen.getByTestId("chat-skill-sk-interview-jtbd"));
    await waitFor(() =>
      expect(onNavigate).toHaveBeenCalledWith("/chat?thread=thread-rec-skill-1"),
    );
    expect(mockStartChatWithSkill).toHaveBeenCalledWith(
      expect.objectContaining({ skillId: "sk-interview-jtbd" }),
    );
  });

  it("renders 10-persona flagship capabilities: Governance/ROI bar, Pyramid Brief, HMW, Verbatim Quotes, Grounded Q&A, Follow-up Drafts, Speaker Filter & Starred Key Moments", async () => {
    render(
      <RealtimeTranscriptionWorkspace
        session={SAMPLE_SESSION}
        streamState="idle"
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    // Governance, Inclusion Balance & ROI Bar
    expect(screen.getByTestId("rec-trust-governance-bar")).toHaveTextContent("预计节省整理");
    expect(screen.getByTestId("rec-trust-governance-bar")).toHaveTextContent("发言均衡度");

    // McKinsey Pyramid Brief & IDEO HMW cards
    expect(screen.getByTestId("rec-pyramid-brief-card")).toBeInTheDocument();
    expect(screen.getByTestId("rec-governing-thought")).toHaveTextContent("客户增长与产品需求评审");
    expect(screen.getByTestId("rec-hmw-list")).toHaveTextContent("HMW");

    // Anthropic inline Verbatim Quote verification toggle
    fireEvent.click(screen.getByTestId("rec-toggle-verbatim"));
    expect(screen.getByTestId("rec-verbatim-quote-0")).toHaveTextContent("原话核验：");

    // OpenAI Interactive Ask-This-Recording Grounded Q&A
    fireEvent.change(screen.getByTestId("rec-ask-input"), {
      target: { value: "谁负责周五前完成白板落盘验证？" },
    });
    fireEvent.click(screen.getByTestId("rec-ask-submit"));
    const qaAnswer = await screen.findByTestId("rec-ask-answer");
    expect(qaAnswer).toHaveTextContent("小沈");

    // Microsoft 1-click Follow-up IM & Formal Email drafts
    fireEvent.click(screen.getByTestId("rec-followup-toggle"));
    expect(screen.getByTestId("rec-followup-card")).toHaveTextContent("会后同步");
    fireEvent.click(screen.getByTestId("rec-followup-mode-email"));
    expect(screen.getByTestId("rec-followup-card")).toHaveTextContent("高管纪要与行动矩阵");

    // Google Timeline Speaker Filter & Starred Key Moments
    fireEvent.click(screen.getByTestId("rec-view-timeline"));
    expect(screen.getByTestId("rec-timeline-filter-bar")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("rec-star-seg-2"));
    fireEvent.click(screen.getByTestId("rec-filter-starred"));
    expect(screen.getByTestId("rec-timeline-seg-2")).toBeInTheDocument();
    expect(screen.queryByTestId("rec-timeline-seg-1")).not.toBeInTheDocument();
  });
});
