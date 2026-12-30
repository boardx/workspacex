import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const {
  mockListSkills,
  mockListWorkSkillCatalog,
  mockStartChatWithSkill,
  mockCreateBoard,
  mockReadBoardHead,
  mockReadBoardPlacementPreview,
  mockExecuteBoardOp,
  mockListChatBoardTargets,
} = vi.hoisted(() => ({
  mockListSkills: vi.fn(),
  mockListWorkSkillCatalog: vi.fn(),
  mockStartChatWithSkill: vi.fn(),
  mockCreateBoard: vi.fn(),
  mockReadBoardHead: vi.fn(),
  mockReadBoardPlacementPreview: vi.fn(),
  mockExecuteBoardOp: vi.fn(),
  mockListChatBoardTargets: vi.fn(),
}));

vi.mock("@/lib/live-skill", () => ({
  listSkills: mockListSkills,
}));
vi.mock("@/lib/live-work-skill", () => ({
  listWorkSkillCatalog: mockListWorkSkillCatalog,
}));
vi.mock("@/lib/start-chat-with-skill", () => ({
  startChatWithSkill: mockStartChatWithSkill,
}));
vi.mock("@/lib/live-whiteboard", () => ({
  createBoard: mockCreateBoard,
}));
vi.mock("@/lib/whiteboard-operation-client", () => ({
  readBoardHead: mockReadBoardHead,
  readBoardPlacementPreview: mockReadBoardPlacementPreview,
  executeBoardOperation: mockExecuteBoardOp,
}));
vi.mock("@/lib/chat-board-targets", () => ({
  listChatBoardTargets: mockListChatBoardTargets,
}));

import { RealtimeTranscriptionWorkspace } from "@/components/rec/realtime-transcription-workspace";
import { buildTranscriptFabricMarkdown } from "@/lib/transcript-fabric-markdown";
import { synthesizeLocalTranscriptFallback } from "@/lib/transcript-local-synthesis";
import { buildChatSkillTranscriptPrompt } from "@/lib/transcript-skill-runner";

const FILE_MAINTENANCE_BOILERPLATE =
  "这个 skill 的内容是文件形式（导入 / 由文件浏览器维护），不是声明式契约表单——查看/编辑源码请点卡片上的「编辑源码」。";

const DEVAPP_REALISTIC_SESSION = {
  sessionId: "rec-session-8852",
  name: "产品体验与白板架构评审会",
  tags: ["会议", "产品"],
  status: "idle" as const,
  // 25.5 days wall-clock resumed span (exact scenario that caused ~16515 min saved on devapp)
  durationMs: 2_202_000_000,
  createdAt: "2026-12-04T00:00:00.000Z",
  updatedAt: "2026-12-30T00:00:00.000Z",
  content: [
    "[00:15] 架构师：今天我们重点对齐录音界面内嵌 fabric-markdown 可视化与技能展示优化。",
    "[01:05] 产品负责人：我们决定所有技能卡片必须展示中文业务名称和真实产出预览示例，严禁直接暴露内部数字编号。",
    "[02:10] 研发：接下来由 @小沈 在明天下午前完成内嵌画布并支持按需插入独立白板协作。",
    "[03:18] 测试：主要风险是跨天续录的会话总时长可能包含挂起间隔，必须限制预计节省分钟数上界。",
  ].join("\n"),
};

describe("Recording Skill Showcase Preview, Embedded fabric-markdown Canvas & Board Insertion (#8852)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockStartChatWithSkill.mockReset();
    mockCreateBoard.mockReset();
    mockReadBoardHead.mockReset();
    mockReadBoardPlacementPreview.mockReset();
    mockExecuteBoardOp.mockReset();
    mockListChatBoardTargets.mockReset();

    mockListSkills.mockResolvedValue([
      {
        skillId: "sk-multi-search",
        name: "免费多引擎搜索",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: ["检索"],
        source: "导入",
      },
      {
        skillId: "sk-s003",
        name: "S003",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: [],
        source: "平台内置",
      },
      {
        skillId: "sk-s005",
        name: "S005",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: [],
        source: "平台内置",
      },
      {
        skillId: "sk-s006",
        name: "S006",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: [],
        source: "平台内置",
      },
      {
        skillId: "sk-s007",
        name: "S007",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: [],
        source: "平台内置",
      },
      {
        skillId: "sk-s008",
        name: "S008",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: [],
        source: "平台内置",
      },
      {
        skillId: "sk-s009",
        name: "S009",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: [],
        source: "平台内置",
      },
      {
        skillId: "sk-unauthored-s999",
        name: "S999",
        duty: FILE_MAINTENANCE_BOILERPLATE,
        status: "已启用",
        tags: [],
        source: "平台内置",
      },
    ]);
    mockListWorkSkillCatalog.mockResolvedValue({ items: [], nextCursor: null });
  });

  it("replaces S003..S009 IDs & file-maintenance boilerplate with human names, clean descriptions, bounded recommendations, and clickable live output preview examples", async () => {
    render(
      <RealtimeTranscriptionWorkspace
        session={DEVAPP_REALISTIC_SESSION}
        sessionToken="tok-8852"
        orgId="org-1"
        userId="user-1"
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    // Verify ROI estimatedMinutesSaved is sanity-bounded even on 25.5-day wall-clock durationMs
    const governanceBar = screen.getByTestId("rec-trust-governance-bar");
    expect(governanceBar).not.toHaveTextContent("16515");
    const fallback = synthesizeLocalTranscriptFallback({
      sessionId: DEVAPP_REALISTIC_SESSION.sessionId,
      title: DEVAPP_REALISTIC_SESSION.name,
      finalizedText: DEVAPP_REALISTIC_SESSION.content,
      durationMs: DEVAPP_REALISTIC_SESSION.durationMs,
    });
    expect(fallback.meetingDynamics.estimatedMinutesSaved).toBeGreaterThanOrEqual(8);
    expect(fallback.meetingDynamics.estimatedMinutesSaved).toBeLessThanOrEqual(120);

    // Switch to Run Skills tab
    fireEvent.click(screen.getByTestId("rec-synthesis-tab-skills"));

    await waitFor(() => expect(screen.getByText("会议纪要")).toBeInTheDocument());

    const studio = screen.getByTestId("rec-synthesis-studio");
    // Zero raw stable IDs or unauthored S999 codes may leak to the UI
    for (const rawId of ["S003", "S005", "S006", "S007", "S008", "S009", "S999"]) {
      expect(studio).not.toHaveTextContent(rawId);
    }
    // Zero internal file-maintenance duty boilerplate
    expect(studio).not.toHaveTextContent("不是声明式契约表单");
    expect(studio).not.toHaveTextContent("文件浏览器维护");

    // Human authored names render clearly
    expect(screen.getByText("会议纪要")).toBeInTheDocument();
    expect(screen.getByText("企业内部检索")).toBeInTheDocument();
    expect(screen.getByText("会前准备")).toBeInTheDocument();
    expect(screen.getByText("状态更新")).toBeInTheDocument();
    expect(screen.getByText("竞争分析")).toBeInTheDocument();
    expect(screen.getByText("客户研究")).toBeInTheDocument();

    // `会议纪要` ranks first ahead of `企业内部检索`, and Best Match badge is bounded to top matches (<= 3)
    const cards = screen.getAllByTestId("rec-skill-showcase-card");
    expect(cards.length).toBe(7);
    expect(cards[0]).toHaveTextContent("会议纪要");
    const recommendedBadges = within(studio).queryAllByText("适合本场录音");
    expect(recommendedBadges.length).toBeGreaterThanOrEqual(1);
    expect(recommendedBadges.length).toBeLessThanOrEqual(3);

    // Every skill card renders a real-world output preview example grounded in the current transcript
    const previewBoxes = screen.getAllByTestId("rec-skill-preview-example");
    expect(previewBoxes.length).toBe(7);
    expect(previewBoxes[0]).toHaveTextContent("产出预览");
    expect(previewBoxes[0]).toHaveTextContent("[01:05]");

    // Clicking the preview example box directly runs the skill and produces the deliverable
    fireEvent.click(previewBoxes[0]!);
    const deliverable = await screen.findByTestId("rec-skill-deliverable");
    expect(deliverable).toHaveTextContent("会议纪要");
  });

  it("embeds fabric-markdown canvas controls inline, syncs live source edits, and inserts into an existing standalone Board without overlap", async () => {
    mockListChatBoardTargets.mockResolvedValue([
      { id: "board-team-existing-1", name: "产品季度路线图共创白板" },
    ]);
    mockReadBoardHead.mockResolvedValue({ epoch: 2, seq: 9, role: "editor" });
    mockReadBoardPlacementPreview.mockResolvedValue({
      boardId: "board-team-existing-1",
      archived: false,
      role: "editor",
      revision: { epoch: 2, seq: 9 },
      objects: [
        {
          id: "existing-obj-1",
          kind: "sticky",
          geometry: { x: 100, y: 100, width: 240, height: 120, rotation: 0 },
          appearance: { hidden: false },
        },
      ],
    });
    mockExecuteBoardOp.mockResolvedValue({
      operationId: "00000000-0000-4000-8000-000000000011",
      requestId: "00000000-0000-4000-8000-000000000012",
      boardId: "board-team-existing-1",
      revision: { epoch: 2, seq: 10 },
      replayed: false,
      events: [],
    });

    render(
      <RealtimeTranscriptionWorkspace
        session={DEVAPP_REALISTIC_SESSION}
        sessionToken="tok-8852"
        orgId="org-1"
        userId="user-1"
        onBack={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("rec-synthesis-tab-canvas"));
    expect(screen.getByTestId("rec-fabric-markdown-embed")).toBeInTheDocument();
    expect(screen.getByTestId("canvas-toolbar")).toBeInTheDocument();

    // Switch to SWOT workshop template (`fabric-markdown` ```canvas fence)
    fireEvent.click(screen.getByTestId("canvas-tpl-swot"));
    expect(screen.getByTestId("canvas-mermaid-preview")).toHaveTextContent("模板: swot");

    // Switch to Source mode, edit a sticky inline, and insert into existing standalone Board
    fireEvent.click(screen.getByTestId("canvas-tool-source"));
    const sourceEditor = screen.getByTestId("rec-fabric-source-editor") as HTMLTextAreaElement;
    expect(sourceEditor.value).toContain("模板: swot");
    fireEvent.change(sourceEditor, {
      target: {
        value: `${sourceEditor.value.replace(/```$/, "")}- [03:45] 新增现场拍板的独立白板联动项 #green\n\`\`\``,
      },
    });

    fireEvent.click(screen.getByTestId("rec-insert-existing-board"));
    await waitFor(() =>
      expect(screen.getByTestId("rec-confirm-insert-existing-board")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByTestId("rec-confirm-insert-existing-board"));

    await waitFor(() => expect(mockExecuteBoardOp).toHaveBeenCalledTimes(1));
    const opArg = mockExecuteBoardOp.mock.calls[0]?.[0] as {
      boardId: string;
      commands: Array<{ object: { text: string; geometry: { x: number } } }>;
    };
    expect(opArg.boardId).toBe("board-team-existing-1");
    expect(
      opArg.commands.some((cmd) => cmd.object.text.includes("新增现场拍板的独立白板联动项")),
    ).toBe(true);
    // Placed to the right of existing object at x=100..340 (non-overlapping offset)
    const minInsertedX = Math.min(...opArg.commands.map((cmd) => cmd.object.geometry.x));
    expect(minInsertedX).toBeGreaterThan(340);

    const banner = await screen.findByTestId("rec-inserted-board-banner");
    expect(banner).toHaveTextContent("产品季度路线图共创白板");
    expect(screen.getByTestId("rec-open-inserted-board")).toHaveAttribute(
      "href",
      "/studio/board/board-team-existing-1",
    );
  });

  it("generates valid fabric-markdown fences across all 6 recording canvas templates", () => {
    const synthesis = synthesizeLocalTranscriptFallback({
      sessionId: DEVAPP_REALISTIC_SESSION.sessionId,
      title: DEVAPP_REALISTIC_SESSION.name,
      finalizedText: DEVAPP_REALISTIC_SESSION.content,
      durationMs: 240_000,
    });

    const swot = buildTranscriptFabricMarkdown({
      templateId: "swot",
      title: DEVAPP_REALISTIC_SESSION.name,
      synthesis,
      isZh: true,
    });
    expect(swot.fenceLang).toBe("canvas");
    expect(swot.markdown).toContain("模板: swot");

    const affinity = buildTranscriptFabricMarkdown({
      templateId: "affinity_diagram",
      title: DEVAPP_REALISTIC_SESSION.name,
      synthesis,
      isZh: true,
    });
    expect(affinity.fenceLang).toBe("canvas");
    expect(affinity.markdown).toContain("模板: rec-affinity");

    const kanban = buildTranscriptFabricMarkdown({
      templateId: "action_board",
      title: DEVAPP_REALISTIC_SESSION.name,
      synthesis,
      isZh: true,
    });
    expect(kanban.fenceLang).toBe("canvas");
    expect(kanban.markdown).toContain("模板: rec-action-board");

    const journey = buildTranscriptFabricMarkdown({
      templateId: "customer_journey",
      title: DEVAPP_REALISTIC_SESSION.name,
      synthesis,
      isZh: true,
    });
    expect(journey.fenceLang).toBe("canvas");
    expect(journey.markdown).toContain("模板: journey-map");

    const mindmap = buildTranscriptFabricMarkdown({
      templateId: "mind_map",
      title: DEVAPP_REALISTIC_SESSION.name,
      synthesis,
      isZh: true,
    });
    expect(mindmap.fenceLang).toBe("mermaid");
    expect(mindmap.markdown).toContain("mindmap");

    const flow = buildTranscriptFabricMarkdown({
      templateId: "flowchart",
      title: DEVAPP_REALISTIC_SESSION.name,
      synthesis,
      isZh: true,
    });
    expect(flow.fenceLang).toBe("mermaid");
    expect(flow.markdown).toContain("flowchart LR");
  });

  it("prevents [157:59:20]~[205:07:12] multi-day timestamps when launching Chat with 免费多引擎搜索 (#8935)", () => {
    const multiDayLines = [
      "[157:59:20] Speaker: 嗯，我就很能，我就很佩服这种闲的无聊的时候，就是喜欢考证。",
      "[165:17:27] Speaker: 你会慢慢发现现在越来越规范了，这个证其实蛮吃香的。",
      "[205:07:12] Speaker: 还在还在干嘛嘞？",
    ].join("\n");

    const synthesis = synthesizeLocalTranscriptFallback({
      sessionId: "rec-2026-12-04",
      title: "语音转录 2026-12-04 20:15",
      finalizedText: multiDayLines,
      durationMs: 738_432_000,
    });

    const prompt = buildChatSkillTranscriptPrompt({
      skillName: "免费多引擎搜索",
      title: "语音转录 2026-12-04 20:15",
      finalizedText: multiDayLines,
      synthesis,
      redactPii: false,
      locale: "zh-CN",
    });

    expect(prompt).not.toContain("[157:59:20]");
    expect(prompt).not.toContain("[205:07:12]");
    expect(prompt).toContain("[00:00] Speaker:");
    expect(prompt).toContain("[00:15] Speaker:");
  });
});
